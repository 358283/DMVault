<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card/index.js';
	import Badge from '$lib/shadcn/components/ui/badge/badge.svelte';
	import * as Alert from '$lib/shadcn/components/ui/alert/index.js';
	import { IconFolder, IconAlertTriangle, IconAlertOctagon } from '@tabler/icons-svelte';
	import {
		STORAGE_LIMIT_BYTES,
		STORAGE_WARN_PCT,
		STORAGE_CRIT_PCT,
		getStorageLevel,
		storagePercent
	} from '../helpers';
	import { STORAGE_LEVEL_STYLES } from '../status-styles';
	import { formatBytes } from '$lib/utils/formatter';

	interface Props {
		usedBytes: number;
		totalFiles: number;
	}

	let { usedBytes, totalFiles }: Props = $props();

	const pct = $derived(storagePercent(usedBytes));
	const level = $derived(getStorageLevel(pct));
	const styles = $derived(STORAGE_LEVEL_STYLES[level]);
	const remainingBytes = $derived(Math.max(0, STORAGE_LIMIT_BYTES - usedBytes));

	const levelLabel = $derived(
		level === 'critical' ? 'Critical' : level === 'warning' ? 'Warning' : 'Healthy'
	);
</script>

<Card.Root class="transition-shadow duration-300 hover:shadow-lg">
	<Card.Header>
		<div class="flex items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<IconFolder class="size-5 text-muted-foreground" />
				<Card.Title class="text-base">File Storage</Card.Title>
			</div>
			<Badge variant="outline" class="{styles.badge} gap-1.5">
				<span class="inline-block size-1.5 rounded-full {styles.dot}"></span>
				{levelLabel}
			</Badge>
		</div>
		<Card.Description
			>Encrypted blob storage - {formatBytes(STORAGE_LIMIT_BYTES)} plan limit</Card.Description
		>
	</Card.Header>

	<Card.Content class="space-y-4">
		<!-- Utilization meter with threshold markers -->
		<div class="space-y-2">
			<div class="flex items-end justify-between">
				<span class="text-2xl font-semibold tabular-nums {styles.text}">{pct}%</span>
				<span class="mb-0.5 text-xs text-muted-foreground tabular-nums">
					{formatBytes(usedBytes)} / {formatBytes(STORAGE_LIMIT_BYTES)}
				</span>
			</div>
			<div class="relative">
				<div class="h-2 overflow-hidden rounded-full bg-muted">
					<div
						class="h-full rounded-full transition-[width] duration-500 {styles.bar}"
						style="width: {pct}%"
					></div>
				</div>
				<!-- 80% / 95% threshold ticks -->
				<div
					class="absolute top-0 h-2 w-px bg-amber-500/70"
					style="left: {STORAGE_WARN_PCT}%"
					title="Warning threshold ({STORAGE_WARN_PCT}%)"
				></div>
				<div
					class="absolute top-0 h-2 w-px bg-destructive/70"
					style="left: {STORAGE_CRIT_PCT}%"
					title="Critical threshold ({STORAGE_CRIT_PCT}%)"
				></div>
			</div>
			<div class="flex justify-between text-[10px] text-muted-foreground">
				<span>{totalFiles.toLocaleString()} file{totalFiles === 1 ? '' : 's'} stored</span>
				<span>{formatBytes(remainingBytes)} remaining</span>
			</div>
		</div>

		{#if level === 'warning'}
			<Alert.Root class="border-amber-500/40 bg-amber-500/5">
				<IconAlertTriangle class="size-4 text-amber-600 dark:text-amber-400" />
				<Alert.Title class="text-amber-700 dark:text-amber-300">Approaching capacity</Alert.Title>
				<Alert.Description class="text-xs">
					Storage is above {STORAGE_WARN_PCT}% of the 100 GB limit. System Admins have been notified
					- plan a cleanup or upgrade before the {STORAGE_CRIT_PCT}% critical mark.
				</Alert.Description>
			</Alert.Root>
		{:else if level === 'critical'}
			<Alert.Root variant="destructive">
				<IconAlertOctagon class="size-4" />
				<Alert.Title>Storage critically low</Alert.Title>
				<Alert.Description class="text-xs">
					Storage is above {STORAGE_CRIT_PCT}% of the 100 GB limit. New uploads may start failing -
					purge archived files or upgrade the plan immediately.
				</Alert.Description>
			</Alert.Root>
		{/if}
	</Card.Content>
</Card.Root>
