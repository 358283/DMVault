/**
 * Reactive state machine for the file-integrity investigation modal.
 *
 * Keeping the IO and evidence fusion out of the component makes both sides
 * testable: the pure verdict lives in `investigation.ts`, and this class owns
 * the browser-only sequence (metadata → DEK → ciphertext hash → ledger →
 * decrypt). Nothing here ever persists plaintext or raw keys.
 */
import { page } from '$app/state';
import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
import {
	FILE_BUCKET,
	FileDekSchema,
	FileMetadataSchema,
	type FileDek,
	type FileMetadata
} from '$lib/features/files/types';
import { decryptFile } from '$lib/features/files/crypto/decrypt';
import { inspectFileLedger } from '$lib/features/files/crypto/integrity';
import { vaultSession } from '$lib/features/files/crypto/vault-session.svelte';
import {
	buildInvestigationVerdict,
	type DecryptionEvidence,
	type LedgerEvidence
} from './investigation';
import type { FileIntegrityFinding } from './types';

function toHex(buffer: ArrayBuffer): string {
	return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export class FileIntegrityInvestigationState {
	finding = $state<FileIntegrityFinding | null>(null);
	fileMeta = $state<FileMetadata | null>(null);
	myDek = $state<FileDek | null>(null);
	metadataError = $state<string | null>(null);
	liveCiphertextHash = $state<string | null>(null);
	ciphertextError = $state<string | null>(null);
	decryption = $state<DecryptionEvidence | null>(null);
	ledger = $state<LedgerEvidence | null>(null);
	running = $state(false);
	hasRun = $state(false);
	needsUnlock = $state(false);
	unlockOpen = $state(false);
	selectedFolder = $state('');
	backupMatches = $state<boolean | null>(null);

	private canLiveCheck = false;
	private loadToken = 0;
	private runToken = 0;

	readonly recordedCiphertextHash = $derived(
		this.fileMeta?.encrypted_hash ?? this.finding?.expected_hash ?? null
	);
	readonly recordedPlaintextHash = $derived(this.fileMeta?.original_hash ?? null);
	private readonly backupEvidence = $derived(
		this.selectedFolder && this.backupMatches !== null
			? {
					folder: this.selectedFolder,
					actualHash: null,
					matchesExpected: this.backupMatches,
					error: null
				}
			: null
	);
	readonly verdict = $derived(
		buildInvestigationVerdict({
			recordedPlaintextHash: this.recordedPlaintextHash,
			ciphertext: {
				recordedHash: this.recordedCiphertextHash,
				liveHash: this.liveCiphertextHash,
				error: this.ciphertextError
			},
			decryption: this.decryption,
			ledger: this.ledger,
			backup: this.backupEvidence
		})
	);

	async open(finding: FileIntegrityFinding, canLiveCheck: boolean): Promise<void> {
		this.finding = finding;
		this.canLiveCheck = canLiveCheck;
		this.resetEvidence();
		await this.loadContext(finding);
	}

	dispose(): void {
		this.loadToken++;
		this.runToken++;
		this.running = false;
	}

	close(): void {
		this.finding = null;
		this.dispose();
	}

	setBackupMatch(folder: string, matches: boolean | null): void {
		this.selectedFolder = folder;
		this.backupMatches = matches;
	}

	async runChecks(): Promise<void> {
		const target = this.finding;
		const meta = this.fileMeta;
		if (!target || !meta || !this.canLiveCheck || this.running) return;
		const token = ++this.runToken;

		this.running = true;
		this.hasRun = true;
		this.liveCiphertextHash = null;
		this.ciphertextError = null;
		this.decryption = null;
		this.ledger = null;

		try {
			await this.hashCiphertext(meta);
		} catch (err) {
			this.ciphertextError = err instanceof Error ? err.message : 'Ciphertext hashing failed.';
		}
		if (token !== this.runToken) return;

		try {
			const { verification, currentBlockHash } = await inspectFileLedger(
				createBrowserSupabaseClient(),
				meta.file_id,
				meta.current_version
			);
			if (token !== this.runToken) return;
			if (verification.blocksChecked > 0) {
				this.ledger = {
					valid: verification.valid,
					blocksChecked: verification.blocksChecked,
					firstBrokenSequence: verification.firstBrokenSequence,
					currentBlockHash
				};
			}
		} catch (err) {
			console.error('Ledger inspection failed:', err);
		}
		if (token !== this.runToken) return;

		if (this.myDek && vaultSession.unlocked) {
			this.needsUnlock = false;
			const result = await decryptFile({
				supabase: createBrowserSupabaseClient(),
				file: meta,
				myDek: this.myDek
			});
			if (token !== this.runToken) return;
			this.decryption = result.success
				? {
						attempted: true,
						succeeded: true,
						plaintextHash: result.data.fileHashHex,
						error: null
					}
				: {
						attempted: true,
						succeeded: false,
						plaintextHash: null,
						error: result.error
					};
		} else {
			this.needsUnlock = this.myDek !== null;
		}

		this.running = false;
	}

	handleUnlocked(): void {
		this.unlockOpen = false;
		this.needsUnlock = false;
		void this.runChecks();
	}

	private resetEvidence(): void {
		this.fileMeta = null;
		this.myDek = null;
		this.metadataError = null;
		this.liveCiphertextHash = null;
		this.ciphertextError = null;
		this.decryption = null;
		this.ledger = null;
		this.running = false;
		this.hasRun = false;
		this.needsUnlock = false;
		this.selectedFolder = '';
		this.backupMatches = null;
	}

	private async loadContext(target: FileIntegrityFinding): Promise<void> {
		const token = ++this.loadToken;
		const supabase = createBrowserSupabaseClient();
		const userId = page.data.user?.id ?? '';

		if (!this.canLiveCheck || !target.file_id) {
			this.metadataError = this.canLiveCheck ? 'This finding has no file id.' : null;
			return;
		}

		const { data: fileRow, error: fileError } = await supabase
			.schema('api')
			.from('file_metadata')
			.select('*')
			.eq('file_id', target.file_id)
			.maybeSingle();

		if (token !== this.loadToken) return;
		if (fileError || !fileRow) {
			this.metadataError = 'File metadata is not accessible to your account.';
			return;
		}
		const parsedFile = FileMetadataSchema.safeParse(fileRow);
		if (!parsedFile.success) {
			this.metadataError = 'The file metadata could not be validated.';
			return;
		}
		this.fileMeta = parsedFile.data;

		const { data: dekRow } = await supabase
			.schema('api')
			.from('file_dek')
			.select('*')
			.eq('file_id', target.file_id)
			.eq('user_id', userId)
			.maybeSingle();
		if (token !== this.loadToken) return;
		if (dekRow) {
			const parsedDek = FileDekSchema.safeParse(dekRow);
			if (parsedDek.success) this.myDek = parsedDek.data;
		}

		await this.runChecks();
	}

	private async hashCiphertext(meta: FileMetadata): Promise<void> {
		const supabase = createBrowserSupabaseClient();
		const { data: signed, error } = await supabase.storage
			.from(FILE_BUCKET)
			.createSignedUrl(meta.storage_path, 60);
		if (error || !signed) {
			this.ciphertextError = error?.message ?? 'Could not sign the download URL.';
			return;
		}
		const response = await fetch(signed.signedUrl);
		if (!response.ok) {
			this.ciphertextError = `Download failed (${response.status}).`;
			return;
		}
		const bytes = await response.arrayBuffer();
		this.liveCiphertextHash = toHex(await crypto.subtle.digest('SHA-256', bytes));
	}
}
