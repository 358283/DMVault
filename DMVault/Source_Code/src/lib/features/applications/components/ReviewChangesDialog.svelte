<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconArrowRight } from '@tabler/icons-svelte';
	import type { ApplicationChanges } from '../types';

	/** Human labels for diffable fields (lookup fields use resolved names already). */
	const FIELD_LABELS: Record<string, string> = {
		application_number: 'Application Number',
		title_of_invention: 'Title of Invention',
		inventor_names: 'Inventor(s)',
		contact_details: 'Contact Details',
		filling_date: 'Filing Date',
		deadline: 'Deadline',
		mailing_date: 'Mailing Date',
		publication_date: 'Publication Date',
		ipophil_link: 'IPOPHL Link',
		fees: 'IPOPHL Fees',
		remarks: 'Remarks',
		type_of_invention: 'Type of Invention',
		pre_protection_status: 'Pre-Protection Status',
		type_of_office_action: 'Office Action',
		team_assigned: 'Team Assigned'
	};

	interface Props {
		open: boolean;
		changes: ApplicationChanges;
		saving?: boolean;
		/** Submits the pending save form. */
		onconfirm: () => void;
	}

	let { open = $bindable(false), changes, saving = false, onconfirm }: Props = $props();

	const entries = $derived(Object.entries(changes));

	function display(value: unknown): string {
		if (value === null || value === undefined || value === '') return 'N/A';
		if (typeof value === 'number') return value.toLocaleString();
		return String(value);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>Review Changes</Dialog.Title>
			<Dialog.Description>
				{entries.length}
				{entries.length === 1 ? 'field' : 'fields'} will be updated. This action is recorded in the audit
				log.
			</Dialog.Description>
		</Dialog.Header>

		<div class="max-h-80 overflow-y-auto rounded-md border">
			<dl class="divide-y">
				{#each entries as [field, change] (field)}
					<div class="px-4 py-3">
						<dt class="text-xs font-medium text-muted-foreground">
							{FIELD_LABELS[field] ?? field}
						</dt>
						<dd class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
							<span
								class="min-w-0 wrap-break-word whitespace-pre-wrap text-muted-foreground line-through decoration-muted-foreground/50"
							>
								{display(change.old)}
							</span>
							<IconArrowRight class="size-3.5 shrink-0 text-muted-foreground/60" />
							<span class="min-w-0 font-medium wrap-break-word whitespace-pre-wrap">
								{display(change.new)}
							</span>
						</dd>
					</div>
				{/each}
			</dl>
		</div>

		<Dialog.Footer>
			<Button type="button" variant="outline" onclick={() => (open = false)} disabled={saving}>
				Back to Editing
			</Button>
			<Button type="button" onclick={onconfirm} disabled={saving}>
				{#if saving}
					<Spinner data-icon="inline-start" />
					Saving…
				{:else}
					Confirm & Save
				{/if}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
