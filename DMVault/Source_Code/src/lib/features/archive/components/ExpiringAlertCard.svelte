<script lang="ts">
	import { Button } from '$lib/shadcn/components/ui/button';
	import ArchiveTypeBadge from './ArchiveTypeBadge.svelte';
	import DaysLeftBadge from './DaysLeftBadge.svelte';
	import { IconAlertTriangle, IconArrowRight } from '@tabler/icons-svelte';
	import type { ArchivedItem } from '../types';

	interface Props {
		items: ArchivedItem[];
		onReview: () => void;
	}

	let { items, onReview }: Props = $props();

	const counts = $derived.by(() => {
		const c = { client: 0, application: 0, file: 0 };
		for (const item of items) c[item.kind]++;
		return c;
	});

	/** The four most urgent items previewed inside the card. */
	const spotlight = $derived(
		[...items].sort((a, b) => a.daysRemaining - b.daysRemaining).slice(0, 4)
	);

	const breakdown = $derived(
		(
			[
				[counts.client, 'client'],
				[counts.application, 'application'],
				[counts.file, 'file']
			] as const
		)
			.filter(([n]) => n > 0)
			.map(([n, label]) => `${n} ${label}${n === 1 ? '' : 's'}`)
			.join(' · ')
	);
</script>

{#if items.length > 0}
	<div
		class="relative overflow-hidden rounded-xl border border-amber-500/40 bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-transparent dark:border-amber-400/30"
		role="alert"
	>
		<div class="flex flex-col gap-4 p-5">
			<div class="flex flex-wrap items-start justify-between gap-3">
				<div class="flex items-start gap-3">
					<div
						class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400"
					>
						<IconAlertTriangle class="size-5" />
					</div>
					<div>
						<h2 class="font-semibold text-amber-700 dark:text-amber-300">
							{items.length}
							{items.length === 1 ? 'item expires' : 'items expire'} within 7 days
						</h2>
						<p class="text-sm text-amber-700/80 dark:text-amber-200/70">
							{breakdown}. Restore them before the 30-day retention window ends or they will be
							permanently wiped.
						</p>
					</div>
				</div>
				<Button
					variant="outline"
					size="sm"
					class="gap-1.5 border-amber-500/40 bg-background/60 text-amber-700 hover:bg-amber-500/10 dark:text-amber-300"
					onclick={onReview}
				>
					Review expiring items
					<IconArrowRight class="size-3.5" />
				</Button>
			</div>

			<div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
				{#each spotlight as item (item.key)}
					<div
						class="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-amber-500/20 bg-background/70 px-3 py-2"
					>
						<div class="flex min-w-0 flex-col gap-1">
							<span class="truncate text-sm font-medium">{item.name}</span>
							<ArchiveTypeBadge kind={item.kind} />
						</div>
						<DaysLeftBadge days={item.daysRemaining} />
					</div>
				{/each}
			</div>
		</div>
	</div>
{/if}
