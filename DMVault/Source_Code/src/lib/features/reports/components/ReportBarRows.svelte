<script lang="ts">
	interface BarDatum {
		label: string;
		value: number;
		color?: string;
	}

	interface Props {
		data: BarDatum[];
		/** Formats the trailing value (default: raw number). */
		formatValue?: (value: number) => string;
		/** Caps the rows shown (rest hidden). */
		limit?: number;
	}

	let { data, formatValue = (v) => String(v), limit }: Props = $props();

	const rows = $derived(limit !== undefined ? data.slice(0, limit) : data);
	const max = $derived(Math.max(0, ...rows.map((d) => d.value)));
</script>

{#if rows.length === 0 || max === 0}
	<div class="flex h-40 items-center justify-center text-sm text-muted-foreground">
		No data available
	</div>
{:else}
	<div class="space-y-2.5">
		{#each rows as row (row.label)}
			{@const widthPct = max > 0 ? (row.value / max) * 100 : 0}
			<div class="space-y-1">
				<div class="flex items-baseline justify-between gap-2 text-xs">
					<span class="truncate font-medium">{row.label}</span>
					<span class="shrink-0 text-muted-foreground tabular-nums">
						{formatValue(row.value)}
					</span>
				</div>
				<div class="h-2 w-full overflow-hidden rounded-full bg-muted/60">
					<div
						class="h-full rounded-full transition-all duration-500"
						style="width: {widthPct}%; background-color: {row.color ?? 'hsl(217, 91%, 60%)'}"
						role="img"
						aria-label="{row.label}: {row.value}"
					></div>
				</div>
			</div>
		{/each}
	</div>
{/if}
