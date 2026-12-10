<script lang="ts">
	import { onMount } from 'svelte';
	import {
		getCountdownLabel,
		getDeadlineUrgency,
		todayLocalISO
	} from '$lib/features/timeline/helpers';
	import type { ApplicationStatus } from '../types';
	import { IconAlarm, IconAlertTriangle, IconCalendarWeek } from '@tabler/icons-svelte';

	interface Props {
		deadline: string | null;
		status: ApplicationStatus;
		class?: string;
	}

	let { deadline, status, class: className = '' }: Props = $props();

	// A 60s tick keeps "Due today" / "Overdue" accurate across midnight without
	// a page reload (the math is date-granular, so this stays cheap).
	let today = $state(todayLocalISO());
	onMount(() => {
		const id = setInterval(() => (today = todayLocalISO()), 60_000);
		return () => clearInterval(id);
	});

	const urgency = $derived(getDeadlineUrgency(deadline, status, today));
	const label = $derived(getCountdownLabel(urgency, deadline, today));

	const tone = $derived(
		urgency === 'overdue'
			? 'border-destructive/40 bg-destructive/10 text-destructive'
			: urgency === 'today' || urgency === 'soon'
				? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
				: 'border-border/70 bg-muted/50 text-muted-foreground'
	);
</script>

{#if urgency !== 'none' && label}
	<span
		class="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold {tone} {className}"
	>
		{#if urgency === 'overdue'}
			<IconAlertTriangle class="size-3" />
		{:else if urgency === 'today' || urgency === 'soon'}
			<IconAlarm class="size-3" />
		{:else}
			<IconCalendarWeek class="size-3" />
		{/if}
		{label}
	</span>
{/if}
