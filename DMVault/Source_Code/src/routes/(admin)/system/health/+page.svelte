<script lang="ts">
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconHeartbeat } from '@tabler/icons-svelte';
	import type { PageProps } from './$types';
	import { SystemHealthPageState } from './page.svelte';
	import { buildTrendSeries } from '$lib/features/system/helpers';
	import HealthToolbar from '$lib/features/system/components/HealthToolbar.svelte';
	import HealthTrendCard from '$lib/features/system/components/HealthTrendCard.svelte';
	import DatabaseHealthCard from '$lib/features/system/components/DatabaseHealthCard.svelte';
	import StorageHealthCard from '$lib/features/system/components/StorageHealthCard.svelte';
	import PlatformStatusCard from '$lib/features/system/components/PlatformStatusCard.svelte';
	import AnalyticsSection from '$lib/features/system/components/AnalyticsSection.svelte';

	let { data }: PageProps = $props();

	const pageState = new SystemHealthPageState();

	// Start/stop the auto-poll ticker with the page's lifecycle.
	$effect(() => pageState.start());

	// Ingest every fresh server payload into the live overlay (deduped inside).
	$effect(() => {
		const db = data.health.database;
		pageState.ingest(
			data.health.checkedAt,
			db.status === 'offline' ? null : db.latencyMs,
			db.metrics?.active_connections ?? null
		);
	});

	const now = $derived(Date.now());
	const range = $derived(pageState.trendRange);
	const samples = $derived(range === '24h' ? data.health.trends.hours24 : data.health.trends.days7);

	const latencySeries = $derived(
		buildTrendSeries({
			samples,
			live: pageState.liveSamples,
			range,
			now,
			pick: (s) => s.query_latency_ms,
			pickLive: (s) => s.queryLatencyMs
		})
	);
	const connectionsSeries = $derived(
		buildTrendSeries({
			samples,
			live: pageState.liveSamples,
			range,
			now,
			pick: (s) => s.active_connections,
			pickLive: (s) => s.activeConnections
		})
	);
	const pingSeries = $derived(
		buildTrendSeries({
			samples,
			live: pageState.liveSamples,
			range,
			now,
			pick: (s) => s.api_ping_ms,
			pickLive: (s) => s.apiPingMs
		})
	);

	const latestLivePing = $derived(
		[...pageState.liveSamples].reverse().find((s) => s.apiPingMs !== null)?.apiPingMs ?? null
	);
</script>

<svelte:head>
	<title>System Health | DMVault IP Consultancy</title>
	<meta
		name="description"
		content="Live infrastructure status, platform uptime, trend diagnostics, and site analytics."
	/>
</svelte:head>

<div class="space-y-8">
	<!-- Header + live controls -->
	<div class="relative">
		<div
			class="flex flex-col justify-between gap-4 border-b border-border/50 pb-4 sm:flex-row sm:items-end"
		>
			<div class="space-y-1">
				<div class="flex items-center gap-2.5">
					<h2 class="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
						System Health
					</h2>
					<IconHeartbeat class="size-6 text-primary" />
				</div>
				<p class="text-xs text-muted-foreground sm:text-sm">
					Live infrastructure status, platform uptime, trend diagnostics, and site analytics.
				</p>
			</div>
			<HealthToolbar {pageState} />
		</div>
		<!-- Countdown to next auto-refresh -->
		<div class="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden rounded-full" aria-hidden="true">
			<div
				class="h-full bg-primary/60 transition-[width] duration-1000 ease-linear {pageState.autoPoll
					? ''
					: 'opacity-0'}"
				style="width: {pageState.autoPoll ? pageState.progress * 100 : 0}%"
			></div>
		</div>
	</div>

	<!-- Infrastructure row -->
	<div class="grid grid-cols-1 gap-6 lg:grid-cols-3">
		<div class="lg:col-span-2">
			<DatabaseHealthCard db={data.health.database} />
		</div>
		<StorageHealthCard
			usedBytes={data.health.database.metrics?.storage_size_bytes ?? 0}
			totalFiles={data.health.database.metrics?.total_files_count ?? 0}
		/>
	</div>

	<!-- Trends -->
	<section class="space-y-4">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div>
				<h3 class="font-heading text-lg font-semibold tracking-tight">Diagnostics Trends</h3>
				<p class="text-xs text-muted-foreground">
					15-minute cron probes{pageState.liveSamples.length > 1 ? ' + live auto-poll overlay' : ''} -
					correlate slowdowns with latency spikes and connection saturation.
				</p>
			</div>
			<div class="flex overflow-hidden rounded-md border text-xs">
				{#each ['24h', '7d'] as const as r (r)}
					<Button
						variant={pageState.trendRange === r ? 'default' : 'ghost'}
						size="sm"
						class="h-7 rounded-none px-3 text-xs"
						onclick={() => (pageState.trendRange = r)}
					>
						{r === '24h' ? '24 Hours' : '7 Days'}
					</Button>
				{/each}
			</div>
		</div>
		<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
			<HealthTrendCard
				title="Query Latency"
				description="Server → DB metrics round trip"
				series={latencySeries}
				unit="ms"
				current={data.health.database.status === 'offline' ? null : data.health.database.latencyMs}
			/>
			<HealthTrendCard
				title="Active DB Connections"
				description="Postgres connection pool"
				series={connectionsSeries}
				unit="count"
				color="hsl(142, 71%, 45%)"
				current={data.health.database.metrics?.active_connections ?? null}
			/>
			<HealthTrendCard
				title="API Ping RTT"
				description="Browser/Edge → API baseline"
				series={pingSeries}
				unit="ms"
				color="hsl(262, 83%, 58%)"
				current={latestLivePing}
			/>
		</div>
	</section>

	<!-- Platform status -->
	<div class="grid grid-cols-1 gap-6 md:grid-cols-2">
		<PlatformStatusCard platform={data.health.platforms.vercel} />
		<PlatformStatusCard platform={data.health.platforms.supabase} />
	</div>

	<!-- Vercel Analytics + Speed Insights -->
	<AnalyticsSection analytics={data.analytics} />
</div>
