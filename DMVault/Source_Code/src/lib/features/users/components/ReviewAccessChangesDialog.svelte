<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { Textarea } from '$lib/shadcn/components/ui/textarea';
	import { IconMinus, IconPlus } from '@tabler/icons-svelte';
	import type { PermissionCatalogItem } from '../types';

	interface Props {
		open: boolean;
		context: 'overrides' | 'preset';
		targetLabel: string;
		added: PermissionCatalogItem[];
		removed: PermissionCatalogItem[];
		note: string;
		saving?: boolean;
		/** Submits the pending save form. */
		onconfirm: () => void;
	}

	let {
		open = $bindable(false),
		context,
		targetLabel,
		added,
		removed,
		note = $bindable(''),
		saving = false,
		onconfirm
	}: Props = $props();

	const changeCount = $derived(added.length + removed.length);
</script>

{#snippet changeRow(perm: PermissionCatalogItem, granted: boolean)}
	<div class="flex items-center gap-3 px-4 py-2.5">
		<span
			class={granted
				? 'flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
				: 'flex size-5 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-600 dark:text-red-400'}
		>
			{#if granted}
				<IconPlus class="size-3" />
			{:else}
				<IconMinus class="size-3" />
			{/if}
		</span>
		<div class="min-w-0">
			<p class="truncate text-sm font-medium">{perm.label}</p>
			<p class="truncate font-mono text-[10px] text-muted-foreground/70">{perm.key}</p>
		</div>
	</div>
{/snippet}

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>Review Access Changes</Dialog.Title>
			<Dialog.Description>
				{changeCount}
				{changeCount === 1 ? 'change' : 'changes'} will be applied to
				<span class="font-medium text-foreground">{targetLabel}</span>. This action is recorded in
				the audit log.
			</Dialog.Description>
		</Dialog.Header>

		<div class="max-h-72 overflow-y-auto rounded-md border">
			{#if added.length > 0}
				<p
					class="border-b bg-muted/40 px-4 py-1.5 text-[10px] font-semibold tracking-wider text-emerald-600 uppercase dark:text-emerald-400"
				>
					{context === 'overrides' ? 'Granted (override)' : 'Granted'} - {added.length}
				</p>
				<div class="divide-y">
					{#each added as perm (perm.permission_id)}
						{@render changeRow(perm, true)}
					{/each}
				</div>
			{/if}
			{#if removed.length > 0}
				<p
					class="border-b bg-muted/40 px-4 py-1.5 text-[10px] font-semibold tracking-wider text-red-600 uppercase dark:text-red-400"
				>
					{context === 'overrides' ? 'Revoked (override removed)' : 'Revoked'} - {removed.length}
				</p>
				<div class="divide-y">
					{#each removed as perm (perm.permission_id)}
						{@render changeRow(perm, false)}
					{/each}
				</div>
			{/if}
		</div>

		<div class="space-y-1.5">
			<label for="audit-note" class="text-sm font-medium">
				Audit note <span class="font-normal text-muted-foreground">(optional)</span>
			</label>
			<Textarea
				id="audit-note"
				bind:value={note}
				placeholder="Reason for this change, ticket reference…"
				rows={2}
				maxlength={200}
				disabled={saving}
			/>
			<p class="text-right text-[10px] text-muted-foreground">{note.length}/200</p>
		</div>

		<Dialog.Footer>
			<Button type="button" variant="outline" onclick={() => (open = false)} disabled={saving}>
				Back to Editing
			</Button>
			<Button type="button" onclick={onconfirm} disabled={saving}>
				{#if saving}
					<Spinner data-icon="inline-start" />
					Saving…
				{:else}
					Confirm & Save
				{/if}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
