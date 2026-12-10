<script lang="ts">
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { cn } from '$lib/shadcn/utils';
	import {
		AUDIT_SORTABLE_COLUMNS,
		AUDIT_SORTABLE_COLUMN_LABELS,
		type AuditLogSort,
		type AuditLogSortColumn,
		type SortDirection
	} from '../types';
	import { IconArrowsSort, IconSortAscending, IconSortDescending } from '@tabler/icons-svelte';

	interface Props {
		/** Active sort stack; array order = priority (index 0 sorts first) */
		sorts: AuditLogSort[];
		/** 0 hides the badge - pass 0 when the stack is just the default */
		activeCount: number;
		onSortsChange: (sorts: AuditLogSort[]) => void;
	}

	let { sorts, activeCount, onSortsChange }: Props = $props();

	const priorityOf = $derived(new Map(sorts.map((s, i) => [s.column, i])));

	function applyDirection(column: AuditLogSortColumn, dir: SortDirection): void {
		const index = sorts.findIndex((s) => s.column === column);
		if (index === -1) {
			// New columns take the lowest priority (appended to the stack)
			onSortsChange([...sorts, { column, dir }]);
		} else if (sorts[index].dir === dir) {
			onSortsChange(sorts.filter((s) => s.column !== column));
		} else {
			onSortsChange(sorts.map((s) => (s.column === column ? { ...s, dir } : s)));
		}
	}
</script>

<Popover.Root>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline" class="relative">
				<IconArrowsSort data-icon="inline-start" /> Sort
				{#if activeCount > 0}
					<span
						class="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-bold text-primary-foreground shadow-sm"
					>
						{activeCount}
					</span>
				{/if}
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-80" align="start">
		<div class="flex flex-col gap-4">
			<div class="flex items-center justify-between border-b pb-2">
				<h4 class="text-sm font-semibold">Sort Audit Logs</h4>
				{#if activeCount > 0}
					<Button
						variant="ghost"
						size="sm"
						class="h-auto p-0 text-xs text-muted-foreground hover:text-foreground"
						onclick={() => onSortsChange([])}
					>
						Clear all
					</Button>
				{/if}
			</div>

			<div class="flex flex-col gap-1">
				{#each AUDIT_SORTABLE_COLUMNS as column (column)}
					{@const priority = priorityOf.get(column)}
					{@const active = priority !== undefined ? sorts[priority] : undefined}
					<div class="flex items-center gap-2">
						<span class="flex-1 truncate text-sm font-medium">
							{AUDIT_SORTABLE_COLUMN_LABELS[column]}
						</span>
						{#if priority !== undefined}
							<span
								class="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary/10 px-1 text-[10px] leading-none font-bold text-primary"
								title="Sort priority"
							>
								{priority + 1}
							</span>
						{/if}
						<div class="flex items-center gap-0.5">
							<Button
								variant={active?.dir === 'asc' ? 'secondary' : 'ghost'}
								size="icon"
								class="size-7"
								aria-label="Sort {AUDIT_SORTABLE_COLUMN_LABELS[column]} ascending"
								aria-pressed={active?.dir === 'asc'}
								onclick={() => applyDirection(column, 'asc')}
							>
								<IconSortAscending class={cn('size-4', active?.dir === 'asc' && 'text-primary')} />
							</Button>
							<Button
								variant={active?.dir === 'desc' ? 'secondary' : 'ghost'}
								size="icon"
								class="size-7"
								aria-label="Sort {AUDIT_SORTABLE_COLUMN_LABELS[column]} descending"
								aria-pressed={active?.dir === 'desc'}
								onclick={() => applyDirection(column, 'desc')}
							>
								<IconSortDescending
									class={cn('size-4', active?.dir === 'desc' && 'text-primary')}
								/>
							</Button>
						</div>
					</div>
				{/each}
			</div>

			<p class="border-t pt-2 text-xs text-muted-foreground">
				Numbered columns sort first; pick the same direction again to remove a column.
			</p>
		</div>
	</Popover.Content>
</Popover.Root>
