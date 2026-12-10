<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { navigating } from '$app/state';
	import { tick } from 'svelte';
	import type { PageProps } from './$types';
	import { ReportsPageState } from './page.svelte';
	import { Button } from '$lib/shadcn/components/ui/button';
	import * as Empty from '$lib/shadcn/components/ui/empty';
	import AuditReportView from '$lib/features/reports/components/AuditReportView.svelte';
	import ClientReportView from '$lib/features/reports/components/ClientReportView.svelte';
	import ClientStatsReportView from '$lib/features/reports/components/ClientStatsReportView.svelte';
	import ExportReportButton from '$lib/features/reports/components/ExportReportButton.svelte';
	import FilingsReportView from '$lib/features/reports/components/FilingsReportView.svelte';
	import ReportClientPicker from '$lib/features/reports/components/ReportClientPicker.svelte';
	import ReportLockedCard from '$lib/features/reports/components/ReportLockedCard.svelte';
	import ReportPeriodBar from '$lib/features/reports/components/ReportPeriodBar.svelte';
	import ReportTypeSelector from '$lib/features/reports/components/ReportTypeSelector.svelte';
	import { buildClientPdf } from '$lib/features/reports/pdf/client';
	import { buildClientsPdf } from '$lib/features/reports/pdf/clients';
	import { buildFilingsPdf } from '$lib/features/reports/pdf/filings';
	import { buildIntegrityPdf } from '$lib/features/reports/pdf/integrity';
	import { buildClientCsv } from '$lib/features/reports/csv/client';
	import { buildClientsCsv } from '$lib/features/reports/csv/clients';
	import { buildFilingsCsv } from '$lib/features/reports/csv/filings';
	import { buildIntegrityCsv } from '$lib/features/reports/csv/integrity';
	import {
		REPORT_TYPE_META,
		type ReportClientOption,
		type ReportExportFormat,
		type ReportType
	} from '$lib/features/reports/types';
	import { IconAlertCircle, IconReportAnalytics, IconUser } from '@tabler/icons-svelte';

	let { data }: PageProps = $props();

	const pageState = new ReportsPageState();

	// Same-route param changes keep the previous payload rendered - the dim +
	// "Updating report…" pill is the optimistic indicator until data swaps in.
	const isUpdating = $derived(navigating.to !== null);

	const hasData = $derived(
		(data.filters.report === 'filings' && data.filings !== null) ||
			(data.filters.report === 'clients' && data.clientStats !== null) ||
			(data.filters.report === 'integrity' && data.audit !== null) ||
			(data.filters.report === 'client' && data.clientReport !== null)
	);
	const canExport = $derived(data.canGenerate && hasData && !data.error && !isUpdating);

	const baseFilename = $derived(
		`${REPORT_TYPE_META[data.filters.report].pdfBaseName}_${data.periodLabel.replace(/[\s,–]/g, '_')}`
	);

	const selectedClient: ReportClientOption | null = $derived(data.clientReport?.client ?? null);

	let exportForm = $state<HTMLFormElement | null>(null);
	let exportFormat = $state<ReportExportFormat>('pdf');

	async function buildExport(format: ReportExportFormat): Promise<void> {
		const meta = {
			periodLabel: data.periodLabel,
			generatedAt: data.generatedAt,
			filename: baseFilename
		};
		const report = data.filters.report;
		if (report === 'filings' && data.filings) {
			await (format === 'pdf' ? buildFilingsPdf : buildFilingsCsv)(data.filings, meta);
		} else if (report === 'clients' && data.clientStats) {
			await (format === 'pdf' ? buildClientsPdf : buildClientsCsv)(data.clientStats, meta);
		} else if (report === 'integrity' && data.audit) {
			await (format === 'pdf' ? buildIntegrityPdf : buildIntegrityCsv)(data.audit, meta);
		} else if (report === 'client' && data.clientReport) {
			await (format === 'pdf' ? buildClientPdf : buildClientCsv)(data.clientReport, meta);
		} else {
			throw new Error('No report data available to export.');
		}
		// Audit trail (fire-and-forget; result intentionally unused)
		exportFormat = format;
		await tick();
		exportForm?.requestSubmit();
	}
</script>

<svelte:head>
	<title>Reports | DMVault IP Consultancy</title>
	<meta
		name="description"
		content="Generate filing, client statistics, and data integrity reports with configurable periods and PDF/CSV export."
	/>
</svelte:head>

<div class="flex flex-col gap-4">
	<!-- Header -->
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div class="flex flex-col gap-1">
			<h2 class="font-heading text-2xl font-bold tracking-tight">Reports</h2>
			<p class="text-sm text-muted-foreground">
				Business insights & compliance reporting. Pick a report, tune the period, export to PDF or
				CSV
			</p>
		</div>
		{#if data.canGenerate}
			<ExportReportButton onExport={buildExport} disabled={!canExport} />
		{/if}
	</div>

	<!-- Report type cards -->
	<ReportTypeSelector
		selected={data.filters.report}
		onselect={(type: ReportType) => pageState.selectReport(type)}
	/>

	<!-- Client Report subject picker -->
	{#if data.filters.report === 'client' && !data.clientLocked}
		<div class="rounded-lg border border-border/80 bg-card">
			<div class="flex flex-wrap items-center gap-2 p-3">
				<span
					class="inline-flex items-center gap-1.5 pr-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
				>
					<IconUser class="size-4" />
					Client
				</span>
				<div class="w-full sm:w-96">
					<ReportClientPicker
						selected={selectedClient}
						selectedId={data.filters.client}
						onSelect={(client) => pageState.selectClient(client?.client_id ?? null)}
					/>
				</div>
			</div>
		</div>
	{/if}

	<!-- Period presets + pickers -->
	<ReportPeriodBar
		preset={data.filters.preset}
		month={data.filters.month}
		from={data.filters.from}
		to={data.filters.to}
		monthOptions={data.monthOptions}
		updating={isUpdating}
		onSelectPreset={(preset) =>
			pageState.selectPreset(preset, {
				newestMonthKey: data.monthOptions[0]?.value ?? '',
				range: data.range
			})}
		onSelectMonth={(key) => pageState.selectMonth(key)}
		onCustomRange={(from, to) => pageState.setCustomRange(from, to)}
	/>

	<!-- Live preview -->
	{#if data.error}
		<div class="rounded-lg border border-border/80 bg-card">
			<Empty.Root class="py-16">
				<Empty.Header>
					<Empty.Media variant="icon"><IconAlertCircle /></Empty.Media>
					<Empty.Title>Failed to generate report</Empty.Title>
					<Empty.Description>{data.error}</Empty.Description>
				</Empty.Header>
				<Empty.Content>
					<Button variant="outline" size="sm" onclick={() => invalidate('db:reports')}>
						Try Again
					</Button>
				</Empty.Content>
			</Empty.Root>
		</div>
	{:else if data.filters.report === 'client' && data.clientLocked}
		<ReportLockedCard
			title="Restricted report"
			description="The Client Report contains a specific client's application and billing data and requires the clients.view permission. Contact a System Administrator to request access."
		/>
	{:else if data.filters.report === 'integrity' && data.auditLocked}
		<ReportLockedCard
			title="Restricted report"
			description="The Data Integrity & Security report contains sensitive audit data and requires the audit_logs.view permission. Contact a System Administrator to request access."
		/>
	{:else}
		<div
			class="transition-opacity duration-200 {isUpdating ? 'pointer-events-none opacity-60' : ''}"
			aria-busy={isUpdating}
		>
			{#if data.filters.report === 'filings' && data.filings}
				<FilingsReportView
					report={data.filings}
					periodLabel={data.periodLabel}
					generatedAt={data.generatedAt}
					comparisonCaption={data.comparisonCaption}
				/>
			{:else if data.filters.report === 'clients' && data.clientStats}
				<ClientStatsReportView
					report={data.clientStats}
					periodLabel={data.periodLabel}
					generatedAt={data.generatedAt}
				/>
			{:else if data.filters.report === 'integrity' && data.audit}
				<AuditReportView
					report={data.audit}
					periodLabel={data.periodLabel}
					generatedAt={data.generatedAt}
				/>
			{:else if data.filters.report === 'client' && data.clientReport}
				<ClientReportView
					report={data.clientReport}
					periodLabel={data.periodLabel}
					generatedAt={data.generatedAt}
				/>
			{:else if data.filters.report === 'client' && data.clientMissing}
				<div class="rounded-lg border border-dashed bg-muted/20">
					<Empty.Root class="py-16">
						<Empty.Header>
							<Empty.Media variant="icon"><IconUser /></Empty.Media>
							<Empty.Title>Choose a client</Empty.Title>
							<Empty.Description>
								Select a client from the picker above to generate their portfolio, billing, and
								deadline report.
							</Empty.Description>
						</Empty.Header>
					</Empty.Root>
				</div>
			{:else}
				<div class="rounded-lg border border-dashed bg-muted/20">
					<Empty.Root class="py-16">
						<Empty.Header>
							<Empty.Media variant="icon"><IconReportAnalytics /></Empty.Media>
							<Empty.Title>No report data</Empty.Title>
							<Empty.Description>
								Select a report type and period to generate the report.
							</Empty.Description>
						</Empty.Header>
					</Empty.Root>
				</div>
			{/if}
		</div>
	{/if}
</div>

<!-- Hidden enhanced form: fires the Generated Report audit entry after PDF/CSV export -->
<form
	method="POST"
	action="?/logExport"
	use:enhance={() => {
		// Audit ping only - no page update/invalidation needed.
		return async () => {};
	}}
	bind:this={exportForm}
	class="hidden"
	aria-hidden="true"
>
	<input type="hidden" name="report" value={data.filters.report} />
	<input type="hidden" name="period" value={data.periodLabel} />
	<input type="hidden" name="format" value={exportFormat} />
	{#if data.filters.report === 'client' && data.filters.client}
		<input type="hidden" name="client" value={data.filters.client} />
	{/if}
</form>
