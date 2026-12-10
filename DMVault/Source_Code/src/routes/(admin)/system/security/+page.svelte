<script lang="ts">
	import type { PageProps } from './$types';
	import { invalidate } from '$app/navigation';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconRefresh, IconShieldLock } from '@tabler/icons-svelte';
	import BlockedIpTable from '$lib/features/security/components/BlockedIpTable.svelte';
	import FileIntegrityFindingsTable from '$lib/features/security/components/FileIntegrityFindingsTable.svelte';
	import FileIntegrityInvestigationDialog from '$lib/features/security/components/FileIntegrityInvestigationDialog.svelte';
	import UnblockIpDialog from '$lib/features/security/components/UnblockIpDialog.svelte';
	import { SecurityPageState } from './page.svelte';

	let { data }: PageProps = $props();

	const pageState = new SecurityPageState();
	let refreshing = $state(false);

	async function refresh(): Promise<void> {
		refreshing = true;
		await invalidate('app:security');
		refreshing = false;
	}
</script>

<svelte:head>
	<title>Security | DMVault IP Consultancy</title>
	<meta
		name="description"
		content="Investigate file integrity findings and manage blocked IP addresses."
	/>
</svelte:head>

<div class="space-y-8">
	<div
		class="flex flex-col justify-between gap-4 border-b border-border/50 pb-4 sm:flex-row sm:items-end"
	>
		<div class="space-y-1">
			<div class="flex items-center gap-2.5">
				<h2 class="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
					Security
				</h2>
				<IconShieldLock class="size-6 text-primary" />
			</div>
			<p class="text-xs text-muted-foreground sm:text-sm">
				Investigate file integrity findings and manage IP addresses blocked from DMVault.
			</p>
		</div>
		<Button variant="outline" size="sm" onclick={refresh} disabled={refreshing}>
			<IconRefresh class={refreshing ? 'size-4 animate-spin' : 'size-4'} />
			Refresh
		</Button>
	</div>

	<FileIntegrityFindingsTable
		findings={data.findings}
		loadError={data.findingsError}
		canRunScan={data.canRunScan}
		onInvestigate={(finding) => pageState.requestInvestigation(finding)}
		onRetry={refresh}
	/>

	<BlockedIpTable
		entries={data.entries}
		loadError={data.loadError}
		canUnban={data.canUnban}
		onUnblock={(entry) => pageState.requestUnblock(entry)}
		onRetry={refresh}
	/>
</div>

<FileIntegrityInvestigationDialog
	finding={pageState.investigationTarget}
	canQuarantine={data.canQuarantine}
	canRestore={data.canRestore}
	canResolve={data.canResolve}
	canLiveCheck={data.canLiveCheck}
	backupSnapshots={data.backupSnapshots}
	onClose={() => pageState.closeInvestigation()}
/>

<UnblockIpDialog
	entry={pageState.unblockTarget}
	submitting={pageState.submitting}
	onSubmittingChange={(submitting) => (pageState.submitting = submitting)}
	onUnblocked={() => pageState.closeUnblock()}
	onCancel={() => pageState.closeUnblock()}
/>
