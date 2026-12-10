<script lang="ts">
	import {
		Building2,
		CalendarClock,
		FileText,
		Globe,
		Mail,
		PhilippinePeso,
		Phone,
		User,
		Wallet
	} from '@lucide/svelte';
	import * as Table from '$lib/shadcn/components/ui/table';
	import { getClientDisplayName } from '$lib/features/clients/types';
	import { formatCurrency, formatDate } from '$lib/utils/formatter';
	import { clientReportHighlights } from '../analysis';
	import { formatTrendMonth } from '../presets';
	import { formatCompactPeso, REPORT_CHART_COLORS, type ClientReport } from '../types';
	import ReportBarRows from './ReportBarRows.svelte';
	import ReportDocFooter from './ReportDocFooter.svelte';
	import ReportDocHeader from './ReportDocHeader.svelte';
	import ReportLineChart from './ReportLineChart.svelte';
	import ReportStatCard from './ReportStatCard.svelte';

	interface Props {
		report: ClientReport;
		periodLabel: string;
		generatedAt: string;
	}

	let { report, periodLabel, generatedAt }: Props = $props();

	const client = $derived(report.client);
	const clientName = $derived(getClientDisplayName(client));
	const typeLabel = $derived(client.is_individual ? 'Individual' : 'Company');

	const typeBars = $derived(
		report.current.by_type.map((t, i) => ({
			label: t.name,
			value: t.filings,
			color: REPORT_CHART_COLORS[i % REPORT_CHART_COLORS.length]
		}))
	);
	const statusBars = $derived(
		report.current.by_status.map((s, i) => ({
			label: s.status,
			value: s.count,
			color: REPORT_CHART_COLORS[i % REPORT_CHART_COLORS.length]
		}))
	);
	const trendData = $derived(
		report.trend.map((t) => ({ label: formatTrendMonth(t.month), value: t.filings }))
	);
	const highlights = $derived(clientReportHighlights(report));
</script>

<div class="space-y-6 rounded-lg border border-border/80 bg-card p-5 shadow-xs sm:p-6">
	<ReportDocHeader
		companyName={report.company.company_name}
		subtitle="Client Report"
		{periodLabel}
		{generatedAt}
	/>

	<!-- Client Profile -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			Client Profile
		</h3>
		<div class="rounded-lg border border-border/60 p-4">
			<div class="flex flex-wrap items-start justify-between gap-3">
				<div class="flex min-w-0 items-center gap-3">
					<div
						class="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-muted text-foreground"
					>
						{#if client.is_individual}
							<User class="size-4 text-primary" />
						{:else}
							<Building2 class="size-4 text-primary" />
						{/if}
					</div>
					<div class="min-w-0">
						<p class="truncate font-heading text-base font-bold text-foreground">
							{clientName}
						</p>
						<p class="text-xs text-muted-foreground">{typeLabel}</p>
					</div>
				</div>
				<span
					class="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium {client.is_individual
						? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
						: 'bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400'}"
				>
					{typeLabel}
				</span>
			</div>

			<div class="mt-4 grid grid-cols-1 gap-2 text-xs text-muted-foreground sm:grid-cols-2">
				{#if client.email}
					<p class="flex items-center gap-1.5">
						<Mail class="size-3.5" />
						{client.email}
					</p>
				{/if}
				{#if client.mobile_number}
					<p class="flex items-center gap-1.5">
						<Phone class="size-3.5" />
						{client.mobile_number}
					</p>
				{/if}
				{#if client.nationality}
					<p class="flex items-center gap-1.5">
						<Globe class="size-3.5" />
						{client.nationality}
					</p>
				{/if}
				{#if !client.is_individual && client.tin}
					<p class="flex items-center gap-1.5">
						<FileText class="size-3.5" />
						TIN: {client.tin}
					</p>
				{/if}
				{#if !client.is_individual && client.business_style}
					<p class="flex items-center gap-1.5">
						<Building2 class="size-3.5" />
						{client.business_style}
					</p>
				{/if}
				{#if client.registered_address}
					<p class="flex items-center gap-1.5 sm:col-span-2">
						<Globe class="size-3.5" />
						{client.registered_address}
					</p>
				{/if}
			</div>
		</div>
	</section>
	<!-- Executive Summary -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			Executive Summary
		</h3>
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
			<ReportStatCard
				icon={FileText}
				label="Total Filings"
				value={report.current.total_filings}
				tone="blue"
				subtitle="In the selected period"
			/>
			<ReportStatCard
				icon={PhilippinePeso}
				label="Total Fees"
				value={formatCompactPeso(report.current.total_fees)}
				tone="emerald"
				subtitle="Application fees"
			/>
			<ReportStatCard
				icon={Wallet}
				label="Total Invoiced"
				value={formatCompactPeso(report.billing.total_invoiced)}
				tone="violet"
				subtitle="{report.billing.invoice_count} invoice{report.billing.invoice_count === 1
					? ''
					: 's'}"
			/>
			<ReportStatCard
				icon={PhilippinePeso}
				label="Outstanding Balance"
				value={formatCompactPeso(report.billing.outstanding_balance)}
				tone="amber"
				subtitle="Open receivables"
			/>
		</div>
	</section>

	<!-- Filing Breakdown -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			Filing Breakdown
		</h3>
		<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
			<div class="rounded-lg border border-border/60 p-4">
				<p class="mb-3 text-xs font-medium text-muted-foreground">By IP Type</p>
				<ReportBarRows data={typeBars} />
			</div>
			<div class="rounded-lg border border-border/60 p-4">
				<p class="mb-3 text-xs font-medium text-muted-foreground">By Status</p>
				<ReportBarRows data={statusBars} />
			</div>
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

	<!-- Billing Summary -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			Billing Summary
		</h3>
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
			<ReportStatCard
				icon={Wallet}
				label="Total Invoiced"
				value={formatCurrency(report.billing.total_invoiced)}
				tone="violet"
				subtitle="Issued in period"
			/>
			<ReportStatCard
				icon={PhilippinePeso}
				label="Total Paid"
				value={formatCurrency(report.billing.total_paid)}
				tone="emerald"
				subtitle="Payments in period"
			/>
			<ReportStatCard
				icon={PhilippinePeso}
				label="Outstanding Balance"
				value={formatCurrency(report.billing.outstanding_balance)}
				tone="amber"
				subtitle="Open receivables"
			/>
		</div>
	</section>

	<!-- Deadlines -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			Deadlines in Period
		</h3>
		<div class="overflow-hidden rounded-lg border border-border/60">
			{#if report.deadlines.length > 0}
				<Table.Root>
					<Table.Header>
						<Table.Row class="bg-muted/50">
							<Table.Head>Application</Table.Head>
							<Table.Head>Type</Table.Head>
							<Table.Head>Status</Table.Head>
							<Table.Head class="text-right">Deadline</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each report.deadlines as d (d.application_id)}
							<Table.Row>
								<Table.Cell class="min-w-0">
									<p class="truncate font-medium">{d.title_of_invention}</p>
									<p class="text-xs text-muted-foreground">
										{d.application_number ?? 'N/A'}
									</p>
								</Table.Cell>
								<Table.Cell>{d.type_of_invention}</Table.Cell>
								<Table.Cell>{d.status}</Table.Cell>
								<Table.Cell class="text-right tabular-nums">
									<span class="inline-flex items-center gap-1">
										<CalendarClock class="size-3.5 text-muted-foreground" />
										{formatDate(d.deadline)}
									</span>
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			{:else}
				<div class="flex flex-col items-center justify-center gap-1 py-10 text-center">
					<CalendarClock class="size-5 text-muted-foreground" />
					<p class="text-sm font-medium text-foreground">No deadlines in this period</p>
					<p class="text-xs text-muted-foreground">
						Application deadlines falling within the selected period appear here.
					</p>
				</div>
			{/if}
		</div>
	</section>

	<ReportDocFooter
		{highlights}
		companyName={report.company.company_name}
		contactInfo={report.company.contact_info}
		registeredAddress={report.company.registered_address}
	/>
</div>
