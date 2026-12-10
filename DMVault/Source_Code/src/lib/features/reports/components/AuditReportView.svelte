<script lang="ts">
	import { Activity, AlertTriangle, ShieldCheck, Users } from '@lucide/svelte';
	import * as Table from '$lib/shadcn/components/ui/table';
	import { auditHighlights } from '../analysis';
	import { formatTrendMonth } from '../presets';
	import {
		REPORT_CHART_COLORS,
		SEVERITY_COLORS,
		SEVERITY_LABELS,
		type AuditReport
	} from '../types';
	import ReportBarRows from './ReportBarRows.svelte';
	import ReportDocFooter from './ReportDocFooter.svelte';
	import ReportDocHeader from './ReportDocHeader.svelte';
	import ReportDonutChart from './ReportDonutChart.svelte';
	import ReportLineChart from './ReportLineChart.svelte';
	import ReportStatCard from './ReportStatCard.svelte';

	interface Props {
		report: AuditReport;
		periodLabel: string;
		generatedAt: string;
	}

	let { report, periodLabel, generatedAt }: Props = $props();

	const severityDonut = $derived(
		(['danger', 'warning', 'notice', 'neutral'] as const)
			.map((sev) => ({
				label: SEVERITY_LABELS[sev],
				value:
					sev === 'danger'
						? report.danger_events
						: sev === 'warning'
							? report.warning_events
							: sev === 'notice'
								? report.notice_events
								: report.neutral_events,
				color: SEVERITY_COLORS[sev]
			}))
			.filter((d) => d.value > 0)
	);

	const eventBars = $derived(
		report.by_event_type.slice(0, 8).map((e, i) => ({
			label: e.event,
			value: e.count,
			color: REPORT_CHART_COLORS[i % REPORT_CHART_COLORS.length]
		}))
	);

	const trendData = $derived(
		report.trend.map((t) => ({ label: formatTrendMonth(t.month), value: t.events }))
	);

	const highlights = $derived(auditHighlights(report));

	function formatAlertTime(iso: string): string {
		return new Date(iso).toLocaleString('en-US', {
			month: 'short',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit',
			hour12: true
		});
	}
</script>

<div class="space-y-6 rounded-lg border border-border/80 bg-card p-5 shadow-xs sm:p-6">
	<ReportDocHeader
		companyName={report.company.company_name}
		subtitle="Data Integrity & Security Report"
		{periodLabel}
		{generatedAt}
	/>

	<!-- Executive Summary -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			Executive Summary
		</h3>
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
			<ReportStatCard
				icon={Activity}
				label="Total Audit Events"
				value={report.total_events}
				tone="blue"
				subtitle="In selected period"
			/>
			<ReportStatCard
				icon={AlertTriangle}
				label="Danger Events"
				value={report.danger_events}
				tone="red"
				subtitle={report.total_events > 0
					? `${((report.danger_events / report.total_events) * 100).toFixed(1)}% of total`
					: 'No events'}
			/>
			<ReportStatCard
				icon={ShieldCheck}
				label="Warning Events"
				value={report.warning_events}
				tone="amber"
				subtitle={report.total_events > 0
					? `${((report.warning_events / report.total_events) * 100).toFixed(1)}% of total`
					: 'No events'}
			/>
			<ReportStatCard
				icon={Users}
				label="Active Users"
				value={report.unique_users}
				tone="violet"
				subtitle="Users with logged activity"
			/>
		</div>
	</section>

	<!-- Event Analysis -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			Event Analysis
		</h3>
		<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
			<div class="rounded-lg border border-border/60 p-4">
				<p class="mb-3 text-xs font-medium text-muted-foreground">Severity Distribution</p>
				<ReportDonutChart
					data={severityDonut}
					centerValue={report.total_events}
					centerLabel="Events"
				/>
			</div>
			<div class="rounded-lg border border-border/60 p-4">
				<p class="mb-3 text-xs font-medium text-muted-foreground">Event Types</p>
				<ReportBarRows data={eventBars} />
			</div>
		</div>
	</section>

	<!-- Event Type Statistics -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			Event Type Statistics
		</h3>
		<div class="overflow-hidden rounded-lg border border-border/60">
			<Table.Root>
				<Table.Header>
					<Table.Row class="bg-muted/50">
						<Table.Head>Event Type</Table.Head>
						<Table.Head class="text-right">Count</Table.Head>
						<Table.Head class="text-right">% of Total</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each report.by_event_type as row (row.event)}
						<Table.Row>
							<Table.Cell class="font-medium">{row.event}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{row.count}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">
								{report.total_events > 0
									? ((row.count / report.total_events) * 100).toFixed(1)
									: '0.0'}%
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
				<Table.Footer>
					<Table.Row class="font-semibold">
						<Table.Cell>Total</Table.Cell>
						<Table.Cell class="text-right tabular-nums">{report.total_events}</Table.Cell>
						<Table.Cell class="text-right tabular-nums">100%</Table.Cell>
					</Table.Row>
				</Table.Footer>
			</Table.Root>
		</div>
	</section>

	<!-- User Activity Ranking -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			User Activity Ranking
		</h3>
		<div class="overflow-hidden rounded-lg border border-border/60">
			<Table.Root>
				<Table.Header>
					<Table.Row class="bg-muted/50">
						<Table.Head class="w-14">Rank</Table.Head>
						<Table.Head>User</Table.Head>
						<Table.Head>Role</Table.Head>
						<Table.Head class="text-right">Events</Table.Head>
						<Table.Head class="text-right">% of Total</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each report.top_users as user, i (user.name + i)}
						<Table.Row>
							<Table.Cell class="text-muted-foreground">{i + 1}</Table.Cell>
							<Table.Cell class="font-medium">{user.name}</Table.Cell>
							<Table.Cell>
								<span
									class="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs font-medium"
								>
									{user.role}
								</span>
							</Table.Cell>
							<Table.Cell class="text-right font-semibold tabular-nums">{user.events}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">
								{report.total_events > 0
									? ((user.events / report.total_events) * 100).toFixed(1)
									: '0.0'}%
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	</section>

	<!-- Security Alerts -->
	{#if report.security_alerts.length > 0}
		<section>
			<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
				Security Alerts
			</h3>
			<div class="overflow-hidden rounded-lg border border-red-200 dark:border-red-900/50">
				<Table.Root>
					<Table.Header>
						<Table.Row class="bg-red-50/50 dark:bg-red-950/20">
							<Table.Head>Timestamp</Table.Head>
							<Table.Head>Severity</Table.Head>
							<Table.Head>Event</Table.Head>
							<Table.Head>Details</Table.Head>
							<Table.Head>IP Address</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each report.security_alerts as alert (alert.timestamp + alert.event_type)}
							<Table.Row>
								<Table.Cell class="text-xs whitespace-nowrap tabular-nums">
									{formatAlertTime(alert.timestamp)}
								</Table.Cell>
								<Table.Cell>
									<span
										class="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium {alert.severity ===
										'danger'
											? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
											: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'}"
									>
										{SEVERITY_LABELS[alert.severity] ?? alert.severity}
									</span>
								</Table.Cell>
								<Table.Cell class="font-medium">{alert.event_type}</Table.Cell>
								<Table.Cell class="max-w-60 truncate text-xs text-muted-foreground">
									{alert.details}
								</Table.Cell>
								<Table.Cell>
									{#if alert.ip_address}
										<span
											class="inline-flex items-center rounded-md bg-muted px-2 py-0.5 font-mono text-xs"
										>
											{alert.ip_address}
										</span>
									{:else}
										<span class="text-muted-foreground">N/A</span>
									{/if}
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		</section>
	{/if}

	<!-- 6-Month Audit Trail Trend -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			6-Month Audit Trail Trend
		</h3>
		<div class="rounded-lg border border-border/60 p-4">
			<ReportLineChart data={trendData} seriesLabel="Audit Events" color="hsl(262, 83%, 58%)" />
		</div>
	</section>

	<ReportDocFooter
		{highlights}
		companyName={report.company.company_name}
		contactInfo={report.company.contact_info}
		registeredAddress={report.company.registered_address}
	/>
</div>
