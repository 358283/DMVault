<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { TrendingUp, Calendar, ArrowUpRight, CheckCircle2 } from '@lucide/svelte';
	import type { DashboardRevenueStats } from '../types';

	let {
		stats = {
			monthly_total: 0,
			prev_month_total: 0,
			daily_earnings: [],
			peak_day: { date: null, total: 0 }
		}
	}: {
		stats?: DashboardRevenueStats;
	} = $props();

	const monthlyRevenueVal = $derived(Number(stats.monthly_total) || 0);
	const monthlyRevenueFormatted = $derived(`₱${monthlyRevenueVal.toLocaleString('en-US')}`);

	const prevMonthVal = $derived(Number(stats.prev_month_total) || 0);
	const growthRate = $derived.by(() => {
		if (prevMonthVal === 0) return monthlyRevenueVal > 0 ? '+100%' : '0%';
		const diff = ((monthlyRevenueVal - prevMonthVal) / prevMonthVal) * 100;
		return `${diff >= 0 ? '+' : ''}${diff.toFixed(1)}%`;
	});

	const dailyAvg = $derived.by(() => {
		const today = new Date();
		const daysElapsed = Math.max(1, today.getDate());
		const avg = monthlyRevenueVal / daysElapsed;
		return `₱${Math.round(avg).toLocaleString('en-US')}/day`;
	});

	const peakDayPill = $derived.by(() => {
		const total = Number(stats.peak_day?.total) || 0;
		if (total === 0 || !stats.peak_day?.date) return 'No collections yet';
		const dateObj = new Date(stats.peak_day.date);
		const dateStr = !isNaN(dateObj.getTime())
			? dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
			: stats.peak_day.date;
		return `Peak Day: ₱${total.toLocaleString('en-US')} (${dateStr})`;
	});

	const earningsArray = $derived(stats.daily_earnings.map((d) => Number(d.total) || 0));

	const svgWidth = 800;
	const svgHeight = 80;
	const maxVal = $derived(Math.max(...earningsArray, 1));
	const minVal = $derived(Math.min(...earningsArray, 0));

	const points = $derived.by(() => {
		if (earningsArray.length <= 1) return `0,${svgHeight - 10} ${svgWidth},${svgHeight - 10}`;
		return earningsArray
			.map((val, idx) => {
				const x = (idx / (earningsArray.length - 1)) * svgWidth;
				const y = svgHeight - ((val - minVal) / (maxVal - minVal || 1)) * (svgHeight - 14) - 7;
				return `${x.toFixed(1)},${y.toFixed(1)}`;
			})
			.join(' ');
	});

	const areaPoints = $derived(`0,${svgHeight} ${points} ${svgWidth},${svgHeight}`);
</script>

<Card.Root
	class="border-border/80 bg-gradient-to-br from-card via-card to-primary/5 transition-all duration-200 hover:border-primary/30 hover:shadow-md"
>
	<Card.Header class="pb-3">
		<div class="flex flex-col justify-between gap-4 md:flex-row md:items-center">
			<div class="flex items-center gap-3">
				<div>
					<div class="flex items-center gap-2">
						<Card.Title class="font-heading text-lg font-bold text-foreground">
							Monthly Revenue & Daily Earnings Overview
						</Card.Title>
						<Badge
							class="flex items-center gap-1 border-0 bg-emerald-500/15 text-xs font-semibold text-emerald-600 dark:text-emerald-400"
						>
							<TrendingUp class="size-3.5" />
							{growthRate} vs Last Month
						</Badge>
					</div>
					<p class="text-xs text-muted-foreground">
						Payment collection tracking across all active IP applications
					</p>
				</div>
			</div>

			<!-- Key Revenue Metrics Quick Grid -->
			<div class="flex items-center gap-6 divide-x divide-border/60">
				<div class="pr-2">
					<span class="block text-xs font-medium text-muted-foreground">Collected Payments</span>
					<span
						class="font-heading text-3xl font-extrabold tracking-tight text-emerald-600 dark:text-emerald-400"
						>{monthlyRevenueFormatted}</span
					>
				</div>

				<div class="hidden pl-6 sm:block">
					<span class="block text-xs font-medium text-muted-foreground">Daily Avg. Collection</span>
					<span class="font-mono text-xl font-bold text-primary">{dailyAvg}</span>
				</div>
			</div>
		</div>
	</Card.Header>

	<Card.Content class="space-y-3 pt-1">
		<div class="flex items-center justify-between text-xs font-medium text-muted-foreground">
			<span class="flex items-center gap-1.5 font-semibold text-foreground">
				<Calendar class="size-3.5 text-primary" />
				Daily Earnings Visualizer (Current Month)
			</span>
			<span class="font-mono text-[11px] text-muted-foreground">
				Showing {earningsArray.length} collection {earningsArray.length === 1 ? 'day' : 'days'}
			</span>
		</div>

		<!-- Embedded Wide Gradient Area Sparkline Chart -->
		<div
			class="relative h-24 w-full overflow-hidden rounded-xl border border-border/50 bg-gradient-to-b from-primary/10 via-muted/20 to-transparent p-2"
		>
			<svg class="h-full w-full overflow-visible" viewBox="0 0 800 80" preserveAspectRatio="none">
				<defs>
					<linearGradient id="earningsGradientWide" x1="0" y1="0" x2="0" y2="1">
						<stop offset="0%" stop-color="var(--color-primary, #1E40AF)" stop-opacity="0.4" />
						<stop offset="100%" stop-color="var(--color-primary, #1E40AF)" stop-opacity="0.0" />
					</linearGradient>
				</defs>

				<line
					x1="0"
					y1="20"
					x2="800"
					y2="20"
					stroke="currentColor"
					stroke-opacity="0.08"
					stroke-dasharray="4 4"
				/>
				<line
					x1="0"
					y1="50"
					x2="800"
					y2="50"
					stroke="currentColor"
					stroke-opacity="0.08"
					stroke-dasharray="4 4"
				/>

				<polygon points={areaPoints} fill="url(#earningsGradientWide)" />

				<polyline
					fill="none"
					stroke="var(--color-primary, #1E40AF)"
					stroke-width="2.5"
					stroke-linecap="round"
					stroke-linejoin="round"
					{points}
				/>
			</svg>

			<div
				class="absolute top-2 right-4 flex items-center gap-1.5 rounded-md border border-primary/30 bg-card/90 px-2.5 py-1 font-mono text-xs text-primary shadow-xs backdrop-blur-md"
			>
				<CheckCircle2 class="size-3 text-emerald-500" />
				<span>{peakDayPill}</span>
				<ArrowUpRight class="size-3.5" />
			</div>
		</div>
	</Card.Content>
</Card.Root>
