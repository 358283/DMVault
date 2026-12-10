/**
 * Upload pipeline: file bytes are encrypted in WASM (fresh random DEK per
 * file, wrapped per-recipient via X25519 ECDH + AES-256-GCM), the ciphertext
 * goes straight to Storage, and metadata + wrapped DEKs + the genesis ledger
 * block are registered atomically via `api.register_file`.
 *
 * Every registration also stores the ciphertext SHA-256 (`encrypted_hash`) so
 * the server-side integrity scanner can detect blob swaps without decrypting.
 *
 * Revisions reuse the file's existing DEK (unwrapped in-vault, zeroized after
 * use) so every current holder can decrypt the new version.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import * as wasm from '$lib/pkg/rust';
import {
	FILE_BUCKET,
	FILE_AUDIT_EVENTS,
	MAX_FILE_SIZE_BYTES,
	type CryptoResult,
	type FileCategory,
	type FileDek,
	type FileMetadata,
	type KeyDirectoryEntry
} from '../types';
import {
	fileNotAllowedError,
	fileSizeLimitError,
	isAllowedFileMetadata,
	validateVaultFileBytes
} from '../vault';
import { hexToBytes, initWasm } from './vault';
import { toBinaryCiphertext } from './ciphertext';
import { logAudit } from '$lib/services/audit-client';

interface MultiKeyEncryptResult {
	success: boolean;
	encrypted_data: Uint8Array | number[];
	file_nonce_hex: string;
	original_hash_hex: string;
	dek_entries: {
		user_id: string;
		encrypted_dek_hex: string;
		dek_nonce_hex: string;
		ephemeral_public_key_hex: string;
	}[];
	error_message: string;
}

interface VaultEncryptResult {
	success: boolean;
	encrypted_data: Uint8Array | number[];
	file_nonce_hex: string;
	original_hash_hex: string;
	error_message: string;
}

/** Removes a just-uploaded blob when registration failed (best effort). */
async function rollbackBlob(supabase: SupabaseClient, storagePath: string): Promise<void> {
	const { error } = await supabase.storage.from(FILE_BUCKET).remove([storagePath]);
	if (error) console.error('Failed to roll back orphaned blob:', error);
}

/** Uploads and registers one encrypted file. No vault unlock needed - the
 * fresh DEK is wrapped only against recipients' public keys. */
export async function uploadEncryptedFile(params: {
	supabase: SupabaseClient;
	applicationId: string;
	file: File;
	recipients: KeyDirectoryEntry[];
	uploaderId: string;
	category?: FileCategory;
}): Promise<CryptoResult<string>> {
	const { supabase, applicationId, file, recipients, uploaderId, category } = params;
	// Type & size gates first: reject disallowed extensions/MIMEs and oversize
	// files before any bytes are buffered into WASM memory.
	if (!isAllowedFileMetadata(file)) {
		return { success: false, error: fileNotAllowedError(file.name) };
	}
	if (file.size > MAX_FILE_SIZE_BYTES) {
		return { success: false, error: fileSizeLimitError() };
	}
	try {
		await initWasm();
		const fileId = crypto.randomUUID();
		const data = new Uint8Array(await file.arrayBuffer());
		const contentError = validateVaultFileBytes(data, file.name, file.type);
		if (contentError) {
			return { success: false, error: contentError };
		}

		const enc = wasm.encrypt_file_multi(
			data,
			recipients.map((r) => ({ user_id: r.user_id, public_key: hexToBytes(r.public_key) }))
		) as MultiKeyEncryptResult;
		if (!enc.success) return { success: false, error: enc.error_message };
		const encryptedData = toBinaryCiphertext(enc.encrypted_data);
		// Ciphertext baseline for the server-side integrity scanner.
		const encryptedHash = wasm.hash_file(encryptedData);

		const storagePath = `${fileId}/1`;
		const { error: uploadError } = await supabase.storage
			.from(FILE_BUCKET)
			.upload(storagePath, encryptedData, { contentType: 'application/octet-stream' });
		if (uploadError) return { success: false, error: uploadError.message };

		const timestampMs = Date.now();
		const sig = wasm.generate_block_signature(uploaderId, timestampMs, enc.original_hash_hex, '0');
		if (!sig.success) {
			await rollbackBlob(supabase, storagePath);
			return { success: false, error: sig.error_message };
		}

		const { error: rpcError } = await supabase.schema('api').rpc('register_file', {
			p_file_id: fileId,
			p_application_id: applicationId,
			p_file_name: file.name,
			p_mime_type: file.type || 'application/octet-stream',
			p_size: file.size,
			p_storage_path: storagePath,
			p_original_hash: enc.original_hash_hex,
			p_file_nonce: enc.file_nonce_hex,
			p_dek_entries: enc.dek_entries.map((d) => ({
				user_id: d.user_id,
				encrypted_dek: d.encrypted_dek_hex,
				dek_nonce: d.dek_nonce_hex,
				ephemeral_public_key: d.ephemeral_public_key_hex
			})),
			p_ledger: { hash: sig.signature_hex, timestamp_ms: timestampMs },
			p_category: category ?? 'Other',
			p_encrypted_hash: encryptedHash
		});
		sig.free();
		if (rpcError) {
			await rollbackBlob(supabase, storagePath);
			return { success: false, error: rpcError.message };
		}

		await logAudit({
			eventType: FILE_AUDIT_EVENTS.upload,
			details: `uploaded file "${file.name}" (v1)`,
			severityLevel: 'notice'
		});
		return { success: true, data: fileId };
	} catch (e) {
		return { success: false, error: e instanceof Error ? e.message : 'Upload failed.' };
	}
}

/** Fetches the latest ledger hash for a file (chain head). */
async function fetchChainHead(supabase: SupabaseClient, fileId: string): Promise<string | null> {
	const { data } = await supabase
		.schema('api')
		.from('file_ledger')
		.select('hash')
		.eq('file_id', fileId)
		.order('sequence', { ascending: false })
		.limit(1)
		.maybeSingle();
	return data?.hash ?? null;
}

/** Encrypts and registers a new version of an existing file. Requires the
 * vault (the file's DEK is unwrapped in-WASM to encrypt the new version). */
export async function uploadRevision(params: {
	supabase: SupabaseClient;
	file: FileMetadata;
	newFile: File;
	myDek: FileDek;
	uploaderId: string;
}): Promise<CryptoResult<number>> {
	const { supabase, file, newFile, myDek, uploaderId } = params;
	// Type & size gates first: reject disallowed extensions/MIMEs and oversize
	// files before any bytes are buffered into WASM memory.
	if (!isAllowedFileMetadata(newFile)) {
		return { success: false, error: fileNotAllowedError(newFile.name) };
	}
	if (newFile.size > MAX_FILE_SIZE_BYTES) {
		return { success: false, error: fileSizeLimitError() };
	}
	try {
		await initWasm();
		const data = new Uint8Array(await newFile.arrayBuffer());
		const contentError = validateVaultFileBytes(data, newFile.name, newFile.type);
		if (contentError) {
			return { success: false, error: contentError };
		}

		const enc = wasm.encrypt_file_in_vault({
			file_data: data,
			ephemeral_public_key: hexToBytes(myDek.ephemeral_public_key),
			encrypted_dek: hexToBytes(myDek.encrypted_dek),
			dek_nonce: hexToBytes(myDek.dek_nonce)
		}) as VaultEncryptResult;
		if (!enc.success) return { success: false, error: enc.error_message };
		const encryptedData = toBinaryCiphertext(enc.encrypted_data);
		// Ciphertext baseline for the server-side integrity scanner.
		const encryptedHash = wasm.hash_file(encryptedData);

		const nextSequence = file.current_version + 1;
		const storagePath = `${file.file_id}/${nextSequence}`;
		const { error: uploadError } = await supabase.storage
			.from(FILE_BUCKET)
			.upload(storagePath, encryptedData, { contentType: 'application/octet-stream' });
		if (uploadError) return { success: false, error: uploadError.message };

		const previousBlock = (await fetchChainHead(supabase, file.file_id)) ?? '0';
		const timestampMs = Date.now();
		const sig = wasm.generate_block_signature(
			uploaderId,
			timestampMs,
			enc.original_hash_hex,
			previousBlock
		);
		if (!sig.success) {
			await rollbackBlob(supabase, storagePath);
			return { success: false, error: sig.error_message };
		}

		const { error: rpcError } = await supabase.schema('api').rpc('register_file_revision', {
			p_file_id: file.file_id,
			p_size: newFile.size,
			p_storage_path: storagePath,
			p_original_hash: enc.original_hash_hex,
			p_file_nonce: enc.file_nonce_hex,
			p_ledger: {
				sequence: nextSequence,
				previous_block: previousBlock,
				hash: sig.signature_hex,
				timestamp_ms: timestampMs
			},
			p_encrypted_hash: encryptedHash
		});
		sig.free();
		if (rpcError) {
			await rollbackBlob(supabase, storagePath);
			return { success: false, error: rpcError.message };
		}

		await logAudit({
			eventType: FILE_AUDIT_EVENTS.upload,
			details: `uploaded file "${newFile.name}" as v${nextSequence} of "${file.file_name}"`,
			severityLevel: 'notice'
		});
		return { success: true, data: nextSequence };
	} catch (e) {
		return { success: false, error: e instanceof Error ? e.message : 'Revision upload failed.' };
	}
}
