<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconCheck, IconCircleX, IconRestore } from '@tabler/icons-svelte';
	import {
		ARCHIVE_KIND_LABELS,
		RESTORE_SKIP_REASON_LABELS,
		type ArchivedItem,
		type RestoreOutcome
	} from '../types';

	interface Props {
		outcomes: RestoreOutcome[] | null;
		/** Full item list used to resolve display names for the outcome rows. */
		items: ArchivedItem[];
		onClose: () => void;
	}

	let { outcomes, items, onClose }: Props = $props();

	const restored = $derived((outcomes ?? []).filter((o) => o.restored));
	const skipped = $derived((outcomes ?? []).filter((o) => !o.restored));

	function nameFor(outcome: RestoreOutcome): string {
		const found = items.find((i) => i.kind === outcome.kind && i.id === outcome.id);
		return (
			found?.name ??
			outcome.name ??
			`${ARCHIVE_KIND_LABELS[outcome.kind]} ${outcome.id.slice(0, 8)}…`
		);
	}
</script>

<Dialog.Root open={outcomes !== null} onOpenChange={(open) => !open && onClose()}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2">
				<IconRestore class="size-4" />
				Restore Complete
			</Dialog.Title>
			<Dialog.Description>
				{restored.length} restored{skipped.length > 0 ? `, ${skipped.length} skipped` : ''}.
			</Dialog.Description>
		</Dialog.Header>

		<div class="mt-2 max-h-72 space-y-1.5 overflow-y-auto">
			{#each restored as outcome (outcome.kind + outcome.id)}
				<div class="flex items-center gap-2.5 rounded-md border px-3 py-2">
					<IconCheck class="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
					<span class="min-w-0 flex-1 truncate text-sm">{nameFor(outcome)}</span>
					<span class="shrink-0 text-xs text-muted-foreground">
						{ARCHIVE_KIND_LABELS[outcome.kind]}
					</span>
				</div>
			{/each}
			{#each skipped as outcome (outcome.kind + outcome.id)}
				<div class="flex items-center gap-2.5 rounded-md border border-destructive/30 px-3 py-2">
					<IconCircleX class="size-4 shrink-0 text-destructive" />
					<span class="min-w-0 flex-1 truncate text-sm">{nameFor(outcome)}</span>
					<span class="shrink-0 text-xs text-destructive">
						{outcome.reason ? RESTORE_SKIP_REASON_LABELS[outcome.reason] : 'Skipped'}
					</span>
				</div>
			{/each}
		</div>

		<Dialog.Footer class="mt-4">
			<Button onclick={onClose}>Done</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
