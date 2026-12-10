<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconUsers } from '@tabler/icons-svelte';
	import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
	import type { ApplicationFile } from '../types';
	import {
		buildAccessRows,
		fetchAccessListResult,
		fetchKeyDirectoryResult,
		type AccessRow
	} from '../crypto/share';

	interface Props {
		open: boolean;
		file: ApplicationFile | null;
		onClose: () => void;
	}

	let { open = $bindable(false), file, onClose }: Props = $props();

	let loading = $state(false);
	let errorMessage = $state<string | null>(null);
	let rows = $state<AccessRow[] | null>(null);
	let currentRequest = 0;

	$effect(() => {
		const fileId = open ? file?.file_id : undefined;
		if (fileId) {
			void load(fileId);
		} else {
			reset();
		}
	});

	function reset(): void {
		currentRequest++;
		rows = null;
		errorMessage = null;
		loading = false;
	}

	async function load(fileId: string): Promise<void> {
		const request = ++currentRequest;
		loading = true;
		errorMessage = null;
		rows = null;

		try {
			const supabase = createBrowserSupabaseClient();
			const [access, directory] = await Promise.all([
				fetchAccessListResult(supabase, fileId),
				fetchKeyDirectoryResult(supabase)
			]);
			if (request !== currentRequest) return;

			if (!access.success) {
				errorMessage = access.error;
				loading = false;
				return;
			}
			if (!directory.success) {
				errorMessage = directory.error;
				loading = false;
				return;
			}

			rows = buildAccessRows(access.data, directory.data);
			loading = false;
		} catch {
			if (request !== currentRequest) return;
			errorMessage = 'Could not load access list. Try again.';
			loading = false;
		}
	}

	function handleOpenChange(isOpen: boolean): void {
		open = isOpen;
		if (!isOpen) onClose();
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2">
				<IconUsers class="size-5" />
				File Access
			</Dialog.Title>
			<Dialog.Description>
				Users holding a wrapped key for <span class="font-medium">{file?.file_name}</span>. Only
				they can decrypt it.
			</Dialog.Description>
		</Dialog.Header>

		<div class="mt-2">
			{#if loading}
				<div class="flex items-center gap-2 py-6 text-sm text-muted-foreground">
					<Spinner class="size-4" /> Loading access list…
				</div>
			{:else if errorMessage}
				<div
					class="flex items-center justify-between gap-2 rounded-2xl bg-destructive/10 px-3 py-2 text-xs text-destructive"
				>
					<span>{errorMessage}</span>
					{#if file}
						<Button
							type="button"
							variant="outline"
							size="xs"
							onclick={() => file && void load(file.file_id)}
						>
							Retry
						</Button>
					{/if}
				</div>
			{:else if rows === null}
				<div class="flex items-center gap-2 py-6 text-sm text-muted-foreground">
					<Spinner class="size-4" /> Loading access list…
				</div>
			{:else if rows.length === 0}
				<p class="py-4 text-sm text-muted-foreground">No one has access to this file.</p>
			{:else}
				<ul class="max-h-64 space-y-1 overflow-y-auto rounded-md border p-2">
					{#each rows as row (row.userId)}
						<li class="flex items-center gap-2 px-1 py-1 text-sm">
							<span class="truncate">{row.name}</span>
							<Badge variant="secondary" class="ml-auto shrink-0 text-xs">{row.role}</Badge>
							<span class="shrink-0 text-xs text-muted-foreground">{row.grantedAt}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>
