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
	import { formatFullName } from '$lib/utils/formatter';
	import type { ApplicationFile, FileDek } from '../types';
	import { shareFilesWithRecipients } from '../crypto/share';
	import { ShareRecipientDirectory } from '../share-recipients.svelte';
	import RecipientMultiSelect from './RecipientMultiSelect.svelte';

	interface Props {
		open: boolean;
		file: ApplicationFile | null;
		dek: FileDek | undefined;
		onClose: () => void;
	}

	let { open = $bindable(false), file, dek, onClose }: Props = $props();

	const supabase = createBrowserSupabaseClient();
	const recipients = new ShareRecipientDirectory(supabase);

	let selectedIds = $state<string[]>([]);
	let sharing = $state(false);
	let progress = $state<{ done: number; total: number } | null>(null);
	let errorMessage = $state<string | null>(null);
	let failures = $state<{ recipientName: string; error: string }[]>([]);

	const currentUserId = $derived(page.data.user?.id ?? '');
	const others = $derived(recipients.entries.filter((d) => d.user_id !== currentUserId));
	const accessByFile = $derived(recipients.accessByFile);
	const fileIds = $derived(dek && file ? [file.file_id] : []);
	const fileKey = $derived(fileIds.join('|'));
	const selectedUsers = $derived(others.filter((u) => selectedIds.includes(u.user_id)));
	const loading = $derived(recipients.status === 'idle' || recipients.status === 'loading');

	function hasAllAccess(userId: string): boolean {
		if (!accessByFile || fileIds.length === 0) return false;
		return fileIds.every((fileId) => accessByFile.get(fileId)?.has(userId));
	}

	const grantCount = $derived(selectedUsers.filter((u) => !hasAllAccess(u.user_id)).length);
	const canSubmit = $derived(
		Boolean(file) && Boolean(dek) && !sharing && recipients.status === 'ready' && grantCount > 0
	);

	// Refetch on every open (and whenever the file changes) so a rotated key or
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
		if (!file || !dek || sharing) return;
		const targets = selectedUsers.filter((u) => !hasAllAccess(u.user_id));
		if (targets.length === 0) return;

		sharing = true;
		errorMessage = null;
		failures = [];
		progress = { done: 0, total: targets.length };

		const result = await shareFilesWithRecipients({
			supabase,
			files: [file],
			myDeks: new Map([[file.file_id, dek]]),
			targets,
			onProgress: (done, total) => (progress = { done, total })
		});
		sharing = false;
		progress = null;

		if (!result.success) {
			errorMessage = result.error;
			return;
		}

		const { shared, alreadyHadAccess, failed } = result.data;
		if (failed.length > 0) {
			failures = failed.map(({ recipientName, error }) => ({ recipientName, error }));
			void recipients.load(fileIds);
			toast.warning('Sharing finished with errors.', {
				description: [
					`${shared} shared`,
					alreadyHadAccess > 0 ? `${alreadyHadAccess} already had access` : null,
					`${failed.length} failed`
				]
					.filter(Boolean)
					.join(' · ')
			});
			return;
		}

		const names =
			targets.length === 1
				? formatFullName(targets[0].first_name, targets[0].middle_name, targets[0].last_name) ||
					'1 recipient'
				: `${targets.length} recipients`;
		toast.success(
			`"${file.file_name}" shared with ${names}.`,
			alreadyHadAccess > 0 ? { description: `${alreadyHadAccess} already had access.` } : undefined
		);
		handleOpenChange(false);
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2">
				<IconShare class="size-5" />
				Share File
			</Dialog.Title>
			<Dialog.Description>
				Grant access to <span class="font-medium">{file?.file_name}</span>. Each recipient's key is
				re-wrapped inside your browser - the file itself is never re-uploaded.
			</Dialog.Description>
		</Dialog.Header>

		<div class="flex flex-col gap-4">
			<div class="flex flex-col gap-2">
				<Label for="share-recipients">Recipients</Label>
				<RecipientMultiSelect
					id="share-recipients"
					users={others}
					bind:value={selectedIds}
					{fileIds}
					{accessByFile}
					{loading}
					error={recipients.status === 'error' ? recipients.error : null}
					disabled={sharing || !dek}
					onRetry={retry}
					onchange={() => {
						errorMessage = null;
						failures = [];
					}}
				/>
				{#if !dek}
					<p class="text-xs text-muted-foreground">
						You need access to this file before you can share it.
					</p>
				{:else if recipients.status === 'ready' && others.length === 0}
					<p class="text-xs text-muted-foreground">No other users have encryption keys yet.</p>
				{:else if selectedIds.length > 0}
					<p class="text-xs text-muted-foreground">
						{grantCount}
						{grantCount === 1 ? 'new grant' : 'new grants'} will be created.
					</p>
				{/if}
			</div>

			{#if errorMessage}
				<p class="text-sm text-destructive">{errorMessage}</p>
			{/if}

			{#if failures.length > 0}
				<div class="rounded-2xl bg-destructive/10 px-3 py-2 text-xs text-destructive">
					<p class="font-medium">Could not share with:</p>
					<ul class="mt-1 flex flex-col gap-0.5">
						{#each failures.slice(0, 3) as failure (failure.recipientName + failure.error)}
							<li class="truncate">{failure.recipientName}: {failure.error}</li>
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
