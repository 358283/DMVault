/**
 * Ledger integrity verification: recomputes the hash chain client-side and
 * compares every block. `verifyLedgerChain` is pure (the signature function
 * is injected) so it is unit-testable without WASM.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import * as wasm from '$lib/pkg/rust';
import { FileLedgerSchema, type FileLedger } from '../types';
import { initWasm } from './vault';

export interface BlockStatus {
	sequence: number;
	hash: string;
	expected: string;
	ok: boolean;
}

export interface LedgerVerification {
	valid: boolean;
	blocksChecked: number;
	firstBrokenSequence: number | null;
	blocks: BlockStatus[];
}

export type SignBlock = (
	uploaderId: string,
	timestampMs: number,
	fileHash: string,
	previousBlock: string
) => string;

/** Walks the chain in sequence order, recomputing each block hash. A block
 * is valid only if both its stored hash AND its previous_block pointer match
 * the recomputed values. The walk always continues from the STORED hash so a
 * single tampered block is isolated instead of cascading. */
export function verifyLedgerChain(blocks: FileLedger[], sign: SignBlock): LedgerVerification {
	const sorted = [...blocks].sort((a, b) => a.sequence - b.sequence);
	const statuses: BlockStatus[] = [];
	let previous = '0';
	let firstBroken: number | null = null;

	for (const block of sorted) {
		const expected = sign(block.uploader_id ?? '', block.timestamp_ms, block.file_hash, previous);
		const ok = expected === block.hash && block.previous_block === previous;
		statuses.push({ sequence: block.sequence, hash: block.hash, expected, ok });
		if (!ok && firstBroken === null) firstBroken = block.sequence;
		previous = block.hash;
	}

	return {
		valid: firstBroken === null,
		blocksChecked: sorted.length,
		firstBrokenSequence: firstBroken,
		blocks: statuses
	};
}

/** Fetches the full ledger for a file (RLS-gated to accessible files). */
export async function fetchLedger(supabase: SupabaseClient, fileId: string): Promise<FileLedger[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('file_ledger')
		.select('*')
		.eq('file_id', fileId)
		.order('sequence', { ascending: true });
	if (error) {
		console.error('Failed to fetch file ledger:', error);
		return [];
	}
	return (data ?? [])
		.map((row) => FileLedgerSchema.safeParse(row))
		.filter((r) => r.success)
		.map((r) => r.data);
}

/** WASM-backed chain verification for a file's ledger. */
export async function verifyFileLedger(
	supabase: SupabaseClient,
	fileId: string
): Promise<LedgerVerification> {
	await initWasm();
	const blocks = await fetchLedger(supabase, fileId);
	return verifyLedgerChain(blocks, (uploaderId, timestampMs, fileHash, previousBlock) => {
		const sig = wasm.generate_block_signature(uploaderId, timestampMs, fileHash, previousBlock);
		const hex = sig.success ? sig.signature_hex : '';
		sig.free();
		return hex;
	});
}

/**
 * Investigation variant: verifies the chain and returns the `file_hash` stored
 * on the block matching the current version. `file_hash` is the plaintext hash
 * committed at that revision, so it can be compared with a decrypted copy.
 */
export async function inspectFileLedger(
	supabase: SupabaseClient,
	fileId: string,
	currentVersion: number
): Promise<{ verification: LedgerVerification; currentBlockHash: string | null }> {
	await initWasm();
	const blocks = await fetchLedger(supabase, fileId);
	const verification = verifyLedgerChain(
		blocks,
		(uploaderId, timestampMs, fileHash, previousBlock) => {
			const sig = wasm.generate_block_signature(uploaderId, timestampMs, fileHash, previousBlock);
			const hex = sig.success ? sig.signature_hex : '';
			sig.free();
			return hex;
		}
	);
	const current =
		blocks.find((block) => block.sequence === currentVersion) ??
		[...blocks].sort((a, b) => b.sequence - a.sequence)[0] ??
		null;
	return { verification, currentBlockHash: current?.file_hash ?? null };
}
