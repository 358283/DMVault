<script lang="ts">
	import EntityCombobox from '$lib/shared/components/EntityCombobox.svelte';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { getClientDisplayName } from '$lib/features/clients/types';
	import type { InvoiceClientOption } from '../create';

	/**
	 * Searchable client picker - fuzzy-matches display name, TIN, and email.
	 * Surfaces each client's TIN status inline so billing staff can spot
	 * BIR-incomplete records before selecting them.
	 */
	interface Props {
		clients: readonly InvoiceClientOption[];
		value: string;
		onSelect?: (client: InvoiceClientOption | null) => void;
		invalid?: boolean;
	}

	let { clients, value = $bindable(''), onSelect, invalid = false }: Props = $props();

	function displayName(client: InvoiceClientOption): string {
		return getClientDisplayName(client);
	}
</script>

<EntityCombobox
	items={clients}
	bind:value
	keyFn={(c) => c.client_id}
	filterFields={(c) => [displayName(c), c.tin, c.email]}
	placeholder="Select client…"
	searchPlaceholder="Search name, TIN, or email…"
	emptyText="No clients match your search."
	{invalid}
	{onSelect}
	id="client-combobox"
>
	{#snippet selected(client: InvoiceClientOption)}
		<span class="flex min-w-0 items-center gap-2">
			<span class="truncate">{displayName(client)}</span>
			{#if client.tin}
				<Badge variant="secondary" class="shrink-0 font-mono text-[10px]">{client.tin}</Badge>
			{/if}
		</span>
	{/snippet}

	{#snippet option(client: InvoiceClientOption)}
		<span class="flex min-w-0 flex-col gap-0.5">
			<span class="flex min-w-0 items-center gap-2">
				<span class="truncate">{displayName(client)}</span>
				{#if client.tin}
					<Badge variant="secondary" class="shrink-0 font-mono text-[10px]">{client.tin}</Badge>
				{:else}
					<Badge
						variant="outline"
						class="shrink-0 border-amber-300 text-[10px] text-amber-600 dark:border-amber-700 dark:text-amber-400"
					>
						No TIN
					</Badge>
				{/if}
			</span>
			{#if client.email}
				<span class="truncate text-xs text-muted-foreground">{client.email}</span>
			{/if}
		</span>
	{/snippet}
</EntityCombobox>
