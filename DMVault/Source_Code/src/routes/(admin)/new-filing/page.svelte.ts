import { deserialize } from '$app/forms';
import { goto } from '$app/navigation';
import { SvelteSet } from 'svelte/reactivity';
import { toast } from 'svelte-sonner';
import {
	STEP_LABELS,
	buildSubmissionPayload,
	emptyApplicationForm,
	emptyClientForm,
	getStepIssues,
	type ApplicationFormState,
	type ClientFormState,
	type FieldIssue,
	type FileCategory,
	type IntakeDraft,
	type StagedFile
} from '$lib/features/forms/types';
import {
	buildDraft,
	clearDraftBlobs,
	clearDraftSnapshot,
	deleteDraftBlob,
	isDraftMeaningful,
	loadDraft,
	loadDraftBlob,
	saveDraftBlob,
	saveDraftSnapshot
} from '$lib/features/forms/drafts';
import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
import { fetchKeyDirectory } from '$lib/features/files/crypto/share';
import { uploadEncryptedFile } from '$lib/features/files/crypto/upload';
import { MAX_FILES_PER_INTAKE, MAX_FILE_SIZE_BYTES } from '$lib/features/files/types';
import { fileNotAllowedError, isAllowedFileMetadata } from '$lib/features/files/vault';
import { formatBytes } from '$lib/utils/formatter';

const SAVE_DEBOUNCE_MS = 800;

/**
 * Central nervous system of the intake wizard: form state, step navigation
 * with validation gating, background draft auto-save, and the two-phase
 * submit (server records → zero-knowledge encrypted uploads).
 */
export class FormsPageState {
	readonly userId: string;

	// ── Form data ──────────────────────────────────────────────────────────
	client = $state<ClientFormState>(emptyClientForm());
	application = $state<ApplicationFormState>(emptyApplicationForm());
	files = $state<StagedFile[]>([]);
	skipFiles = $state(false);

	// ── Wizard navigation ──────────────────────────────────────────────────
	currentStep = $state(0);
	maxVisitedStep = $state(0);
	/** Steps where the user pressed Continue/Submit - gates error display. */
	attemptedSteps = $state<boolean[]>(STEP_LABELS.map(() => false));

	// ── Draft persistence ──────────────────────────────────────────────────
	lastSavedAt = $state<string | null>(null);
	pendingDraft = $state<IntakeDraft | null>(null);
	resumeDialogOpen = $state(false);
	/** Auto-save stays inert until the mount-time draft check has run. */
	private draftReady = false;
	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	private savedBlobIds = new SvelteSet<string>();

	// ── Submission ─────────────────────────────────────────────────────────
	submitting = $state(false);
	uploadProgress = $state('');

	constructor(userId: string) {
		this.userId = userId;
	}

	// ── Derived validation ─────────────────────────────────────────────────
	stepIssues: FieldIssue[][] = $derived(
		STEP_LABELS.map((_, i) =>
			getStepIssues(i, this.client, this.application, this.files, this.skipFiles)
		)
	);
	stepComplete: boolean[] = $derived(this.stepIssues.map((issues) => issues.length === 0));
	allComplete: boolean = $derived(this.stepComplete.every(Boolean));
	/** Issues for the current step, only surfaced after a Continue attempt. */
	currentIssues: FieldIssue[] = $derived(
		this.attemptedSteps[this.currentStep] ? this.stepIssues[this.currentStep] : []
	);

	// ── Navigation (direct stepper jumps + gated Continue) ─────────────────

	canJumpTo(step: number): boolean {
		return step >= 0 && step <= this.maxVisitedStep;
	}

	goToStep(step: number): void {
		if (this.canJumpTo(step)) this.currentStep = step;
	}

	nextStep(): void {
		this.attemptedSteps[this.currentStep] = true;
		if (this.stepIssues[this.currentStep].length > 0) return;
		if (this.currentStep < STEP_LABELS.length - 1) {
			this.currentStep++;
			this.maxVisitedStep = Math.max(this.maxVisitedStep, this.currentStep);
		}
	}

	prevStep(): void {
		if (this.currentStep > 0) this.currentStep--;
	}

	// ── File staging ───────────────────────────────────────────────────────

	addFiles(fileList: Iterable<File>): void {
		const incoming = Array.from(fileList);
		const disallowed = incoming.filter((file) => !isAllowedFileMetadata(file));
		const allowed = incoming.filter((file) => isAllowedFileMetadata(file));
		const oversize = allowed.filter((file) => file.size > MAX_FILE_SIZE_BYTES);
		const accepted = allowed.filter((file) => file.size <= MAX_FILE_SIZE_BYTES);

		// Only stage up to the per-intake cap; the rest are dropped with a warning.
		const room = MAX_FILES_PER_INTAKE - this.files.length;
		const storable = accepted.slice(0, Math.max(room, 0));

		this.files = [
			...this.files,
			...storable.map((file) => ({
				id: crypto.randomUUID(),
				file,
				category: 'Other' as FileCategory
			}))
		];
		if (this.files.length > 0) this.skipFiles = false;

		if (disallowed.length > 0) {
			toast.error(
				disallowed.length === 1
					? fileNotAllowedError(disallowed[0].name)
					: `${disallowed.length} file(s) are not allowed to be uploaded.`
			);
		}
		if (oversize.length > 0) {
			toast.error(
				oversize.length === 1
					? `"${oversize[0].name}" exceeds the ${formatBytes(MAX_FILE_SIZE_BYTES)} limit and was not added.`
					: `${oversize.length} file(s) exceed the ${formatBytes(MAX_FILE_SIZE_BYTES)} limit and were not added.`
			);
		}
		if (accepted.length > storable.length) {
			toast.warning(`Only ${MAX_FILES_PER_INTAKE} files can be staged per application.`);
		}
	}

	removeFile(id: string): void {
		this.files = this.files.filter((f) => f.id !== id);
	}

	setFileCategory(id: string, category: FileCategory): void {
		const target = this.files.find((f) => f.id === id);
		if (target) target.category = category;
	}

	toggleSkipFiles(): void {
		this.skipFiles = !this.skipFiles;
		if (this.skipFiles) this.files = [];
	}

	// ── Draft lifecycle ────────────────────────────────────────────────────

	/** Mount-time check: surface a Resume prompt when a meaningful draft exists. */
	initDraft(): void {
		const draft = loadDraft(this.userId);
		if (isDraftMeaningful(draft)) {
			this.pendingDraft = draft;
			this.resumeDialogOpen = true;
		}
		this.draftReady = true;
	}

	async resumeDraft(): Promise<void> {
		const draft = this.pendingDraft;
		if (!draft) return;
		this.client = { ...draft.client };
		this.application = {
			...draft.application,
			inventorNames: [...draft.application.inventorNames],
			contactDetails: [...draft.application.contactDetails]
		};
		this.skipFiles = draft.skipFiles;
		this.currentStep = Math.min(draft.currentStep, STEP_LABELS.length - 1);
		this.maxVisitedStep = Math.min(draft.maxVisitedStep, STEP_LABELS.length - 1);

		const restored: StagedFile[] = [];
		for (const meta of draft.files) {
			const blob = await loadDraftBlob(this.userId, meta.id);
			if (blob) {
				restored.push({
					id: meta.id,
					file: new File([blob], meta.name, { type: meta.type || 'application/octet-stream' }),
					category: meta.category
				});
				this.savedBlobIds.add(meta.id);
			}
		}
		this.files = restored;
		this.lastSavedAt = draft.savedAt;
		this.pendingDraft = null;
	}

	discardDraft(): void {
		clearDraftSnapshot(this.userId);
		void clearDraftBlobs(this.userId);
		this.savedBlobIds.clear();
		this.lastSavedAt = null;
		this.pendingDraft = null;
	}

	/** Debounced auto-save entry point (called from the page's $effect). */
	scheduleSave(): void {
		if (!this.draftReady || this.submitting) return;
		if (this.saveTimer) clearTimeout(this.saveTimer);
		this.saveTimer = setTimeout(() => void this.persistDraft(), SAVE_DEBOUNCE_MS);
	}

	private async persistDraft(): Promise<void> {
		const draft = buildDraft({
			currentStep: this.currentStep,
			maxVisitedStep: this.maxVisitedStep,
			client: this.client,
			application: this.application,
			skipFiles: this.skipFiles,
			files: this.files
		});
		saveDraftSnapshot(this.userId, draft);

		for (const staged of this.files) {
			if (!this.savedBlobIds.has(staged.id)) {
				const ok = await saveDraftBlob(this.userId, staged.id, staged.file);
				if (ok) this.savedBlobIds.add(staged.id);
			}
		}
		for (const id of [...this.savedBlobIds]) {
			if (!this.files.some((f) => f.id === id)) {
				await deleteDraftBlob(this.userId, id);
				this.savedBlobIds.delete(id);
			}
		}
		this.lastSavedAt = draft.savedAt;
	}

	private async clearDraft(): Promise<void> {
		if (this.saveTimer) clearTimeout(this.saveTimer);
		clearDraftSnapshot(this.userId);
		await clearDraftBlobs(this.userId);
		this.savedBlobIds.clear();
		this.lastSavedAt = null;
	}

	// ── Submit ─────────────────────────────────────────────────────────────

	async submit(): Promise<void> {
		if (this.submitting) return;
		this.attemptedSteps = STEP_LABELS.map(() => true);
		if (!this.allComplete) {
			const firstIncomplete = this.stepComplete.findIndex((c) => !c);
			if (firstIncomplete >= 0) this.currentStep = firstIncomplete;
			return;
		}

		this.submitting = true;
		try {
			const formData = new FormData();
			formData.set(
				'payload',
				JSON.stringify(buildSubmissionPayload(this.client, this.application))
			);

			const response = await fetch('?/submit', { method: 'POST', body: formData });
			const result = deserialize(await response.text());

			if (result.type === 'failure') {
				toast.error(
					(result.data as { message?: string })?.message ?? 'Failed to submit the application.'
				);
				return;
			}
			if (result.type === 'error') {
				toast.error(result.error?.message ?? 'An unexpected error occurred during submission.');
				return;
			}

			if (result.type !== 'success') {
				toast.error('An unexpected response was received from the server.');
				return;
			}
			const applicationId = (result.data as { applicationId?: string })?.applicationId;
			if (!applicationId) {
				toast.error('The server did not return an application ID.');
				return;
			}

			if (this.files.length > 0) {
				await this.uploadStagedFiles(applicationId);
			} else {
				toast.success('Application submitted successfully.');
			}

			await this.clearDraft();
			await goto(`/application/${applicationId}`);
		} catch (e) {
			toast.error('Failed to submit the application.', {
				description: e instanceof Error ? e.message : 'An unexpected error occurred.'
			});
		} finally {
			this.submitting = false;
			this.uploadProgress = '';
		}
	}

	/**
	 * Phase 2: zero-knowledge upload of staged files against the freshly
	 * created application. Recipients = uploader + assigned team + System
	 * Admins (only users with encryption keys appear in the directory).
	 */
	private async uploadStagedFiles(applicationId: string): Promise<void> {
		const supabase = createBrowserSupabaseClient();
		const directory = await fetchKeyDirectory(supabase);
		const selfEntry = directory.find((d) => d.user_id === this.userId);

		if (!selfEntry) {
			toast.warning('Application created, but files were not uploaded.', {
				description: 'Your account has no encryption keys. Upload them from the application page.'
			});
			return;
		}

		const team = this.application.teamAssigned;
		const recipients = directory.filter(
			(d) => d.user_id === this.userId || d.role === team || d.role === 'System Admin'
		);

		const failures: string[] = [];
		let uploaded = 0;
		for (const [index, staged] of this.files.entries()) {
			this.uploadProgress = `Encrypting & uploading ${index + 1}/${this.files.length} - ${staged.file.name}`;
			const result = await uploadEncryptedFile({
				supabase,
				applicationId,
				file: staged.file,
				recipients,
				uploaderId: this.userId,
				category: staged.category
			});
			if (result.success) uploaded++;
			else failures.push(`${staged.file.name}: ${result.error}`);
		}

		if (failures.length > 0) {
			toast.error(
				uploaded > 0
					? `Application created, but ${failures.length} file(s) failed to upload.`
					: 'Application created, but file uploads failed.',
				{ description: failures.join('\n') }
			);
		} else {
			toast.success('Application submitted successfully.', {
				description: `${uploaded} encrypted file${uploaded === 1 ? '' : 's'} uploaded.`
			});
		}
	}
}
