<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Select from '$lib/shadcn/components/ui/select';
	import * as Tabs from '$lib/shadcn/components/ui/tabs';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { IconCalendarRepeat, IconClock, IconInfoCircle } from '@tabler/icons-svelte';
	import { DAY_OF_WEEK_LABELS, FREQUENCY_LABELS, runTimeLabel } from '../helpers';
	import { BACKUP_FREQUENCIES, type BackupFrequency } from '../types';

	/**
	 * Schedule gate editor - the workflow cron is fixed (nightly 02:00 UTC);
	 * these values decide which nights actually execute. Edits take effect on
	 * the next nightly check and are audit-logged server-side.
	 */
	interface Props {
		canManage: boolean;
		dirty: boolean;
		nextRun: Date | null;
		frequency: BackupFrequency;
		dayOfWeek: number;
		dayOfMonth: number;
		enabled: boolean;
		onSaved: () => void;
	}

	let {
		canManage,
		dirty,
		nextRun,
		frequency = $bindable(),
		dayOfWeek = $bindable(),
		dayOfMonth = $bindable(),
		enabled = $bindable(),
		onSaved
	}: Props = $props();

	let saving = $state(false);

	const dayOfWeekLabel = $derived(DAY_OF_WEEK_LABELS[dayOfWeek] ?? 'Monday');
	const nextRunLabel = $derived(
		nextRun
			? nextRun.toLocaleString('en-US', {
					weekday: 'short',
					month: 'short',
					day: 'numeric',
					hour: 'numeric',
					minute: '2-digit',
					hour12: true
				})
			: null
	);
</script>

<Card.Root class="flex flex-col">
	<Card.Header class="flex flex-row items-center gap-2">
		<IconCalendarRepeat class="size-5 text-muted-foreground" />
		<div class="flex-1">
			<Card.Title>Automated Schedule</Card.Title>
			<Card.Description>How often the nightly pipeline takes a snapshot</Card.Description>
		</div>
		<Badge variant={enabled ? 'default' : 'secondary'}>{enabled ? 'Active' : 'Paused'}</Badge>
	</Card.Header>
	<Card.Content class="flex flex-1 flex-col gap-4">
		<form
			method="POST"
			action="?/updateSchedule"
			class="flex flex-1 flex-col gap-4"
			use:enhance={() => {
				saving = true;
				return async ({ result, update }) => {
					saving = false;
					if (result.type === 'success') {
						onSaved();
						toast.success('Backup schedule updated.', {
							description: 'Applies from the next nightly check.'
						});
						await update({ reset: false });
					} else if (result.type === 'failure') {
						toast.error(
							(result.data as { message?: string } | undefined)?.message ??
								'Failed to update the schedule.'
						);
					} else {
						toast.error('An unexpected response occurred.');
					}
				};
			}}
		>
			<!-- Submitted values (Tabs/Select render no native inputs) -->
			<input type="hidden" name="frequency" value={frequency} />
			<input type="hidden" name="day_of_week" value={dayOfWeek} />
			<input type="hidden" name="day_of_month" value={dayOfMonth} />
			<input type="hidden" name="enabled" value={enabled ? 'true' : 'false'} />

			<Tabs.Root bind:value={frequency} class="w-full">
				<Tabs.List class="w-full">
					{#each BACKUP_FREQUENCIES as option (option)}
						<Tabs.Trigger value={option} disabled={!canManage} class="capitalize">
							{FREQUENCY_LABELS[option]}
						</Tabs.Trigger>
					{/each}
				</Tabs.List>
			</Tabs.Root>

			{#if frequency === 'weekly'}
				<div class="space-y-2">
					<Label for="backup-day-of-week">Run on</Label>
					<Select.Root
						type="single"
						value={String(dayOfWeek)}
						onValueChange={(v) => (dayOfWeek = Number(v))}
					>
						<Select.Trigger id="backup-day-of-week" class="w-full" disabled={!canManage}>
							{dayOfWeekLabel}
						</Select.Trigger>
						<Select.Content>
							<Select.Group>
								{#each Object.entries(DAY_OF_WEEK_LABELS) as [value, label] (value)}
									<Select.Item {value}>{label}</Select.Item>
								{/each}
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</div>
			{:else if frequency === 'monthly'}
				<div class="space-y-2">
					<div class="flex items-center justify-between">
						<Label id="backup-day-of-month-label">Run on day</Label>
						<span class="text-xs font-medium text-muted-foreground">Day {dayOfMonth}</span>
					</div>
					<div
						role="radiogroup"
						aria-labelledby="backup-day-of-month-label"
						class="grid grid-cols-7 gap-1.5"
					>
						{#each Array.from({ length: 28 }, (_, i) => i + 1) as day (day)}
							<button
								type="button"
								role="radio"
								aria-checked={dayOfMonth === day}
								aria-label="Day {day}"
								disabled={!canManage}
								onclick={() => (dayOfMonth = day)}
								class="flex h-8 items-center justify-center rounded-lg border text-xs font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50
									{dayOfMonth === day
									? 'border-primary bg-primary text-primary-foreground shadow-sm'
									: 'border-border/60 bg-background hover:border-primary/40 hover:bg-accent'}"
							>
								{day}
							</button>
						{/each}
					</div>
					<p class="text-xs text-muted-foreground">Capped at the 28th so no month is skipped.</p>
				</div>
			{/if}

			<div
				class="flex items-center justify-between gap-3 rounded-lg border bg-muted/40 px-3 py-2.5"
			>
				<span class="flex items-center gap-2 text-sm text-muted-foreground">
					<IconClock class="size-4" />
					Next run
				</span>
				<span class="text-sm font-medium">
					{#if enabled && nextRunLabel}
						{nextRunLabel}
					{:else}
						Paused
					{/if}
				</span>
			</div>

			<p class="flex items-start gap-1.5 text-xs text-muted-foreground">
				<IconInfoCircle class="mt-0.5 size-3.5 shrink-0" />
				The pipeline checks this schedule nightly at {runTimeLabel()}; off-schedule nights finish in
				seconds without touching your data.
			</p>

			<div class="mt-auto space-y-3">
				<Button
					type="button"
					variant={enabled ? 'outline' : 'default'}
					size="sm"
					class="w-full"
					disabled={!canManage || saving}
					onclick={() => (enabled = !enabled)}
				>
					{enabled ? 'Pause Automation' : 'Resume Automation'}
				</Button>
				<Button type="submit" class="w-full" disabled={!canManage || !dirty || saving}>
					{saving ? 'Saving…' : 'Save Schedule'}
				</Button>
				{#if !canManage}
					<p class="text-center text-xs text-muted-foreground">
						Only System Admins can change the schedule.
					</p>
				{/if}
			</div>
		</form>
	</Card.Content>
</Card.Root>
