/**
 * Decrypt pipeline: fetch the caller's wrapped DEK + a short-lived signed
 * URL for the ciphertext, then decrypt entirely inside WASM (private key and
 * DEK never enter JS). The decrypted bytes become a Blob for preview or
 * save-to-disk - the only place plaintext ever exists.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import * as wasm from '$lib/pkg/rust';
import {
	FILE_BUCKET,
	FILE_AUDIT_EVENTS,
	type CryptoResult,
	type FileDek,
	type FileMetadata
} from '../types';
import { hexToBytes, initWasm } from './vault';
import { normalizeDownloadedCiphertext } from './ciphertext';
import { logAudit } from '$lib/services/audit-client';

export interface DecryptedPayload {
	blob: Blob;
	/** False when the decrypted bytes' SHA-256 differs from original_hash. */
	hashMatches: boolean;
	/** SHA-256 hex of the decrypted bytes, computed inside WASM during decrypt. */
	fileHashHex: string;
}

export async function decryptFile(params: {
	supabase: SupabaseClient;
	file: FileMetadata;
	myDek: FileDek;
	/** Set false when the caller writes its own investigation audit entry. */
	audit?: boolean;
}): Promise<CryptoResult<DecryptedPayload>> {
	const { supabase, file, myDek, audit = true } = params;
	try {
		await initWasm();

		const { data: signed, error: signError } = await supabase.storage
			.from(FILE_BUCKET)
			.createSignedUrl(file.storage_path, 60);
		if (signError || !signed) {
			return { success: false, error: signError?.message ?? 'Could not sign the download URL.' };
		}

		const response = await fetch(signed.signedUrl);
		if (!response.ok) {
			return { success: false, error: `Download failed (${response.status}).` };
		}
		const encrypted = normalizeDownloadedCiphertext(
			new Uint8Array(await response.arrayBuffer()),
			file.size
		);

		const result = wasm.decrypt_file_in_vault({
			encrypted_data: encrypted,
			ephemeral_public_key: hexToBytes(myDek.ephemeral_public_key),
			encrypted_dek: hexToBytes(myDek.encrypted_dek),
			dek_nonce: hexToBytes(myDek.dek_nonce),
			file_nonce: hexToBytes(file.file_nonce)
		});
		if (!result.success) {
			const error = result.error_message;
			result.free();
			return { success: false, error };
		}

		const hashMatches = result.file_hash_hex === file.original_hash;
		const fileHashHex = result.file_hash_hex;
		const decryptedData = new Uint8Array(result.decrypted_data);
		const blob = new Blob([decryptedData.buffer], { type: file.mime_type });
		result.free();

		if (audit) {
			await logAudit({
				eventType: FILE_AUDIT_EVENTS.decrypt,
				details: `decrypted file "${file.file_name}" (v${file.current_version})`
			});
		}
		return { success: true, data: { blob, hashMatches, fileHashHex } };
	} catch (e) {
		return { success: false, error: e instanceof Error ? e.message : 'Decryption failed.' };
	}
}

/** Triggers a browser save-to-disk download for a decrypted blob. */
export function saveBlob(blob: Blob, fileName: string): void {
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement('a');
	anchor.href = url;
	anchor.download = fileName;
	anchor.click();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
