<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card/index.js';
	import { sparklinePath, toSparkPoints, formatMs } from '../helpers';

	interface Props {
		title: string;
		description: string;
		/** Bucketed series (null = gap). */
		series: (number | null)[];
		unit: 'ms' | 'count';
		color?: string;
		/** Current instantaneous value for the header readout. */
		current: number | null;
		emptyHint?: string;
	}

	let {
		title,
		description,
		series,
		unit,
		color = 'hsl(217, 91%, 60%)',
		current,
		emptyHint = 'Collecting samples - the 15-minute cron probe populates this chart.'
	}: Props = $props();

	const W = 260;
	const H = 56;

	const geom = $derived(toSparkPoints(series, W, H, 3));
	const path = $derived(sparklinePath(series, geom.points));
	const hasData = $derived(series.some((v) => v !== null));

	function fmt(v: number | null): string {
		if (v === null) return 'N/A';
		return unit === 'ms' ? formatMs(v) : String(Math.round(v));
	}
</script>

<Card.Root class="gap-0 overflow-hidden py-4 transition-shadow duration-300 hover:shadow-lg">
	<Card.Header class="px-4 pb-2">
		<div class="flex items-start justify-between gap-2">
			<div class="space-y-0.5">
				<Card.Title class="text-sm font-medium">{title}</Card.Title>
				<Card.Description class="text-xs">{description}</Card.Description>
			</div>
			<span class="text-lg font-semibold tabular-nums">{fmt(current)}</span>
		</div>
	</Card.Header>
	<Card.Content class="px-4 pt-0">
		{#if hasData}
			<svg viewBox="0 0 {W} {H}" class="h-14 w-full" role="img" aria-label="{title} sparkline">
				<defs>
					<linearGradient id="spark-fill-{title.replace(/\W+/g, '-')}" x1="0" y1="0" x2="0" y2="1">
						<stop offset="0%" stop-color={color} stop-opacity="0.22" />
						<stop offset="100%" stop-color={color} stop-opacity="0.02" />
					</linearGradient>
				</defs>
				<polyline
					points={path}
					fill="none"
					stroke={color}
					stroke-width="1.75"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			</svg>
			<div class="mt-2 flex items-center justify-between text-[10px] text-muted-foreground">
				<span>min <span class="font-medium tabular-nums">{fmt(geom.min)}</span></span>
				<span>avg <span class="font-medium tabular-nums">{fmt(geom.avg)}</span></span>
				<span>max <span class="font-medium tabular-nums">{fmt(geom.max)}</span></span>
			</div>
		{:else}
			<div class="flex h-14 items-center justify-center rounded-md border border-dashed">
				<p class="px-3 text-center text-[11px] text-muted-foreground">{emptyHint}</p>
			</div>
		{/if}
	</Card.Content>
</Card.Root>
