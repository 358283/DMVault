<script lang="ts">
	import { Building2, Globe, Trophy, User, Users } from '@lucide/svelte';
	import * as Table from '$lib/shadcn/components/ui/table';
	import { clientStatsHighlights } from '../analysis';
	import { REPORT_CHART_COLORS, type ClientStatsReport } from '../types';
	import ReportBarRows from './ReportBarRows.svelte';
	import ReportDocFooter from './ReportDocFooter.svelte';
	import ReportDocHeader from './ReportDocHeader.svelte';
	import ReportDonutChart from './ReportDonutChart.svelte';
	import ReportStatCard from './ReportStatCard.svelte';

	interface Props {
		report: ClientStatsReport;
		periodLabel: string;
		generatedAt: string;
	}

	let { report, periodLabel, generatedAt }: Props = $props();

	const totalClients = $derived(report.total_clients);
	const typeDonut = $derived([
		{
			label: 'Individual',
			value: report.individual_clients,
			color: REPORT_CHART_COLORS[0]
		},
		{ label: 'Company', value: report.company_clients, color: REPORT_CHART_COLORS[1] }
	]);

	const nationalityBars = $derived(
		report.nationalities.slice(0, 8).map((n, i) => ({
			label: n.nationality,
			value: n.clients,
			color: REPORT_CHART_COLORS[i % REPORT_CHART_COLORS.length]
		}))
	);

	const highlights = $derived(clientStatsHighlights(report));
</script>

<div class="space-y-6 rounded-lg border border-border/80 bg-card p-5 shadow-xs sm:p-6">
	<ReportDocHeader
		companyName={report.company.company_name}
		subtitle="Client Statistics Report"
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
				icon={Users}
				label="Total Clients"
				value={totalClients}
				tone="blue"
				subtitle="All registered clients"
			/>
			<ReportStatCard
				icon={User}
				label="Individual Clients"
				value={report.individual_clients}
				tone="emerald"
				subtitle="{totalClients > 0
					? ((report.individual_clients / totalClients) * 100).toFixed(0)
					: 0}% of total"
			/>
			<ReportStatCard
				icon={Building2}
				label="Company Clients"
				value={report.company_clients}
				tone="violet"
				subtitle="{totalClients > 0
					? ((report.company_clients / totalClients) * 100).toFixed(0)
					: 0}% of total"
			/>
		</div>
	</section>

	<!-- Client Type Distribution -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			Client Type Distribution
		</h3>
		<div class="rounded-lg border border-border/60 p-4">
			<ReportDonutChart data={typeDonut} centerLabel="Clients" />
		</div>
	</section>

	<!-- Nationality Ranking -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			Nationality Ranking
		</h3>
		<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
			<div class="rounded-lg border border-border/60 p-4">
				<p class="mb-3 text-xs font-medium text-muted-foreground">Top Nationalities</p>
				<ReportBarRows data={nationalityBars} />
			</div>
			<div class="overflow-hidden rounded-lg border border-border/60">
				<Table.Root>
					<Table.Header>
						<Table.Row class="bg-muted/50">
							<Table.Head class="w-14">Rank</Table.Head>
							<Table.Head>Nationality</Table.Head>
							<Table.Head class="text-right">Clients</Table.Head>
							<Table.Head class="text-right">%</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each report.nationalities as nat, i (nat.nationality)}
							<Table.Row>
								<Table.Cell class="text-muted-foreground">{i + 1}</Table.Cell>
								<Table.Cell class="font-medium">
									<span class="inline-flex items-center gap-1.5">
										<Globe class="size-3.5 text-muted-foreground" />
										{nat.nationality}
									</span>
								</Table.Cell>
								<Table.Cell class="text-right tabular-nums">{nat.clients}</Table.Cell>
								<Table.Cell class="text-right tabular-nums">
									{totalClients > 0 ? ((nat.clients / totalClients) * 100).toFixed(1) : '0.0'}%
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		</div>
	</section>

	<!-- Client Filing Ranking -->
	<section>
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-foreground uppercase">
			Client Filing Ranking
		</h3>
		<div class="overflow-hidden rounded-lg border border-border/60">
			<Table.Root>
				<Table.Header>
					<Table.Row class="bg-muted/50">
						<Table.Head class="w-16">Rank</Table.Head>
						<Table.Head>Client Name</Table.Head>
						<Table.Head>Type</Table.Head>
						<Table.Head class="text-right">Filings</Table.Head>
						<Table.Head class="text-right">% of Total</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each report.top_clients as client, i (client.name)}
						<Table.Row>
							<Table.Cell class="text-muted-foreground">
								<span class="inline-flex items-center gap-1.5">
									{#if i < 3}
										<Trophy
											class="size-3.5 {i === 0
												? 'text-amber-500'
												: i === 1
													? 'text-gray-400'
													: 'text-amber-700'}"
										/>
									{/if}
									{i + 1}
								</span>
							</Table.Cell>
							<Table.Cell class="font-medium">{client.name}</Table.Cell>
							<Table.Cell>
								<span
									class="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium {client.client_type ===
									'Individual'
										? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
										: 'bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400'}"
								>
									{client.client_type}
								</span>
							</Table.Cell>
							<Table.Cell class="text-right font-semibold tabular-nums">{client.filings}</Table.Cell
							>
							<Table.Cell class="text-right tabular-nums">
								{report.total_filings > 0
									? ((client.filings / report.total_filings) * 100).toFixed(1)
									: '0.0'}%
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	</section>

	<ReportDocFooter
		{highlights}
		companyName={report.company.company_name}
		contactInfo={report.company.contact_info}
		registeredAddress={report.company.registered_address}
	/>
</div>
