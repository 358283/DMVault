<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Table from '$lib/shadcn/components/ui/table';
	import * as Empty from '$lib/shadcn/components/ui/empty';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconAlertCircle,
		IconPlayerPlay,
		IconRefresh,
		IconShieldSearch
	} from '@tabler/icons-svelte';
	import { formatDate, formatTime } from '$lib/utils/formatter';
	import {
		FILE_FINDING_KIND_LABELS,
		FILE_FINDING_STATUS_LABELS,
		type FileFindingStatus,
		type FileIntegrityFinding
	} from '../types';

	interface Props {
		findings: FileIntegrityFinding[];
		loadError: string | null;
		canRunScan: boolean;
		onInvestigate: (finding: FileIntegrityFinding) => void;
		onRetry: () => void;
	}

	let { findings, loadError, canRunScan, onInvestigate, onRetry }: Props = $props();

	const COL_COUNT = 6;

	let scanning = $state(false);

	function statusClass(status: FileFindingStatus): string {
		if (status === 'quarantined') return 'border-destructive/30 bg-destructive/10 text-destructive';
		if (status === 'restoring') return 'border-sky-500/30 bg-sky-500/10 text-sky-500';
		return 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400';
	}

	function kindClass(kind: FileIntegrityFinding['kind']): string {
		return kind === 'mismatch'
			? 'border-destructive/30 bg-destructive/10 text-destructive'
			: 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400';
	}

	function shortHash(hash: string | null): string {
		return hash ? `${hash.slice(0, 10)}…${hash.slice(-6)}` : '—';
	}
</script>

<Card.Root class="gap-0 overflow-hidden py-0">
	<Card.Header class="flex flex-row flex-wrap items-center justify-between gap-3 py-4">
		<div class="flex items-center gap-2">
			<IconShieldSearch class="size-5 text-muted-foreground" />
			<div>
				<Card.Title>File Integrity Findings</Card.Title>
				<Card.Description>
					Ciphertext mismatches detected by the daily scan. Investigate before restoring or
					dismissing.
				</Card.Description>
			</div>
		</div>
		<div class="flex items-center gap-2">
			<Badge variant="secondary">{findings.length} active</Badge>
			{#if canRunScan}
				<form
					method="POST"
					action="?/runScanNow"
					use:enhance={() => {
						scanning = true;
						return async ({ result, update }) => {
							scanning = false;
							if (result.type === 'success') {
								const message =
									(result.data as { message?: string } | undefined)?.message ??
									'Integrity scan dispatched.';
								toast.success(message);
								await invalidate('app:security');
							} else if (result.type === 'failure') {
								toast.error(
									(result.data as { message?: string } | undefined)?.message ??
										'Failed to trigger the integrity scan.'
								);
							} else {
								await update();
							}
						};
					}}
				>
					<Button variant="outline" size="sm" type="submit" disabled={scanning}>
						{#if scanning}
							<Spinner data-icon="inline-start" />
							Scanning…
						{:else}
							<IconPlayerPlay data-icon="inline-start" />
							Run Scan
						{/if}
					</Button>
				</form>
			{/if}
		</div>
	</Card.Header>

	<Card.Content class="overflow-x-auto p-0">
		<Table.Root>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					<Table.Head class="pl-6">File</Table.Head>
					<Table.Head>Finding</Table.Head>
					<Table.Head>Hashes</Table.Head>
					<Table.Head>Detected</Table.Head>
					<Table.Head>Status</Table.Head>
					<Table.Head class="pr-6 text-right">
						<span class="sr-only">Actions</span>
					</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#if loadError}
					<Table.Row class="hover:bg-transparent">
						<Table.Cell colspan={COL_COUNT} class="p-0">
							<Empty.Root class="py-12">
								<Empty.Header>
									<Empty.Media variant="icon"><IconAlertCircle /></Empty.Media>
									<Empty.Title>Failed to load integrity findings</Empty.Title>
									<Empty.Description>{loadError}</Empty.Description>
								</Empty.Header>
								<Empty.Content>
									<Button variant="outline" size="sm" onclick={onRetry}>
										<IconRefresh data-icon="inline-start" /> Try Again
									</Button>
								</Empty.Content>
							</Empty.Root>
						</Table.Cell>
					</Table.Row>
				{:else if findings.length === 0}
					<Table.Row class="hover:bg-transparent">
						<Table.Cell colspan={COL_COUNT} class="p-0">
							<Empty.Root class="py-12">
								<Empty.Header>
									<Empty.Media variant="icon"><IconShieldSearch /></Empty.Media>
									<Empty.Title>No file integrity findings</Empty.Title>
									<Empty.Description>
										The daily scan verifies every stored ciphertext. Files that fail are listed here
										with investigation and resolution tools.
									</Empty.Description>
								</Empty.Header>
							</Empty.Root>
						</Table.Cell>
					</Table.Row>
				{:else}
					{#each findings as finding (finding.finding_id)}
						<Table.Row>
							<Table.Cell class="max-w-72 pl-6">
								<div class="min-w-0">
									<p class="truncate text-sm font-medium" title={finding.file_name}>
										{finding.file_name}
									</p>
									<p class="mt-0.5 text-xs text-muted-foreground">
										v{finding.version} · {finding.storage_path}
									</p>
								</div>
							</Table.Cell>
							<Table.Cell class="whitespace-nowrap">
								<Badge variant="outline" class={kindClass(finding.kind)}>
									{FILE_FINDING_KIND_LABELS[finding.kind]}
								</Badge>
								<span class="ms-2 text-xs text-muted-foreground">
									×{finding.detection_count}
								</span>
							</Table.Cell>
							<Table.Cell class="font-mono text-xs whitespace-nowrap">
								<div class="flex flex-col gap-0.5">
									<span title={finding.expected_hash ?? 'No baseline'}>
										expected {shortHash(finding.expected_hash)}
									</span>
									<span class="text-muted-foreground" title={finding.actual_hash ?? 'No hash'}>
										stored {shortHash(finding.actual_hash)}
									</span>
								</div>
							</Table.Cell>
							<Table.Cell class="whitespace-nowrap text-muted-foreground">
								<div class="flex flex-col">
									<span class="text-sm font-medium text-foreground">
										{formatDate(finding.last_detected_at)}
									</span>
									<span class="text-xs">
										first {formatDate(finding.first_detected_at)} · {formatTime(
											finding.last_detected_at
										)}
									</span>
								</div>
							</Table.Cell>
							<Table.Cell class="whitespace-nowrap">
								<Badge variant="outline" class={statusClass(finding.status)}>
									{FILE_FINDING_STATUS_LABELS[finding.status]}
								</Badge>
							</Table.Cell>
							<Table.Cell class="pr-6 text-right">
								<Button variant="outline" size="sm" onclick={() => onInvestigate(finding)}>
									Investigate
								</Button>
							</Table.Cell>
						</Table.Row>
					{/each}
				{/if}
			</Table.Body>
		</Table.Root>
	</Card.Content>
</Card.Root>
