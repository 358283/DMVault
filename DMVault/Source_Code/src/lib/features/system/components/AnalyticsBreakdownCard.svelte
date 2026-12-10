<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card/index.js';
	import type { AnalyticsBreakdownRow } from '../types';
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		description: string;
		rows: AnalyticsBreakdownRow[];
		/** Metric used for the bar + right-hand value. */
		metric?: 'visitors' | 'pageviews';
		icon?: Snippet;
	}

	let { title, description, rows, metric = 'visitors', icon }: Props = $props();

	const values = $derived(rows.map((r) => r[metric]));
	const max = $derived(Math.max(1, ...values));
	const total = $derived(values.reduce((a, b) => a + b, 0));
</script>

<Card.Root class="transition-shadow duration-300 hover:shadow-lg">
	<Card.Header class="pb-3">
		<div class="flex items-center gap-2">
			{#if icon}<span class="text-muted-foreground">{@render icon()}</span>{/if}
			<Card.Title class="text-sm font-medium">{title}</Card.Title>
		</div>
		<Card.Description class="text-xs">{description}</Card.Description>
	</Card.Header>
	<Card.Content>
		{#if rows.length === 0}
			<p class="py-2 text-center text-xs text-muted-foreground">No data in this window yet.</p>
		{:else}
			<div class="space-y-2.5">
				{#each rows as row (row.key)}
					{@const value = row[metric]}
					<div class="space-y-1">
						<div class="flex items-baseline justify-between gap-2 text-xs">
							<span class="truncate font-medium" title={row.key}>{row.key}</span>
							<span class="shrink-0 text-muted-foreground tabular-nums">
								{value.toLocaleString()}
								<span class="text-[10px]">
									({total > 0 ? Math.round((value / total) * 100) : 0}%)
								</span>
							</span>
						</div>
						<div class="h-1 overflow-hidden rounded-full bg-muted">
							<div
								class="h-full rounded-full bg-primary/70 transition-[width] duration-500"
								style="width: {(value / max) * 100}%"
							></div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</Card.Content>
</Card.Root>
