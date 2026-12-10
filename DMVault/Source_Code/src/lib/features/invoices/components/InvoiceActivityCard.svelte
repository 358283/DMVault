<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import {
		IconActivity,
		IconChevronDown,
		IconFilePlus,
		IconLock,
		IconReceipt,
		IconSend,
		IconX
	} from '@tabler/icons-svelte';
	import { formatDate, formatRelativeTime, formatTime } from '$lib/utils/formatter';
	import { cn } from '$lib/shadcn/utils.js';
	import type { InvoiceActivityEntry } from '../types';

	interface Props {
		/** null = viewer lacks audit_logs.view (locked state). */
		activity: InvoiceActivityEntry[] | null;
	}

	let { activity }: Props = $props();

	let expanded = $state(false);

	const SEVERITY_CLASS: Record<string, string> = {
		notice: 'border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400',
		warning: 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400',
		danger: 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400',
		neutral: ''
	};

	function eventIcon(entry: InvoiceActivityEntry) {
		if (entry.event_type === 'Created Invoice') return IconFilePlus;
		if (entry.event_type === 'Recorded Payment') return IconReceipt;
		if (entry.event_type === 'Cancelled Invoice') return IconX;
		// 'Edited Invoice' covers the "Sent Invoice" lifecycle event.
		return IconSend;
	}
</script>

<Card.Root>
	<button
		type="button"
		class="flex w-full items-center justify-between gap-3 px-6 py-4 text-left"
		onclick={() => (expanded = !expanded)}
		aria-expanded={expanded}
	>
		<div class="flex items-center gap-3">
			<div class="flex size-9 items-center justify-center rounded-lg border bg-muted">
				<IconActivity class="size-4 text-primary" />
			</div>
			<div>
				<h2 class="text-sm font-semibold tracking-widest text-muted-foreground uppercase">
					Invoice Activity Log
				</h2>
				<p class="text-xs text-muted-foreground">Audit trail for this invoice, newest first</p>
			</div>
		</div>
		<div class="flex items-center gap-2">
			{#if activity}
				<Badge variant="secondary" class="text-xs">
					{activity.length} entr{activity.length === 1 ? 'y' : 'ies'}
				</Badge>
			{/if}
			<IconChevronDown
				class={cn('size-4 text-muted-foreground transition-transform', expanded && 'rotate-180')}
			/>
		</div>
	</button>

	{#if expanded}
		<Card.Content class="border-t pt-4">
			{#if activity === null}
				<!-- Locked: viewer lacks audit_logs.view -->
				<div class="flex items-start gap-3 rounded-lg border bg-muted/40 p-4">
					<IconLock class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
					<div>
						<p class="text-sm font-medium">Audit trail restricted</p>
						<p class="text-xs text-muted-foreground">
							You need the <span class="font-semibold">View Audit Logs</span> permission to inspect this
							invoice's history.
						</p>
					</div>
				</div>
			{:else if activity.length === 0}
				<div class="rounded-lg border bg-muted/40 p-6 text-center">
					<p class="text-sm font-medium">No recorded activity</p>
					<p class="mt-1 text-xs text-muted-foreground">
						No audited actions reference this invoice yet.
					</p>
				</div>
			{:else}
				<ul class="divide-y rounded-lg border">
					{#each activity as entry (entry.log_id)}
						{@const Icon = eventIcon(entry)}
						<li class="flex items-start gap-3 p-3">
							<div
								class="flex size-8 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground"
							>
								<Icon class="size-4" />
							</div>
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-center gap-2">
									<span class="text-sm font-semibold">{entry.event_type}</span>
									{#if entry.severity_level !== 'neutral'}
										<Badge
											variant="outline"
											class={cn('text-[10px] uppercase', SEVERITY_CLASS[entry.severity_level])}
										>
											{entry.severity_level}
										</Badge>
									{/if}
								</div>
								<p class="mt-0.5 text-sm break-words text-muted-foreground">{entry.details}</p>
								<p class="mt-1 text-[11px] text-muted-foreground">
									{formatDate(entry.timestamp)} · {formatTime(entry.timestamp)} · {formatRelativeTime(
										entry.timestamp
									)}
									{#if entry.ip_address}
										· from {entry.ip_address}
									{/if}
								</p>
							</div>
						</li>
					{/each}
				</ul>
			{/if}
		</Card.Content>
	{/if}
</Card.Root>
