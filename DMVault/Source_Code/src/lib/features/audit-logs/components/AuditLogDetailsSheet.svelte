<script lang="ts">
	import * as Sheet from '$lib/shadcn/components/ui/sheet';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import AuditLogSeverityBadge from './AuditLogSeverityBadge.svelte';
	import AuditLogDiffViewer from './AuditLogDiffViewer.svelte';
	import BlockIpDialog from './BlockIpDialog.svelte';
	import { formatDate, formatTime } from '$lib/utils/formatter';
	import { normalizeIp } from '$lib/utils/ip';
	import { IconBan, IconMapPin, IconMaximize, IconUser, IconWorld } from '@tabler/icons-svelte';
	import type { AuditLog } from '../types';

	interface Props {
		log: AuditLog | null;
		open: boolean;
		/** actor_id -> display name, resolved server-side (includes archived actors). */
		actorNames: Record<string, string>;
		canBlockIp: boolean;
		blockedIps: string[];
		canViewUsers: boolean;
	}

	let {
		log,
		open = $bindable(false),
		actorNames,
		canBlockIp,
		blockedIps,
		canViewUsers
	}: Props = $props();

	let blockDialogOpen = $state(false);

	const APPLICATION_EVENTS = ['Added Application', 'Edited Application', 'Submitted Application'];

	/**
	 * Extracts an application UUID or number from the log details text
	 * for direct linking to the application page.
	 */
	const applicationLink = $derived.by(() => {
		if (!log || !APPLICATION_EVENTS.includes(log.event_type)) return null;
		const uuidMatch = log.details.match(
			/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i
		);
		if (uuidMatch) return `/application/${uuidMatch[1]}`;
		const appNumMatch = log.details.match(/(?:application\s*#?\s*|app\s*#?\s*)(\S+)/i);
		if (appNumMatch) return `/application/${appNumMatch[1]}`;
		return null;
	});

	const actorName = $derived.by(() => {
		if (!log?.actor_id) return null;
		return actorNames[log.actor_id] ?? 'Unknown user';
	});

	const isBlocked = $derived.by(() => {
		if (!log?.ip_address) return false;
		const target = normalizeIp(log.ip_address);
		return blockedIps.some((ip) => normalizeIp(ip) === target);
	});

	// Closing the sheet must not leave its portaled confirmation dialog open.
	$effect(() => {
		if (!open) blockDialogOpen = false;
	});
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="right" class="overflow-y-auto sm:max-w-md">
		{#if log === null}
			<Sheet.Header>
				<Sheet.Title class="sr-only">Audit Log Details</Sheet.Title>
			</Sheet.Header>
			<div class="flex h-full items-center justify-center">
				<p class="text-muted-foreground">No log selected</p>
			</div>
		{:else}
			<Sheet.Header>
				<div class="flex items-start justify-between gap-2">
					<div class="flex flex-col gap-1.5">
						<Sheet.Title>Audit Log Details</Sheet.Title>
						<Sheet.Description class="flex items-center gap-2">
							<AuditLogSeverityBadge severity={log.severity_level} />
							<span class="text-xs">
								{formatTime(log.timestamp)} · {formatDate(log.timestamp)}
							</span>
						</Sheet.Description>
					</div>
					{#if applicationLink}
						<Button
							variant="outline"
							size="sm"
							href={applicationLink}
							data-sveltekit-preload-data="off"
						>
							<IconMaximize data-icon="inline-start" /> View Application
						</Button>
					{/if}
				</div>
			</Sheet.Header>

			<div class="flex flex-col gap-6 px-4 pb-8">
				<section>
					<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
						Details
					</h3>
					<div class="rounded-lg bg-muted/50 p-3">
						<p class="text-sm leading-relaxed">{log.details}</p>
					</div>
				</section>

				{#if log.changes && Object.keys(log.changes).length > 0}
					<Separator />
					<section>
						<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
							Changes
						</h3>
						<AuditLogDiffViewer changes={log.changes} eventType={log.event_type} />
					</section>
				{/if}

				<Separator />

				<section>
					<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
						Actor
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						<div>
							<dt class="text-muted-foreground">User</dt>
							<dd class="font-medium">
								{#if actorName}
									{actorName}
								{:else}
									<span class="text-muted-foreground italic">System</span>
								{/if}
							</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Role</dt>
							<dd class="font-medium">
								{#if log.user_profiles?.role}
									<Badge variant="secondary">{log.user_profiles.role}</Badge>
								{:else}
									<span class="text-muted-foreground">N/A</span>
								{/if}
							</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">IP Address</dt>
							<dd class="flex items-center gap-1.5 font-medium">
								{#if log.ip_address}
									<IconWorld class="size-3.5 text-muted-foreground" />
									<span class="font-mono text-xs">{log.ip_address}</span>
								{:else}
									<span class="text-muted-foreground">N/A</span>
								{/if}
							</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Location</dt>
							<dd class="flex items-center gap-1.5 font-medium">
								{#if log.ip_location}
									<IconMapPin class="size-3.5 text-muted-foreground" />
									<span>{log.ip_location}</span>
								{:else}
									<span class="text-muted-foreground">
										{log.ip_address ? 'Unknown' : 'N/A'}
									</span>
								{/if}
							</dd>
						</div>
					</dl>
				</section>

				<Separator />

				<section>
					<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
						Metadata
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						<div>
							<dt class="text-muted-foreground">Event Type</dt>
							<dd class="font-medium">{log.event_type}</dd>
						</div>
					</dl>
				</section>

				<Separator />

				<section>
					<h3 class="mb-3 text-sm font-semibold tracking-wider text-muted-foreground uppercase">
						Actions
					</h3>
					<div class="flex flex-wrap items-center gap-2">
						{#if log.actor_id && canViewUsers}
							<Button
								variant="outline"
								size="sm"
								href={`/users/${log.actor_id}`}
								data-sveltekit-preload-data="off"
							>
								<IconUser data-icon="inline-start" /> View Account
							</Button>
						{/if}
						{#if canBlockIp && log.ip_address}
							{#if isBlocked}
								<Badge variant="destructive">Blocked</Badge>
								<Button variant="outline" size="sm" disabled>IP Blocked</Button>
							{:else}
								<Button variant="destructive" size="sm" onclick={() => (blockDialogOpen = true)}>
									<IconBan data-icon="inline-start" /> Block IP Address
								</Button>
							{/if}
						{/if}
					</div>
				</section>
			</div>

			<BlockIpDialog bind:open={blockDialogOpen} {log} {actorName} />
		{/if}
	</Sheet.Content>
</Sheet.Root>
