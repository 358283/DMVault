<script lang="ts">
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { cn } from '$lib/shadcn/utils.js';
	import { INVOICE_STATUS, type ClientCategory } from '../types';
	import { IconFilter } from '@tabler/icons-svelte';

	const CATEGORY_OPTIONS: { value: ClientCategory; label: string }[] = [
		{ value: 'all', label: 'All' },
		{ value: 'individual', label: 'Individual' },
		{ value: 'corporate', label: 'Corporate' }
	];

	interface Props {
		/** Current status filter ('all' or an InvoiceStatus) */
		status: string;
		/** Current client-category filter */
		category: ClientCategory;
		activeCount: number;
		onStatusChange: (value: string) => void;
		onCategoryChange: (value: ClientCategory) => void;
		onClear: () => void;
	}

	let { status, category, activeCount, onStatusChange, onCategoryChange, onClear }: Props =
		$props();

	const statusLabel = $derived(status === 'all' ? 'All Statuses' : status);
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
				<h4 class="text-sm font-semibold">Filter Invoices</h4>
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
							{#each INVOICE_STATUS as s (s)}
								<Select.Item value={s} label={s} />
							{/each}
						</Select.Group>
					</Select.Content>
				</Select.Root>
			</div>

			<div class="flex flex-col gap-2">
				<Label class="text-xs text-muted-foreground">Client Category</Label>
				<div
					class="grid grid-cols-3 gap-1 rounded-lg border border-border/60 bg-muted/60 p-1"
					role="group"
					aria-label="Client category"
				>
					{#each CATEGORY_OPTIONS as option (option.value)}
						<button
							type="button"
							class={cn(
								'rounded-md px-2 py-1.5 text-xs font-medium transition-colors',
								category === option.value
									? 'bg-background text-foreground shadow-sm'
									: 'text-muted-foreground hover:text-foreground'
							)}
							aria-pressed={category === option.value}
							onclick={() => onCategoryChange(option.value)}
						>
							{option.label}
						</button>
					{/each}
				</div>
			</div>
		</div>
	</Popover.Content>
</Popover.Root>
