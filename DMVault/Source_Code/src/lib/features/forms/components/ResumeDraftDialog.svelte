<script lang="ts">
	import type { FormsPageState } from '../../../../routes/(admin)/new-filing/page.svelte';
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { formatDate, formatTime } from '$lib/utils/formatter';
	import { IconDeviceFloppy, IconFileDescription } from '@tabler/icons-svelte';

	interface Props {
		form: FormsPageState;
	}

	let { form }: Props = $props();

	let restoring = $state(false);

	const draft = $derived(form.pendingDraft);

	async function handleResume(): Promise<void> {
		restoring = true;
		await form.resumeDraft();
		restoring = false;
		form.resumeDialogOpen = false;
	}

	function handleDiscard(): void {
		form.discardDraft();
		form.resumeDialogOpen = false;
	}
</script>

<Dialog.Root
	open={form.resumeDialogOpen}
	onOpenChange={(open) => {
		if (!open && !restoring) {
			// Closing without choosing keeps the draft intact but stops nagging.
			form.resumeDialogOpen = false;
		}
	}}
>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2">
				<IconDeviceFloppy class="size-5 text-primary" />
				Resume Draft?
			</Dialog.Title>
			<Dialog.Description>
				You have an unsubmitted intake draft
				{#if draft}
					saved on {formatDate(draft.savedAt)} at {formatTime(draft.savedAt)}
				{/if}. Your progress was auto-saved. Pick up where you left off, or start fresh.
			</Dialog.Description>
		</Dialog.Header>

		{#if draft}
			<div class="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">
				{#if draft.application.titleOfInvention.trim()}
					<p class="truncate font-medium text-foreground">
						{draft.application.titleOfInvention}
					</p>
				{/if}
				<div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
					<span>Step {draft.currentStep + 1} of 4</span>
					{#if draft.files.length > 0}
						<span class="inline-flex items-center gap-1">
							<IconFileDescription class="size-3.5" />
							{draft.files.length} staged file{draft.files.length === 1 ? '' : 's'}
						</span>
					{/if}
				</div>
			</div>
		{/if}

		<Dialog.Footer class="mt-2">
			<Button type="button" variant="outline" onclick={handleDiscard} disabled={restoring}>
				Discard Draft
			</Button>
			<Button type="button" onclick={handleResume} disabled={restoring}>
				{#if restoring}
					<Spinner data-icon="inline-start" /> Restoring…
				{:else}
					Resume Draft
				{/if}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
