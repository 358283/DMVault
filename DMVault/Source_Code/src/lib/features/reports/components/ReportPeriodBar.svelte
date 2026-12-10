<script lang="ts">
	import { IconCalendarTime, IconRefresh } from '@tabler/icons-svelte';
	import * as Select from '$lib/shadcn/components/ui/select';
	import DateRangePicker from '$lib/shared/components/DateRangePicker.svelte';
	import { cn } from '$lib/shadcn/utils.js';
	import { REPORT_PRESET_LABELS, type ReportPreset } from '../presets';

	interface Props {
		preset: ReportPreset;
		/** Active 'YYYY-MM' key (specific-month only). */
		month: string | null;
		/** Custom bounds (custom only). */
		from: string | null;
		to: string | null;
		/** Newest-first month options for the Specific Month picker. */
		monthOptions: { value: string; label: string }[];
		/** True while the next report payload is in flight (optimistic UI). */
		updating: boolean;
		onSelectPreset: (preset: ReportPreset) => void;
		onSelectMonth: (monthKey: string) => void;
		onCustomRange: (from: string | null, to: string | null) => void;
	}

	let {
		preset,
		month,
		from,
		to,
		monthOptions,
		updating,
		onSelectPreset,
		onSelectMonth,
		onCustomRange
	}: Props = $props();

	/** Quick presets rendered as chips (specific-month & custom get pickers). */
	const QUICK_PRESETS = [
		'this-month',
		'last-month',
		'this-quarter',
		'ytd',
		'last-30',
		'last-90'
	] as const satisfies readonly ReportPreset[];

	const monthLabel = $derived(monthOptions.find((o) => o.value === month)?.label ?? 'Select month');
</script>

<div class="rounded-lg border border-border/80 bg-card">
	<div class="flex flex-wrap items-center gap-2 p-3">
		<span
			class="inline-flex items-center gap-1.5 pr-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
		>
			<IconCalendarTime class="size-4" />
			Period
		</span>

		{#each QUICK_PRESETS as quick (quick)}
			<button
				type="button"
				class={cn(
					'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
					preset === quick
						? 'border-primary bg-primary text-primary-foreground shadow-sm'
						: 'border-border/80 bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
				)}
				aria-pressed={preset === quick}
				onclick={() => onSelectPreset(quick)}
			>
				{REPORT_PRESET_LABELS[quick]}
			</button>
		{/each}

		<button
			type="button"
			class={cn(
				'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
				preset === 'specific-month'
					? 'border-primary bg-primary text-primary-foreground shadow-sm'
					: 'border-border/80 bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
			)}
			aria-pressed={preset === 'specific-month'}
			onclick={() => onSelectPreset('specific-month')}
		>
			Specific Month…
		</button>
		<button
			type="button"
			class={cn(
				'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
				preset === 'custom'
					? 'border-primary bg-primary text-primary-foreground shadow-sm'
					: 'border-border/80 bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
			)}
			aria-pressed={preset === 'custom'}
			onclick={() => onSelectPreset('custom')}
		>
			Custom…
		</button>

		{#if updating}
			<span
				class="ms-auto inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary"
				role="status"
			>
				<IconRefresh class="size-3 animate-spin" />
				Updating report…
			</span>
		{/if}
	</div>

	{#if preset === 'specific-month' || preset === 'custom'}
		<div class="flex flex-wrap items-center gap-2 border-t border-border/60 px-3 py-2.5">
			{#if preset === 'specific-month'}
				<span class="text-xs text-muted-foreground">Month</span>
				<Select.Root type="single" value={month ?? ''} onValueChange={(v) => onSelectMonth(v)}>
					<Select.Trigger class="h-8 w-48 text-xs">{monthLabel}</Select.Trigger>
					<Select.Content>
						<Select.Group>
							{#each monthOptions as option (option.value)}
								<Select.Item value={option.value} label={option.label} />
							{/each}
						</Select.Group>
					</Select.Content>
				</Select.Root>
			{:else}
				<span class="text-xs text-muted-foreground">Range</span>
				<DateRangePicker label="Report Period" start={from} end={to} onChange={onCustomRange} />
			{/if}
		</div>
	{/if}
</div>
