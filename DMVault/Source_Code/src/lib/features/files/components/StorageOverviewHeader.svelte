<script lang="ts">
	import { HardDrive, ShieldCheck, ShieldAlert, ShieldQuestion, Loader2 } from '@lucide/svelte';
	import { formatBytes, formatRelativeTime } from '$lib/utils/formatter';
	import { scanHasIssues, type FileIntegrityScan } from '../types';

	interface Props {
		storageSizeBytes: number;
		totalFilesCount: number;
		/** Most recent integrity scan run; null when the scanner has never run. */
		latestScan: FileIntegrityScan | null;
		/** Opens the scan history dialog (the Files Scanned card is clickable). */
		onOpenScanHistory: () => void;
	}

	let { storageSizeBytes, totalFilesCount, latestScan, onOpenScanHistory }: Props = $props();

	// 100 GB default quota in bytes (100 * 1024^3)
	const TOTAL_QUOTA_BYTES = 100 * 1024 * 1024 * 1024;

	let percentageUsed = $derived(
		Math.min(100, Math.max(1, Math.round((storageSizeBytes / TOTAL_QUOTA_BYTES) * 100)))
	);

	let formattedUsed = $derived(formatBytes(storageSizeBytes));
	let formattedQuota = $derived(formatBytes(TOTAL_QUOTA_BYTES));

	let hasScan = $derived(latestScan !== null);
	let scanRunning = $derived(latestScan?.status === 'running');
	let scanFailed = $derived(latestScan?.status === 'failed');
	let withIssues = $derived(latestScan !== null && scanHasIssues(latestScan));

	/** Status pill in the top-right of the Files Scanned card. */
	let scanBadge = $derived.by(() => {
		if (!hasScan)
			return {
				label: 'Awaiting Scan',
				class: 'border-border/60 bg-muted/60 text-muted-foreground'
			};
		if (scanRunning)
			return { label: 'Scanning…', class: 'border-sky-500/30 bg-sky-500/10 text-sky-400' };
		if (scanFailed)
			return {
				label: 'Scan Failed',
				class: 'border-destructive/30 bg-destructive/10 text-destructive'
			};
		if (withIssues)
			return {
				label: 'Issues Found',
				class: 'border-destructive/30 bg-destructive/10 text-destructive'
			};
		return {
			label: 'All Verified',
			class: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
		};
	});
</script>

<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
	<!-- Storage Utilized Card -->
	<div
		class="relative flex flex-col justify-between rounded-xl border border-border/60 bg-card p-5 shadow-xs transition-colors"
	>
		<div class="flex items-start justify-between">
			<span class="text-sm font-medium text-muted-foreground">Storage Utilized</span>
			<div
				class="flex size-9 items-center justify-center rounded-lg border border-border/40 bg-muted/40 text-muted-foreground"
			>
				<HardDrive class="size-4.5" />
			</div>
		</div>

		<div class="mt-4 flex items-baseline justify-between">
			<div class="flex items-baseline gap-2">
				<span class="text-3xl font-extrabold tracking-tight text-foreground">{percentageUsed}%</span
				>
				<span class="text-sm font-medium text-muted-foreground">Storage Used</span>
			</div>
			<span
				class="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-400"
			>
				Healthy Limit
			</span>
		</div>

		<div class="mt-4 space-y-2">
			<div class="h-2 w-full overflow-hidden rounded-full bg-muted/60">
				<div
					class="h-full rounded-full bg-emerald-500 transition-all duration-500 ease-out"
					style="width: {percentageUsed}%"
				></div>
			</div>
			<p class="text-xs font-medium text-muted-foreground">
				{formattedUsed} of {formattedQuota} allocated
			</p>
		</div>
	</div>

	<!-- Files Scanned Card (click opens the scan history dialog) -->
	<button
		type="button"
		class="relative flex cursor-pointer flex-col justify-between rounded-xl border border-border/60 bg-card p-5 text-left shadow-xs transition-colors hover:border-border hover:bg-accent/40"
		onclick={onOpenScanHistory}
		aria-label="Open integrity scan history"
	>
		<div class="flex items-start justify-between">
			<span class="text-sm font-medium text-muted-foreground">Files Scanned</span>
			<div
				class="flex size-9 items-center justify-center rounded-lg border {withIssues || scanFailed
					? 'border-destructive/20 bg-destructive/10 text-destructive'
					: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-400'}"
			>
				{#if scanRunning}
					<Loader2 class="size-4.5 animate-spin" />
				{:else if !hasScan}
					<ShieldQuestion class="size-4.5" />
				{:else if withIssues || scanFailed}
					<ShieldAlert class="size-4.5" />
				{:else}
					<ShieldCheck class="size-4.5" />
				{/if}
			</div>
		</div>

		<div class="mt-4 flex items-baseline justify-between">
			<div class="flex items-baseline gap-2">
				<span class="text-3xl font-extrabold tracking-tight text-foreground"
					>{latestScan ? latestScan.files_total : totalFilesCount}</span
				>
				<span class="text-sm font-medium text-muted-foreground"
					>{latestScan ? 'Files Checked' : 'Encrypted Files'}</span
				>
			</div>
			<span
				class="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold {scanBadge.class}"
			>
				{scanBadge.label}
			</span>
		</div>

		<div class="mt-6">
			{#if hasScan && latestScan}
				<p class="text-xs font-medium text-muted-foreground">
					{#if scanRunning}
						Scan in progress. started {formatRelativeTime(latestScan.started_at)}
					{:else if scanFailed}
						Scan failed {formatRelativeTime(latestScan.started_at)}. tap to view details
					{:else}
						{latestScan.files_verified} verified · {latestScan.files_mismatched} mismatched · {latestScan.files_missing}
						missing - {formatRelativeTime(latestScan.started_at)}
					{/if}
				</p>
			{:else}
				<p class="text-xs font-medium text-muted-foreground">
					Daily integrity scan has not run yet. tap to view scan history
				</p>
			{/if}
		</div>
	</button>
</div>
