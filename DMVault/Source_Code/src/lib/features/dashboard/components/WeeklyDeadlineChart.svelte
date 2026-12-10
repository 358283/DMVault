<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Calendar } from '@lucide/svelte';
	import type { WeeklyDeadlineDay } from '../types';

	let {
		deadlines = []
	}: {
		deadlines?: WeeklyDeadlineDay[];
	} = $props();

	let hoveredIndex = $state<number | null>(null);

	const maxCount = $derived(Math.max(...deadlines.map((d) => d.count), 1));
	const totalWeeklyDeadlines = $derived(deadlines.reduce((sum, d) => sum + d.count, 0));

	const peakDay = $derived.by(() => {
		if (deadlines.length === 0) return null;
		return [...deadlines].sort((a, b) => b.count - a.count)[0];
	});

	const todayItem = $derived(deadlines.find((d) => d.is_today));
</script>

<Card.Root
	class="flex h-full flex-col justify-between border-border/80 transition-all duration-200 hover:border-primary/30 hover:shadow-md"
>
	<Card.Header class="pb-3">
		<div class="flex items-center justify-between gap-2">
			<div class="flex min-w-0 items-center gap-2">
				<div
					class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary"
				>
					<Calendar class="size-4" />
				</div>
				<div class="min-w-0">
					<Card.Title class="truncate font-heading text-sm font-bold text-foreground">
						Weekly Filing Deadlines
					</Card.Title>
					<p class="truncate text-xs text-muted-foreground">Upcoming deadlines this week</p>
				</div>
			</div>
			<Badge variant="outline" class="shrink-0 border-primary/30 font-mono text-xs text-primary">
				{totalWeeklyDeadlines} Due
			</Badge>
		</div>
	</Card.Header>

	<Card.Content class="space-y-4 pt-0">
		{#if deadlines.length === 0}
			<div class="py-12 text-center text-xs text-muted-foreground">
				No filing deadlines this week.
			</div>
		{:else}
			<!-- Bar Visualizer -->
			<div
				class="relative flex h-44 items-end justify-between gap-2 border-b border-border/40 px-2 pt-6 pb-2"
			>
				{#each deadlines as item, idx (item.deadline_date)}
					{@const heightPercent = (item.count / maxCount) * 100}
					<div
						class="group flex h-full flex-1 cursor-pointer flex-col items-center justify-end gap-1.5"
						onmouseenter={() => (hoveredIndex = idx)}
						onmouseleave={() => (hoveredIndex = null)}
						role="region"
						aria-label={`Deadline stats for ${item.full_day}`}
					>
						<div
							class={`transform rounded px-1.5 py-0.5 font-mono text-[10px] font-bold transition-all ${
								hoveredIndex === idx || item.is_today
									? '-translate-y-1 bg-primary text-primary-foreground opacity-100 shadow-xs'
									: 'translate-y-0 text-muted-foreground opacity-0'
							}`}
						>
							{item.count}
						</div>

						<div
							class="flex h-full w-full max-w-[32px] items-end overflow-hidden rounded-t-md border border-border/30 bg-muted/50"
						>
							<div
								style="height: {heightPercent}%"
								class={`w-full rounded-t-md transition-all duration-300 ${
									item.is_today
										? 'bg-gradient-to-t from-primary to-secondary shadow-md'
										: hoveredIndex === idx
											? 'bg-primary/90'
											: 'bg-primary/70'
								}`}
							></div>
						</div>

						<span
							class={`font-mono text-xs font-medium ${item.is_today ? 'font-bold text-primary underline underline-offset-4' : 'text-muted-foreground'}`}
						>
							{item.day_abbr}
						</span>
					</div>
				{/each}
			</div>

			<div class="grid grid-cols-2 gap-2 text-xs">
				<div class="flex items-center gap-2 rounded-lg border border-border/50 bg-muted/20 p-2">
					<div class="size-2 shrink-0 rounded-full bg-primary"></div>
					<div class="min-w-0">
						<p class="truncate text-xs font-medium text-foreground">
							Peak: {peakDay ? peakDay.day_abbr : 'N/A'}
						</p>
						<p class="truncate text-[10px] text-muted-foreground">
							{peakDay ? `${peakDay.count} Filings` : 'No deadlines'}
						</p>
					</div>
				</div>
				<div class="flex items-center gap-2 rounded-lg border border-border/50 bg-muted/20 p-2">
					<div class="size-2 shrink-0 rounded-full bg-emerald-500"></div>
					<div class="min-w-0">
						<p class="truncate text-xs font-medium text-foreground">Today's Queue</p>
						<p class="truncate text-[10px] text-muted-foreground">
							{todayItem ? `${todayItem.count} Filings` : '0 Filings'}
						</p>
					</div>
				</div>
			</div>
		{/if}
	</Card.Content>
</Card.Root>
