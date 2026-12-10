<script lang="ts">
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { APPLICATION_STATUS, type LookupEntry } from '../types';
	import { IconCheck, IconFilter } from '@tabler/icons-svelte';

	interface Props {
		/** Current status filter ('all' or an ApplicationStatus) */
		status: string;
		/** Current invention-type filter ('all' or a numeric id as string) */
		typeId: string;
		/** Whether only rows with no application number are shown */
		missingAppNum: boolean;
		inventionTypes: LookupEntry[];
		activeCount: number;
		onStatusChange: (value: string) => void;
		onTypeChange: (value: string) => void;
		onMissingAppNumChange: (value: boolean) => void;
		onClear: () => void;
	}

	let {
		status,
		typeId,
		missingAppNum,
		inventionTypes,
		activeCount,
		onStatusChange,
		onTypeChange,
		onMissingAppNumChange,
		onClear
	}: Props = $props();

	const statusLabel = $derived(status === 'all' ? 'All Statuses' : status);
	const typeLabel = $derived(
		typeId === 'all'
			? 'All Types'
			: (inventionTypes.find((t) => String(t.id) === typeId)?.name ?? 'All Types')
	);
</script>

<Popover.Root>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline" class="relative">
				<IconFilter data-icon="inline-start" /> Filters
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
				<h4 class="text-sm font-semibold">Filter Applications</h4>
				{#if activeCount > 0}
					<Button
						variant="ghost"
						size="sm"
						class="h-auto p-0 text-xs text-muted-foreground hover:text-foreground"
						onclick={onClear}
					>
						Clear all
					</Button>
				{/if}
			</div>

			<div class="flex flex-col gap-2">
				<Label for="status-filter" class="text-xs text-muted-foreground">Status</Label>
				<Select.Root type="single" value={status} onValueChange={(v: string) => onStatusChange(v)}>
					<Select.Trigger id="status-filter" class="w-full">{statusLabel}</Select.Trigger>
					<Select.Content>
						<Select.Group>
							<Select.Item value="all" label="All Statuses" />
							{#each APPLICATION_STATUS as s (s)}
								<Select.Item value={s} label={s} />
							{/each}
						</Select.Group>
					</Select.Content>
				</Select.Root>
			</div>

			<div class="flex flex-col gap-2">
				<Label for="type-filter" class="text-xs text-muted-foreground">Type of Invention</Label>
				<Select.Root type="single" value={typeId} onValueChange={(v: string) => onTypeChange(v)}>
					<Select.Trigger id="type-filter" class="w-full">{typeLabel}</Select.Trigger>
					<Select.Content>
						<Select.Group>
							<Select.Item value="all" label="All Types" />
							{#each inventionTypes as t (t.id)}
								<Select.Item value={String(t.id)} label={t.name} />
							{/each}
						</Select.Group>
					</Select.Content>
				</Select.Root>
			</div>

			<button
				type="button"
				class="flex items-center gap-2.5 border-t pt-3 text-start"
				role="checkbox"
				aria-checked={missingAppNum}
				onclick={() => onMissingAppNumChange(!missingAppNum)}
			>
				<span
					class="flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors {missingAppNum
						? 'border-primary bg-primary text-primary-foreground'
						: 'border-input bg-background'}"
				>
					{#if missingAppNum}
						<IconCheck class="size-3" stroke={3} />
					{/if}
				</span>
				<span class="flex flex-col">
					<span class="text-sm leading-tight font-medium">No IPOPHIL ID</span>
					<span class="text-xs text-muted-foreground">
						Only show applications without an application number
					</span>
				</span>
			</button>
		</div>
	</Popover.Content>
</Popover.Root>
