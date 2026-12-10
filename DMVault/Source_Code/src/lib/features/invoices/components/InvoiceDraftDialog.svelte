<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { formatDate, formatTime, formatCurrency } from '$lib/utils/formatter';
	import { IconDeviceFloppy, IconReceipt } from '@tabler/icons-svelte';
	import type { InvoiceDraft } from '../drafts';

	/**
	 * Resume/discard prompt for an auto-saved New Invoice draft - the invoice
	 * counterpart of the intake wizard's ResumeDraftDialog.
	 */
	interface Props {
		open: boolean;
		draft: InvoiceDraft | null;
		/** Display name of the draft's client, resolved by the parent. */
		clientName: string | null;
		onResume: () => void;
		onDiscard: () => void;
		onDismiss: () => void;
	}

	let {
		open = $bindable(false),
		draft,
		clientName,
		onResume,
		onDiscard,
		onDismiss
	}: Props = $props();

	const draftTotal = $derived(
		draft
			? draft.lineItems.reduce(
					(sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unit_cost) || 0),
					0
				)
			: 0
	);

	function handleOpenChange(isOpen: boolean): void {
		open = isOpen;
		// Closing without choosing keeps the draft intact but stops nagging.
		if (!isOpen) onDismiss();
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2">
				<IconDeviceFloppy class="size-5 text-primary" />
				Resume Invoice Draft?
			</Dialog.Title>
			<Dialog.Description>
				You have an unsaved invoice draft
				{#if draft}
					from {formatDate(draft.savedAt)} at {formatTime(draft.savedAt)}
				{/if}. Your progress was auto-saved. Pick up where you left off, or start fresh.
			</Dialog.Description>
		</Dialog.Header>

		{#if draft}
			<div class="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">
				{#if clientName}
					<p class="truncate font-medium text-foreground">{clientName}</p>
				{/if}
				<div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
					<span class="inline-flex items-center gap-1">
						<IconReceipt class="size-3.5" />
						{draft.lineItems.length} line item{draft.lineItems.length === 1 ? '' : 's'}
					</span>
					{#if draftTotal > 0}
						<span>{formatCurrency(draftTotal)} total</span>
					{/if}
				</div>
			</div>
		{/if}

		<Dialog.Footer class="mt-2">
			<Button type="button" variant="outline" onclick={onDiscard}>Discard Draft</Button>
			<Button type="button" onclick={onResume}>Resume Draft</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
