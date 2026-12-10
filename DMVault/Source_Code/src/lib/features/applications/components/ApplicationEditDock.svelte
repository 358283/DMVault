<script lang="ts">
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { fly } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { IconCheck, IconPencil, IconX } from '@tabler/icons-svelte';

	interface Props {
		appTitle: string;
		saving: boolean;
		/** False when the form is pristine - nothing to review or save. */
		hasChanges: boolean;
		onCancel: () => void;
		/** Opens the review-changes dialog (the actual submit happens on confirm). */
		onReview: () => void;
	}

	let { appTitle, saving, hasChanges, onCancel, onReview }: Props = $props();
</script>

<div class="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-4">
	<div
		transition:fly={{ y: 28, duration: 250, easing: cubicOut }}
		class="pointer-events-auto flex w-full max-w-xl items-center justify-between gap-6 rounded-xl border bg-popover/95 p-4 text-popover-foreground shadow-2xl backdrop-blur-md"
	>
		<!-- Left: Subtitle & Icon -->
		<div class="flex items-center gap-3 truncate">
			<div
				class="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted text-primary shadow-xs"
			>
				<IconPencil class="size-4" />
			</div>
			<div class="truncate">
				<h4 class="text-xs font-bold text-foreground">Editing Application</h4>
				<p class="truncate text-[11px] font-medium text-muted-foreground">
					{appTitle}
				</p>
			</div>
		</div>

		<!-- Right: Actions -->
		<div class="flex shrink-0 items-center gap-2.5">
			<Button
				type="button"
				variant="outline"
				size="sm"
				disabled={saving}
				onclick={onCancel}
				class="h-9 gap-1.5 px-3 text-xs font-medium"
			>
				<IconX class="size-3.5" />
				Cancel
			</Button>

			<Button
				type="button"
				size="sm"
				disabled={saving || !hasChanges}
				onclick={onReview}
				class="h-9 gap-2 px-4 text-xs font-semibold shadow-xs"
			>
				{#if saving}
					<Spinner class="size-3.5" />
					Saving…
				{:else}
					<IconCheck class="size-3.5" />
					Review & Save
				{/if}
			</Button>
		</div>
	</div>
</div>
