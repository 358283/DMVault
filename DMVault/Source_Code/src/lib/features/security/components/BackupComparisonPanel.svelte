<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import * as Select from '$lib/shadcn/components/ui/select';
	import {
		IconAlertCircle,
		IconCircleCheck,
		IconCircleX,
		IconCloudDownload
	} from '@tabler/icons-svelte';
	import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
	import { formatDate, formatTime } from '$lib/utils/formatter';
	import type { BackupSnapshotOption } from '$lib/features/backups/types';
	import {
		FileIntegrityBackupCheckSchema,
		type FileIntegrityBackupCheck,
		type FileIntegrityFinding
	} from '../types';

	interface Props {
		finding: FileIntegrityFinding;
		snapshots: BackupSnapshotOption[];
		canRestore: boolean;
		selectedFolder: string;
		onMatchChange: (folder: string, matches: boolean | null) => void;
	}

	let {
		finding,
		snapshots,
		canRestore,
		selectedFolder = $bindable(),
		onMatchChange
	}: Props = $props();

	let latestCheck = $state<FileIntegrityBackupCheck | null>(null);
	let checking = $state(false);
	let pollTimer: ReturnType<typeof setInterval> | null = null;
	let pollDeadline = 0;

	const selectedLabel = $derived(
		snapshots.find((snapshot) => snapshot.folder === selectedFolder)?.label ??
			'Select a backup snapshot'
	);

	function stopPolling(): void {
		if (pollTimer) clearInterval(pollTimer);
		pollTimer = null;
	}

	function matches(): boolean | null {
		return latestCheck?.matches_expected ?? null;
	}

	async function loadLatest(): Promise<void> {
		if (!selectedFolder) return;
		const { data, error } = await createBrowserSupabaseClient()
			.schema('api')
			.from('file_integrity_backup_checks')
			.select('*')
			.eq('finding_id', finding.finding_id)
			.eq('backup_folder', selectedFolder)
			.order('checked_at', { ascending: false })
			.limit(1)
			.maybeSingle();

		if (error) {
			console.error('Failed to load the backup check:', error);
			return;
		}
		const parsed = data ? FileIntegrityBackupCheckSchema.safeParse(data) : null;
		latestCheck = parsed?.success ? parsed.data : null;
		onMatchChange(selectedFolder, matches());
	}

	function startPolling(): void {
		stopPolling();
		pollDeadline = Date.now() + 90_000;
		pollTimer = setInterval(async () => {
			if (Date.now() > pollDeadline) {
				stopPolling();
				return;
			}
			await loadLatest();
			if (latestCheck?.matches_expected !== null && latestCheck?.matches_expected !== undefined) {
				stopPolling();
			}
		}, 3000);
	}

	$effect(() => {
		// Re-run when the finding or the selected snapshot changes.
		const folder = selectedFolder;
		const findingId = finding.finding_id;
		if (!folder || !findingId) return;
		void loadLatest();
		return () => stopPolling();
	});

	$effect(() => {
		if (!selectedFolder && snapshots.length > 0) {
			selectedFolder = snapshots[0].folder;
		}
	});

	function handleOpenChange(): void {
		latestCheck = null;
		onMatchChange(selectedFolder, null);
	}
</script>

<div class="space-y-3 rounded-xl border border-border/60 bg-muted/20 p-4">
	<div class="flex items-start justify-between gap-3">
		<div>
			<p class="text-sm font-semibold text-foreground">Backup snapshot comparison</p>
			<p class="text-xs text-muted-foreground">
				Hash the ciphertext stored in an R2 snapshot before restoring it. Restore stays disabled
				until the snapshot copy matches the recorded baseline.
			</p>
		</div>
		<IconCloudDownload class="size-5 shrink-0 text-muted-foreground" />
	</div>

	{#if snapshots.length === 0}
		<div
			class="flex items-center gap-2 rounded-lg border border-border bg-background p-3 text-xs text-muted-foreground"
		>
			<IconAlertCircle class="size-4 shrink-0" />
			No completed backup snapshots are available for comparison.
		</div>
	{:else}
		<div class="space-y-2">
			<Label for="backup-snapshot">Snapshot</Label>
			<Select.Root
				type="single"
				value={selectedFolder}
				onValueChange={(value: string) => {
					selectedFolder = value;
					handleOpenChange();
				}}
			>
				<Select.Trigger id="backup-snapshot" class="w-full" disabled={checking || !canRestore}>
					{selectedLabel}
				</Select.Trigger>
				<Select.Content>
					<Select.Group>
						{#each snapshots as snapshot (snapshot.folder)}
							<Select.Item value={snapshot.folder} label={snapshot.label}>
								{snapshot.label}
							</Select.Item>
						{/each}
					</Select.Group>
				</Select.Content>
			</Select.Root>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<form
				method="POST"
				action="?/checkBackup"
				use:enhance={() => {
					checking = true;
					return async ({ result, update }) => {
						checking = false;
						if (result.type === 'success') {
							const message =
								(result.data as { message?: string } | undefined)?.message ??
								'Backup check started.';
							toast.success(message);
							startPolling();
						} else if (result.type === 'failure') {
							toast.error(
								(result.data as { message?: string } | undefined)?.message ??
									'Failed to start the backup check.'
							);
						} else {
							await update();
						}
					};
				}}
			>
				<input type="hidden" name="finding_id" value={finding.finding_id} />
				<input type="hidden" name="backup_folder" value={selectedFolder} />
				<Button
					variant="outline"
					size="sm"
					type="submit"
					disabled={!canRestore || checking || !selectedFolder}
				>
					{#if checking}
						<Spinner data-icon="inline-start" />
						Starting…
					{:else}
						Check backup copy
					{/if}
				</Button>
			</form>
			{#if !canRestore}
				<span class="text-xs text-muted-foreground">Restore permission required.</span>
			{/if}
		</div>

		{#if latestCheck}
			<div
				class="rounded-lg border p-3 text-xs {latestCheck.matches_expected === true
					? 'border-emerald-500/30 bg-emerald-500/10'
					: latestCheck.matches_expected === false
						? 'border-destructive/30 bg-destructive/10'
						: 'border-border bg-background'}"
			>
				<div class="flex items-center gap-2 font-medium">
					{#if latestCheck.matches_expected === true}
						<IconCircleCheck class="size-4 shrink-0 text-emerald-600" />
						<span class="text-emerald-700 dark:text-emerald-400">
							Snapshot copy matches the recorded ciphertext hash.
						</span>
					{:else if latestCheck.matches_expected === false}
						<IconCircleX class="size-4 shrink-0 text-destructive" />
						<span class="text-destructive">Snapshot copy does not match. Do not restore.</span>
					{:else}
						<IconAlertCircle class="size-4 shrink-0 text-muted-foreground" />
						<span>No hash result recorded.</span>
					{/if}
				</div>
				{#if latestCheck.error_message}
					<p class="mt-1 text-muted-foreground">{latestCheck.error_message}</p>
				{/if}
				<p class="mt-1 font-mono text-[10px] text-muted-foreground">
					checked {formatDate(latestCheck.checked_at)} · {formatTime(latestCheck.checked_at)}
				</p>
			</div>
		{:else}
			<p class="text-xs text-muted-foreground">
				No backup check has been run for this snapshot yet.
			</p>
		{/if}
	{/if}
</div>
