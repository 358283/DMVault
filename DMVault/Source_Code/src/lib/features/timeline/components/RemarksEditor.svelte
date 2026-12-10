<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Textarea } from '$lib/shadcn/components/ui/textarea';
	import { IconPencil, IconX } from '@tabler/icons-svelte';
	import { timelineEnhance } from '../form';

	interface Props {
		applicationId: string;
		remarks: string | null;
		canEdit: boolean;
	}

	let { applicationId, remarks, canEdit }: Props = $props();

	let editing = $state(false);
	let draft = $state('');

	function startEdit(): void {
		draft = remarks ?? '';
		editing = true;
	}
</script>

<div class="px-5 py-4">
	<div class="mb-2 flex items-center justify-between">
		<h4 class="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Remarks</h4>
		{#if canEdit && !editing}
			<Button variant="ghost" size="sm" class="h-6 gap-1 px-2 text-xs" onclick={startEdit}>
				<IconPencil class="size-3" /> Edit
			</Button>
		{/if}
	</div>

	{#if editing}
		<form
			method="POST"
			action="?/saveRemarks"
			use:enhance={timelineEnhance({
				onSuccess: () => {
					editing = false;
				}
			})}
			class="flex flex-col gap-2"
		>
			<input type="hidden" name="application_id" value={applicationId} />
			<Textarea
				name="remarks"
				bind:value={draft}
				rows={3}
				placeholder="Add remarks…"
				maxlength={5000}
			/>
			<div class="flex items-center gap-2">
				<Button type="submit" size="sm" class="h-7 text-xs">Save Remarks</Button>
				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="h-7 gap-1 text-xs"
					onclick={() => (editing = false)}
				>
					<IconX class="size-3.5" /> Cancel
				</Button>
			</div>
		</form>
	{:else if remarks}
		<p class="text-sm whitespace-pre-wrap">{remarks}</p>
	{:else}
		<p class="text-sm text-muted-foreground italic">
			{canEdit ? 'No remarks yet. Click Edit to add one.' : 'No remarks provided.'}
		</p>
	{/if}
</div>
