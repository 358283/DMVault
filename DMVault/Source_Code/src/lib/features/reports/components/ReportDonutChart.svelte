<script lang="ts">
	interface DonutDatum {
		label: string;
		value: number;
		color: string;
	}

	interface Props {
		data: DonutDatum[];
		/** Center metric - defaults to the sum of all values. */
		centerValue?: string | number;
		centerLabel?: string;
	}

	let { data, centerValue, centerLabel = 'Total' }: Props = $props();

	const RADIUS = 54;
	const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

	const total = $derived(data.reduce((sum, d) => sum + d.value, 0));

	/** Each segment's arc length + rotation offset around the circle. */
	const segments = $derived.by(() => {
		let acc = 0;
		return data.map((d) => {
			const fraction = total > 0 ? d.value / total : 0;
			const segment = {
				...d,
				fraction,
				dashArray: `${fraction * CIRCUMFERENCE} ${CIRCUMFERENCE}`,
				dashOffset: -acc * CIRCUMFERENCE,
				pct: total > 0 ? (d.value / total) * 100 : 0
			};
			acc += fraction;
			return segment;
		});
	});
</script>

{#if data.length === 0 || total === 0}
	<div class="flex h-52 items-center justify-center text-sm text-muted-foreground">
		No data available
	</div>
{:else}
	<div class="flex flex-col items-center gap-4 sm:flex-row sm:justify-center sm:gap-8">
		<div class="relative shrink-0">
			<svg
				class="size-40 -rotate-90"
				viewBox="0 0 120 120"
				role="img"
				aria-label="Distribution chart"
			>
				<circle cx="60" cy="60" r={RADIUS} fill="none" stroke-width="12" class="stroke-muted/30" />
				{#each segments as seg (seg.label)}
					<circle
						cx="60"
						cy="60"
						r={RADIUS}
						fill="none"
						stroke={seg.color}
						stroke-width="12"
						stroke-dasharray={seg.dashArray}
						stroke-dashoffset={seg.dashOffset}
						class="transition-all duration-500"
					>
						<title>{seg.label}: {seg.value} ({seg.pct.toFixed(1)}%)</title>
					</circle>
				{/each}
			</svg>
			<div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
				<span class="text-2xl font-bold tracking-tight tabular-nums">
					{centerValue ?? total}
				</span>
				<span class="text-[11px] text-muted-foreground">{centerLabel}</span>
			</div>
		</div>

		<ul class="w-full max-w-56 space-y-1.5">
			{#each segments as seg (seg.label)}
				<li class="flex items-center justify-between gap-2 text-sm">
					<span class="flex min-w-0 items-center gap-2">
						<span
							class="size-2.5 shrink-0 rounded-full"
							style="background-color: {seg.color}"
							aria-hidden="true"
						></span>
						<span class="truncate">{seg.label}</span>
					</span>
					<span class="shrink-0 text-xs text-muted-foreground tabular-nums">
						{seg.value} · {seg.pct.toFixed(1)}%
					</span>
				</li>
			{/each}
		</ul>
	</div>
{/if}
