<script lang="ts">
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Button } from '$lib/shadcn/components/ui/button';
	import AuditLogFilters from './AuditLogFilters.svelte';
	import AuditLogDateRange from './AuditLogDateRange.svelte';
	import AuditLogSort from './AuditLogSort.svelte';
	import AuditLogExportButton from './AuditLogExportButton.svelte';
	import type {
		AuditLogActorOption,
		AuditLogEventTypeOption,
		AuditLogSort as AuditLogSortType
	} from '../types';
	import { IconSearch, IconRefresh } from '@tabler/icons-svelte';

	interface Props {
		searchDraft: string;
		severities: string[];
		eventTypes: string[];
		actors: string[];
		/** Active date bounds as ISO instants ('' when unset). */
		from: string;
		to: string;
		eventTypeOptions: AuditLogEventTypeOption[];
		actorOptions: AuditLogActorOption[];
		sorts: AuditLogSortType[];
		/** Value selections in the Filters panel (drives its badge). */
		activeFilterCount: number;
		activeSortCount: number;
		isBusy: boolean;
		onSearch: (value: string) => void;
		onFiltersChange: (updates: Record<string, string | null>) => void;
		onSortsChange: (sorts: AuditLogSortType[]) => void;
		onRefresh: () => void;
	}

	const {
		searchDraft,
		severities,
		eventTypes,
		actors,
		from,
		to,
		eventTypeOptions,
		actorOptions,
		sorts,
		activeFilterCount,
		activeSortCount,
		isBusy,
		onSearch,
		onFiltersChange,
		onSortsChange,
		onRefresh
	}: Props = $props();
</script>

<div class="flex flex-wrap items-center gap-2 border-b p-3">
	<div class="relative min-w-52 flex-1 sm:max-w-sm">
		<IconSearch class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
		<Input
			value={searchDraft}
			oninput={(e) => onSearch(e.currentTarget.value)}
			type="search"
			placeholder="Search audit logs…"
			class="pl-9"
		/>
	</div>

	<AuditLogDateRange {from} {to} onChange={onFiltersChange} />

	<AuditLogFilters
		{severities}
		{eventTypes}
		{actors}
		{eventTypeOptions}
		{actorOptions}
		activeCount={activeFilterCount}
		onChange={onFiltersChange}
		onClear={() => onFiltersChange({ severity: null, event_type: null, actor: null })}
	/>

	<AuditLogSort {sorts} activeCount={activeSortCount} {onSortsChange} />

	<Button
		variant="outline"
		size="icon"
		class="ms-auto"
		disabled={isBusy}
		onclick={onRefresh}
		aria-label="Refresh audit logs"
	>
		<IconRefresh class={isBusy ? 'animate-spin' : ''} />
	</Button>

	<AuditLogExportButton />
</div>
