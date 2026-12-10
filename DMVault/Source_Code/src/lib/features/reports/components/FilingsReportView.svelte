<script lang="ts">
	import { BarChart3, FileText, PhilippinePeso } from '@lucide/svelte';
	import * as Table from '$lib/shadcn/components/ui/table';
	import { formatCurrency } from '$lib/utils/formatter';
	import { avgRevenuePerFiling, computeTypeBreakdown, filingsHighlights } from '../analysis';
	import { formatTrendMonth } from '../presets';
	import { formatCompactPeso, pctChange, REPORT_CHART_COLORS, type FilingsReport } from '../types';
	import ReportBarRows from './ReportBarRows.svelte';
	import ReportDocFooter from './ReportDocFooter.svelte';
	import ReportDocHeader from './ReportDocHeader.svelte';
	import ReportDonutChart from './ReportDonutChart.svelte';
	import ReportLineChart from './ReportLineChart.svelte';
	import ReportStatCard from './ReportStatCard.svelte';

	interface Props {
		report: FilingsReport;
		periodLabel: string;
		generatedAt: string;
		/** Caption under delta badges ("vs previous month" / "vs previous period"). */
		comparisonCaption: string;
	}

	let { report, periodLabel, generatedAt, comparisonCaption }: Props = $props();

	const totalFilings = $derived(report.current.total_filings);
	const totalRevenue = $derived(report.current.total_revenue);
	const prevFilings = $derived(report.previous.total_filings);
	const prevRevenue = $derived(report.previous.total_revenue);
	const avgRevenue = $derived(avgRevenuePerFiling(report));

	const filingsTrend = $derived(pctChange(totalFilings, prevFilings));
	const revenueTrend = $derived(pctChange(totalRevenue, prevRevenue));

	const breakdown = $derived(computeTypeBreakdown(report));
	const filingBars = $derived(
		breakdown.map((b, i) => ({
			label: b.name,
			value: b.filings,
			color: REPORT_CHART_COLORS[i % REPORT_CHART_COLORS.length]
		}))
	);
	const revenueDonut = $derived(
		breakdown.map((b, i) => ({
			label: b.name,
			value: Math.round(b.revenue),
			color: REPORT_CHART_COLORS[i % REPORT_CHART_COLORS.length]
		}))
	);

	const trendData = $derived(
		report.trend.map((t) => ({ label: formatTrendMonth(t.month), value: t.filings }))
	);

	const highlights = $derived(filingsHighlights(report));
</script>

<div class="space-y-6 rounded-lg border border-border/80 bg-card p-5 shadow-xs sm:p-6">
	<ReportDocHeader
		companyName={report.company.company_name}
		subtitle="Monthly Filing Report"
		{periodLabel}
		{generatedAt}
	/>

	<!-- Executive Summary -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			Executive Summary
		</h3>
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
			<ReportStatCard
				icon={FileText}
				label="Total Filings"
				value={totalFilings}
				tone="blue"
				delta={filingsTrend}
				deltaCaption={comparisonCaption}
			/>
			<ReportStatCard
				icon={PhilippinePeso}
				label="Total Revenue"
				value={formatCompactPeso(totalRevenue)}
				tone="emerald"
				delta={revenueTrend}
				deltaCaption={comparisonCaption}
			/>
			<ReportStatCard
				icon={BarChart3}
				label="Avg Revenue/Filing"
				value={formatCurrency(avgRevenue)}
				tone="violet"
				subtitle="Per application"
			/>
		</div>
	</section>

	<!-- Filing Breakdown by IP Type -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			Filing Breakdown by IP Type
		</h3>
		<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
			<div class="rounded-lg border border-border/60 p-4">
				<p class="mb-3 text-xs font-medium text-muted-foreground">Number of Filings</p>
				<ReportBarRows data={filingBars} />
			</div>
			<div class="rounded-lg border border-border/60 p-4">
				<p class="mb-3 text-xs font-medium text-muted-foreground">Revenue Distribution</p>
				<ReportDonutChart
					data={revenueDonut}
					centerValue={formatCompactPeso(totalRevenue)}
					centerLabel="Revenue"
				/>
			</div>
		</div>
	</section>

	<!-- Detailed Statistics -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			Detailed Statistics
		</h3>
		<div class="overflow-hidden rounded-lg border border-border/60">
			<Table.Root>
				<Table.Header>
					<Table.Row class="bg-muted/50">
						<Table.Head>IP Type</Table.Head>
						<Table.Head class="text-right">Filings</Table.Head>
						<Table.Head class="text-right">Revenue</Table.Head>
						<Table.Head class="text-right">Avg/Filing</Table.Head>
						<Table.Head class="text-right">% of Total</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each breakdown as row (row.name)}
						<Table.Row>
							<Table.Cell class="font-medium">{row.name}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{row.filings}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{formatCurrency(row.revenue)}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">
								{formatCurrency(row.filings > 0 ? row.revenue / row.filings : 0)}
							</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{row.sharePct.toFixed(1)}%</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
				<Table.Footer>
					<Table.Row class="font-semibold">
						<Table.Cell>Total</Table.Cell>
						<Table.Cell class="text-right tabular-nums">{totalFilings}</Table.Cell>
						<Table.Cell class="text-right tabular-nums">{formatCurrency(totalRevenue)}</Table.Cell>
						<Table.Cell class="text-right tabular-nums">{formatCurrency(avgRevenue)}</Table.Cell>
						<Table.Cell class="text-right tabular-nums">100%</Table.Cell>
					</Table.Row>
				</Table.Footer>
			</Table.Root>
		</div>
	</section>

	<!-- 6-Month Filing Trend -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			6-Month Filing Trend
		</h3>
		<div class="rounded-lg border border-border/60 p-4">
			<ReportLineChart data={trendData} seriesLabel="Total Filings" />
		</div>
	</section>

	<ReportDocFooter
		{highlights}
		companyName={report.company.company_name}
		contactInfo={report.company.contact_info}
		registeredAddress={report.company.registered_address}
	/>
</div>
