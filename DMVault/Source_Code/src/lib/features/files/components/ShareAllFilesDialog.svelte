<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconShare } from '@tabler/icons-svelte';
	import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
	import type { ApplicationFile, FileDek } from '../types';
	import { shareFilesWithRecipients } from '../crypto/share';
	import { ShareRecipientDirectory } from '../share-recipients.svelte';
	import RecipientMultiSelect from './RecipientMultiSelect.svelte';

	interface Props {
		open: boolean;
		files: ApplicationFile[];
		myDeks: Map<string, FileDek>;
		/** Dialog title - "Share All Files" on the application page. */
		title?: string;
		/** Description scope phrase - "every file of this application" by default. */
		scopeLabel?: string;
		onClose: () => void;
	}

	let {
		open = $bindable(false),
		files,
		myDeks,
		title = 'Share All Files',
		scopeLabel = 'every file of this application',
		onClose
	}: Props = $props();

	const supabase = createBrowserSupabaseClient();
	const recipients = new ShareRecipientDirectory(supabase);

	let selectedIds = $state<string[]>([]);
	let sharing = $state(false);
	let progress = $state<{ done: number; total: number } | null>(null);
	let errorMessage = $state<string | null>(null);
	let failures = $state<{ fileName: string; recipientName: string; error: string }[]>([]);

	const currentUserId = $derived(page.data.user?.id ?? '');
	const others = $derived(recipients.entries.filter((d) => d.user_id !== currentUserId));
	const accessByFile = $derived(recipients.accessByFile);
	const shareableFiles = $derived(files.filter((f) => myDeks.has(f.file_id)));
	const shareableCount = $derived(shareableFiles.length);
	const fileIds = $derived(shareableFiles.map((f) => f.file_id));
	const fileKey = $derived(fileIds.join('|'));
	const selectedUsers = $derived(others.filter((u) => selectedIds.includes(u.user_id)));
	const loading = $derived(recipients.status === 'idle' || recipients.status === 'loading');

	function hasAccess(fileId: string, userId: string): boolean {
		return accessByFile?.get(fileId)?.has(userId) ?? false;
	}

	const grantCount = $derived.by(() => {
		let count = 0;
		for (const user of selectedUsers) {
			for (const file of shareableFiles) {
				if (!hasAccess(file.file_id, user.user_id)) count++;
			}
		}
		return count;
	});
	const canSubmit = $derived(
		!sharing &&
			recipients.status === 'ready' &&
			shareableCount > 0 &&
			selectedUsers.length > 0 &&
			grantCount > 0
	);

	// Refetch on every open (and whenever the scope changes) so rotated keys or
	// a late response can never leak into the next share session.
	$effect(() => {
		if (!open) return;
		const hasScope = fileKey.length > 0;
		void recipients.load(hasScope ? untrack(() => fileIds) : []);
	});

	function handleOpenChange(isOpen: boolean): void {
		open = isOpen;
		if (!isOpen) {
			selectedIds = [];
			errorMessage = null;
			failures = [];
			recipients.reset();
			onClose();
		}
	}

	function retry(): void {
		void recipients.load(fileIds);
	}

	async function submit(): Promise<void> {
		if (sharing || selectedUsers.length === 0) return;

		sharing = true;
		errorMessage = null;
		failures = [];
		progress = { done: 0, total: selectedUsers.length * shareableCount };

		const result = await shareFilesWithRecipients({
			supabase,
			files,
			myDeks,
			targets: selectedUsers,
			onProgress: (done, total) => (progress = { done, total })
		});
		sharing = false;
		progress = null;

		if (!result.success) {
			errorMessage = result.error;
			return;
		}

		const { shared, alreadyHadAccess, skippedFiles, failed } = result.data;
		const parts = [
			`${shared} ${shared === 1 ? 'grant' : 'grants'} created`,
			alreadyHadAccess > 0 ? `${alreadyHadAccess} already had access` : null,
			skippedFiles > 0 ? `${skippedFiles} skipped (no access key of yours)` : null,
			failed.length > 0 ? `${failed.length} failed` : null
		].filter(Boolean);

		if (failed.length > 0) {
			failures = failed;
			void recipients.load(fileIds);
			toast.warning('Bulk share finished with errors.', { description: parts.join(' · ') });
			return;
		}

		toast.success('Bulk share complete.', { description: parts.join(' · ') });
		handleOpenChange(false);
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2">
				<IconShare class="size-5" />
				{title}
			</Dialog.Title>
			<Dialog.Description>
				Grant access to {scopeLabel} you hold a key for ({shareableCount}
				of {files.length}). Each key is re-wrapped for the selected recipients inside your browser.
			</Dialog.Description>
		</Dialog.Header>

		<div class="flex flex-col gap-4">
			<div class="flex flex-col gap-2">
				<Label for="share-all-recipients">Recipients</Label>
				<RecipientMultiSelect
					id="share-all-recipients"
					users={others}
					bind:value={selectedIds}
					{fileIds}
					{accessByFile}
					{loading}
					error={recipients.status === 'error' ? recipients.error : null}
					disabled={sharing || shareableCount === 0}
					onRetry={retry}
					onchange={() => {
						errorMessage = null;
						failures = [];
					}}
				/>
				{#if recipients.status === 'ready' && others.length === 0}
					<p class="text-xs text-muted-foreground">No other users have encryption keys yet.</p>
				{:else if selectedIds.length > 0}
					<p class="text-xs text-muted-foreground">
						{grantCount}
						{grantCount === 1 ? 'new grant' : 'new grants'} will be created across
						{selectedUsers.length}
						{selectedUsers.length === 1 ? 'recipient' : 'recipients'}.
					</p>
				{/if}
			</div>

			{#if errorMessage}
				<p class="text-sm text-destructive">{errorMessage}</p>
			{/if}

			{#if failures.length > 0}
				<div class="rounded-2xl bg-destructive/10 px-3 py-2 text-xs text-destructive">
					<p class="font-medium">Could not share:</p>
					<ul class="mt-1 flex flex-col gap-0.5">
						{#each failures.slice(0, 3) as failure (failure.recipientName + failure.fileName)}
							<li class="truncate">
								{failure.recipientName} — {failure.fileName}: {failure.error}
							</li>
						{/each}
						{#if failures.length > 3}
							<li>and {failures.length - 3} more…</li>
						{/if}
					</ul>
				</div>
			{/if}
		</div>

		<Dialog.Footer class="mt-4">
			<Button
				type="button"
				variant="outline"
				onclick={() => handleOpenChange(false)}
				disabled={sharing}
			>
				Cancel
			</Button>
			<Button onclick={submit} disabled={!canSubmit}>
				{#if sharing}
					<Spinner data-icon="inline-start" /> Sharing{progress
						? ` ${progress.done}/${progress.total}`
						: '…'}
				{:else}
					Share Access
				{/if}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
