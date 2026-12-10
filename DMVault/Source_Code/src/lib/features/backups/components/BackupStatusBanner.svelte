<script lang="ts">
	import * as Alert from '$lib/shadcn/components/ui/alert';
	import {
		IconAlertTriangle,
		IconCircleCheck,
		IconInfoCircle,
		IconLoader
	} from '@tabler/icons-svelte';
	import { formatBytes, formatRelativeTime } from '$lib/utils/formatter';
	import { formatDuration, statusLabel, statusTone } from '../helpers';
	import type { BackupLog } from '../types';

	/** Health of the most recent backup run, the page's at-a-glance banner. */
	interface Props {
		lastLog: BackupLog | null;
	}

	let { lastLog }: Props = $props();

	const tone = $derived(lastLog ? statusTone(lastLog.status) : 'neutral');
</script>

{#if !lastLog}
	<Alert.Root>
		<IconInfoCircle class="size-4" />
		<Alert.Title>No backups yet</Alert.Title>
		<Alert.Description>
			Run a manual backup below, or wait for the next scheduled run to confirm the pipeline is
			healthy.
		</Alert.Description>
	</Alert.Root>
{:else if tone === 'success'}
	<Alert.Root
		class="border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 [&_svg]:text-emerald-600 dark:[&_svg]:text-emerald-400"
	>
		<IconCircleCheck class="size-4" />
		<Alert.Title>Last backup completed {formatRelativeTime(lastLog.created_at)}</Alert.Title>
		<Alert.Description class="text-emerald-800/90 dark:text-emerald-300/90">
			{lastLog.backup_type === 'manual' ? 'Manual' : 'Scheduled'} run · Database
			{formatBytes(lastLog.db_file_size)} · Files {formatBytes(lastLog.storage_size)} · Took
			{formatDuration(lastLog.duration_seconds)}
		</Alert.Description>
	</Alert.Root>
{:else if tone === 'danger'}
	<Alert.Root variant="destructive">
		<IconAlertTriangle class="size-4" />
		<Alert.Title>Last backup failed {formatRelativeTime(lastLog.created_at)}</Alert.Title>
		<Alert.Description>
			{lastLog.backup_type === 'manual' ? 'Manual' : 'Scheduled'} run did not complete.
			{#if lastLog.error_message}
				<code class="mt-1.5 block rounded bg-destructive/10 px-2 py-1 font-mono text-xs">
					{lastLog.error_message}
				</code>
			{/if}
		</Alert.Description>
	</Alert.Root>
{:else}
	<Alert.Root
		class="border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300 [&_svg]:animate-spin [&_svg]:text-sky-600 dark:[&_svg]:text-sky-400"
	>
		<IconLoader class="size-4" />
		<Alert.Title>Backup {statusLabel(lastLog.status).toLowerCase()}</Alert.Title>
		<Alert.Description class="text-sky-800/90 dark:text-sky-300/90">
			A {lastLog.backup_type === 'manual' ? 'manual' : 'scheduled'} run started
			{formatRelativeTime(lastLog.created_at)}. This page refreshes automatically.
		</Alert.Description>
	</Alert.Root>
{/if}
