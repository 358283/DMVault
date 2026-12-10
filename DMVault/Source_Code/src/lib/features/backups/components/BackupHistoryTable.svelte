<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Empty from '$lib/shadcn/components/ui/empty';
	import * as Table from '$lib/shadcn/components/ui/table';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import {
		IconCloudUp,
		IconDatabase,
		IconFolder,
		IconHistory,
		IconLoader
	} from '@tabler/icons-svelte';
	import { formatBytes, formatDate, formatRelativeTime, formatTime } from '$lib/utils/formatter';
	import PaginationBar from '$lib/shared/components/PaginationBar.svelte';
	import { formatDuration, statusLabel, statusTone } from '../helpers';
	import type { BackupLog } from '../types';

	/** Execution history, newest first, one server-paginated page at a time. */
	interface Props {
		logs: BackupLog[];
		page: number;
		pageCount: number;
		totalCount: number;
		pageSize: number;
		/** Called with the 1-based page number to navigate to */
		onNavigate: (page: number) => void;
	}

	let { logs, page, pageCount, totalCount, pageSize, onNavigate }: Props = $props();

	const COL_COUNT = 6;

	/** Badge variant + custom tone classes per status. */
	function badgeClass(status: string): string {
		switch (statusTone(status)) {
			case 'success':
				return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400';
			case 'danger':
				return '';
			case 'info':
				return 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400';
			default:
				return '';
		}
	}
</script>

<Card.Root>
	<Card.Header class="flex flex-row items-center gap-2">
		<IconHistory class="size-5 text-muted-foreground" />
		<div>
			<Card.Title>Backup History</Card.Title>
			<Card.Description>Every backup execution across manual and scheduled runs</Card.Description>
		</div>
	</Card.Header>
	<Card.Content class="overflow-x-auto p-0">
		<Table.Root>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					<Table.Head class="pl-6">Triggered</Table.Head>
					<Table.Head>Type</Table.Head>
					<Table.Head>Status</Table.Head>
					<Table.Head>Database</Table.Head>
					<Table.Head>Storage</Table.Head>
					<Table.Head class="pr-6">Duration</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each logs as log (log.id)}
					{@const tone = statusTone(log.status)}
					<Table.Row>
						<Table.Cell class="pl-6">
							<div class="flex flex-col">
								<span class="font-medium">{formatDate(log.created_at)}</span>
								<span class="text-xs text-muted-foreground">
									{formatTime(log.created_at)} · {formatRelativeTime(log.created_at)}
								</span>
							</div>
						</Table.Cell>
						<Table.Cell>
							{#if log.backup_type === 'manual'}
								<Badge variant="outline">Manual</Badge>
							{:else}
								<Badge variant="secondary">Scheduled</Badge>
							{/if}
						</Table.Cell>
						<Table.Cell>
							<Badge
								variant={tone === 'danger' ? 'destructive' : 'outline'}
								class="gap-1 {badgeClass(log.status)}"
							>
								{#if tone === 'info'}
									<IconLoader class="size-3 animate-spin" />
								{/if}
								{statusLabel(log.status)}
							</Badge>
							{#if log.status === 'failed' && log.error_message}
								<p
									class="mt-1 max-w-56 truncate text-xs text-destructive"
									title={log.error_message}
								>
									{log.error_message}
								</p>
							{/if}
						</Table.Cell>
						<Table.Cell>
							<span class="inline-flex items-center gap-1.5 text-muted-foreground">
								<IconDatabase class="size-3.5" />
								{formatBytes(log.db_file_size)}
							</span>
						</Table.Cell>
						<Table.Cell>
							<span class="inline-flex items-center gap-1.5 text-muted-foreground">
								<IconFolder class="size-3.5" />
								{formatBytes(log.storage_size)}
							</span>
						</Table.Cell>
						<Table.Cell class="pr-6 text-muted-foreground">
							{formatDuration(log.duration_seconds)}
						</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row class="hover:bg-transparent">
						<Table.Cell colspan={COL_COUNT} class="p-0">
							<Empty.Root class="py-12">
								<Empty.Header>
									<Empty.Media variant="icon"><IconCloudUp /></Empty.Media>
									<Empty.Title>No backups yet</Empty.Title>
									<Empty.Description>
										Run a manual backup or wait for the next scheduled run. Executions appear here.
									</Empty.Description>
								</Empty.Header>
							</Empty.Root>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</Card.Content>
	{#if totalCount > 0}
		<Card.Footer class="border-t py-3">
			<PaginationBar
				{page}
				{pageCount}
				{totalCount}
				{pageSize}
				itemLabel="backup run"
				itemLabelPlural="backup runs"
				{onNavigate}
			/>
		</Card.Footer>
	{/if}
</Card.Root>
