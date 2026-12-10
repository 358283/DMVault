<script lang="ts">
	/**
	 * Scan history dialog: lists recent storage integrity scan runs (written by
	 * the daily GitHub Actions scanner) and expands each run into its per-file
	 * results. Reads go through the browser client (RLS: files.view). The
	 * "Run Scan Now" button dispatches the workflow via the runScanNow action.
	 */
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import {
		IconChevronDown,
		IconPlayerPlay,
		IconRefresh,
		IconShieldSearch,
		IconLoader2
	} from '@tabler/icons-svelte';
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Skeleton } from '$lib/shadcn/components/ui/skeleton';
	import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
	import { formatBytes, formatDate, formatRelativeTime, formatTime } from '$lib/utils/formatter';
	import {
		FileIntegrityScanSchema,
		FileIntegrityScanResultSchema,
		SCAN_RESULT_STATUS_LABELS,
		scanHasIssues,
		type FileIntegrityScan,
		type FileIntegrityScanResult,
		type ScanResultStatus
	} from '../types';

	interface Props {
		open: boolean;
		onClose: () => void;
	}

	let { open = $bindable(false), onClose }: Props = $props();

	const PAGE_SIZE = 20;

	let scans = $state<FileIntegrityScan[]>([]);
	let loading = $state(false);
	let loadingMore = $state(false);
	let hasMore = $state(false);
	let expandedScanId = $state<string | null>(null);
	let resultsByScan = $state<Record<string, FileIntegrityScanResult[] | 'loading'>>({});
	let triggering = $state(false);

	// Closed dialogs keep no state. Reopening reloads from the top.
	$effect(() => {
		if (open) {
			loadScans(true);
		} else {
			scans = [];
			expandedScanId = null;
			resultsByScan = {};
			hasMore = false;
		}
	});

	function handleOpenChange(isOpen: boolean): void {
		open = isOpen;
		if (!isOpen) onClose();
	}

	/** Fetches one page of runs; `reset` replaces the list, otherwise appends. */
	async function loadScans(reset: boolean): Promise<void> {
		if (reset) {
			loading = true;
		} else {
			loadingMore = true;
		}
		const from = reset ? 0 : scans.length;
		const { data, error } = await createBrowserSupabaseClient()
			.schema('api')
			.from('file_integrity_scans')
			.select('*')
			.order('started_at', { ascending: false })
			.range(from, from + PAGE_SIZE - 1);

		loading = false;
		loadingMore = false;

		if (error) {
			toast.error('Failed to load scan history.');
			return;
		}
		const parsed = (data ?? [])
			.map((row) => FileIntegrityScanSchema.safeParse(row))
			.filter((r) => r.success)
			.map((r) => r.data);
		scans = reset ? parsed : [...scans, ...parsed];
		hasMore = (data ?? []).length === PAGE_SIZE;
	}

	/** Issues first, then baseline-less, then verified, stable within a run. */
	const STATUS_RANK: Record<ScanResultStatus, number> = {
		mismatch: 0,
		missing: 1,
		error: 2,
		no_baseline: 3,
		verified: 4
	};

	async function toggleScan(scanId: string): Promise<void> {
		if (expandedScanId === scanId) {
			expandedScanId = null;
			return;
		}
		expandedScanId = scanId;
		if (resultsByScan[scanId]) return;

		resultsByScan = { ...resultsByScan, [scanId]: 'loading' };
		const { data, error } = await createBrowserSupabaseClient()
			.schema('api')
			.from('file_integrity_scan_results')
			.select('*')
			.eq('scan_id', scanId);

		const parsed = error
			? []
			: (data ?? [])
					.map((row) => FileIntegrityScanResultSchema.safeParse(row))
					.filter((r) => r.success)
					.map((r) => r.data)
					.sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status]);
		if (error) toast.error('Failed to load scan results.');
		resultsByScan = { ...resultsByScan, [scanId]: parsed };
	}

	function runBadgeClass(scan: FileIntegrityScan): string {
		if (scan.status === 'running') return 'border-sky-500/30 bg-sky-500/10 text-sky-400';
		if (scan.status === 'failed') return 'border-destructive/30 bg-destructive/10 text-destructive';
		if (scanHasIssues(scan)) return 'border-destructive/30 bg-destructive/10 text-destructive';
		return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400';
	}

	function runBadgeLabel(scan: FileIntegrityScan): string {
		if (scan.status === 'running') return 'Running';
		if (scan.status === 'failed') return 'Failed';
		return scanHasIssues(scan) ? 'Issues Found' : 'All Verified';
	}

	function resultBadgeClass(status: ScanResultStatus): string {
		if (status === 'verified') return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400';
		if (status === 'mismatch') return 'border-destructive/30 bg-destructive/10 text-destructive';
		if (status === 'no_baseline') return 'border-border/60 bg-muted/60 text-muted-foreground';
		return 'border-amber-500/30 bg-amber-500/10 text-amber-400';
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="flex max-h-[85vh] flex-col overflow-hidden sm:max-w-2xl">
		<Dialog.Header>
			<div class="flex items-center gap-3">
				<div
					class="flex size-10 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-400"
				>
					<IconShieldSearch class="size-5" />
				</div>
				<div>
					<Dialog.Title class="text-lg font-bold">Integrity Scan History</Dialog.Title>
					<Dialog.Description class="text-xs text-muted-foreground">
						Daily ciphertext verification of every non-archived stored file
					</Dialog.Description>
				</div>
			</div>
		</Dialog.Header>

		<div class="flex items-center justify-between gap-2 border-b pb-3">
			<p class="text-xs text-muted-foreground">
				{scans.length} run{scans.length === 1 ? '' : 's'} shown · history kept for 90 days
			</p>
			<div class="flex items-center gap-2">
				<Button
					variant="ghost"
					size="sm"
					disabled={loading || loadingMore}
					onclick={() => loadScans(true)}
				>
					<IconRefresh data-icon="inline-start" class={loading ? 'animate-spin' : ''} />
					Refresh
				</Button>
				<form
					method="POST"
					action="?/runScanNow"
					use:enhance={() => {
						triggering = true;
						return async ({ result }) => {
							triggering = false;
							if (result.type === 'success') {
								toast.success('Integrity scan dispatched. Results appear here in a few minutes.');
							} else if (result.type === 'failure') {
								const err = (result.data as { scanError?: string })?.scanError;
								toast.error(err || 'Failed to trigger the integrity scan.');
							} else {
								toast.error('An unexpected error occurred.');
							}
						};
					}}
				>
					<Button variant="outline" size="sm" type="submit" disabled={triggering}>
						{#if triggering}
							<IconLoader2 data-icon="inline-start" class="animate-spin" />
							Dispatching…
						{:else}
							<IconPlayerPlay data-icon="inline-start" />
							Run Scan Now
						{/if}
					</Button>
				</form>
			</div>
		</div>

		<div class="-mx-2 flex-1 space-y-2 overflow-y-auto px-2 py-2">
			{#if loading}
				{#each [1, 2, 3] as row (row)}
					<Skeleton class="h-16 w-full rounded-xl" />
				{/each}
			{:else if scans.length === 0}
				<div
					class="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 p-10 text-center"
				>
					<IconShieldSearch class="mb-3 size-8 text-muted-foreground" />
					<p class="text-sm font-semibold text-foreground">No scans yet</p>
					<p class="mt-1 max-w-xs text-xs text-muted-foreground">
						The daily scan runs at 11:00 AM PHT. Use Run Scan Now to trigger one immediately.
					</p>
				</div>
			{:else}
				{#each scans as scan (scan.scan_id)}
					{@const expanded = expandedScanId === scan.scan_id}
					<div class="rounded-xl border border-border/60 bg-card">
						<button
							type="button"
							class="flex w-full items-center gap-3 p-3 text-left"
							onclick={() => toggleScan(scan.scan_id)}
							aria-expanded={expanded}
						>
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-center gap-2">
									<Badge variant="outline" class={runBadgeClass(scan)}>{runBadgeLabel(scan)}</Badge>
									<Badge variant="outline" class="capitalize">{scan.triggered_by}</Badge>
									<span class="text-xs text-muted-foreground">
										{formatDate(scan.started_at)} · {formatTime(scan.started_at)}
										{#if scan.duration_seconds !== null}
											· {scan.duration_seconds}s{/if}
									</span>
								</div>
								<p class="mt-1 text-xs text-muted-foreground">
									{#if scan.status === 'running'}
										Scan in progress…
									{:else if scan.status === 'failed'}
										{scan.error_message ?? 'Scan failed before completing.'}
									{:else}
										{scan.files_total} scanned · {scan.files_verified} verified · {scan.files_mismatched}
										mismatched · {scan.files_missing} missing · {scan.files_errored} errored
										{#if scan.files_no_baseline > 0}
											· {scan.files_no_baseline} no baseline{/if}
									{/if}
								</p>
							</div>
							<IconChevronDown
								class="size-4 shrink-0 text-muted-foreground transition-transform {expanded
									? 'rotate-180'
									: ''}"
							/>
						</button>

						{#if expanded}
							{@const results = resultsByScan[scan.scan_id]}
							<div class="border-t px-3 py-2">
								{#if results === 'loading' || results === undefined}
									<div class="space-y-2 py-1">
										<Skeleton class="h-8 w-full" />
										<Skeleton class="h-8 w-full" />
									</div>
								{:else if results.length === 0}
									<p class="py-2 text-xs text-muted-foreground">
										No per-file results recorded for this run.
									</p>
								{:else}
									<ul class="divide-y divide-border/60">
										{#each results as result (result.result_id)}
											<li class="flex items-center justify-between gap-3 py-2">
												<div class="min-w-0 flex-1">
													<p class="truncate text-sm font-medium text-foreground">
														{result.file_name}
														<span class="text-xs font-normal text-muted-foreground"
															>v{result.version}</span
														>
													</p>
													{#if result.error_message}
														<p class="truncate text-xs text-muted-foreground">
															{result.error_message}
														</p>
													{/if}
												</div>
												<div class="flex shrink-0 items-center gap-2">
													{#if result.size_bytes !== null}
														<span class="text-xs text-muted-foreground"
															>{formatBytes(result.size_bytes)}</span
														>
													{/if}
													<Badge variant="outline" class={resultBadgeClass(result.status)}>
														{SCAN_RESULT_STATUS_LABELS[result.status]}
													</Badge>
												</div>
											</li>
										{/each}
									</ul>
								{/if}
							</div>
						{/if}
					</div>
				{/each}

				{#if hasMore}
					<div class="flex justify-center pt-1">
						<Button
							variant="ghost"
							size="sm"
							disabled={loadingMore}
							onclick={() => loadScans(false)}
						>
							{#if loadingMore}
								<IconLoader2 data-icon="inline-start" class="animate-spin" />
								Loading…
							{:else}
								Load older runs
							{/if}
						</Button>
					</div>
				{/if}
			{/if}
		</div>

		<Dialog.Footer class="border-t pt-3">
			<p class="mr-auto text-xs text-muted-foreground">
				Last run {scans[0] ? formatRelativeTime(scans[0].started_at) : 'never'}
			</p>
			<Button variant="outline" onclick={() => handleOpenChange(false)}>Close</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
