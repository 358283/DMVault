<script lang="ts">
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconX } from '@tabler/icons-svelte';
	import { slide } from 'svelte/transition';
	import { formatDate } from '$lib/utils/formatter';
	import { describeLocalRange } from '../date-range';
	import {
		AUDIT_SORTABLE_COLUMN_LABELS,
		serializeAuditSorts,
		serializeMulti,
		type AuditLogSort
	} from '../types';

	/**
	 * Active-filter chip row for the audit-log page.
	 *
	 * Extracted from `+page.svelte` so the route file stays within the page size
	 * budget. Every chip reflects a real URL param and removing one rewrites only
	 * that param, so the chips can never drift from what the server actually
	 * filtered on (the defect in the previous single-severity chip row).
	 */
	interface Props {
		search: string;
		severities: string[];
		eventTypes: string[];
		actors: string[];
		/** ISO instants ('' when unset). */
		from: string;
		to: string;
		sorts: AuditLogSort[];
		/** actor_id (or 'system') -> display name. */
		actorLabels: Record<string, string>;
		/** Pushes URL param updates; `null` deletes the key. */
		onChange: (updates: Record<string, string | null>) => void;
		onRemoveSearch: () => void;
		onResetAll: () => void;
	}

	const {
		search,
		severities,
		eventTypes,
		actors,
		from,
		to,
		sorts,
		actorLabels,
		onChange,
		onRemoveSearch,
		onResetAll
	}: Props = $props();

	const dateLabel = $derived(from || to ? describeLocalRange(from, to, formatDate) : '');
	const hasCustomSort = $derived(serializeAuditSorts(sorts) !== null);
	const hasAny = $derived(
		search.trim() !== '' ||
			severities.length > 0 ||
			eventTypes.length > 0 ||
			actors.length > 0 ||
			dateLabel !== '' ||
			hasCustomSort
	);

	type MultiKey = 'severity' | 'event_type' | 'actor';

	function removeValue(key: MultiKey, values: string[], value: string): void {
		onChange({ [key]: serializeMulti(values.filter((item) => item !== value)) });
	}

	function removeSort(column: AuditLogSort['column']): void {
		onChange({
			sort: serializeAuditSorts(sorts.filter((sort) => sort.column !== column))
		});
	}
</script>

{#snippet chip(label: string, onRemove: () => void, ariaLabel: string)}
	<span
		class="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary transition-colors"
	>
		{label}
		<button
			onclick={onRemove}
			class="rounded-full p-0.5 transition-colors hover:bg-primary/20"
			aria-label={ariaLabel}
		>
			<IconX class="size-3" />
		</button>
	</span>
{/snippet}

{#if hasAny}
	<div
		class="flex flex-wrap items-center gap-2 border-b px-3 py-2"
		transition:slide|local={{ duration: 150 }}
	>
		<span class="text-xs font-medium text-muted-foreground">Active filters:</span>
		{#if search.trim() !== ''}
			{@render chip(`Search: ${search}`, onRemoveSearch, 'Remove search filter')}
		{/if}
		{#each severities as value (value)}
			{@render chip(
				`Severity: ${value}`,
				() => removeValue('severity', severities, value),
				`Remove severity ${value}`
			)}
		{/each}
		{#each eventTypes as value (value)}
			{@render chip(
				`Event: ${value}`,
				() => removeValue('event_type', eventTypes, value),
				`Remove event category ${value}`
			)}
		{/each}
		{#each actors as value (value)}
			{@render chip(
				`Actor: ${actorLabels[value] ?? value}`,
				() => removeValue('actor', actors, value),
				'Remove actor filter'
			)}
		{/each}
		{#if dateLabel !== ''}
			{@render chip(
				`Date: ${dateLabel}`,
				() => onChange({ from: null, to: null }),
				'Remove date filter'
			)}
		{/if}
		{#each sorts as sort (sort.column)}
			{#if hasCustomSort}
				{@render chip(
					`Sort: ${AUDIT_SORTABLE_COLUMN_LABELS[sort.column]} (${sort.dir})`,
					() => removeSort(sort.column),
					`Remove ${AUDIT_SORTABLE_COLUMN_LABELS[sort.column]} sort`
				)}
			{/if}
		{/each}
		<Button
			variant="ghost"
			size="sm"
			class="h-7 px-2 text-xs font-semibold text-muted-foreground hover:text-foreground"
			onclick={onResetAll}
		>
			Reset all
		</Button>
	</div>
{/if}
