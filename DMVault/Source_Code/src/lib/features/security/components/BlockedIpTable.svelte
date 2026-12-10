<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Table from '$lib/shadcn/components/ui/table';
	import * as Empty from '$lib/shadcn/components/ui/empty';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import {
		IconAlertCircle,
		IconRefresh,
		IconShieldCheck,
		IconShieldLock,
		IconShieldOff
	} from '@tabler/icons-svelte';
	import { formatDate, formatTime } from '$lib/utils/formatter';
	import type { BlockedIpEntry } from '../types';

	interface Props {
		entries: BlockedIpEntry[];
		loadError: string | null;
		canUnban: boolean;
		onUnblock: (entry: BlockedIpEntry) => void;
		onRetry: () => void;
	}

	let { entries, loadError, canUnban, onUnblock, onRetry }: Props = $props();

	const COL_COUNT = 6;

	function expiryLabel(expiresAt: string | null): string {
		return expiresAt ? `${formatDate(expiresAt)} · ${formatTime(expiresAt)}` : 'Permanent';
	}
</script>

<Card.Root class="gap-0 overflow-hidden py-0">
	<Card.Header class="flex flex-row items-center justify-between gap-3 py-4">
		<div class="flex items-center gap-2">
			<IconShieldLock class="size-5 text-muted-foreground" />
			<div>
				<Card.Title>Blocked IP Addresses</Card.Title>
				<Card.Description>
					Active blocks enforced before authentication. Unblocking restores access within 30 seconds
					per app instance.
				</Card.Description>
			</div>
		</div>
		<Badge variant="secondary">{entries.length} active</Badge>
	</Card.Header>

	<Card.Content class="overflow-x-auto p-0">
		<Table.Root>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					<Table.Head class="pl-6">IP Address</Table.Head>
					<Table.Head>Reason</Table.Head>
					<Table.Head>Blocked By</Table.Head>
					<Table.Head>Blocked On</Table.Head>
					<Table.Head>Expires</Table.Head>
					<Table.Head class="pr-6 text-right">
						<span class="sr-only">Actions</span>
					</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#if loadError}
					<Table.Row class="hover:bg-transparent">
						<Table.Cell colspan={COL_COUNT} class="p-0">
							<Empty.Root class="py-12">
								<Empty.Header>
									<Empty.Media variant="icon"><IconAlertCircle /></Empty.Media>
									<Empty.Title>Failed to load blocked IP addresses</Empty.Title>
									<Empty.Description>{loadError}</Empty.Description>
								</Empty.Header>
								<Empty.Content>
									<Button variant="outline" size="sm" onclick={onRetry}>
										<IconRefresh data-icon="inline-start" /> Try Again
									</Button>
								</Empty.Content>
							</Empty.Root>
						</Table.Cell>
					</Table.Row>
				{:else if entries.length === 0}
					<Table.Row class="hover:bg-transparent">
						<Table.Cell colspan={COL_COUNT} class="p-0">
							<Empty.Root class="py-12">
								<Empty.Header>
									<Empty.Media variant="icon"><IconShieldOff /></Empty.Media>
									<Empty.Title>No blocked IP addresses</Empty.Title>
									<Empty.Description>
										IPs blocked from an audit entry will appear here. Unblocking an address
										immediately restores its access.
									</Empty.Description>
								</Empty.Header>
							</Empty.Root>
						</Table.Cell>
					</Table.Row>
				{:else}
					{#each entries as entry (entry.id)}
						<Table.Row>
							<Table.Cell class="pl-6 whitespace-nowrap">
								<span class="font-mono text-sm font-medium">{entry.ip_address}</span>
							</Table.Cell>
							<Table.Cell class="overflow-hidden">
								<span class="line-clamp-2 max-w-xs text-sm" title={entry.reason}>
									{entry.reason || 'No reason recorded'}
								</span>
							</Table.Cell>
							<Table.Cell class="text-sm whitespace-nowrap">
								{entry.blocked_by_name ?? 'System'}
							</Table.Cell>
							<Table.Cell class="whitespace-nowrap text-muted-foreground">
								<div class="flex flex-col">
									<span class="text-sm font-medium text-foreground">
										{formatDate(entry.created_at)}
									</span>
									<span class="text-xs">{formatTime(entry.created_at)}</span>
								</div>
							</Table.Cell>
							<Table.Cell class="whitespace-nowrap">
								{#if entry.expires_at}
									<span class="text-sm">{expiryLabel(entry.expires_at)}</span>
								{:else}
									<Badge variant="outline">Permanent</Badge>
								{/if}
							</Table.Cell>
							<Table.Cell class="pr-6 text-right">
								{#if canUnban}
									<Button
										variant="outline"
										size="sm"
										onclick={() => onUnblock(entry)}
										aria-label="Unblock {entry.ip_address}"
									>
										<IconShieldCheck data-icon="inline-start" /> Unblock
									</Button>
								{:else}
									<span class="text-xs text-muted-foreground">View only</span>
								{/if}
							</Table.Cell>
						</Table.Row>
					{/each}
				{/if}
			</Table.Body>
		</Table.Root>
	</Card.Content>
</Card.Root>
