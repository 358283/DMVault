<script lang="ts">
	import * as Table from '$lib/shadcn/components/ui/table';
	import * as Empty from '$lib/shadcn/components/ui/empty';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Skeleton } from '$lib/shadcn/components/ui/skeleton';
	import AuditLogSeverityBadge from './AuditLogSeverityBadge.svelte';
	import { formatTime, formatRelativeTime } from '$lib/utils/formatter';
	import { IconAlertCircle, IconEye, IconMapPin, IconShieldLock } from '@tabler/icons-svelte';
	import type { AuditLog } from '../types';

	interface Props {
		logs: AuditLog[];
		error: string | null;
		isBusy: boolean;
		hasFilters: boolean;
		/** actor_id -> display name, resolved server-side (includes archived actors). */
		actorNames: Record<string, string>;
		onViewDetails: (log: AuditLog) => void;
		onRefresh: () => void;
	}

	const { logs, error, isBusy, hasFilters, actorNames, onViewDetails, onRefresh }: Props = $props();

	const SKELETON_ROWS = [1, 2, 3, 4, 5] as const;
	const COL_COUNT = 8;
</script>

<Table.Root>
	<Table.Header>
		<Table.Row>
			<Table.Head class="w-[130px]">Date &amp; Time</Table.Head>
			<Table.Head class="w-[100px]">Severity</Table.Head>
			<Table.Head class="w-[150px]">Actor</Table.Head>
			<Table.Head class="w-[140px]">IP Address</Table.Head>
			<Table.Head class="w-[160px]">Location</Table.Head>
			<Table.Head class="w-[140px]">Event Category</Table.Head>
			<Table.Head>Description</Table.Head>
			<Table.Head class="w-10"><span class="sr-only">Actions</span></Table.Head>
		</Table.Row>
	</Table.Header>
	<Table.Body>
		{#if error}
			<Table.Row>
				<Table.Cell colspan={COL_COUNT} class="p-0">
					<Empty.Root class="py-12">
						<Empty.Header>
							<Empty.Media variant="icon"><IconAlertCircle /></Empty.Media>
							<Empty.Title>Failed to load audit logs</Empty.Title>
							<Empty.Description>{error}</Empty.Description>
						</Empty.Header>
						<Empty.Content>
							<Button variant="outline" size="sm" onclick={onRefresh}>Try Again</Button>
						</Empty.Content>
					</Empty.Root>
				</Table.Cell>
			</Table.Row>
		{:else if isBusy}
			{#each SKELETON_ROWS as row (row)}
				<Table.Row>
					<Table.Cell>
						<div class="flex flex-col gap-1">
							<Skeleton class="h-4 w-16" />
							<Skeleton class="h-3 w-20" />
						</div>
					</Table.Cell>
					<Table.Cell><Skeleton class="h-5 w-16 rounded-full" /></Table.Cell>
					<Table.Cell><Skeleton class="h-4 w-24" /></Table.Cell>
					<Table.Cell><Skeleton class="h-5 w-28 rounded-md" /></Table.Cell>
					<Table.Cell><Skeleton class="h-4 w-24" /></Table.Cell>
					<Table.Cell><Skeleton class="h-4 w-24" /></Table.Cell>
					<Table.Cell><Skeleton class="h-4 w-full max-w-72" /></Table.Cell>
					<Table.Cell><Skeleton class="ms-auto size-7 rounded-md" /></Table.Cell>
				</Table.Row>
			{/each}
		{:else if logs.length === 0}
			<Table.Row>
				<Table.Cell colspan={COL_COUNT} class="p-0">
					<Empty.Root class="py-12">
						<Empty.Header>
							<Empty.Media variant="icon"><IconShieldLock /></Empty.Media>
							<Empty.Title>No audit logs found</Empty.Title>
							<Empty.Description>
								{hasFilters
									? 'No logs match the current search or filters.'
									: 'Audit trail events will appear here as they occur.'}
							</Empty.Description>
						</Empty.Header>
					</Empty.Root>
				</Table.Cell>
			</Table.Row>
		{:else}
			{#each logs as log (log.log_id)}
				<Table.Row
					class="cursor-pointer transition-colors hover:bg-muted/50"
					onclick={() => onViewDetails(log)}
				>
					<Table.Cell>
						<div class="flex flex-col">
							<span class="text-sm font-medium">{formatTime(log.timestamp)}</span>
							<span class="text-xs text-muted-foreground">{formatRelativeTime(log.timestamp)}</span>
						</div>
					</Table.Cell>
					<Table.Cell>
						<AuditLogSeverityBadge severity={log.severity_level} />
					</Table.Cell>
					<Table.Cell>
						{#if log.actor_id}
							<span class="text-sm">{actorNames[log.actor_id] ?? 'Unknown user'}</span>
						{:else}
							<span class="text-xs text-muted-foreground italic">System</span>
						{/if}
					</Table.Cell>
					<Table.Cell>
						{#if log.ip_address}
							<span class="rounded-md bg-muted px-2 py-0.5 font-mono text-xs">
								{log.ip_address}
							</span>
						{:else}
							<span class="text-xs text-muted-foreground">N/A</span>
						{/if}
					</Table.Cell>
					<Table.Cell>
						{#if log.ip_location}
							<span class="flex items-center gap-1.5 text-sm">
								<IconMapPin class="size-3.5 shrink-0 text-muted-foreground" />
								<span class="truncate">{log.ip_location}</span>
							</span>
						{:else}
							<span class="text-xs text-muted-foreground">
								{log.ip_address ? 'Unknown' : 'N/A'}
							</span>
						{/if}
					</Table.Cell>
					<Table.Cell>
						<span class="text-sm">{log.event_type}</span>
					</Table.Cell>
					<Table.Cell>
						<p class="max-w-[400px] truncate text-sm text-muted-foreground">
							{log.details}
						</p>
					</Table.Cell>
					<Table.Cell>
						<Button
							variant="ghost"
							size="icon"
							class="size-7"
							onclick={(e) => {
								e.stopPropagation();
								onViewDetails(log);
							}}
							aria-label="View details"
						>
							<IconEye />
						</Button>
					</Table.Cell>
				</Table.Row>
			{/each}
		{/if}
	</Table.Body>
</Table.Root>
