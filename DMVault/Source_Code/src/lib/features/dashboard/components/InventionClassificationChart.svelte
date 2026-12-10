<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Layers } from '@lucide/svelte';
	import { getInventionTypeColor, type InventionTypeCount } from '../types';

	let {
		classifications = []
	}: {
		classifications?: InventionTypeCount[];
	} = $props();

	const totalActivePortfolio = $derived(classifications.reduce((sum, item) => sum + item.count, 0));

	const enrichedClassifications = $derived.by(() => {
		const total = totalActivePortfolio || 1;
		return classifications.map((item, idx) => ({
			category: item.type_name,
			count: item.count,
			share: totalActivePortfolio > 0 ? Number(((item.count / total) * 100).toFixed(1)) : 0,
			color: getInventionTypeColor(idx)
		}));
	});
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
					<Layers class="size-4" />
				</div>
				<div class="min-w-0">
					<Card.Title class="truncate font-heading text-sm font-bold text-foreground">
						Active Portfolio Distribution
					</Card.Title>
					<p class="truncate text-xs text-muted-foreground">Classification breakdown</p>
				</div>
			</div>
			<Badge variant="outline" class="shrink-0 border-primary/30 font-mono text-xs text-primary">
				{totalActivePortfolio} Total
			</Badge>
		</div>
	</Card.Header>

	<Card.Content class="space-y-3 pt-0">
		{#if classifications.length === 0 || totalActivePortfolio === 0}
			<div class="py-12 text-center text-xs text-muted-foreground">
				No active applications in portfolio.
			</div>
		{:else}
			<div class="space-y-1">
				<div
					class="flex items-center justify-between text-[11px] font-medium text-muted-foreground"
				>
					<span>Portfolio Share</span>
					<span>100% Coverage</span>
				</div>
				<div
					class="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full border border-border/40 bg-muted/60 p-0.5"
				>
					{#each enrichedClassifications as item (item.category)}
						<div
							style="width: {item.share}%; background-color: {item.color};"
							class="h-full rounded-xs transition-all duration-300 hover:opacity-80"
							title={`${item.category}: ${item.count} (${item.share}%)`}
						></div>
					{/each}
				</div>
			</div>

			<div class="space-y-1.5 text-xs">
				{#each enrichedClassifications as item (item.category)}
					<div
						class="space-y-1.5 rounded-lg border border-border/50 bg-card p-2 transition-all hover:bg-muted/40"
					>
						<div class="flex items-center justify-between gap-2">
							<div class="flex min-w-0 items-center gap-2">
								<div
									class="flex size-6 shrink-0 items-center justify-center rounded border border-primary/20 bg-primary/10 text-primary"
									style="color: {item.color}; background-color: color-mix(in sgb, {item.color} 15%, transparent);"
								>
									<Layers class="size-3" />
								</div>
								<div class="min-w-0">
									<div class="flex items-center gap-1.5">
										<h4 class="truncate text-xs font-semibold text-foreground">
											{item.category || 'N/A'}
										</h4>
									</div>
									<p class="truncate text-[10px] text-muted-foreground">
										{item.count} active cases
									</p>
								</div>
							</div>

							<div class="shrink-0 text-right">
								<span class="font-mono text-xs font-bold text-foreground">{item.share}%</span>
							</div>
						</div>

						<div class="h-1 w-full overflow-hidden rounded-full bg-muted">
							<div
								style="width: {item.share}%; background-color: {item.color};"
								class="h-full"
							></div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</Card.Content>
</Card.Root>
