<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { PieChart } from '@lucide/svelte';
	import { getInventionTypeColor, type InventionTypeCount } from '../types';

	let {
		inventionStats = []
	}: {
		inventionStats?: InventionTypeCount[];
	} = $props();

	const totalNewThisMonth = $derived(inventionStats.reduce((sum, s) => sum + s.count, 0));
	let activeHoverIndex = $state<number | null>(null);

	const enrichedStats = $derived.by(() => {
		const total = totalNewThisMonth || 1;
		return inventionStats.map((item, idx) => ({
			type: item.type_name,
			count: item.count,
			percentage: totalNewThisMonth > 0 ? Math.round((item.count / total) * 100) : 0,
			color: getInventionTypeColor(idx)
		}));
	});
</script>

<Card.Root
	class="flex h-full flex-col justify-between border-border/80 transition-all duration-200 hover:border-primary/30 hover:shadow-md"
>
	<Card.Header class="pb-3">
		<div class="flex items-center justify-between gap-2">
			<div class="flex min-w-0 items-center gap-2.5">
				<div
					class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
				>
					<PieChart class="size-4" />
				</div>
				<div class="min-w-0">
					<Card.Title class="truncate font-heading text-sm font-bold text-foreground">
						New Applications Filed This Month
					</Card.Title>
					<p class="truncate text-xs text-muted-foreground">Breakdown by invention category</p>
				</div>
			</div>
			<Badge
				class="shrink-0 border-0 bg-emerald-500/15 font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400"
			>
				{totalNewThisMonth} New Applications
			</Badge>
		</div>
	</Card.Header>

	<Card.Content class="flex flex-1 flex-col justify-center pt-0 pb-3">
		{#if inventionStats.length === 0 || totalNewThisMonth === 0}
			<div class="py-12 text-center text-xs text-muted-foreground">
				No new applications filed this month.
			</div>
		{:else}
			<div class="grid h-full grid-cols-1 items-center gap-4 md:grid-cols-12">
				<div class="relative flex items-center justify-center py-2 md:col-span-5">
					<svg class="size-44 -rotate-90 transform" viewBox="0 0 120 120">
						{#each enrichedStats as stat, idx (stat.type)}
							{@const radius = 54 - idx * 9}
							{@const circumference = 2 * Math.PI * radius}
							{@const strokeDashoffset = circumference - (stat.percentage / 100) * circumference}

							<circle
								cx="60"
								cy="60"
								r={radius}
								fill="none"
								stroke="currentColor"
								stroke-width="6.5"
								class="text-muted/30"
							/>

							<circle
								cx="60"
								cy="60"
								r={radius}
								fill="none"
								stroke={stat.color}
								stroke-width="7"
								stroke-linecap="round"
								stroke-dasharray={circumference}
								stroke-dashoffset={strokeDashoffset}
								role="graphics-symbol"
								aria-label={`${stat.type}: ${stat.percentage}%`}
								class="cursor-pointer transition-all duration-500 ease-out hover:opacity-80"
								onmouseenter={() => (activeHoverIndex = idx)}
								onmouseleave={() => (activeHoverIndex = null)}
							/>
						{/each}
					</svg>

					<div
						class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"
					>
						{#if activeHoverIndex !== null && enrichedStats[activeHoverIndex]}
							<span class="font-heading text-2xl font-bold text-foreground">
								{enrichedStats[activeHoverIndex].percentage}%
							</span>
							<span class="text-[10px] font-semibold text-muted-foreground">
								{enrichedStats[activeHoverIndex].type || 'N/A'}
							</span>
						{:else}
							<span class="font-heading text-2xl font-extrabold text-foreground"
								>{totalNewThisMonth}</span
							>
							<span class="text-[9px] font-semibold tracking-wider text-muted-foreground uppercase"
								>Filed This Month</span
							>
						{/if}
					</div>
				</div>

				<div class="space-y-1.5 text-xs md:col-span-7">
					{#each enrichedStats as stat, idx (stat.type)}
						<div
							class={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 transition-all ${
								activeHoverIndex === idx
									? 'border-primary/40 bg-primary/10'
									: 'border-border/40 bg-card hover:bg-muted/40'
							}`}
							onmouseenter={() => (activeHoverIndex = idx)}
							onmouseleave={() => (activeHoverIndex = null)}
							role="region"
							aria-label={`Invention stat for ${stat.type || 'N/A'}`}
						>
							<div class="flex min-w-0 items-center gap-2.5">
								<span class="size-2.5 shrink-0 rounded-full" style="background-color: {stat.color}"
								></span>
								<div class="min-w-0">
									<p class="truncate text-xs font-semibold text-foreground">{stat.type || 'N/A'}</p>
								</div>
							</div>

							<div class="ml-2 flex shrink-0 items-center gap-2.5">
								<span class="font-mono text-[11px] text-muted-foreground">{stat.count} dockets</span
								>
								<span class="w-8 text-right font-mono text-xs font-bold text-foreground"
									>{stat.percentage}%</span
								>
							</div>
						</div>
					{/each}
				</div>
			</div>
		{/if}
	</Card.Content>
</Card.Root>
