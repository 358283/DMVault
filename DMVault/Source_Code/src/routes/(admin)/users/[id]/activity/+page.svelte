<script lang="ts">
	import type { PageProps } from './$types';
	import { formatRelativeTime } from '$lib/features/users/profile';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { IconActivity, IconFile, IconKey, IconLock, IconLogin } from '@tabler/icons-svelte';
	import { formatDate } from '$lib/utils/formatter';
	import { cn } from '$lib/shadcn/utils.js';

	let { data }: PageProps = $props();

	const SEVERITY_CLASS: Record<string, string> = {
		notice: 'border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400',
		warning: 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400',
		danger: 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400',
		neutral: ''
	};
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
				<h2 class="text-base font-bold text-foreground">Activity & Audit Log</h2>
				<p class="text-xs text-muted-foreground">This account's recorded actions, newest first</p>
			</div>
		</div>
		{#if data.activity}
			<Badge variant="secondary" class="text-xs">
				{data.activity.all.length} entr{data.activity.all.length === 1 ? 'y' : 'ies'}
			</Badge>
		{/if}
	</div>

	<div class="mt-6">
		{#if data.activity === null}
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
		{:else if data.activity.all.length === 0}
			<div class="rounded-lg border bg-muted/40 p-6 text-center">
				<p class="text-sm font-medium text-foreground">No recorded activity</p>
				<p class="mt-1 text-xs text-muted-foreground">
					This account hasn't performed any audited actions yet.
				</p>
			</div>
		{:else}
			<ul class="divide-y rounded-lg border">
				{#each data.activity.all as entry (entry.log_id)}
					<li class="flex items-start gap-3 p-4">
						<div
							class="flex size-8 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground"
						>
							{#if entry.event_type === 'Logged In'}
								<IconLogin class="size-4" />
							{:else if entry.event_type === 'GENERATE_ENCRYPTION_KEYS'}
								<IconKey class="size-4" />
							{:else}
								<IconFile class="size-4" />
							{/if}
						</div>
						<div class="min-w-0 flex-1">
							<div class="flex flex-wrap items-center gap-2">
								<span class="text-sm font-semibold text-foreground">{entry.event_type}</span>
								{#if entry.severity_level !== 'neutral'}
									<Badge
										variant="outline"
										class={cn('text-[10px] uppercase', SEVERITY_CLASS[entry.severity_level])}
									>
										{entry.severity_level}
									</Badge>
								{/if}
							</div>
							<p class="mt-0.5 text-sm break-words text-muted-foreground">{entry.details}</p>
							<p class="mt-1 text-[11px] text-muted-foreground">
								{formatDate(entry.timestamp)} · {formatRelativeTime(entry.timestamp)}
								{#if entry.ip_address}
									· from {entry.ip_address}
								{/if}
							</p>
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</div>
