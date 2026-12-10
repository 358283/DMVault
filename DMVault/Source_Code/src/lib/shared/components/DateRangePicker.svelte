<script lang="ts">
	import { RangeCalendar as RangeCalendarPrimitive } from 'bits-ui';
	import type { DateRange } from 'bits-ui';
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { cn } from '$lib/shadcn/utils.js';
	import { parseDate, type DateValue } from '@internationalized/date';
	import { IconCalendar, IconChevronLeft, IconChevronRight, IconX } from '@tabler/icons-svelte';

	/**
	 * Reusable date-range filter built directly on the bits-ui `RangeCalendar`
	 * primitive (the shadcn `calendar/` set only wraps the single-date Calendar).
	 * Speaks `YYYY-MM-DD` strings to match how `date` columns and URL params are
	 * represented; either bound may be null (open-ended range).
	 */
	interface Props {
		/** Leading label shown on the trigger, e.g. "Issue Date". */
		label: string;
		/** Inclusive range bounds as `YYYY-MM-DD`; null = unbounded. */
		start: string | null;
		end: string | null;
		onChange: (start: string | null, end: string | null) => void;
	}

	let { label, start, end, onChange }: Props = $props();

	const CELL_CLASS = cn(
		'relative size-(--cell-size) p-0 text-center text-sm focus-within:z-20',
		'[&:has([data-selected])]:bg-accent',
		'first:[&:has([data-selected])]:rounded-s-(--cell-radius) last:[&:has([data-selected])]:rounded-e-(--cell-radius)',
		'[&:has([data-selected][data-selection-start])]:rounded-s-(--cell-radius) [&:has([data-selected][data-selection-end])]:rounded-e-(--cell-radius)'
	);

	const DAY_CLASS = cn(
		'flex size-(--cell-size) items-center justify-center rounded-(--cell-radius) text-sm leading-none font-normal whitespace-nowrap select-none',
		'hover:bg-accent/70 hover:text-accent-foreground',
		'[&:not([data-selected])[data-today]]:bg-accent [&:not([data-selected])[data-today]]:font-semibold',
		'data-[selection-start]:bg-primary data-[selection-start]:font-medium data-[selection-start]:text-primary-foreground data-[selection-start]:hover:bg-primary',
		'data-[selection-end]:bg-primary data-[selection-end]:font-medium data-[selection-end]:text-primary-foreground data-[selection-end]:hover:bg-primary',
		'data-[outside-month]:text-muted-foreground data-[outside-month]:opacity-50',
		'data-[disabled]:pointer-events-none data-[disabled]:text-muted-foreground data-[disabled]:opacity-50'
	);

	function toDateValue(iso: string | null): DateValue | undefined {
		if (!iso) return undefined;
		try {
			return parseDate(iso);
		} catch {
			return undefined;
		}
	}

	/** DateValue → `YYYY-MM-DD` (robust across CalendarDate subtypes). */
	function toIso(date: DateValue | undefined): string | null {
		if (!date) return null;
		const year = String(date.year).padStart(4, '0');
		const month = String(date.month).padStart(2, '0');
		const day = String(date.day).padStart(2, '0');
		return `${year}-${month}-${day}`;
	}

	// Writable derived: reflects the URL-driven props, while `bind:value` lets the
	// calendar override it locally until the committed params round-trip back (and
	// re-derives — clearing the selection — when a chip / Reset all removes a bound).
	let value = $derived<DateRange>({ start: toDateValue(start), end: toDateValue(end) });

	function handleChange(range: DateRange | undefined): void {
		onChange(toIso(range?.start), toIso(range?.end));
	}

	const isSet = $derived(start !== null || end !== null);

	function formatShort(iso: string): string {
		const parsed = toDateValue(iso);
		if (!parsed) return iso;
		return new Date(parsed.year, parsed.month - 1, parsed.day).toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric'
		});
	}

	const rangeText = $derived.by(() => {
		if (start && end) return `${formatShort(start)} – ${formatShort(end)}`;
		if (start) return `From ${formatShort(start)}`;
		if (end) return `Until ${formatShort(end)}`;
		return '';
	});
</script>

<Popover.Root>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline" class={cn('relative', isSet && 'border-primary/40')}>
				<IconCalendar data-icon="inline-start" />
				{label}
				{#if isSet}
					<span class="font-normal text-muted-foreground">{rangeText}</span>
					<span
						class="absolute -top-1.5 -right-1.5 size-2.5 rounded-full bg-primary shadow-sm"
						aria-hidden="true"
					></span>
				{/if}
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-auto p-0" align="start">
		<div class="flex items-center justify-between border-b px-3 py-2">
			<span class="text-xs font-medium text-muted-foreground">{label} range</span>
			{#if isSet}
				<Button
					variant="ghost"
					size="sm"
					class="h-auto p-0 text-xs text-muted-foreground hover:text-foreground"
					onclick={() => onChange(null, null)}
				>
					<IconX class="size-3" /> Clear
				</Button>
			{/if}
		</div>
		<RangeCalendarPrimitive.Root
			bind:value
			onValueChange={handleChange}
			weekdayFormat="short"
			class="bg-background p-3 [--cell-radius:var(--radius-md)] [--cell-size:--spacing(8)]"
		>
			{#snippet children({ months, weekdays })}
				{#each months as month, monthIndex (month)}
					<div class="flex flex-col gap-3">
						<div class="flex items-center justify-between">
							<RangeCalendarPrimitive.PrevButton
								class="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
								aria-label="Previous month"
							>
								<IconChevronLeft class="size-4" />
							</RangeCalendarPrimitive.PrevButton>
							{#if monthIndex === 0}
								<RangeCalendarPrimitive.Heading class="text-sm font-medium" />
							{/if}
							<RangeCalendarPrimitive.NextButton
								class="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
								aria-label="Next month"
							>
								<IconChevronRight class="size-4" />
							</RangeCalendarPrimitive.NextButton>
						</div>
						<RangeCalendarPrimitive.Grid class="w-full border-collapse">
							<RangeCalendarPrimitive.GridHead>
								<RangeCalendarPrimitive.GridRow class="select-none">
									{#each weekdays as weekday (weekday)}
										<RangeCalendarPrimitive.HeadCell
											class="w-(--cell-size) pb-1 text-xs font-normal text-muted-foreground"
										>
											{weekday.slice(0, 2)}
										</RangeCalendarPrimitive.HeadCell>
									{/each}
								</RangeCalendarPrimitive.GridRow>
							</RangeCalendarPrimitive.GridHead>
							<RangeCalendarPrimitive.GridBody>
								{#each month.weeks as weekDates (weekDates)}
									<RangeCalendarPrimitive.GridRow class="mt-1 w-full">
										{#each weekDates as date (date)}
											<RangeCalendarPrimitive.Cell {date} month={month.value} class={CELL_CLASS}>
												<RangeCalendarPrimitive.Day class={DAY_CLASS} />
											</RangeCalendarPrimitive.Cell>
										{/each}
									</RangeCalendarPrimitive.GridRow>
								{/each}
							</RangeCalendarPrimitive.GridBody>
						</RangeCalendarPrimitive.Grid>
					</div>
				{/each}
			{/snippet}
		</RangeCalendarPrimitive.Root>
	</Popover.Content>
</Popover.Root>
