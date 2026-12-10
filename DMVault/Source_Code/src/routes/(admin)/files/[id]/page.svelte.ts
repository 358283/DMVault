import { goto, invalidate } from '$app/navigation';
import { page } from '$app/state';
import { toast } from 'svelte-sonner';
import { SvelteMap, SvelteSet, SvelteURLSearchParams } from 'svelte/reactivity';
import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
import type {
	ApplicationFile,
	ClientVaultApplication,
	FileCategory,
	FileDek,
	VaultFileSort,
	VaultUploadTask
} from '$lib/features/files/types';
import { DEFAULT_VAULT_SORT, FILE_CATEGORIES } from '$lib/features/files/types';
import {
	fileNotAllowedError,
	isAllowedFileMetadata,
	resolveTeamRecipients
} from '$lib/features/files/vault';
import { fetchKeyDirectory } from '$lib/features/files/crypto/share';
import { uploadEncryptedFile } from '$lib/features/files/crypto/upload';
import { decryptFile, saveBlob } from '$lib/features/files/crypto/decrypt';
import { isVaultUnlocked } from '$lib/features/files/crypto/vault';

const INVALIDATE_KEY = 'db:client-vault';

/**
 * Page-local state for the client vault (`/files/[id]`). The server load owns
 * the file/application lists; this class owns the document toolbar (search,
 * category chips, sort), multi-selection, the dropzone upload tray, section
 * collapse state, the vault-unlock gate, and every dialog target.
 *
 * Search and category filters mirror to the URL (deep-linkable); selection,
 * sort, and collapse stay purely client-side view state.
 */
export class ClientVaultState {
	// ── Server-synced data ──────────────────────────────────────────────
	files = $state<ApplicationFile[]>([]);
	myDeks = new SvelteMap<string, FileDek>();

	// ── Document toolbar ────────────────────────────────────────────────
	searchDraft = $state('');
	activeCategories = new SvelteSet<FileCategory>();
	sort = $state<VaultFileSort>(DEFAULT_VAULT_SORT);
	refreshing = $state(false);
	private searchTimer: ReturnType<typeof setTimeout> | undefined;

	// ── Sections & selection ────────────────────────────────────────────
	collapsed = new SvelteSet<string>();
	selected = new SvelteSet<string>();

	// ── Dropzone upload tray ────────────────────────────────────────────
	uploads = $state<VaultUploadTask[]>([]);
	private uploadQueue: Promise<void> = Promise.resolve();

	// ── Vault gate ──────────────────────────────────────────────────────
	vaultUnlocked = $state(false);
	masterPasswordOpen = $state(false);
	generateKeyOpen = $state(false);
	private pendingAction: (() => void) | null = null;

	// ── Dialog targets (closed dialogs keep no selection) ───────────────
	viewerOpen = $state(false);
	viewerFile = $state<ApplicationFile | null>(null);
	revisionOpen = $state(false);
	revisionFile = $state<ApplicationFile | null>(null);
	revisionDroppedFile = $state<File | null>(null);
	shareOpen = $state(false);
	shareFile = $state<ApplicationFile | null>(null);
	batchShareOpen = $state(false);
	verifyOpen = $state(false);
	verifyFile = $state<ApplicationFile | null>(null);
	accessOpen = $state(false);
	accessFile = $state<ApplicationFile | null>(null);
	renameOpen = $state(false);
	renameFile = $state<ApplicationFile | null>(null);
	archiveOpen = $state(false);
	archiveFile = $state<ApplicationFile | null>(null);
	batchArchiveOpen = $state(false);
	lineageOpen = $state(false);
	lineageFile = $state<ApplicationFile | null>(null);

	downloading = $state(false);

	constructor(files: ApplicationFile[], deks: FileDek[], search: string, categories: string[]) {
		this.syncFrom(files, deks);
		this.searchDraft = search;
		for (const raw of categories) {
			if ((FILE_CATEGORIES as readonly string[]).includes(raw)) {
				this.activeCategories.add(raw as FileCategory);
			}
		}
		this.vaultUnlocked = isVaultUnlocked();
	}

	/** Re-syncs after a server-data refresh (upload / revision / archive). */
	syncFrom(files: ApplicationFile[], deks: FileDek[]): void {
		this.files = files;
		this.myDeks.clear();
		for (const dek of deks) this.myDeks.set(dek.file_id, dek);
		// Prune selection of ids that no longer exist (e.g. just archived).
		const alive = new SvelteSet(files.map((file) => file.file_id));
		for (const id of this.selected) {
			if (!alive.has(id)) this.selected.delete(id);
		}
	}

	dekFor(fileId: string): FileDek | undefined {
		return this.myDeks.get(fileId);
	}

	// ── URL mirroring ───────────────────────────────────────────────────

	/** Pushes search + category filters into the URL without scrolling. */
	private syncUrl(): void {
		const params = new SvelteURLSearchParams(page.url.searchParams);
		const search = this.searchDraft.trim();
		if (search) params.set('search', search);
		else params.delete('search');
		if (this.activeCategories.size > 0) {
			params.set('category', [...this.activeCategories].join(','));
		} else {
			params.delete('category');
		}
		goto(`?${params.toString()}`, { keepFocus: true, noScroll: true, replaceState: true });
	}

	queueSearch(value: string): void {
		this.searchDraft = value;
		clearTimeout(this.searchTimer);
		this.searchTimer = setTimeout(() => this.syncUrl(), 300);
	}

	toggleCategory(category: FileCategory): void {
		if (this.activeCategories.has(category)) this.activeCategories.delete(category);
		else this.activeCategories.add(category);
		this.syncUrl();
	}

	clearFilters(): void {
		this.searchDraft = '';
		this.activeCategories.clear();
		clearTimeout(this.searchTimer);
		this.syncUrl();
	}

	get filtering(): boolean {
		return this.searchDraft.trim() !== '' || this.activeCategories.size > 0;
	}

	// ── Sections & selection ────────────────────────────────────────────

	toggleCollapsed(applicationId: string): void {
		if (this.collapsed.has(applicationId)) this.collapsed.delete(applicationId);
		else this.collapsed.add(applicationId);
	}

	setAllCollapsed(applicationIds: string[], collapse: boolean): void {
		this.collapsed.clear();
		if (collapse) for (const id of applicationIds) this.collapsed.add(id);
	}

	toggleSelected(fileId: string): void {
		if (this.selected.has(fileId)) this.selected.delete(fileId);
		else this.selected.add(fileId);
	}

	setSelected(fileIds: string[], on: boolean): void {
		for (const id of fileIds) {
			if (on) this.selected.add(id);
			else this.selected.delete(id);
		}
	}

	clearSelection(): void {
		this.selected.clear();
	}

	/** Files the current selection resolves to, in vault order. */
	selectedFiles(): ApplicationFile[] {
		return this.files.filter((file) => this.selected.has(file.file_id));
	}

	// ── Dropzone uploads ────────────────────────────────────────────────

	/**
	 * Encrypts and uploads dropped files to one application. Recipients
	 * auto-resolve to the uploader plus the application's assigned team and
	 * System Admins (key-directory role match) - no vault unlock needed.
	 * Uploads run through a serialized queue so concurrent drops never race.
	 */
	startUploads(app: ClientVaultApplication, fileList: FileList | File[]): void {
		const files = [...fileList];
		if (files.length === 0) return;

		const accepted: File[] = [];
		const disallowedTasks: VaultUploadTask[] = [];
		for (const file of files) {
			if (!isAllowedFileMetadata(file)) {
				disallowedTasks.push({
					id: crypto.randomUUID(),
					applicationId: app.application_id,
					applicationTitle: app.title_of_invention,
					fileName: file.name,
					size: file.size,
					status: 'error',
					error: fileNotAllowedError(file.name)
				});
			} else {
				accepted.push(file);
			}
		}

		const tasks: VaultUploadTask[] = accepted.map((file) => ({
			id: crypto.randomUUID(),
			applicationId: app.application_id,
			applicationTitle: app.title_of_invention,
			fileName: file.name,
			size: file.size,
			status: 'encrypting'
		}));
		this.uploads = [...this.uploads, ...disallowedTasks, ...tasks];

		if (disallowedTasks.length > 0) {
			toast.error(
				disallowedTasks.length === 1
					? fileNotAllowedError(disallowedTasks[0].fileName)
					: `${disallowedTasks.length} files are not allowed to be uploaded.`
			);
		}
		if (accepted.length === 0) return;

		this.uploadQueue = this.uploadQueue.then(() => this.runUploads(app, accepted, tasks));
	}

	private async runUploads(
		app: ClientVaultApplication,
		files: File[],
		tasks: VaultUploadTask[]
	): Promise<void> {
		const supabase = createBrowserSupabaseClient();
		// Always resolve recipients against a FRESH key directory: a memoized
		// snapshot can wrap DEKs for retired public keys or skip users who
		// generated their keypair after the snapshot was taken.
		const directory = await fetchKeyDirectory(supabase);
		const currentUserId = page.data.user?.id ?? '';
		const recipients = resolveTeamRecipients(directory, app.team_assigned, currentUserId);

		if (recipients.length === 0) {
			for (const task of tasks) this.updateTask(task.id, 'error', 'No encryption keys found.');
			toast.error('Your account has no encryption keys. Ask an administrator to set them up.');
			return;
		}

		let uploaded = 0;
		const failures: string[] = [];
		for (const [index, file] of files.entries()) {
			const task = tasks[index];
			const result = await uploadEncryptedFile({
				supabase,
				applicationId: app.application_id,
				file,
				recipients,
				uploaderId: currentUserId
			});
			if (result.success) {
				uploaded++;
				this.updateTask(task.id, 'done');
			} else {
				failures.push(`${file.name}: ${result.error}`);
				this.updateTask(task.id, 'error', result.error);
			}
		}

		if (uploaded > 0) {
			toast.success(
				uploaded === 1
					? `File uploaded to "${app.title_of_invention}".`
					: `${uploaded} files uploaded to "${app.title_of_invention}".`,
				failures.length > 0 ? { description: `${failures.length} failed.` } : undefined
			);
			await invalidate(INVALIDATE_KEY);
		}
		if (failures.length > 0) {
			toast.error('Some uploads failed.', { description: failures[0] });
		}
	}

	private updateTask(id: string, status: VaultUploadTask['status'], error?: string): void {
		this.uploads = this.uploads.map((task) => (task.id === id ? { ...task, status, error } : task));
	}

	dismissUpload(id: string): void {
		this.uploads = this.uploads.filter((task) => task.id !== id);
	}

	/** Finished-and-acknowledged uploads are swept from the tray. */
	sweepFinishedUploads(): void {
		this.uploads = this.uploads.filter((task) => task.status === 'encrypting');
	}

	// ── Batch download ──────────────────────────────────────────────────

	/** Decrypts and saves every selected file the caller holds a DEK for. */
	async downloadSelected(): Promise<void> {
		if (this.downloading) return;
		const supabase = createBrowserSupabaseClient();
		const targets = this.selectedFiles();
		this.downloading = true;
		let downloaded = 0;
		let skipped = 0;
		const failures: string[] = [];

		for (const file of targets) {
			const dek = this.dekFor(file.file_id);
			if (!dek) {
				skipped++;
				continue;
			}
			const result = await decryptFile({ supabase, file, myDek: dek });
			if (result.success) {
				saveBlob(result.data.blob, file.file_name);
				downloaded++;
			} else {
				failures.push(`${file.file_name}: ${result.error}`);
			}
		}

		this.downloading = false;
		if (downloaded > 0) {
			toast.success(
				downloaded === 1 ? 'File downloaded.' : `${downloaded} files downloaded.`,
				skipped > 0 || failures.length > 0
					? {
							description: [
								skipped > 0 ? `${skipped} skipped (no access key of yours)` : null,
								failures.length > 0 ? `${failures.length} failed` : null
							]
								.filter(Boolean)
								.join(' · ')
						}
					: undefined
			);
		} else if (failures.length > 0) {
			toast.error('Downloads failed.', { description: failures[0] });
		}
	}

	// ── Dialog openers ──────────────────────────────────────────────────

	openViewer(file: ApplicationFile): void {
		this.viewerFile = file;
		this.viewerOpen = true;
	}

	/** `droppedFile` pre-fills the dialog when a revision was drag-dropped on a row. */
	openRevision(file: ApplicationFile, droppedFile: File | null = null): void {
		if (droppedFile && !isAllowedFileMetadata(droppedFile)) {
			toast.error(fileNotAllowedError(droppedFile.name));
			return;
		}
		this.revisionFile = file;
		this.revisionDroppedFile = droppedFile;
		this.revisionOpen = true;
	}

	openShare(file: ApplicationFile): void {
		this.shareFile = file;
		this.shareOpen = true;
	}

	openVerify(file: ApplicationFile): void {
		this.verifyFile = file;
		this.verifyOpen = true;
	}

	openAccess(file: ApplicationFile): void {
		this.accessFile = file;
		this.accessOpen = true;
	}

	openRename(file: ApplicationFile): void {
		this.renameFile = file;
		this.renameOpen = true;
	}

	openArchive(file: ApplicationFile): void {
		this.archiveFile = file;
		this.archiveOpen = true;
	}

	openLineage(file: ApplicationFile): void {
		this.lineageFile = file;
		this.lineageOpen = true;
	}

	// ── Vault gate ──────────────────────────────────────────────────────

	/**
	 * Vault gate: runs `action` immediately when the vault is unlocked,
	 * otherwise opens the master-password dialog and defers the action until
	 * the unlock succeeds. Cancelling the dialog drops the action.
	 */
	withVault(action: () => void): void {
		if (this.vaultUnlocked) {
			action();
			return;
		}
		this.pendingAction = action;
		this.masterPasswordOpen = true;
	}

	completeUnlock(): void {
		this.vaultUnlocked = true;
		this.masterPasswordOpen = false;
		const action = this.pendingAction;
		this.pendingAction = null;
		action?.();
	}

	cancelUnlock(): void {
		this.masterPasswordOpen = false;
		this.pendingAction = null;
	}
}
