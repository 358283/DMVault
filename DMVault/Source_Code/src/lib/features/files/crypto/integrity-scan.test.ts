import { describe, expect, it } from 'vitest';
import { compareIntegrityHashes } from './integrity-scan';

/** Deterministic 64-char stand-ins for SHA-256 hex digests. */
const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const C = 'c'.repeat(64);

describe('compareIntegrityHashes', () => {
	it('reports identical when all three hashes match', () => {
		const report = compareIntegrityHashes(A, A, A);
		expect(report.identical).toBe(true);
		expect(report.localMatchesCloud).toBe(true);
		expect(report.cloudMatchesStored).toBe(true);
		expect(report.localMatchesStored).toBe(true);
	});

	it('flags an intact cloud file whose uploaded counterpart differs', () => {
		// Cloud matches the recorded original; only the local file diverges.
		const report = compareIntegrityHashes(B, A, A);
		expect(report.identical).toBe(false);
		expect(report.localMatchesCloud).toBe(false);
		expect(report.cloudMatchesStored).toBe(true);
		expect(report.localMatchesStored).toBe(false);
	});

	it('flags cloud content that diverged from the recorded original', () => {
		// Local matches the altered cloud copy, but both differ from stored.
		const report = compareIntegrityHashes(B, B, A);
		expect(report.identical).toBe(false);
		expect(report.localMatchesCloud).toBe(true);
		expect(report.cloudMatchesStored).toBe(false);
		expect(report.localMatchesStored).toBe(false);
	});

	it('flags a corrupted cloud copy while the local file matches the original', () => {
		const report = compareIntegrityHashes(A, B, A);
		expect(report.identical).toBe(false);
		expect(report.localMatchesCloud).toBe(false);
		expect(report.cloudMatchesStored).toBe(false);
		expect(report.localMatchesStored).toBe(true);
	});

	it('flags three fully distinct hashes', () => {
		const report = compareIntegrityHashes(A, B, C);
		expect(report.identical).toBe(false);
		expect(report.localMatchesCloud).toBe(false);
		expect(report.cloudMatchesStored).toBe(false);
		expect(report.localMatchesStored).toBe(false);
	});

	it('echoes the input hashes back on the report', () => {
		const report = compareIntegrityHashes(A, B, C);
		expect(report.localHash).toBe(A);
		expect(report.cloudHash).toBe(B);
		expect(report.storedHash).toBe(C);
	});
});
