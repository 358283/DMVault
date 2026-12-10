/**
 * File integrity scan: a three-way SHA-256 comparison between a user-supplied
 * local file, the decrypted cloud copy, and the `original_hash` recorded in
 * `file_metadata` at upload time.
 *
 * `compareIntegrityHashes` is pure so it is unit-testable without WASM;
 * `runIntegrityScan` orchestrates hashing + decrypt + compare. The local hash
 * uses the same `hash_file` (SHA-256) that produced `original_hash`, and the
 * cloud hash is computed inside WASM during decryption, so all three values
 * are directly comparable.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import * as wasm from '$lib/pkg/rust';
import type { CryptoResult, FileDek, FileMetadata } from '../types';
import { initWasm } from './vault';
import { decryptFile } from './decrypt';

export interface IntegrityScanReport {
	/** SHA-256 hex of the user-uploaded local file. */
	localHash: string;
	/** SHA-256 hex of the decrypted cloud content. */
	cloudHash: string;
	/** `original_hash` recorded in `file_metadata` at upload time. */
	storedHash: string;
	/** local == cloud: the uploaded file matches the current cloud content. */
	localMatchesCloud: boolean;
	/** cloud == stored: the cloud content is intact vs. the recorded original. */
	cloudMatchesStored: boolean;
	/** local == stored: the uploaded file matches the recorded original. */
	localMatchesStored: boolean;
	/** True only when all three hashes are identical. */
	identical: boolean;
}

/** Pure three-way comparison, kept IO-free so it is unit-testable. */
export function compareIntegrityHashes(
	localHash: string,
	cloudHash: string,
	storedHash: string
): IntegrityScanReport {
	const localMatchesCloud = localHash === cloudHash;
	const cloudMatchesStored = cloudHash === storedHash;
	const localMatchesStored = localHash === storedHash;
	return {
		localHash,
		cloudHash,
		storedHash,
		localMatchesCloud,
		cloudMatchesStored,
		localMatchesStored,
		identical: localMatchesCloud && cloudMatchesStored
	};
}

/**
 * Hashes the local file, downloads + decrypts the cloud copy (its SHA-256 is
 * captured from the WASM decrypt result), then compares both against the
 * recorded `original_hash`. Requires an unlocked vault and a held DEK; the
 * decrypt step writes its own DECRYPT_FILE audit entry.
 */
export async function runIntegrityScan(params: {
	supabase: SupabaseClient;
	file: FileMetadata;
	myDek: FileDek;
	localFile: File;
}): Promise<CryptoResult<IntegrityScanReport>> {
	const { supabase, file, myDek, localFile } = params;
	try {
		await initWasm();

		const localHash = wasm.hash_file(new Uint8Array(await localFile.arrayBuffer()));

		const decrypted = await decryptFile({ supabase, file, myDek });
		if (!decrypted.success) return { success: false, error: decrypted.error };

		const report = compareIntegrityHashes(
			localHash,
			decrypted.data.fileHashHex,
			file.original_hash
		);
		return { success: true, data: report };
	} catch (e) {
		return { success: false, error: e instanceof Error ? e.message : 'Integrity scan failed.' };
	}
}
