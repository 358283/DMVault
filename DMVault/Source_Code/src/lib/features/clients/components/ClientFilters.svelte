<script lang="ts">
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { IconFilter } from '@tabler/icons-svelte';
	import type { ClientTypeFilter } from '../types';

	interface Props {
		type: ClientTypeFilter;
		activeCount: number;
		onTypeChange: (value: ClientTypeFilter) => void;
		onClear: () => void;
	}

	let { type, activeCount, onTypeChange, onClear }: Props = $props();

	const typeLabel = $derived(
		type === 'company' ? 'Company' : type === 'individual' ? 'Individual' : 'All Types'
	);
</script>

<Popover.Root>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline" class="relative">
				<IconFilter data-icon="inline-start" class="size-4" /> Filters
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
	<Popover.Content class="w-72" align="start">
		<div class="flex flex-col gap-4">
			<div class="flex items-center justify-between border-b pb-2">
				<h4 class="text-sm font-semibold">Filter Clients</h4>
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
				<Label for="client-type-filter" class="text-xs text-muted-foreground">Client Type</Label>
				<Select.Root
					type="single"
					value={type}
					onValueChange={(v: string) => onTypeChange(v as ClientTypeFilter)}
				>
					<Select.Trigger id="client-type-filter" class="w-full">{typeLabel}</Select.Trigger>
					<Select.Content>
						<Select.Group>
							<Select.Item value="all" label="All Types" />
							<Select.Item value="company" label="Company" />
							<Select.Item value="individual" label="Individual" />
						</Select.Group>
					</Select.Content>
				</Select.Root>
			</div>
		</div>
	</Popover.Content>
</Popover.Root>
