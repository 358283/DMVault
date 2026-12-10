<script lang="ts">
	import { Button } from '$lib/shadcn/components/ui/button';
	import { RefreshCw } from '@lucide/svelte';
	import MonthlyRevenueCard from '$lib/features/dashboard/components/MonthlyRevenueCard.svelte';
	import WeeklyDeadlineChart from '$lib/features/dashboard/components/WeeklyDeadlineChart.svelte';
	import CombinedActiveOverdueCard from '$lib/features/dashboard/components/CombinedActiveOverdueCard.svelte';
	import RadialInventionChart from '$lib/features/dashboard/components/RadialInventionChart.svelte';
	import InventionClassificationChart from '$lib/features/dashboard/components/InventionClassificationChart.svelte';
	import ApplicationInspectModal from '$lib/features/dashboard/components/ApplicationInspectModal.svelte';
	import { DashboardPageState } from './page.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const pageState = new DashboardPageState();
</script>

<svelte:head>
	<title>Operational Dashboard | DMVault IP Consultancy</title>
	<meta
		name="description"
		content="High-level operational overview, application filing deadlines, active dockets, revenue metrics, and urgent compliance warnings."
	/>
</svelte:head>

<div class="space-y-6">
	<!-- System Heading & Refresh Toolbar -->
	<div
		class="flex flex-col justify-between gap-4 border-b border-border/50 pb-4 sm:flex-row sm:items-end"
	>
		<div class="space-y-1">
			<div class="flex items-center gap-2.5">
				<h2 class="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
					IP Consultancy Management System
				</h2>
			</div>
			<p class="text-xs text-muted-foreground sm:text-sm">
				Operational overview, application filing deadlines, active dockets and revenue metrics.
			</p>
		</div>

		<!-- Manual Refresh Control -->
		<div class="flex shrink-0 items-center gap-3">
			<span class="font-mono text-xs text-muted-foreground">
				Updated: {pageState.lastRefreshedTime}
			</span>
			<Button
				variant="outline"
				size="sm"
				disabled={pageState.isRefreshing}
				onclick={() => pageState.handleManualRefresh()}
				class="gap-2 border-border/80 text-xs shadow-xs hover:border-primary/40"
			>
				<RefreshCw
					class={`size-3.5 ${pageState.isRefreshing ? 'animate-spin text-primary' : ''}`}
				/>
				{pageState.isRefreshing ? 'Refreshing Data...' : 'Manual Refresh'}
			</Button>
		</div>
	</div>

	<!-- BENTO GRID (3 Rows x 3 Columns) -->
	<div class="grid grid-cols-1 gap-6 md:grid-cols-3">
		<!-- ROW 1 (Top Row): 3 Columns Width -> Monthly Revenue & Daily Earnings -->
		<div class="col-span-1 md:col-span-3">
			<MonthlyRevenueCard stats={data.revenueStats} />
		</div>

		<!-- ROW 2 Column 1: Weekly Filing Deadline Breakdown -->
		<div class="col-span-1 md:col-span-1">
			<WeeklyDeadlineChart deadlines={data.applicationStats.weekly_deadlines} />
		</div>

		<!-- ROW 2 Columns 2 & 3: Combined Card (Active IP & Overdue Cases with Switcher Button Inside) -->
		<div class="col-span-1 md:col-span-2">
			<CombinedActiveOverdueCard
				applications={data.applicationStats.cases}
				onSelectApplication={(app) => pageState.handleInspectApp(app)}
			/>
		</div>

		<!-- ROW 3 Columns 1 & 2: New Applications Filed This Month (Radial Invention Chart) -->
		<div class="col-span-1 md:col-span-2">
			<RadialInventionChart inventionStats={data.applicationStats.new_this_month} />
		</div>

		<!-- ROW 3 Column 3: Active Portfolio Invention Distribution Chart -->
		<div class="col-span-1 md:col-span-1">
			<InventionClassificationChart classifications={data.applicationStats.active_portfolio} />
		</div>
	</div>

	<!-- Modal for Application Inspection -->
	<ApplicationInspectModal
		bind:open={pageState.isInspectModalOpen}
		application={pageState.selectedApplication}
	/>
</div>
