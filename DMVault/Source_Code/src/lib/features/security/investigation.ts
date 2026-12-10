/**
 * Pure evidence fusion for the file-integrity investigation modal.
 *
 * The modal gathers four independent views of the same file:
 *   1. the ciphertext baseline recorded in `file_metadata.encrypted_hash`
 *   2. the live ciphertext hash computed in the browser (no decryption)
 *   3. the decrypted plaintext hash computed inside WASM
 *   4. the current `file_ledger` block hash + chain verification
 *
 * None of these values are secrets — they are already stored server-side or
 * derived from ciphertext. `buildInvestigationVerdict` turns them into a
 * conservative recommendation without ever choosing a destructive action.
 */

export interface CiphertextEvidence {
	/** `file_metadata.encrypted_hash` (may be null for legacy rows). */
	recordedHash: string | null;
	/** SHA-256 of the live stored blob, computed without decryption. */
	liveHash: string | null;
	error: string | null;
}

export interface DecryptionEvidence {
	/** False when the admin did not run (or could not run) decryption. */
	attempted: boolean;
	succeeded: boolean;
	plaintextHash: string | null;
	error: string | null;
}

export interface LedgerEvidence {
	valid: boolean | null;
	blocksChecked: number;
	firstBrokenSequence: number | null;
	/** `file_ledger.file_hash` for the block matching the current version. */
	currentBlockHash: string | null;
}

export interface BackupEvidence {
	folder: string;
	actualHash: string | null;
	matchesExpected: boolean | null;
	error: string | null;
}

export interface InvestigationEvidence {
	/** `file_metadata.original_hash` (the plaintext hash at upload/revision). */
	recordedPlaintextHash: string | null;
	ciphertext: CiphertextEvidence;
	decryption: DecryptionEvidence | null;
	ledger: LedgerEvidence | null;
	backup: BackupEvidence | null;
}

export type InvestigationLevel = 'verified' | 'warning' | 'danger' | 'inconclusive';

export interface InvestigationVerdict {
	level: InvestigationLevel;
	title: string;
	detail: string;
	/** Live ciphertext differs from the recorded baseline (null = not checked). */
	ciphertextChanged: boolean | null;
	/** Decrypted content differs from `original_hash` (null = not checked). */
	contentChanged: boolean | null;
	/** Current ledger block disagrees with the decrypted content. */
	ledgerMismatch: boolean | null;
	/** Ledger self-verification result (null = not checked). */
	chainIntact: boolean | null;
	/** True only when the selected backup copy matches `encrypted_hash`. */
	backupRestorable: boolean | null;
}

function differs(a: string | null, b: string | null): boolean | null {
	if (!a || !b) return null;
	return a !== b;
}

function appendBackupNote(detail: string, backup: BackupEvidence | null): string {
	if (!backup) return detail;
	if (backup.matchesExpected === true) {
		return `${detail} A clean backup copy is available in snapshot ${backup.folder}.`;
	}
	if (backup.matchesExpected === false) {
		return `${detail} The selected backup copy does not match the expected hash and must not be restored.`;
	}
	if (backup.error) {
		return `${detail} The backup check failed: ${backup.error}`;
	}
	return detail;
}

/**
 * Fuses the evidence. Priority is intentional: chain damage and failed
 * authenticated decryption outrank a clean ciphertext hash, because a
 * matching ciphertext hash alone proves nothing about the plaintext.
 */
export function buildInvestigationVerdict(evidence: InvestigationEvidence): InvestigationVerdict {
	const { ciphertext, decryption, ledger, backup, recordedPlaintextHash } = evidence;

	const ciphertextChanged = differs(ciphertext.liveHash, ciphertext.recordedHash);
	const contentChanged =
		decryption?.attempted && decryption.succeeded
			? differs(decryption.plaintextHash, recordedPlaintextHash)
			: null;
	const ledgerMismatch =
		decryption?.attempted && decryption.succeeded && ledger?.currentBlockHash
			? differs(decryption.plaintextHash, ledger.currentBlockHash)
			: null;
	const chainIntact = ledger?.valid ?? null;
	const backupRestorable = backup?.matchesExpected ?? null;

	const base = {
		ciphertextChanged,
		contentChanged,
		ledgerMismatch,
		chainIntact,
		backupRestorable
	};

	if (chainIntact === false) {
		return {
			...base,
			level: 'danger',
			title: 'Revision chain is broken',
			detail: appendBackupNote(
				`The ledger signature check failed at version ${ledger?.firstBrokenSequence ?? 'unknown'}. Do not edit ledger rows; compare backups and escalate before changing any file.`,
				backup
			)
		};
	}

	if (decryption?.attempted && !decryption.succeeded) {
		return {
			...base,
			level: 'danger',
			title: 'Decryption failed',
			detail: appendBackupNote(
				`The stored ciphertext failed authenticated decryption${decryption.error ? `: ${decryption.error}` : '.'} Treat the blob as tampered or corrupt and quarantine it.`,
				backup
			)
		};
	}

	if (contentChanged === true) {
		return {
			...base,
			level: 'danger',
			title: 'Decrypted content does not match the recorded original',
			detail: appendBackupNote(
				'The live plaintext hash differs from `original_hash`. This is not a false positive unless the file was legitimately re-created outside the vault. Quarantine and verify a backup before restoring.',
				backup
			)
		};
	}

	if (ledgerMismatch === true) {
		return {
			...base,
			level: 'danger',
			title: 'Content does not match the ledger block',
			detail: appendBackupNote(
				'The decrypted content matches the metadata baseline but not the current ledger block hash. The metadata and ledger disagree — investigate before resolving.',
				backup
			)
		};
	}

	if (ciphertext.error) {
		return {
			...base,
			level: 'inconclusive',
			title: 'Could not hash the stored blob',
			detail: appendBackupNote(ciphertext.error, backup)
		};
	}

	if (ciphertextChanged === true && contentChanged === false) {
		return {
			...base,
			level: 'warning',
			title: 'Ciphertext changed but content is authentic',
			detail: appendBackupNote(
				'The live ciphertext no longer matches `encrypted_hash`, yet decryption matches the recorded original hash. The baseline may be stale or the blob was re-encrypted legitimately. Re-run the scan before dismissing.',
				backup
			)
		};
	}

	if (ciphertextChanged === true) {
		return {
			...base,
			level: 'warning',
			title: 'Stored ciphertext differs from the baseline',
			detail: appendBackupNote(
				'The live blob hash differs from `encrypted_hash`. Run the decrypted comparison and a backup check before deciding between quarantine and restore.',
				backup
			)
		};
	}

	if (ciphertextChanged === false && contentChanged === false) {
		return {
			...base,
			level: 'verified',
			title: 'Evidence is consistent',
			detail: appendBackupNote(
				'Live ciphertext matches the recorded baseline and decryption matches the recorded original. The finding may be stale; re-run the scan to confirm before dismissing.',
				backup
			)
		};
	}

	if (ciphertextChanged === false) {
		return {
			...base,
			level: 'warning',
			title: 'Ciphertext matches the baseline',
			detail: appendBackupNote(
				'The live blob matches `encrypted_hash`, but the decrypted comparison was not run. Decrypt the file (or re-run the scan) to confirm the content before dismissing.',
				backup
			)
		};
	}

	return {
		...base,
		level: 'inconclusive',
		title: 'Recorded scan evidence only',
		detail: appendBackupNote(
			'Run the live ciphertext, decrypted, and ledger checks to determine whether the finding is still present. Recorded hashes from the scan are shown below.',
			backup
		)
	};
}
