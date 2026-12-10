<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card/index.js';
	import Badge from '$lib/shadcn/components/ui/badge/badge.svelte';
	import {
		IconDatabase,
		IconCircleCheck,
		IconAlertCircle,
		IconCircleX,
		IconGauge
	} from '@tabler/icons-svelte';
	import type { DatabaseHealth } from '../types';
	import { getLatencyLevel } from '../helpers';
	import { LATENCY_LEVELS, STATUS_LEVEL_STYLES } from '../status-styles';
	import { formatBytes } from '$lib/utils/formatter';

	interface Props {
		db: DatabaseHealth;
	}

	let { db }: Props = $props();

	const statusMeta = $derived(
		{
			online: { label: 'Connected', level: 'ok' as const, Icon: IconCircleCheck },
			degraded: { label: 'Degraded', level: 'warn' as const, Icon: IconAlertCircle },
			offline: { label: 'Offline', level: 'bad' as const, Icon: IconCircleX }
		}[db.status]
	);

	const latency = $derived(getLatencyLevel(db.latencyMs));
	const latencyStyle = $derived(STATUS_LEVEL_STYLES[LATENCY_LEVELS[latency.level]]);
</script>

<Card.Root class="transition-shadow duration-300 hover:shadow-lg">
	<Card.Header>
		<div class="flex items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<IconDatabase class="size-5 text-muted-foreground" />
				<Card.Title class="text-base">Database</Card.Title>
			</div>
			<Badge variant="outline" class="{STATUS_LEVEL_STYLES[statusMeta.level].badge} gap-1.5">
				<statusMeta.Icon class="size-3.5" />
				{statusMeta.label}
			</Badge>
		</div>
		<Card.Description>
			{#if db.error}
				{db.error}
			{:else}
				Supabase PostgreSQL - query latency {db.latencyMs}ms
			{/if}
		</Card.Description>
	</Card.Header>

	{#if db.metrics}
		<Card.Content>
			<div class="grid grid-cols-2 gap-3 lg:grid-cols-3">
				<div class="flex flex-col gap-1.5 rounded-lg border p-3">
					<span class="text-xs font-medium text-muted-foreground">Database Size</span>
					<span class="text-xl font-semibold tabular-nums">
						{formatBytes(db.metrics.db_size_bytes)}
					</span>
				</div>
				<div class="flex flex-col gap-1.5 rounded-lg border p-3">
					<span class="text-xs font-medium text-muted-foreground">Active Connections</span>
					<span class="text-xl font-semibold tabular-nums">
						{db.metrics.active_connections}
					</span>
				</div>
				<div class="col-span-2 flex flex-col gap-1.5 rounded-lg border p-3 lg:col-span-1">
					<span class="text-xs font-medium text-muted-foreground">Cache Hit Ratio</span>
					<div class="flex items-end justify-between gap-2">
						<span class="text-xl font-semibold tabular-nums">
							{db.metrics.cache_hit_ratio}%
						</span>
					</div>
					<div class="h-1.5 overflow-hidden rounded-full bg-muted">
						<div
							class="h-full rounded-full bg-primary/80 transition-[width] duration-500"
							style="width: {Math.min(100, db.metrics.cache_hit_ratio)}%"
						></div>
					</div>
				</div>
			</div>
		</Card.Content>

		<Card.Footer class="pt-0">
			<div class="flex items-center gap-2 text-sm">
				<IconGauge class="size-4 text-muted-foreground" />
				<span class="text-muted-foreground">Server → DB latency:</span>
				<span class="font-medium tabular-nums {latencyStyle.text}">{db.latencyMs}ms</span>
				<Badge variant="outline" class="text-xs {latencyStyle.badge}">
					{latency.label}
				</Badge>
			</div>
		</Card.Footer>
	{/if}
</Card.Root>
