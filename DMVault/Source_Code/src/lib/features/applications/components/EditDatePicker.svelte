<script lang="ts">
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Calendar } from '$lib/shadcn/components/ui/calendar';
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import { IconCalendar } from '@tabler/icons-svelte';
	import {
		CalendarDate,
		DateFormatter,
		getLocalTimeZone,
		type DateValue
	} from '@internationalized/date';

	interface Props {
		/** YYYY-MM-DD (date-column format), null when unset. */
		value?: string | null;
	}

	let { value = $bindable(null) }: Props = $props();

	const df = new DateFormatter('en-US', { dateStyle: 'long' });

	let open = $state(false);

	function toCalendarDate(dateStr: string | null | undefined): CalendarDate | undefined {
		if (!dateStr) return undefined;
		const [year, month, day] = dateStr.split('-').map(Number);
		if (!year || !month || !day) return undefined;
		return new CalendarDate(year, month, day);
	}

	function fromCalendarDate(dateValue: DateValue | undefined): string | null {
		if (!dateValue) return null;
		const date = dateValue.toDate(getLocalTimeZone());
		const year = date.getFullYear();
		const month = String(date.getMonth() + 1).padStart(2, '0');
		const day = String(date.getDate()).padStart(2, '0');
		return `${year}-${month}-${day}`;
	}

	const calendarValue = $derived(toCalendarDate(value));
	const label = $derived(
		calendarValue ? df.format(calendarValue.toDate(getLocalTimeZone())) : 'Select date'
	);
</script>

<Popover.Root bind:open>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button
				variant="outline"
				class={[
					'w-full justify-start text-start text-sm font-normal',
					!calendarValue && 'text-muted-foreground'
				]}
				{...props}
			>
				<IconCalendar data-icon="inline-start" />
				{label}
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-auto overflow-hidden p-0" align="start">
		<Calendar
			type="single"
			value={calendarValue}
			onValueChange={(dateValue) => {
				value = fromCalendarDate(dateValue);
				open = false;
			}}
			captionLayout="dropdown"
		/>
		{#if calendarValue}
			<div class="border-t p-2">
				<Button
					variant="ghost"
					size="sm"
					class="w-full"
					onclick={() => {
						value = null;
						open = false;
					}}
				>
					Clear date
				</Button>
			</div>
		{/if}
	</Popover.Content>
</Popover.Root>
