<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card/index.js';
	import Badge from '$lib/shadcn/components/ui/badge/badge.svelte';
	import {
		IconChartBar,
		IconExternalLink,
		IconEye,
		IconUsers,
		IconWorld,
		IconDevices,
		IconLink,
		IconBrandWindows,
		IconFileDescription,
		IconGauge,
		IconKey
	} from '@tabler/icons-svelte';
	import type { VitalName, WebAnalyticsPayload } from '../types';
	import { formatVitalValue, rateVital, toSparkPoints, sparklinePath } from '../helpers';
	import { VITAL_RATING_STYLES } from '../status-styles';
	import AnalyticsBreakdownCard from './AnalyticsBreakdownCard.svelte';

	interface Props {
		analytics: WebAnalyticsPayload;
	}

	let { analytics }: Props = $props();

	const VITAL_ORDER: VitalName[] = ['LCP', 'INP', 'CLS', 'FCP', 'TTFB'];
	const VITAL_LABELS: Record<VitalName, string> = {
		LCP: 'Largest Contentful Paint',
		INP: 'Interaction to Next Paint',
		CLS: 'Cumulative Layout Shift',
		FCP: 'First Contentful Paint',
		TTFB: 'Time to First Byte'
	};

	// Users trend sparkline geometry
	const W = 560;
	const H = 64;
	const trendSeries = $derived(analytics.trend.map((p) => p.visitors as number | null));
	const trendGeom = $derived(toSparkPoints(trendSeries, W, H, 4));
	const trendPath = $derived(sparklinePath(trendSeries, trendGeom.points));
	const hasTrend = $derived(analytics.trend.length > 1);
</script>

<section class="space-y-4">
	<!-- Section header -->
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="flex items-center gap-2">
			<IconChartBar class="size-5 text-muted-foreground" />
			<h3 class="font-heading text-lg font-semibold tracking-tight">Site Analytics</h3>
			{#if analytics.configured && !analytics.error}
				<Badge variant="outline" class="text-xs">last {analytics.windowDays} days</Badge>
			{/if}
		</div>
		<a
			href="https://vercel.com/dashboard"
			target="_blank"
			rel="noopener noreferrer"
			class="flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
		>
			Open in Vercel <IconExternalLink class="size-3" />
		</a>
	</div>

	{#if !analytics.configured}
		<!-- Setup state: credentials not in .env yet -->
		<Card.Root class="border-dashed">
			<Card.Content class="flex flex-col items-start gap-3 py-6">
				<div class="flex items-center gap-2">
					<IconKey class="size-5 text-muted-foreground" />
					<Card.Title class="text-base">Connect Vercel Analytics</Card.Title>
				</div>
				<p class="max-w-2xl text-sm text-muted-foreground">
					User traffic, referrers, geography, devices, and Speed Insights vitals stream in once the
					Vercel REST API credentials are present. Add these to your environment (<code
						class="rounded bg-muted px-1 py-0.5 font-mono text-xs">.env</code
					> locally, Project → Environment Variables on Vercel):
				</p>
				<pre
					class="w-full overflow-x-auto rounded-lg border bg-muted/50 p-3 font-mono text-xs leading-relaxed">VERCEL_TOKEN=…            # vercel.com/account/tokens
VERCEL_PROJECT_ID=prj_…   # Project → Settings → General
VERCEL_TEAM_ID=team_…     # optional - team accounts only</pre>
				<p class="text-xs text-muted-foreground">
					Also enable <strong>Web Analytics</strong> and <strong>Speed Insights</strong> in the project's
					Vercel dashboard tabs - the tracking scripts are already injected app-wide.
				</p>
			</Card.Content>
		</Card.Root>
	{:else if analytics.error}
		<Card.Root class="border-destructive/30">
			<Card.Content class="py-6">
				<p class="text-sm text-destructive">Failed to load Vercel Analytics: {analytics.error}</p>
				<p class="mt-1 text-xs text-muted-foreground">
					Check the token's scope and that Web Analytics is enabled for the project.
				</p>
			</Card.Content>
		</Card.Root>
	{:else}
		<!-- Totals + trend -->
		<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
			<Card.Root class="transition-shadow duration-300 hover:shadow-lg">
				<Card.Header class="pb-2">
					<div class="flex items-center gap-2">
						<IconUsers class="size-4 text-muted-foreground" />
						<Card.Title class="text-sm font-medium">Users</Card.Title>
					</div>
					<Card.Description class="text-xs">Unique users · {analytics.windowDays}d</Card.Description
					>
				</Card.Header>
				<Card.Content>
					<span class="text-3xl font-semibold tabular-nums">
						{analytics.visitors?.toLocaleString() ?? 'N/A'}
					</span>
				</Card.Content>
			</Card.Root>

			<Card.Root class="transition-shadow duration-300 hover:shadow-lg">
				<Card.Header class="pb-2">
					<div class="flex items-center gap-2">
						<IconEye class="size-4 text-muted-foreground" />
						<Card.Title class="text-sm font-medium">Page Views</Card.Title>
					</div>
					<Card.Description class="text-xs"
						>Total page loads · {analytics.windowDays}d</Card.Description
					>
				</Card.Header>
				<Card.Content>
					<span class="text-3xl font-semibold tabular-nums">
						{analytics.pageviews?.toLocaleString() ?? 'N/A'}
					</span>
				</Card.Content>
			</Card.Root>

			<Card.Root class="transition-shadow duration-300 hover:shadow-lg">
				<Card.Header class="pb-2">
					<Card.Title class="text-sm font-medium">Daily Users</Card.Title>
					<Card.Description class="text-xs">Trend · {analytics.windowDays}d</Card.Description>
				</Card.Header>
				<Card.Content>
					{#if hasTrend}
						<svg
							viewBox="0 0 {W} {H}"
							class="h-16 w-full"
							role="img"
							aria-label="Daily users trend"
						>
							<polyline
								points={trendPath}
								fill="none"
								stroke="hsl(217, 91%, 60%)"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						</svg>
					{:else}
						<div class="flex h-16 items-center justify-center text-xs text-muted-foreground">
							Not enough traffic for a trend yet.
						</div>
					{/if}
				</Card.Content>
			</Card.Root>
		</div>

		<!-- Speed Insights vitals -->
		{#if analytics.vitals}
			<Card.Root class="transition-shadow duration-300 hover:shadow-lg">
				<Card.Header class="pb-3">
					<div class="flex items-center gap-2">
						<IconGauge class="size-4 text-muted-foreground" />
						<Card.Title class="text-sm font-medium">Speed Insights</Card.Title>
					</div>
					<Card.Description class="text-xs">
						Real-user web vitals at the 75th percentile · {analytics.windowDays}d
					</Card.Description>
				</Card.Header>
				<Card.Content>
					<div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
						{#each VITAL_ORDER as name (name)}
							{@const vital = analytics.vitals?.[name]}
							{@const rating = rateVital(name, vital?.p75 ?? null)}
							{@const styles = VITAL_RATING_STYLES[rating]}
							<div class="flex flex-col gap-1.5 rounded-lg border p-3" title={VITAL_LABELS[name]}>
								<div class="flex items-center justify-between">
									<span class="text-xs font-semibold">{name}</span>
									<Badge variant="outline" class="text-[10px] {styles.badge}">
										{rating === 'ni' ? 'Needs work' : rating === 'unknown' ? 'No data' : rating}
									</Badge>
								</div>
								<span class="text-xl font-semibold tabular-nums {styles.text}">
									{formatVitalValue(name, vital?.p75 ?? null)}
								</span>
								{#if vital?.good !== null && vital?.good !== undefined}
									<div class="flex h-1 overflow-hidden rounded-full bg-muted">
										<div class="h-full bg-emerald-500" style="width: {vital.good}%"></div>
										<div
											class="h-full bg-amber-500"
											style="width: {vital.needsImprovement ?? 0}%"
										></div>
										<div class="h-full bg-destructive" style="width: {vital.poor ?? 0}%"></div>
									</div>
								{/if}
							</div>
						{/each}
					</div>
				</Card.Content>
			</Card.Root>
		{/if}

		<!-- Breakdowns -->
		<div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
			<AnalyticsBreakdownCard
				title="Top Pages"
				description="Most visited routes"
				rows={analytics.pages}
				metric="pageviews"
			>
				{#snippet icon()}<IconFileDescription class="size-4" />{/snippet}
			</AnalyticsBreakdownCard>
			<AnalyticsBreakdownCard
				title="Referrers"
				description="Where users come from"
				rows={analytics.referrers}
				metric="visitors"
			>
				{#snippet icon()}<IconLink class="size-4" />{/snippet}
			</AnalyticsBreakdownCard>
			<AnalyticsBreakdownCard
				title="Countries"
				description="User geography"
				rows={analytics.countries}
				metric="visitors"
			>
				{#snippet icon()}<IconWorld class="size-4" />{/snippet}
			</AnalyticsBreakdownCard>
			<AnalyticsBreakdownCard
				title="Devices"
				description="Desktop, mobile & tablet"
				rows={analytics.devices}
				metric="visitors"
			>
				{#snippet icon()}<IconDevices class="size-4" />{/snippet}
			</AnalyticsBreakdownCard>
			<AnalyticsBreakdownCard
				title="Operating Systems"
				description="User platforms"
				rows={analytics.operatingSystems}
				metric="visitors"
			>
				{#snippet icon()}<IconBrandWindows class="size-4" />{/snippet}
			</AnalyticsBreakdownCard>
		</div>
	{/if}
</section>
