import { describe, expect, it } from 'vitest';
import { buildInvestigationVerdict, type InvestigationEvidence } from './investigation';

const PLAINTEXT = 'a'.repeat(64);
const CIPHERTEXT = 'b'.repeat(64);
const CHANGED = 'c'.repeat(64);

function evidence(overrides: Partial<InvestigationEvidence> = {}): InvestigationEvidence {
	return {
		recordedPlaintextHash: PLAINTEXT,
		ciphertext: {
			recordedHash: CIPHERTEXT,
			liveHash: CIPHERTEXT,
			error: null
		},
		decryption: {
			attempted: true,
			succeeded: true,
			plaintextHash: PLAINTEXT,
			error: null
		},
		ledger: {
			valid: true,
			blocksChecked: 3,
			firstBrokenSequence: null,
			currentBlockHash: PLAINTEXT
		},
		backup: null,
		...overrides
	};
}

describe('buildInvestigationVerdict', () => {
	it('flags a broken ledger chain before any hash result', () => {
		const verdict = buildInvestigationVerdict(
			evidence({
				ledger: {
					valid: false,
					blocksChecked: 3,
					firstBrokenSequence: 2,
					currentBlockHash: PLAINTEXT
				}
			})
		);

		expect(verdict.level).toBe('danger');
		expect(verdict.title).toContain('chain');
		expect(verdict.detail).toContain('version 2');
		expect(verdict.chainIntact).toBe(false);
	});

	it('flags failed authenticated decryption as tampering', () => {
		const verdict = buildInvestigationVerdict(
			evidence({
				decryption: {
					attempted: true,
					succeeded: false,
					plaintextHash: null,
					error: 'authentication failed'
				}
			})
		);

		expect(verdict.level).toBe('danger');
		expect(verdict.title).toContain('Decryption failed');
		expect(verdict.detail).toContain('authentication failed');
		expect(verdict.contentChanged).toBeNull();
	});

	it('flags decrypted content that differs from the recorded original', () => {
		const verdict = buildInvestigationVerdict(
			evidence({
				decryption: {
					attempted: true,
					succeeded: true,
					plaintextHash: CHANGED,
					error: null
				}
			})
		);

		expect(verdict.level).toBe('danger');
		expect(verdict.title).toContain('does not match');
		expect(verdict.contentChanged).toBe(true);
	});

	it('flags a metadata/ledger content mismatch', () => {
		const verdict = buildInvestigationVerdict(
			evidence({
				ledger: {
					valid: true,
					blocksChecked: 2,
					firstBrokenSequence: null,
					currentBlockHash: CHANGED
				}
			})
		);

		expect(verdict.level).toBe('danger');
		expect(verdict.title).toContain('ledger block');
		expect(verdict.ledgerMismatch).toBe(true);
	});

	it('reports a changed ciphertext with authentic content as a warning', () => {
		const verdict = buildInvestigationVerdict(
			evidence({
				ciphertext: {
					recordedHash: CIPHERTEXT,
					liveHash: CHANGED,
					error: null
				}
			})
		);

		expect(verdict.level).toBe('warning');
		expect(verdict.title).toContain('Ciphertext changed');
		expect(verdict.ciphertextChanged).toBe(true);
		expect(verdict.contentChanged).toBe(false);
	});

	it('asks for decryption when only the ciphertext differs', () => {
		const verdict = buildInvestigationVerdict(
			evidence({
				ciphertext: {
					recordedHash: CIPHERTEXT,
					liveHash: CHANGED,
					error: null
				},
				decryption: null
			})
		);

		expect(verdict.level).toBe('warning');
		expect(verdict.contentChanged).toBeNull();
		expect(verdict.detail).toContain('decrypted comparison');
	});

	it('reports consistent evidence as verified and suggests a re-scan', () => {
		const verdict = buildInvestigationVerdict(evidence());

		expect(verdict.level).toBe('verified');
		expect(verdict.ciphertextChanged).toBe(false);
		expect(verdict.contentChanged).toBe(false);
		expect(verdict.ledgerMismatch).toBe(false);
		expect(verdict.chainIntact).toBe(true);
		expect(verdict.detail).toContain('re-run the scan');
	});

	it('warns when the ciphertext matches but decryption was not run', () => {
		const verdict = buildInvestigationVerdict(evidence({ decryption: null }));

		expect(verdict.level).toBe('warning');
		expect(verdict.title).toContain('matches the baseline');
		expect(verdict.contentChanged).toBeNull();
	});

	it('stays inconclusive when no live checks have run', () => {
		const verdict = buildInvestigationVerdict(
			evidence({
				ciphertext: { recordedHash: CIPHERTEXT, liveHash: null, error: null },
				decryption: null,
				ledger: null
			})
		);

		expect(verdict.level).toBe('inconclusive');
		expect(verdict.title).toContain('Recorded scan evidence');
	});

	it('surfaces a blob hashing error', () => {
		const verdict = buildInvestigationVerdict(
			evidence({
				ciphertext: {
					recordedHash: CIPHERTEXT,
					liveHash: null,
					error: 'Download failed (403).'
				},
				decryption: null,
				ledger: null
			})
		);

		expect(verdict.level).toBe('inconclusive');
		expect(verdict.title).toContain('Could not hash');
	});

	it('appends the backup verdict to the detail', () => {
		const clean = buildInvestigationVerdict(
			evidence({
				backup: {
					folder: '2026-11-01',
					actualHash: CIPHERTEXT,
					matchesExpected: true,
					error: null
				}
			})
		);
		expect(clean.backupRestorable).toBe(true);
		expect(clean.detail).toContain('clean backup copy');

		const dirty = buildInvestigationVerdict(
			evidence({
				backup: {
					folder: '2026-11-01',
					actualHash: CHANGED,
					matchesExpected: false,
					error: null
				}
			})
		);
		expect(dirty.backupRestorable).toBe(false);
		expect(dirty.detail).toContain('must not be restored');
	});
});
