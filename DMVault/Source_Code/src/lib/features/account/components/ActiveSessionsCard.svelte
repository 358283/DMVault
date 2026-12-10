<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconAlertTriangle,
		IconDeviceDesktop,
		IconDeviceMobile,
		IconDeviceTablet,
		IconDevices,
		IconMapPin,
		IconShieldCheck
	} from '@tabler/icons-svelte';
	import { parseUserAgent, type DeviceType } from '../helpers';
	import { formatRelativeTime } from '$lib/features/users/profile';
	import type { EnrichedSession } from '../types';

	interface Props {
		sessions: EnrichedSession[];
	}

	let { sessions }: Props = $props();

	let confirmOpen = $state(false);
	let revoking = $state(false);

	const otherCount = $derived(sessions.filter((s) => !s.is_current).length);

	function deviceIcon(deviceType: DeviceType) {
		switch (deviceType) {
			case 'mobile':
				return IconDeviceMobile;
			case 'tablet':
				return IconDeviceTablet;
			case 'desktop':
				return IconDeviceDesktop;
			default:
				return IconDevices;
		}
	}

	function absoluteTime(iso: string): string {
		const d = new Date(iso);
		return Number.isNaN(d.getTime())
			? 'Unknown'
			: d.toLocaleString('en-US', {
					month: 'short',
					day: 'numeric',
					year: 'numeric',
					hour: 'numeric',
					minute: '2-digit'
				});
	}
</script>

<Card.Root>
	<Card.Header class="flex-row items-start justify-between gap-4 space-y-0">
		<div class="flex items-start gap-3">
			<div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
				<IconDevices class="size-5 text-primary" />
			</div>
			<div>
				<div class="flex flex-wrap items-center gap-2">
					<Card.Title>Active Sessions</Card.Title>
					<Badge variant="secondary">{sessions.length}</Badge>
				</div>
				<Card.Description>
					Every browser and device currently signed in to your account.
				</Card.Description>
			</div>
		</div>
		<Button
			variant="outline"
			size="sm"
			class="gap-2 border-red-500/30 text-red-600 hover:bg-red-500/10 hover:text-red-600 dark:text-red-400 dark:hover:text-red-400"
			disabled={otherCount === 0}
			onclick={() => (confirmOpen = true)}
		>
			Revoke All Other Sessions
		</Button>
	</Card.Header>

	<Card.Content class="p-0">
		{#if sessions.length === 0}
			<p class="px-6 pb-6 text-sm text-muted-foreground">
				Session information is unavailable right now.
			</p>
		{:else}
			<ul class="divide-y divide-border">
				{#each sessions as session (session.session_id)}
					{@const ua = parseUserAgent(session.user_agent)}
					{@const DeviceIcon = deviceIcon(ua.deviceType)}
					<li class="flex items-start gap-4 px-6 py-4">
						<div
							class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
						>
							<DeviceIcon class="size-5" />
						</div>

						<div class="min-w-0 flex-1">
							<div class="flex flex-wrap items-center gap-2">
								<p class="text-sm font-medium">{ua.browser} · {ua.os}</p>
								{#if session.is_current}
									<Badge
										variant="outline"
										class="gap-1 border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
									>
										This device
									</Badge>
								{/if}
								{#if session.aal === 'aal2'}
									<Badge
										variant="outline"
										class="gap-1 border-border text-muted-foreground"
										title="Session completed two-factor verification"
									>
										<IconShieldCheck class="size-3" />
										2FA
									</Badge>
								{/if}
							</div>

							<div
								class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"
							>
								{#if session.ip}
									<span class="font-mono">{session.ip}</span>
								{/if}
								{#if session.location}
									<span class="inline-flex items-center gap-1">
										<IconMapPin class="size-3" />
										{session.location}
									</span>
								{:else if session.ip}
									<span class="inline-flex items-center gap-1">
										<IconMapPin class="size-3" />
										Location unavailable
									</span>
								{/if}
							</div>

							<p class="mt-1 text-xs text-muted-foreground">
								Last active {formatRelativeTime(session.last_active_at)} · signed in {absoluteTime(
									session.created_at
								)}
							</p>
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</Card.Content>
</Card.Root>

<Dialog.Root bind:open={confirmOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Revoke all other sessions?</Dialog.Title>
			<Dialog.Description>You will stay signed in on this device.</Dialog.Description>
		</Dialog.Header>

		<div
			class="mt-2 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950"
		>
			<IconAlertTriangle class="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
			<p class="text-sm text-amber-800 dark:text-amber-200">
				{otherCount} other {otherCount === 1 ? 'session' : 'sessions'} will be signed out immediately.
				Anyone using them will need your password and 2FA code to sign back in.
			</p>
		</div>

		<Dialog.Footer class="mt-4">
			<Button type="button" variant="outline" onclick={() => (confirmOpen = false)}>Cancel</Button>
			<form
				method="POST"
				action="?/revokeOtherSessions"
				use:enhance={() => {
					revoking = true;
					return async ({ result, update }) => {
						revoking = false;
						confirmOpen = false;
						if (result.type === 'success') {
							toast.success('All other sessions were revoked.');
						} else if (result.type === 'failure') {
							toast.error(
								(result.data as { message?: string } | undefined)?.message ??
									'Failed to revoke sessions.'
							);
						}
						await update();
					};
				}}
			>
				<Button type="submit" variant="destructive" disabled={revoking}>
					{#if revoking}
						<Spinner data-icon="inline-start" />
						Revoking…
					{:else}
						Revoke {otherCount === 1 ? 'Session' : 'Sessions'}
					{/if}
				</Button>
			</form>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
