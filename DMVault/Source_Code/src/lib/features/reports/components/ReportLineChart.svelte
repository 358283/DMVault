<script lang="ts">
	interface LineDatum {
		label: string;
		value: number;
	}

	interface Props {
		data: LineDatum[];
		color?: string;
		/** Accessible series name (tooltip/aria). */
		seriesLabel?: string;
	}

	let { data, color = 'hsl(217, 91%, 60%)', seriesLabel = 'Total' }: Props = $props();

	// viewBox geometry
	const W = 600;
	const H = 220;
	const PAD_X = 28;
	const PAD_TOP = 16;
	const PAD_BOTTOM = 30;
	const PLOT_W = W - PAD_X * 2;
	const PLOT_H = H - PAD_TOP - PAD_BOTTOM;

	const max = $derived(Math.max(0, ...data.map((d) => d.value)));
	// Round the y ceiling up to a "nice" value so grid labels stay readable.
	const yMax = $derived(max <= 4 ? 4 : Math.ceil(max * 1.15));

	const points = $derived(
		data.map((d, i) => ({
			...d,
			x: PAD_X + (data.length > 1 ? (i / (data.length - 1)) * PLOT_W : PLOT_W / 2),
			y: PAD_TOP + PLOT_H - (yMax > 0 ? (d.value / yMax) * PLOT_H : 0)
		}))
	);

	const linePath = $derived(points.map((p) => `${p.x},${p.y}`).join(' '));

	const areaPath = $derived.by(() => {
		if (points.length === 0) return '';
		const first = points[0];
		const last = points[points.length - 1];
		const baseline = PAD_TOP + PLOT_H;
		return `M ${first.x},${baseline} L ${points.map((p) => `${p.x},${p.y}`).join(' L ')} L ${last.x},${baseline} Z`;
	});

	/** Three horizontal grid lines (0, ½, max). */
	const gridLines = $derived(
		[0, 0.5, 1].map((f) => ({
			y: PAD_TOP + PLOT_H - f * PLOT_H,
			value: Math.round(f * yMax)
		}))
	);
</script>

{#if data.length < 2}
	<div class="flex h-56 items-center justify-center text-sm text-muted-foreground">
		Not enough data for trend chart
	</div>
{:else}
	<svg viewBox="0 0 {W} {H}" class="h-56 w-full" role="img" aria-label="{seriesLabel} trend chart">
		<defs>
			<linearGradient id="report-line-fill" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0%" stop-color={color} stop-opacity="0.25" />
				<stop offset="100%" stop-color={color} stop-opacity="0.02" />
			</linearGradient>
		</defs>

		{#each gridLines as grid (grid.value)}
			<line
				x1={PAD_X}
				y1={grid.y}
				x2={W - PAD_X}
				y2={grid.y}
				class="stroke-border"
				stroke-width="0.75"
				stroke-dasharray={grid.value === 0 ? '0' : '3 3'}
			/>
			<text
				x={PAD_X - 6}
				y={grid.y + 3}
				text-anchor="end"
				class="fill-muted-foreground text-[9px] tabular-nums"
			>
				{grid.value}
			</text>
		{/each}

		<path d={areaPath} fill="url(#report-line-fill)" />
		<polyline
			points={linePath}
			fill="none"
			stroke={color}
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>

		{#each points as p (p.label)}
			<circle cx={p.x} cy={p.y} r="3.5" fill={color} class="stroke-background" stroke-width="1.5">
				<title>{p.label}: {p.value}</title>
			</circle>
			<text x={p.x} y={H - 10} text-anchor="middle" class="fill-muted-foreground text-[9px]">
				{p.label}
			</text>
		{/each}
	</svg>

	<div class="mt-1 flex items-center justify-center gap-2 text-xs text-muted-foreground">
		<span class="inline-block size-2 rounded-full" style="background-color: {color}"></span>
		{seriesLabel}
	</div>
{/if}
