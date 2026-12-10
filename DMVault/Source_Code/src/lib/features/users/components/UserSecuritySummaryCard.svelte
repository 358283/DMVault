<script lang="ts">
	import type { UserActivityGroups, UserProfileDetail } from '../types';
	import { formatRelativeTime } from '../profile';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import {
		IconActivity,
		IconClock,
		IconFile,
		IconKey,
		IconLock,
		IconLogin
	} from '@tabler/icons-svelte';
	import { formatDate } from '$lib/utils/formatter';

	interface Props {
		user: UserProfileDetail;
		/** Null when the viewer lacks audit_logs.view (locked state). */
		activity: UserActivityGroups | null;
		activityHref: string;
	}

	let { user, activity, activityHref }: Props = $props();

	const recent = $derived(activity?.all.slice(0, 5) ?? []);
</script>

<div class="rounded-xl border bg-card p-6 text-card-foreground shadow-sm">
	<!-- Card Header -->
	<div class="flex items-center justify-between border-b pb-4">
		<div class="flex items-center gap-3">
			<div
				class="flex size-9 items-center justify-center rounded-lg border bg-muted text-foreground"
			>
				<IconActivity class="size-4 text-primary" />
			</div>
			<div>
				<h2 class="text-base font-bold text-foreground">Recent Activity & Security Summary</h2>
				<p class="text-xs text-muted-foreground">Compliance snapshot for this account</p>
			</div>
		</div>
		{#if activity}
			<Button variant="outline" size="sm" href={activityHref} class="h-8 text-xs font-medium">
				View all
			</Button>
		{/if}
	</div>

	<div class="mt-6 space-y-5">
		{#if activity === null}
			<!-- Locked: viewer lacks audit_logs.view -->
			<div class="flex items-start gap-3 rounded-lg border bg-muted/40 p-4">
				<IconLock class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
				<div>
					<p class="text-sm font-medium text-foreground">Audit trail restricted</p>
					<p class="text-xs text-muted-foreground">
						You need the <span class="font-semibold">View Audit Logs</span> permission to inspect this
						account's sign-ins and operations.
					</p>
				</div>
			</div>
		{:else}
			<!-- Stat row: last login · key events · vault -->
			<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
				<div class="rounded-lg border bg-muted/40 p-4">
					<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
						<IconLogin class="size-3.5" />
						<span>Last Login</span>
					</div>
					<p class="mt-1.5 text-sm font-semibold text-foreground">
						{activity.lastLogin ? formatRelativeTime(activity.lastLogin.timestamp) : 'Never'}
					</p>
					{#if activity.lastLogin}
						<p class="mt-0.5 text-[11px] text-muted-foreground">
							{formatDate(activity.lastLogin.timestamp)}
							{#if activity.lastLogin.ip_address}
								· {activity.lastLogin.ip_address}
							{/if}
						</p>
					{/if}
				</div>

				<div class="rounded-lg border bg-muted/40 p-4">
					<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
						<IconKey class="size-3.5" />
						<span>Key Events</span>
					</div>
					<p class="mt-1.5 text-sm font-semibold text-foreground">
						{activity.keyEvents.length} recorded
					</p>
					{#if activity.keyEvents[0]}
						<p class="mt-0.5 text-[11px] text-muted-foreground">
							Latest {formatRelativeTime(activity.keyEvents[0].timestamp)}
						</p>
					{/if}
				</div>

				<div class="rounded-lg border bg-muted/40 p-4">
					<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
						<IconLock class="size-3.5" />
						<span>Encryption Vault</span>
					</div>
					<p class="mt-1.5 text-sm font-semibold text-foreground">
						{user.has_secret ? 'Keys initialized' : 'Pending setup'}
					</p>
					<p class="mt-0.5 text-[11px] text-muted-foreground">
						{user.has_secret ? 'Recovery key confirmed' : 'Bootstrap not completed'}
					</p>
				</div>
			</div>

			<!-- Recent operations feed -->
			<div>
				<h3 class="mb-3 text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
					Latest Operations
				</h3>
				{#if recent.length === 0}
					<p class="text-sm text-muted-foreground italic">No recorded activity yet.</p>
				{:else}
					<ul class="divide-y rounded-lg border">
						{#each recent as entry (entry.log_id)}
							<li class="flex items-center gap-3 p-3">
								<div
									class="flex size-7 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground"
								>
									{#if entry.event_type === 'Logged In'}
										<IconLogin class="size-3.5" />
									{:else if entry.event_type === 'GENERATE_ENCRYPTION_KEYS'}
										<IconKey class="size-3.5" />
									{:else}
										<IconFile class="size-3.5" />
									{/if}
								</div>
								<div class="min-w-0 flex-1">
									<p class="truncate text-xs font-medium text-foreground">{entry.details}</p>
									<p class="text-[11px] text-muted-foreground">
										{entry.event_type} · {formatRelativeTime(entry.timestamp)}
									</p>
								</div>
								{#if entry.severity_level !== 'neutral'}
									<Badge variant="outline" class="shrink-0 text-[10px] uppercase">
										{entry.severity_level}
									</Badge>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</div>

			<!-- Document ops counter -->
			<div class="flex items-center gap-2 text-xs text-muted-foreground">
				<IconClock class="size-3.5" />
				<span>
					{activity.documentOps.length} document operation{activity.documentOps.length === 1
						? ''
						: 's'} in the retained audit window
				</span>
			</div>
		{/if}
	</div>
</div>
