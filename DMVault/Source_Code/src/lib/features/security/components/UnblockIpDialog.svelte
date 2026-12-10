<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { IconAlertTriangle, IconLoader2, IconShieldCheck } from '@tabler/icons-svelte';
	import { formatDate, formatTime } from '$lib/utils/formatter';
	import type { BlockedIpEntry } from '../types';

	interface Props {
		entry: BlockedIpEntry | null;
		submitting: boolean;
		onSubmittingChange: (submitting: boolean) => void;
		onUnblocked: () => void;
		onCancel: () => void;
	}

	let { entry, submitting, onSubmittingChange, onUnblocked, onCancel }: Props = $props();

	function handleOpenChange(open: boolean): void {
		if (!open) onCancel();
	}
</script>

<Dialog.Root open={entry !== null} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		{#if entry}
			<Dialog.Header>
				<Dialog.Title>Unblock IP address?</Dialog.Title>
				<Dialog.Description>
					Access to DMVault from this address will be restored, including the login page.
				</Dialog.Description>
			</Dialog.Header>

			<div
				class="rounded-lg border bg-muted px-3 py-2.5 text-center font-mono text-sm font-semibold"
			>
				{entry.ip_address}
			</div>

			<dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
				<div class="col-span-2">
					<dt class="text-muted-foreground">Reason</dt>
					<dd class="font-medium">{entry.reason || 'No reason recorded'}</dd>
				</div>
				<div>
					<dt class="text-muted-foreground">Blocked by</dt>
					<dd class="font-medium">{entry.blocked_by_name ?? 'System'}</dd>
				</div>
				<div>
					<dt class="text-muted-foreground">Blocked on</dt>
					<dd class="font-medium">
						{formatDate(entry.created_at)} · {formatTime(entry.created_at)}
					</dd>
				</div>
				<div>
					<dt class="text-muted-foreground">Expires</dt>
					<dd class="font-medium">
						{entry.expires_at
							? `${formatDate(entry.expires_at)} · ${formatTime(entry.expires_at)}`
							: 'Permanent'}
					</dd>
				</div>
			</dl>

			<div class="flex items-start gap-3 rounded-lg border border-border bg-muted/50 p-4">
				<IconAlertTriangle class="mt-0.5 size-5 shrink-0 text-amber-500" />
				<p class="text-sm text-muted-foreground">
					The address will be able to reach DMVault again. Other app instances pick up the change
					within 30 seconds.
				</p>
			</div>

			<form
				method="POST"
				action="?/unblockIp"
				use:enhance={() => {
					onSubmittingChange(true);
					return async ({ result, update }) => {
						onSubmittingChange(false);
						if (result.type === 'success') {
							const message =
								(result.data as { message?: string } | undefined)?.message ??
								'IP address unblocked.';
							toast.success(message);
							await invalidate('app:security');
							await invalidate('db:audit-logs');
							onUnblocked();
						} else if (result.type === 'failure') {
							toast.error(
								(result.data as { message?: string } | undefined)?.message ??
									'Failed to unblock IP address.'
							);
						} else {
							await update();
						}
					};
				}}
			>
				<input type="hidden" name="block_id" value={entry.id} />

				<Dialog.Footer class="mt-4">
					<Button type="button" variant="outline" onclick={onCancel} disabled={submitting}>
						Cancel
					</Button>
					<Button type="submit" disabled={submitting}>
						{#if submitting}
							<IconLoader2 class="size-4 animate-spin" />
							Unblocking…
						{:else}
							<IconShieldCheck class="size-4" />
							Unblock IP
						{/if}
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
