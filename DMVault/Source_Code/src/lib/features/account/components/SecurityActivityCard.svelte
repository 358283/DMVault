<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import {
		IconEdit,
		IconFileDescription,
		IconHistory,
		IconKey,
		IconLogin,
		IconLogout,
		IconMapPin,
		IconShieldCheck,
		IconDevices,
		type Icon as TablerIcon
	} from '@tabler/icons-svelte';
	import { NEW_IP_LOGIN_EVENT_TYPE } from '$lib/features/audit-logs/types';
	import { severityBadgeClass } from '../helpers';
	import { formatRelativeTime } from '$lib/features/users/profile';
	import type { UserActivityEntry } from '$lib/features/users/types';

	interface Props {
		entries: UserActivityEntry[];
		filter: 'all' | 'security';
		onFilterChange: (next: 'all' | 'security') => void;
	}

	let { entries, filter, onFilterChange }: Props = $props();

	/** Event-type → icon for the personal security feed. */
	function eventIcon(eventType: string): TablerIcon {
		switch (eventType) {
			case 'Logged In':
				return IconLogin;
			case NEW_IP_LOGIN_EVENT_TYPE:
				return IconMapPin;
			case 'Logged Out':
				return IconLogout;
			case 'Changed Password':
			case 'Regenerated Recovery Key':
			case 'GENERATE_ENCRYPTION_KEYS':
				return IconKey;
			case 'Changed 2FA Device':
			case 'Enabled 2FA':
				return IconShieldCheck;
			case 'Revoked Other Sessions':
				return IconDevices;
			case 'Edited Account':
				return IconEdit;
			default:
				return IconFileDescription;
		}
	}

	function absoluteTime(iso: string): string {
		const d = new Date(iso);
		return Number.isNaN(d.getTime())
			? ''
			: d.toLocaleString('en-US', {
					month: 'short',
					day: 'numeric',
					hour: 'numeric',
					minute: '2-digit'
				});
	}
</script>

<Card.Root>
	<Card.Header class="flex-row items-start justify-between gap-4 space-y-0">
		<div class="flex items-start gap-3">
			<div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
				<IconHistory class="size-5 text-primary" />
			</div>
			<div>
				<Card.Title>Security Activity</Card.Title>
				<Card.Description>
					Your recent account events: logins, credential changes, and key operations.
				</Card.Description>
			</div>
		</div>
		<div class="flex shrink-0 gap-1 rounded-lg border border-border p-1">
			<Button
				variant={filter === 'all' ? 'secondary' : 'ghost'}
				size="sm"
				class="h-7 px-2.5 text-xs"
				onclick={() => onFilterChange('all')}
			>
				All
			</Button>
			<Button
				variant={filter === 'security' ? 'secondary' : 'ghost'}
				size="sm"
				class="h-7 px-2.5 text-xs"
				onclick={() => onFilterChange('security')}
			>
				Security
			</Button>
		</div>
	</Card.Header>

	<Card.Content class="p-0">
		{#if entries.length === 0}
			<div class="flex flex-col items-center gap-2 px-6 pt-2 pb-8 text-center">
				<IconHistory class="size-8 text-muted-foreground/50" />
				<p class="text-sm text-muted-foreground">
					{filter === 'security' ? 'No security events yet.' : 'No account activity yet.'}
				</p>
			</div>
		{:else}
			<ul class="divide-y divide-border">
				{#each entries as entry (entry.log_id)}
					{@const EventIcon = eventIcon(entry.event_type)}
					<li class="flex items-start gap-3 px-6 py-3.5">
						<div
							class="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
						>
							<EventIcon class="size-4" />
						</div>

						<div class="min-w-0 flex-1">
							<div class="flex flex-wrap items-center gap-2">
								<p class="text-sm font-medium">{entry.event_type}</p>
								<Badge variant="outline" class={severityBadgeClass(entry.severity_level)}>
									{entry.severity_level}
								</Badge>
							</div>
							<p class="mt-0.5 truncate text-xs text-muted-foreground" title={entry.details}>
								{entry.details}
							</p>
							<p class="mt-0.5 text-xs text-muted-foreground">
								{formatRelativeTime(entry.timestamp)}
								<span class="text-muted-foreground/60">· {absoluteTime(entry.timestamp)}</span>
								{#if entry.ip_address}
									<span class="text-muted-foreground/60">· </span>
									<span class="font-mono">{entry.ip_address}</span>
								{/if}
							</p>
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</Card.Content>
</Card.Root>
