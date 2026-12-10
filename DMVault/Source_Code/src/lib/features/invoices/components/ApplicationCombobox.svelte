<script lang="ts">
	import EntityCombobox from '$lib/shared/components/EntityCombobox.svelte';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import type { InvoiceApplicationOption } from '../create';

	/**
	 * Searchable application picker - fuzzy-matches title of invention and
	 * application number. Scoped to a specific client.
	 */
	interface Props {
		applications: readonly InvoiceApplicationOption[];
		value: string;
		/** False until a client is chosen - the picker stays disabled. */
		clientSelected: boolean;
		onSelect?: (application: InvoiceApplicationOption | null) => void;
		invalid?: boolean;
	}

	let {
		applications,
		value = $bindable(''),
		clientSelected,
		onSelect,
		invalid = false
	}: Props = $props();
</script>

<EntityCombobox
	items={applications}
	bind:value
	keyFn={(a) => a.application_id}
	filterFields={(a) => [a.title_of_invention, a.application_number]}
	placeholder={clientSelected ? 'Select application…' : 'Select a client first'}
	searchPlaceholder="Search title or application #…"
	emptyText={clientSelected ? 'No applications match your search.' : 'Select a client first.'}
	disabled={!clientSelected}
	{invalid}
	{onSelect}
	id="application-combobox"
>
	{#snippet selected(app: InvoiceApplicationOption)}
		<span class="flex min-w-0 items-center gap-2">
			<span class="truncate">{app.title_of_invention}</span>
			{#if app.application_number}
				<Badge variant="secondary" class="shrink-0 font-mono text-[10px]">
					{app.application_number}
				</Badge>
			{/if}
		</span>
	{/snippet}

	{#snippet option(app: InvoiceApplicationOption)}
		<span class="flex min-w-0 flex-col gap-0.5">
			<span class="truncate">{app.title_of_invention}</span>
			<span class="truncate text-xs text-muted-foreground">
				{app.application_number ?? 'No application number yet'}
			</span>
		</span>
	{/snippet}
</EntityCombobox>
