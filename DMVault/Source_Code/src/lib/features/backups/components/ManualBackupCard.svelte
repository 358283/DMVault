<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconPlayerPlay } from '@tabler/icons-svelte';

	/** On-demand snapshot, dispatches the backup workflow immediately. */
	interface Props {
		canManage: boolean;
		/** True while any log row is pending/running (server rate-limits too). */
		activeJob: boolean;
	}

	let { canManage, activeJob }: Props = $props();

	let running = $state(false);
</script>

<Card.Root class="flex flex-col">
	<Card.Header class="flex flex-row items-center gap-2">
		<IconPlayerPlay class="size-5 text-muted-foreground" />
		<div>
			<Card.Title>Manual Backup</Card.Title>
			<Card.Description>
				Snapshot the database and sync all encrypted files to Cloudflare R2 right now
			</Card.Description>
		</div>
	</Card.Header>
	<Card.Content class="flex flex-1 flex-col gap-4">
		<p class="text-xs text-muted-foreground">
			Manual backups stream a full database dump and object store snapshot to R2. Takes ~2 minutes.
			The history table below updates automatically.
		</p>

		<form
			method="POST"
			action="?/triggerBackup"
			class="mt-auto"
			use:enhance={() => {
				running = true;
				return async ({ result, update }) => {
					running = false;
					if (result.type === 'success') {
						toast.success('Backup workflow started', {
							description: 'The workflow is running - watch the history table.'
						});
						await update({ reset: false });
					} else if (result.type === 'failure') {
						toast.error(
							(result.data as { message?: string } | undefined)?.message ??
								'Failed to start the backup.'
						);
					} else {
						toast.error('An unexpected response occurred.');
					}
				};
			}}
		>
			<Button type="submit" class="w-full gap-2" disabled={!canManage || activeJob || running}>
				<IconPlayerPlay class="size-4" />
				{running ? 'Starting…' : activeJob ? 'Backup in Progress…' : 'Run Backup Now'}
			</Button>
			{#if !canManage}
				<p class="mt-2 text-center text-xs text-muted-foreground">
					Only System Admins can run backups.
				</p>
			{/if}
		</form>
	</Card.Content>
</Card.Root>
