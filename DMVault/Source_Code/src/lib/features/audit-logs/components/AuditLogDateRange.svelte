<script lang="ts">
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Calendar } from '$lib/shadcn/components/ui/calendar';
	import { cn } from '$lib/shadcn/utils';
	import { IconCalendar } from '@tabler/icons-svelte';
	import { CalendarDate, getLocalTimeZone, type DateValue } from '@internationalized/date';
	import { formatDate } from '$lib/utils/formatter';
	import {
		AUDIT_DATE_PRESETS,
		describeLocalRange,
		endOfLocalDay,
		matchesDatePreset,
		resolveDatePreset,
		startOfLocalDay,
		toLocalISODate,
		type AuditDatePresetKey
	} from '../date-range';

	interface Props {
		/** Range start as an ISO instant; '' when unbounded. */
		from: string;
		/** Exclusive range end as an ISO instant; '' when unbounded. */
		to: string;
		/** Emits URL param updates; `null` clears a bound. */
		onChange: (updates: Record<string, string | null>) => void;
	}

	const { from, to, onChange }: Props = $props();

	/**
	 * Two single calendars rather than one range calendar: bits-ui's range
	 * surface is a separate primitive the project does not install, and the
	 * single-date picker is already proven in `EditDatePicker`.
	 */
	const fromDay = $derived(dayFromInstant(from, false));
	const toDay = $derived(dayFromInstant(to, true));

	const label = $derived(describeLocalRange(from, to, formatDate) || 'Any date');
	const hasRange = $derived(Boolean(from || to));

	/** Local calendar day for an instant; `exclusive` backs the bound off 1ms. */
	function dayFromInstant(iso: string, exclusive: boolean): CalendarDate | undefined {
		if (!iso) return undefined;
		const time = exclusive ? Date.parse(iso) - 1 : Date.parse(iso);
		if (Number.isNaN(time)) return undefined;
		const date = new Date(time);
		return new CalendarDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
	}

	function toISODate(value: DateValue | undefined): string | null {
		if (!value) return null;
		return toLocalISODate(value.toDate(getLocalTimeZone()));
	}

	function localDay(day: CalendarDate | undefined): string | null {
		if (!day) return null;
		return toLocalISODate(day.toDate(getLocalTimeZone()));
	}

	function isPresetActive(key: AuditDatePresetKey): boolean {
		return matchesDatePreset(key, from, to, new Date());
	}

	function setFromDay(day: string | null): void {
		if (!day) {
			onChange({ from: null });
			return;
		}
		// Keep the range sane: a start after the end pulls the end along.
		const current = localDay(toDay);
		if (current && current < day) {
			onChange({ from: startOfLocalDay(day), to: endOfLocalDay(day) });
			return;
		}
		onChange({ from: startOfLocalDay(day) });
	}

	function setToDay(day: string | null): void {
		if (!day) {
			onChange({ to: null });
			return;
		}
		const current = localDay(fromDay);
		if (current && current > day) {
			onChange({ from: startOfLocalDay(day), to: endOfLocalDay(day) });
			return;
		}
		onChange({ to: endOfLocalDay(day) });
	}

	function applyPreset(key: AuditDatePresetKey): void {
		const range = resolveDatePreset(key, new Date());
		onChange({ from: startOfLocalDay(range.from), to: endOfLocalDay(range.to) });
	}

	function clear(): void {
		onChange({ from: null, to: null });
	}
</script>

<Popover.Root>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="outline"
				class={cn(!hasRange && 'font-normal text-muted-foreground')}
			>
				<IconCalendar data-icon="inline-start" />
				<span class="max-w-44 truncate">{label}</span>
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-auto max-w-[calc(100vw-2rem)] overflow-x-auto p-0" align="start">
		<div class="flex flex-col gap-3 p-3">
			<div class="flex flex-wrap items-center gap-1.5">
				{#each AUDIT_DATE_PRESETS as preset (preset.key)}
					<Button
						variant={isPresetActive(preset.key) ? 'secondary' : 'outline'}
						size="sm"
						class="h-7 px-2 text-xs"
						aria-pressed={isPresetActive(preset.key)}
						onclick={() => applyPreset(preset.key)}
					>
						{preset.label}
					</Button>
				{/each}
				<Button
					variant="ghost"
					size="sm"
					class="h-7 px-2 text-xs"
					disabled={!hasRange}
					onclick={clear}
				>
					All time
				</Button>
			</div>

			<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
				<div class="flex flex-col gap-1">
					<span class="text-xs font-medium text-muted-foreground">From</span>
					<Calendar
						type="single"
						value={fromDay}
						onValueChange={(value) => setFromDay(toISODate(value))}
						captionLayout="dropdown"
						class="rounded-md border"
					/>
				</div>
				<div class="flex flex-col gap-1">
					<span class="text-xs font-medium text-muted-foreground">To</span>
					<Calendar
						type="single"
						value={toDay}
						onValueChange={(value) => setToDay(toISODate(value))}
						captionLayout="dropdown"
						class="rounded-md border"
					/>
				</div>
			</div>
		</div>
	</Popover.Content>
</Popover.Root>
