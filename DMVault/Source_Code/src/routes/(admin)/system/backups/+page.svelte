<script lang="ts">
	import type { PageProps } from './$types';
	import { untrack } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { IconCalendarRepeat, IconDatabaseExport } from '@tabler/icons-svelte';
	import BackupHistoryTable from '$lib/features/backups/components/BackupHistoryTable.svelte';
	import BackupScheduleCard from '$lib/features/backups/components/BackupScheduleCard.svelte';
	import BackupStatusBanner from '$lib/features/backups/components/BackupStatusBanner.svelte';
	import ManualBackupCard from '$lib/features/backups/components/ManualBackupCard.svelte';
	import RestoreCard from '$lib/features/backups/components/RestoreCard.svelte';
	import RestoreConfirmDialog from '$lib/features/backups/components/RestoreConfirmDialog.svelte';
	import { computeNextRun, scheduleSummary } from '$lib/features/backups/helpers';
	import { BackupsPageState } from './page.svelte';

	let { data }: PageProps = $props();

	// Seed the draft from the server row once, then re-sync on every fresh load
	// (post-save reload, polling invalidations) unless a draft edit is in progress.
	const pageState = new BackupsPageState(untrack(() => data.schedule));

	$effect(() => {
		const schedule = data.schedule;
		if (!untrack(() => pageState.scheduleDirty)) {
			pageState.syncFrom(schedule);
		}
	});

	const hasActiveJob = $derived(data.hasActiveJob);

	// Poll while a job is active; stop when it resolves.
	$effect(() => {
		if (!hasActiveJob) return;
		const interval = setInterval(() => invalidate('app:backups'), 30_000);
		return () => clearInterval(interval);
	});

	const lastLog = $derived(data.latestLog);

	// Live preview reacts to unsaved edits in the schedule card.
	const nextRun = $derived(computeNextRun(pageState.draft));
</script>

<svelte:head>
	<title>Backup & Recovery | DMVault IP Consultancy</title>
	<meta
		name="description"
		content="Automated backup schedule, manual snapshots, and disaster recovery."
	/>
</svelte:head>

<div class="space-y-8">
	<!-- Header -->
	<div
		class="flex flex-col justify-between gap-4 border-b border-border/50 pb-4 sm:flex-row sm:items-end"
	>
		<div class="space-y-1">
			<div class="flex items-center gap-2.5">
				<h2 class="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
					Backup & Recovery
				</h2>
				<IconDatabaseExport class="size-6 text-primary" />
			</div>
			<p class="text-xs text-muted-foreground sm:text-sm">
				Automated snapshots to Cloudflare R2, on-demand backups, and point-in-time recovery.
			</p>
		</div>
		<Badge variant="outline" class="gap-1.5 px-3 py-1.5">
			<IconCalendarRepeat class="size-3.5" />
			{data.schedule.enabled ? scheduleSummary(data.schedule) : 'Automation paused'}
		</Badge>
	</div>

	<!-- Last-run health -->
	<BackupStatusBanner {lastLog} />

	<!-- Controls -->
	<div class="grid items-stretch gap-6 lg:grid-cols-3">
		<BackupScheduleCard
			canManage={data.canManage}
			dirty={pageState.scheduleDirty}
			{nextRun}
			bind:frequency={pageState.frequency}
			bind:dayOfWeek={pageState.dayOfWeek}
			bind:dayOfMonth={pageState.dayOfMonth}
			bind:enabled={pageState.enabled}
			onSaved={() => pageState.markScheduleSaved()}
		/>
		<ManualBackupCard canManage={data.canManage} activeJob={hasActiveJob} />
		<RestoreCard
			snapshots={data.snapshots}
			canManage={data.canManage}
			onRequestRestore={(folder) => pageState.requestRestore(folder)}
		/>
	</div>

	<!-- Execution history -->
	<BackupHistoryTable
		logs={data.logs}
		page={data.pagination.page}
		pageCount={data.pagination.pageCount}
		totalCount={data.pagination.totalCount}
		pageSize={data.pagination.pageSize}
		onNavigate={(p) => pageState.goToPage(p)}
	/>
</div>

<RestoreConfirmDialog
	bind:open={pageState.restoreOpen}
	folder={pageState.restoreTarget}
	onCancel={() => pageState.closeRestore()}
/>
