import { describe, expect, it } from 'vitest';
import { verifyLedgerChain, type SignBlock } from './integrity';
import type { FileLedger } from '../types';

/** Deterministic fake signature mirroring the "{uploader}-{ts}-{fileHash}-{prev}" shape. */
const sign: SignBlock = (uploaderId, timestampMs, fileHash, previousBlock) =>
	`${uploaderId}-${timestampMs}-${fileHash}-${previousBlock}`;

function makeBlock(sequence: number, previousBlock: string, hash: string): FileLedger {
	return {
		block_id: `block-${sequence}`,
		file_id: 'file-1',
		sequence,
		previous_block: previousBlock,
		hash,
		uploader_id: 'user-1',
		uploader_name: null,
		timestamp_ms: 1_753_000_000_000 + sequence,
		file_hash: `filehash-${sequence}`,
		created_at: '2026-07-29T00:00:00Z'
	};
}

/** Builds a cryptographically consistent n-block chain under the fake signer. */
function buildChain(length: number): FileLedger[] {
	const blocks: FileLedger[] = [];
	let previous = '0';
	for (let i = 1; i <= length; i++) {
		const hash = sign('user-1', 1_753_000_000_000 + i, `filehash-${i}`, previous);
		blocks.push(makeBlock(i, previous, hash));
		previous = hash;
	}
	return blocks;
}

describe('verifyLedgerChain', () => {
	it('accepts a valid genesis-only chain', () => {
		const result = verifyLedgerChain(buildChain(1), sign);
		expect(result.valid).toBe(true);
		expect(result.blocksChecked).toBe(1);
		expect(result.firstBrokenSequence).toBeNull();
		expect(result.blocks[0].ok).toBe(true);
	});

	it('accepts a valid multi-block chain', () => {
		const result = verifyLedgerChain(buildChain(5), sign);
		expect(result.valid).toBe(true);
		expect(result.blocksChecked).toBe(5);
		expect(result.blocks.every((b) => b.ok)).toBe(true);
	});

	it('detects a tampered block hash and flags the broken link after it', () => {
		const chain = buildChain(4);
		chain[2].hash = 'forged-hash'; // tamper with v3
		const result = verifyLedgerChain(chain, sign);
		expect(result.valid).toBe(false);
		expect(result.firstBrokenSequence).toBe(3);
		// v3 fails the recompute; v4 fails too - its stored previous_block still
		// points to v3's ORIGINAL hash, so the link mismatch is surfaced.
		expect(result.blocks.map((b) => b.ok)).toEqual([true, true, false, false]);
	});

	it('detects a forged previous_block pointer', () => {
		const chain = buildChain(3);
		chain[1].previous_block = 'not-the-genesis-hash'; // break v2's link
		const result = verifyLedgerChain(chain, sign);
		expect(result.valid).toBe(false);
		expect(result.firstBrokenSequence).toBe(2);
	});

	it('detects a recomputed-hash mismatch even when the link matches', () => {
		const chain = buildChain(3);
		// Re-sign v2 with a different file hash but keep the stored (now wrong) hash
		chain[1].file_hash = 'filehash-CHANGED';
		const result = verifyLedgerChain(chain, sign);
		expect(result.valid).toBe(false);
		expect(result.firstBrokenSequence).toBe(2);
	});

	it('sorts out-of-order input by sequence before walking', () => {
		const chain = buildChain(3).reverse();
		const result = verifyLedgerChain(chain, sign);
		expect(result.valid).toBe(true);
		expect(result.blocks.map((b) => b.sequence)).toEqual([1, 2, 3]);
	});

	it('treats an empty ledger as valid with zero blocks checked', () => {
		const result = verifyLedgerChain([], sign);
		expect(result.valid).toBe(true);
		expect(result.blocksChecked).toBe(0);
	});
});
