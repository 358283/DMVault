<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconCircleCheck, IconCircleX, IconShieldCheck } from '@tabler/icons-svelte';
	import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
	import type { ApplicationFile } from '../types';
	import { verifyFileLedger, type LedgerVerification } from '../crypto/integrity';

	interface Props {
		open: boolean;
		file: ApplicationFile | null;
		onClose: () => void;
	}

	let { open = $bindable(false), file, onClose }: Props = $props();

	let loading = $state(false);
	let verification = $state<LedgerVerification | null>(null);

	$effect(() => {
		if (open && file && !verification && !loading) {
			loading = true;
			void verifyFileLedger(createBrowserSupabaseClient(), file.file_id).then((v) => {
				verification = v;
				loading = false;
			});
		}
		if (!open) {
			verification = null;
			loading = false;
		}
	});

	function handleOpenChange(isOpen: boolean): void {
		open = isOpen;
		if (!isOpen) onClose();
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2">
				<IconShieldCheck class="size-5" />
				Verify Integrity
			</Dialog.Title>
			<Dialog.Description>
				Recomputes the hash chain of <span class="font-medium">{file?.file_name}</span>
				locally - every version block must match its recorded signature and link to the previous block.
			</Dialog.Description>
		</Dialog.Header>

		<div class="mt-2">
			{#if loading}
				<div class="flex items-center gap-2 py-6 text-sm text-muted-foreground">
					<Spinner class="size-4" /> Verifying chain…
				</div>
			{:else if verification}
				{#if verification.valid}
					<div
						class="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
					>
						<IconCircleCheck class="size-4 shrink-0" />
						Chain intact - {verification.blocksChecked}
						{verification.blocksChecked === 1 ? 'version' : 'versions'} verified.
					</div>
				{:else}
					<div
						class="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
					>
						<IconCircleX class="size-4 shrink-0" />
						Chain broken at version {verification.firstBrokenSequence}. The recorded history may
						have been tampered with.
					</div>
				{/if}

				<ul class="mt-3 max-h-64 space-y-1 overflow-y-auto rounded-md border p-2">
					{#each verification.blocks as block (block.sequence)}
						<li class="flex items-center gap-2 px-1 py-1 text-xs">
							{#if block.ok}
								<IconCircleCheck class="size-4 shrink-0 text-emerald-600" />
							{:else}
								<IconCircleX class="size-4 shrink-0 text-destructive" />
							{/if}
							<Badge variant="outline" class="font-mono">v{block.sequence}</Badge>
							<span class="truncate font-mono text-muted-foreground">
								{block.hash.slice(0, 20)}…
							</span>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>
