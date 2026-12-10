<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { Textarea } from '$lib/shadcn/components/ui/textarea';
	import { IconAlertTriangle, IconBan } from '@tabler/icons-svelte';
	import type { AuditLog } from '../types';

	interface Props {
		open: boolean;
		log: AuditLog;
		actorName: string | null;
	}

	let { open = $bindable(false), log, actorName }: Props = $props();

	let reason = $state('');
	let expiresIn = $state('7d');
	let saving = $state(false);

	const expiryLabel = $derived(
		expiresIn === '24h'
			? '24 hours'
			: expiresIn === '7d'
				? '7 days'
				: expiresIn === '30d'
					? '30 days'
					: 'Permanent'
	);

	const subject = $derived(actorName ?? 'System');

	function handleOpenChange(isOpen: boolean): void {
		if (!isOpen) {
			reason = '';
			expiresIn = '7d';
		}
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Block IP address?</Dialog.Title>
			<Dialog.Description>
				All access to DMVault from this address will be blocked, including the login page.
			</Dialog.Description>
		</Dialog.Header>

		<div class="rounded-lg border bg-muted px-3 py-2.5 text-center font-mono text-sm font-semibold">
			{log.ip_address}
		</div>

		<dl class="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
			<div>
				<dt class="text-muted-foreground">Actor</dt>
				<dd class="font-medium">{subject}</dd>
			</div>
			<div>
				<dt class="text-muted-foreground">Event</dt>
				<dd class="font-medium">{log.event_type}</dd>
			</div>
		</dl>

		<div
			class="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4"
		>
			<IconAlertTriangle class="mt-0.5 size-5 shrink-0 text-destructive" />
			<p class="text-sm text-destructive">
				Everyone behind the same network (office NAT, school, carrier) will also be blocked. You
				cannot block your own current IP.
			</p>
		</div>

		<div class="space-y-1.5">
			<label for="block-ip-reason" class="text-sm font-medium">
				Reason <span class="font-normal text-muted-foreground">(optional)</span>
			</label>
			<Textarea
				id="block-ip-reason"
				bind:value={reason}
				placeholder="Defaults to the audit entry."
				rows={2}
				maxlength={500}
				disabled={saving}
			/>
			<p class="text-right text-[10px] text-muted-foreground">{reason.length}/500</p>
		</div>

		<div class="space-y-2">
			<Label for="block-ip-expiry">Block duration</Label>
			<Select.Root type="single" bind:value={expiresIn}>
				<Select.Trigger id="block-ip-expiry" class="w-full">
					{expiryLabel}
				</Select.Trigger>
				<Select.Content>
					<Select.Group>
						<Select.Item value="24h">24 hours</Select.Item>
						<Select.Item value="7d">7 days</Select.Item>
						<Select.Item value="30d">30 days</Select.Item>
						<Select.Item value="permanent">Permanent</Select.Item>
					</Select.Group>
				</Select.Content>
			</Select.Root>
		</div>

		<Dialog.Footer class="mt-2">
			<Button type="button" variant="outline" onclick={() => (open = false)} disabled={saving}>
				Cancel
			</Button>
			<form
				method="POST"
				action="?/blockIp"
				use:enhance={() => {
					saving = true;
					return async ({ result, update }) => {
						saving = false;
						if (result.type === 'success') {
							open = false;
							toast.success('IP address blocked.');
							await invalidate('db:audit-logs');
						} else if (result.type === 'failure') {
							toast.error(
								(result.data as { message?: string } | undefined)?.message ??
									'Failed to block IP address.'
							);
						} else {
							await update();
						}
					};
				}}
			>
				<input type="hidden" name="log_id" value={log.log_id} />
				<input type="hidden" name="reason" value={reason} />
				<input type="hidden" name="expires_in" value={expiresIn} />
				<Button type="submit" variant="destructive" disabled={saving || !log.ip_address}>
					{#if saving}
						Blocking…
					{:else}
						<IconBan data-icon="inline-start" /> Block IP Address
					{/if}
				</Button>
			</form>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
