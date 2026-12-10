<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import { IconArrowRight, IconHistory, IconUserEdit } from '@tabler/icons-svelte';
	import { formatDate, formatRelativeTime, formatTime } from '$lib/utils/formatter';
	import type { SettingsTimeline } from '../helpers';

	/**
	 * Audit & Change History tab, the current registration plus every past
	 * revision with its effective date range, the staff member responsible,
	 * and a field-level old → new diff. Append-only, trigger-recorded.
	 */
	interface Props {
		timeline: SettingsTimeline;
	}

	let { timeline }: Props = $props();
</script>

<div class="space-y-4">
	<!-- Current registration -->
	<Card.Root>
		<Card.Header class="flex flex-row flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<IconHistory class="size-5 text-muted-foreground" />
				<div>
					<Card.Title>Current Registration</Card.Title>
					<Card.Description>
						In effect since {formatDate(timeline.currentSince)}
						{#if timeline.currentSetByName}
							· last updated by {timeline.currentSetByName}
						{/if}
					</Card.Description>
				</div>
			</div>
			<Badge
				variant="outline"
				class="border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
			>
				Current
			</Badge>
		</Card.Header>
		<Card.Content>
			<dl class="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
				<div class="space-y-1">
					<dt class="text-xs font-medium text-muted-foreground">TIN</dt>
					<dd class="font-mono text-sm font-medium">{timeline.current.tin || 'N/A'}</dd>
				</div>
				<div class="space-y-1">
					<dt class="text-xs font-medium text-muted-foreground">VAT Status</dt>
					<dd class="text-sm font-medium">{timeline.current.vat_status || 'N/A'}</dd>
				</div>
				<div class="space-y-1">
					<dt class="text-xs font-medium text-muted-foreground">ATP Number</dt>
					<dd class="font-mono text-sm font-medium">{timeline.current.atp_number || 'N/A'}</dd>
				</div>
				<div class="space-y-1">
					<dt class="text-xs font-medium text-muted-foreground">ATP Date Issued</dt>
					<dd class="text-sm font-medium">
						{timeline.current.atp_date_issued
							? formatDate(timeline.current.atp_date_issued)
							: 'N/A'}
					</dd>
				</div>
			</dl>
		</Card.Content>
	</Card.Root>

	<!-- Revision events -->
	{#if timeline.revisions.length === 0}
		<Card.Root>
			<Card.Content class="flex flex-col items-center gap-2 py-10 text-center">
				<IconHistory class="size-8 text-muted-foreground/50" />
				<p class="text-sm font-medium">No changes recorded yet</p>
				<p class="max-w-md text-sm text-muted-foreground">
					This is the original company registration. Every future TIN, ATP, or address revision will
					be recorded here with its effective date range and the staff member responsible.
				</p>
			</Card.Content>
		</Card.Root>
	{:else}
		<div class="space-y-3">
			{#each timeline.revisions as revision (revision.historyId)}
				<Card.Root>
					<Card.Content class="p-4">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<div class="flex items-center gap-2 text-sm">
								<IconUserEdit class="size-4 text-muted-foreground" />
								<span class="font-medium">{revision.changedByName}</span>
								<span class="text-muted-foreground">updated these settings</span>
							</div>
							<div class="text-xs text-muted-foreground" title={revision.changedAt}>
								{formatDate(revision.changedAt)} · {formatTime(revision.changedAt)} ·
								{formatRelativeTime(revision.changedAt)}
							</div>
						</div>

						<p class="mt-2 text-xs text-muted-foreground">
							Previous values were effective
							<span class="font-medium text-foreground">{formatDate(revision.validFrom)}</span>
							<IconArrowRight class="inline size-3" />
							<span class="font-medium text-foreground">{formatDate(revision.validTo)}</span>
						</p>

						{#if revision.changes.length > 0}
							<Separator class="my-3" />
							<ul class="space-y-1.5">
								{#each revision.changes as change (change.field)}
									<li class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
										<span class="w-32 shrink-0 text-xs font-medium text-muted-foreground">
											{change.label}
										</span>
										<span
											class="rounded bg-red-500/10 px-1.5 py-0.5 font-mono text-xs break-all text-red-600 dark:text-red-400"
										>
											{change.oldValue ?? 'N/A'}
										</span>
										<IconArrowRight class="size-3 shrink-0 text-muted-foreground" />
										<span
											class="rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-xs break-all text-emerald-600 dark:text-emerald-400"
										>
											{change.newValue ?? 'N/A'}
										</span>
									</li>
								{/each}
							</ul>
						{/if}
					</Card.Content>
				</Card.Root>
			{/each}
		</div>
	{/if}
</div>
