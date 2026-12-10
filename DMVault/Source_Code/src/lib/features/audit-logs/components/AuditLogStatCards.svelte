<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import {
		IconActivity,
		IconAlertCircle,
		IconAlertTriangle,
		IconInfoCircle
	} from '@tabler/icons-svelte';
	import type { AuditLogStats } from '../../../../routes/(admin)/audit-logs/+page.server';

	interface Props {
		stats: AuditLogStats;
	}

	const { stats }: Props = $props();
</script>

<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
	<Card.Root class="p-4">
		<div class="flex items-center justify-between">
			<span class="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
				Total Audit Events (24h)
			</span>
			<div class="flex size-8 items-center justify-center rounded-lg bg-muted">
				<IconActivity class="size-4 text-muted-foreground" />
			</div>
		</div>
		<div class="mt-3">
			<span class="text-2xl font-bold tracking-tight">{stats.total_events}</span>
			<p class="mt-1 text-xs text-muted-foreground">All system & file activity</p>
		</div>
	</Card.Root>

	<Card.Root class="p-4">
		<div class="flex items-center justify-between">
			<span class="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
				Security Alerts
			</span>
			<div class="flex size-8 items-center justify-center rounded-lg bg-destructive/10">
				<IconAlertCircle class="size-4 text-destructive" />
			</div>
		</div>
		<div class="mt-3">
			<span class="text-2xl font-bold tracking-tight text-destructive">{stats.security_alerts}</span
			>
			<p class="mt-1 text-xs text-muted-foreground">High severity / authentication risks</p>
		</div>
	</Card.Root>

	<Card.Root class="p-4">
		<div class="flex items-center justify-between">
			<span class="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
				System Warnings
			</span>
			<div class="flex size-8 items-center justify-center rounded-lg bg-amber-500/10">
				<IconAlertTriangle class="size-4 text-amber-500" />
			</div>
		</div>
		<div class="mt-3">
			<span class="text-2xl font-bold tracking-tight text-amber-600 dark:text-amber-400">
				{stats.system_warnings}
			</span>
			<p class="mt-1 text-xs text-muted-foreground">Configuration & recovery events</p>
		</div>
	</Card.Root>

	<Card.Root class="p-4">
		<div class="flex items-center justify-between">
			<span class="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
				Notice Alerts
			</span>
			<div class="flex size-8 items-center justify-center rounded-lg bg-emerald-500/10">
				<IconInfoCircle class="size-4 text-emerald-500" />
			</div>
		</div>
		<div class="mt-3">
			<span class="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
				{stats.verified_hashes}
			</span>
			<p class="mt-1 text-xs text-muted-foreground">Informational & routine activity</p>
		</div>
	</Card.Root>
</div>
