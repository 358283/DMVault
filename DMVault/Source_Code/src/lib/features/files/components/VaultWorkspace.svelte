<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { page } from '$app/state';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { hasPermission } from '$lib/constants/permissions';
	import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
	import { decryptFile, saveBlob } from '../crypto/decrypt';
	import { initWasm, isVaultUnlocked } from '../crypto/vault';
	import {
		activeCategoriesOf,
		countFilesByCategory,
		filterAndSortVaultFiles,
		type VaultFilter
	} from '../vault';
	import type { ApplicationFile, ClientVaultApplication, FileDek } from '../types';
	import { VaultWorkspaceState } from '../vault-state.svelte';
	import VaultDocumentsToolbar from './VaultDocumentsToolbar.svelte';
	import ApplicationVaultSection, { type VaultRowHandlers } from './ApplicationVaultSection.svelte';
	import BatchActionsDock from './BatchActionsDock.svelte';
	import BatchArchiveDialog from './BatchArchiveDialog.svelte';
	import VaultUploadTray from './VaultUploadTray.svelte';
	import VersionLineageSheet from './VersionLineageSheet.svelte';
	import MasterPasswordDialog from './MasterPasswordDialog.svelte';
	import GenerateKeyDialog from './GenerateKeyDialog.svelte';
	import FileViewer from './FileViewer.svelte';
	import AddRevisionDialog from './AddRevisionDialog.svelte';
	import ShareFileDialog from './ShareFileDialog.svelte';
	import ShareAllFilesDialog from './ShareAllFilesDialog.svelte';
	import VerifyIntegrityDialog from './VerifyIntegrityDialog.svelte';
	import FileIntegrityScanDialog from './FileIntegrityScanDialog.svelte';
	import ViewAccessDialog from './ViewAccessDialog.svelte';
	import RenameFileDialog from './RenameFileDialog.svelte';
	import ArchiveFileDialog from './ArchiveFileDialog.svelte';
	import { IconFolderOff, IconSearchOff } from '@tabler/icons-svelte';

	interface Props {
		/** One section per application (a single entry on the application page). */
		applications: ClientVaultApplication[];
		files: ApplicationFile[];
		deks: FileDek[];
		/** Route invalidation key owning the surrounding file list. */
		invalidateKey: string;
		/** Deep-link search/category filters into the URL (client vault only). */
		mirrorFiltersToUrl?: boolean;
		/** Show each section's "View Application" link (off on the detail page). */
		showSectionLinks?: boolean;
		/** Plain heading replacing the application identity block (detail page). */
		sectionTitle?: string;
		/** Initial toolbar values (typically parsed from the URL by the page). */
		initialSearch?: string;
		initialCategories?: string[];
		/**
		 * Set false to suppress the floating batch dock (e.g. while the host page
		 * shows its own fixed bottom dock, so the two never overlap).
		 */
		dockVisible?: boolean;
	}

	let {
		applications,
		files,
		deks,
		invalidateKey,
		mirrorFiltersToUrl = false,
		showSectionLinks = true,
		sectionTitle,
		initialSearch = '',
		initialCategories = [],
		dockVisible = true
	}: Props = $props();

	const vault = new VaultWorkspaceState(
		untrack(() => files),
		untrack(() => deks),
		{
			invalidateKey: untrack(() => invalidateKey),
			mirrorFiltersToUrl: untrack(() => mirrorFiltersToUrl),
			initialSearch: untrack(() => initialSearch),
			initialCategories: untrack(() => initialCategories)
		}
	);

	// Server data stays the source of truth across invalidations.
	$effect(() => {
		const currentFiles = files;
		const currentDeks = deks;
		untrack(() => vault.syncFrom(currentFiles, currentDeks));
	});

	// Live file list: one private realtime channel per application section
	// (browser-only - $effect never runs during SSR). Re-runs when the server
	// data refreshes; the channel-set diff makes same-section re-syncs a
	// no-op. Channels are torn down when the workspace unmounts.
	$effect(() => {
		vault.syncRealtime(applications.map((app) => app.application_id));
	});
	onDestroy(() => vault.destroyRealtime());

	// Pre-initialize WASM so the vault status is known before the first action.
	$effect(() => {
		initWasm()
			.then(() => {
				vault.vaultUnlocked = isVaultUnlocked();
			})
			.catch(() => {});
	});

	const permissions = $derived(page.data.permissions ?? []);
	const canUpload = $derived(hasPermission(permissions, 'files.upload'));
	const canDownload = $derived(hasPermission(permissions, 'files.download'));
	const canRevision = $derived(hasPermission(permissions, 'files.revision'));
	const canArchive = $derived(hasPermission(permissions, 'files.archive'));
	const canShare = $derived(hasPermission(permissions, 'files.share'));
	const isAdmin = $derived(page.data.profile?.role === 'System Admin');
	const currentUserId = $derived(page.data.user?.id ?? '');

	const categoryCounts = $derived(countFilesByCategory(vault.files));
	const presentCategories = $derived(activeCategoriesOf(vault.files));

	const filter = $derived<VaultFilter>({
		query: vault.searchDraft,
		categories: vault.activeCategories,
		sort: vault.sort
	});

	/** Per-application file groups, filtered + sorted per the toolbar. */
	const groups = $derived.by(() =>
		applications.map((app) => {
			const appFiles = vault.files.filter((file) => file.application_id === app.application_id);
			return {
				app,
				totalCount: appFiles.length,
				totalBytes: appFiles.reduce((sum, file) => sum + file.size, 0),
				visible: filterAndSortVaultFiles(appFiles, app, filter)
			};
		})
	);

	// While filtering, sections with no matching files drop out entirely -
	// the user is hunting a file, not browsing the tree.
	const visibleGroups = $derived(
		vault.filtering ? groups.filter((group) => group.visible.length > 0) : groups
	);

	const allCollapsed = $derived(
		applications.length > 0 && applications.every((app) => vault.collapsed.has(app.application_id))
	);
	const accessibleSelectedCount = $derived(
		vault.selectedFiles().filter((file) => vault.dekFor(file.file_id)).length
	);

	let downloadingId = $state<string | null>(null);
	const supabase = createBrowserSupabaseClient();

	/** Decrypts and saves one file, surfacing integrity mismatches. */
	async function downloadOne(file: ApplicationFile): Promise<void> {
		const dek = vault.dekFor(file.file_id);
		if (!dek || downloadingId) return;
		downloadingId = file.file_id;
		const result = await decryptFile({ supabase, file, myDek: dek });
		downloadingId = null;
		if (!result.success) {
			toast.error(result.error);
			return;
		}
		saveBlob(result.data.blob, file.file_name);
		if (result.data.hashMatches) {
			toast.success(`"${file.file_name}" downloaded.`);
		} else {
			toast.warning(`"${file.file_name}" downloaded with an integrity warning.`, {
				description: 'The content hash differs from the recorded original hash.'
			});
		}
	}

	const handlers: VaultRowHandlers = {
		preview: (file) => vault.withVault(() => vault.openViewer(file)),
		download: (file) => vault.withVault(() => downloadOne(file)),
		addRevision: (file, dropped) => vault.withVault(() => vault.openRevision(file, dropped)),
		share: (file) => vault.withVault(() => vault.openShare(file)),
		viewAccess: (file) => vault.openAccess(file),
		verify: (file) => vault.openVerify(file),
		integrityScan: (file) => vault.withVault(() => vault.openScan(file)),
		rename: (file) => vault.openRename(file),
		archive: (file) => vault.openArchive(file),
		viewLineage: (file) => vault.openLineage(file),
		toggleSelect: (file) => vault.toggleSelected(file.file_id)
	};

	async function refresh(): Promise<void> {
		vault.refreshing = true;
		await invalidate(invalidateKey);
		vault.refreshing = false;
	}
</script>

<!-- Document toolbar (sticky below the h-16 navbar - it stays reachable over long vaults) -->
<Card.Root class="sticky top-20 z-20 gap-0 overflow-hidden py-0 shadow-md">
	<VaultDocumentsToolbar
		searchQuery={vault.searchDraft}
		categories={presentCategories}
		counts={categoryCounts}
		activeCategories={vault.activeCategories}
		sort={vault.sort}
		isBusy={vault.refreshing}
		{allCollapsed}
		onSearchChange={(q) => vault.queueSearch(q)}
		onToggleCategory={(c) => vault.toggleCategory(c)}
		onSortChange={(s) => (vault.sort = s)}
		onToggleAllSections={(collapse) =>
			vault.setAllCollapsed(
				applications.map((app) => app.application_id),
				collapse
			)}
		onClearAll={() => vault.clearFilters()}
		onRefresh={refresh}
	/>
</Card.Root>

<!-- Application sections -->
{#if applications.length === 0}
	<div
		class="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/80 bg-card/50 p-12 text-center"
	>
		<IconFolderOff class="mb-4 size-10 text-muted-foreground" />
		<h3 class="text-lg font-bold text-foreground">No applications on record</h3>
		<p class="mt-1 max-w-sm text-sm text-muted-foreground">
			Files live inside applications. Create an application for this client first, then drop their
			documents here.
		</p>
	</div>
{:else if visibleGroups.length === 0}
	<div
		class="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/80 bg-card/50 p-12 text-center"
	>
		<IconSearchOff class="mb-4 size-10 text-muted-foreground" />
		<h3 class="text-lg font-bold text-foreground">No files match</h3>
		<p class="mt-1 max-w-sm text-sm text-muted-foreground">
			Nothing here matches the current search or category filters.
		</p>
		<Button variant="outline" size="sm" class="mt-4" onclick={() => vault.clearFilters()}>
			Clear filters
		</Button>
	</div>
{:else}
	<div class="space-y-4">
		{#each visibleGroups as group (group.app.application_id)}
			<ApplicationVaultSection
				app={group.app}
				files={group.visible}
				totalFileCount={group.totalCount}
				totalBytes={group.totalBytes}
				filtering={vault.filtering}
				collapsed={!vault.filtering && vault.collapsed.has(group.app.application_id)}
				{canUpload}
				{canDownload}
				{canRevision}
				{canShare}
				{canArchive}
				{isAdmin}
				{currentUserId}
				selectedIds={vault.selected}
				{downloadingId}
				dekFor={(fileId) => vault.dekFor(fileId)}
				{handlers}
				bind:uploadCategory={vault.uploadCategory}
				showViewLink={showSectionLinks}
				titleOverride={sectionTitle}
				onToggleCollapse={() => vault.toggleCollapsed(group.app.application_id)}
				onSelectAll={(ids, on) => vault.setSelected(ids, on)}
				onFilesDropped={(dropped) => vault.startUploads(group.app, dropped)}
			/>
		{/each}
	</div>
{/if}

<!-- Floating batch dock + upload tray -->
{#if dockVisible}
	<BatchActionsDock
		count={vault.selected.size}
		accessibleCount={accessibleSelectedCount}
		{canShare}
		{canDownload}
		{canArchive}
		downloading={vault.downloading}
		onShare={() => vault.withVault(() => (vault.batchShareOpen = true))}
		onDownload={() => vault.withVault(() => vault.downloadSelected())}
		onArchive={() => (vault.batchArchiveOpen = true)}
		onClear={() => vault.clearSelection()}
	/>
{/if}
<VaultUploadTray
	tasks={vault.uploads}
	onDismiss={(id) => vault.dismissUpload(id)}
	onClearFinished={() => vault.sweepFinishedUploads()}
/>

<!-- Dialogs -->
<MasterPasswordDialog
	bind:open={vault.masterPasswordOpen}
	onUnlocked={() => vault.completeUnlock()}
	onCancel={() => vault.cancelUnlock()}
	onSetupKeys={() => (vault.generateKeyOpen = true)}
/>
<GenerateKeyDialog bind:open={vault.generateKeyOpen} onCompleted={() => vault.completeUnlock()} />
<FileViewer
	bind:open={vault.viewerOpen}
	file={vault.viewerFile}
	dek={vault.viewerFile ? vault.dekFor(vault.viewerFile.file_id) : undefined}
	{canDownload}
	onClose={() => (vault.viewerOpen = false)}
/>
<AddRevisionDialog
	bind:open={vault.revisionOpen}
	file={vault.revisionFile}
	dek={vault.revisionFile ? vault.dekFor(vault.revisionFile.file_id) : undefined}
	initialFile={vault.revisionDroppedFile}
	{invalidateKey}
	onClose={() => (vault.revisionOpen = false)}
/>
<ShareFileDialog
	bind:open={vault.shareOpen}
	file={vault.shareFile}
	dek={vault.shareFile ? vault.dekFor(vault.shareFile.file_id) : undefined}
	onClose={() => (vault.shareOpen = false)}
/>
<ShareAllFilesDialog
	bind:open={vault.batchShareOpen}
	files={vault.selectedFiles()}
	myDeks={vault.myDeks}
	title="Share Selected Files"
	scopeLabel="every selected file"
	onClose={() => (vault.batchShareOpen = false)}
/>
<VerifyIntegrityDialog
	bind:open={vault.verifyOpen}
	file={vault.verifyFile}
	onClose={() => (vault.verifyOpen = false)}
/>
<FileIntegrityScanDialog
	bind:open={vault.scanOpen}
	file={vault.scanFile}
	dek={vault.scanFile ? vault.dekFor(vault.scanFile.file_id) : undefined}
	onClose={() => (vault.scanOpen = false)}
/>
<ViewAccessDialog
	bind:open={vault.accessOpen}
	file={vault.accessFile}
	onClose={() => (vault.accessOpen = false)}
/>
<RenameFileDialog
	bind:open={vault.renameOpen}
	file={vault.renameFile}
	{invalidateKey}
	onClose={() => (vault.renameOpen = false)}
/>
<ArchiveFileDialog
	bind:open={vault.archiveOpen}
	file={vault.archiveFile}
	{invalidateKey}
	onClose={() => (vault.archiveOpen = false)}
/>
<BatchArchiveDialog
	bind:open={vault.batchArchiveOpen}
	files={vault.selectedFiles()}
	{invalidateKey}
	onClose={() => (vault.batchArchiveOpen = false)}
	onArchived={() => vault.clearSelection()}
/>
<VersionLineageSheet
	bind:open={vault.lineageOpen}
	file={vault.lineageFile}
	onClose={() => (vault.lineageOpen = false)}
/>
