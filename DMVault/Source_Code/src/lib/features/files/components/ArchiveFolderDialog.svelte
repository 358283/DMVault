<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { AlertTriangle, Loader2 } from '@lucide/svelte';
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import type { ClientProfileWithApps } from '$lib/features/files/types';
	import { getClientDisplayName } from '$lib/features/clients/types';

	interface Props {
		client: ClientProfileWithApps | null;
		onClose: () => void;
	}

	let { client, onClose }: Props = $props();

	let submitting = $state(false);

	let clientName = $derived(client ? getClientDisplayName(client) : '');
</script>

<Dialog.Root open={!!client} onOpenChange={(open) => !open && onClose()}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<div class="flex items-center gap-3">
				<div
					class="flex size-10 items-center justify-center rounded-xl border border-destructive/20 bg-destructive/10 text-destructive"
				>
					<AlertTriangle class="size-5" />
				</div>
				<div>
					<Dialog.Title class="text-lg font-bold">Archive Client Folder</Dialog.Title>
					<Dialog.Description class="text-xs text-muted-foreground">
						Soft-archive folder directory for client
					</Dialog.Description>
				</div>
			</div>
		</Dialog.Header>

		{#if client}
			<div class="space-y-3 py-2 text-sm">
				<p>
					Are you sure you want to archive <strong class="font-bold text-foreground"
						>{clientName}</strong
					>?
				</p>
				<p class="text-xs text-muted-foreground">
					Archiving this client folder hides it from active directory lists. The client's
					applications and zero-knowledge files remain securely stored and accessible to
					administrators via archived filters.
				</p>
			</div>

			<Dialog.Footer class="gap-2 sm:justify-end">
				<Button variant="outline" type="button" disabled={submitting} onclick={onClose}>
					Cancel
				</Button>

				<form
					method="POST"
					action="?/archiveClient"
					use:enhance={() => {
						submitting = true;
						return async ({ result }) => {
							submitting = false;
							if (result.type === 'success') {
								toast.success(`Client folder "${clientName}" archived successfully.`);
								onClose();
								await invalidate('db:client-profiles');
							} else if (result.type === 'failure') {
								const err = (result.data as { archiveError?: string })?.archiveError;
								toast.error(err || 'Failed to archive client folder.');
							} else {
								toast.error('An unexpected error occurred.');
							}
						};
					}}
				>
					<input type="hidden" name="client_id" value={client.client_id} />
					<Button variant="destructive" type="submit" disabled={submitting}>
						{#if submitting}
							<Loader2 class="mr-2 size-4 animate-spin" />
							Archiving...
						{:else}
							Archive Folder
						{/if}
					</Button>
				</form>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
