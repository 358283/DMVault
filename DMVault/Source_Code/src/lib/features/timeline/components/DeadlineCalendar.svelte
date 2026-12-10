<script lang="ts">
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { getStatusHsl } from '$lib/features/applications/status-styles';
	import { formatDate } from '$lib/utils/formatter';
	import {
		buildCalendarGrid,
		getDeadlineLabel,
		groupCalendarEntries,
		shiftMonth,
		toMonthParam,
		type CalendarEntry,
		type MonthRef
	} from '../helpers';
	import type { ApplicationTask, CalendarApplication, TimelineUserMap } from '../types';
	import {
		IconCalendarTime,
		IconChevronLeft,
		IconChevronRight,
		IconUser
	} from '@tabler/icons-svelte';

	/** Issue 2: month grid of statutory deadlines + task due dates across all cases. */
	interface Props {
		monthRef: MonthRef;
		applications: CalendarApplication[];
		tasks: ApplicationTask[];
		users: TimelineUserMap;
		/** Client-local YYYY-MM-DD. */
		today: string;
		onMonthChange: (monthParam: string | null) => void;
	}

	let { monthRef, applications, tasks, users, today, onMonthChange }: Props = $props();

	const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
	const MAX_CHIPS = 3;

	const grid = $derived(buildCalendarGrid(monthRef, today));
	const entriesByDay = $derived(groupCalendarEntries(applications, tasks, today));
	const monthLabel = $derived(
		new Date(monthRef.year, monthRef.month - 1, 1).toLocaleDateString('en-US', {
			month: 'long',
			year: 'numeric'
		})
	);
	const isCurrentMonth = $derived(toMonthParam(monthRef) === today.slice(0, 7));

	function urgencyTextClass(entry: CalendarEntry): string {
		if (entry.urgency === 'overdue') return 'text-destructive';
		if (entry.urgency === 'today') return 'text-amber-600 dark:text-amber-400';
		return '';
	}
</script>

<div class="flex flex-col">
	<!-- Month navigation -->
	<div class="flex items-center justify-between border-b p-3">
		<div class="flex items-center gap-2">
			<Button
				variant="outline"
				size="icon"
				class="size-8"
				aria-label="Previous month"
				onclick={() => onMonthChange(toMonthParam(shiftMonth(monthRef, -1)))}
			>
				<IconChevronLeft />
			</Button>
			<Button
				variant="outline"
				size="icon"
				class="size-8"
				aria-label="Next month"
				onclick={() => onMonthChange(toMonthParam(shiftMonth(monthRef, 1)))}
			>
				<IconChevronRight />
			</Button>
			<h3 class="text-sm font-semibold">{monthLabel}</h3>
		</div>
		<Button
			variant="outline"
			size="sm"
			class="h-8 text-xs"
			disabled={isCurrentMonth}
			onclick={() => onMonthChange(null)}
		>
			Today
		</Button>
	</div>

	<!-- Weekday header -->
	<div class="grid grid-cols-7 border-b">
		{#each WEEKDAYS as day (day)}
			<div
				class="px-2 py-1.5 text-center text-[11px] font-semibold tracking-wide text-muted-foreground uppercase"
			>
				{day}
			</div>
		{/each}
	</div>

	<!-- 6×7 day grid -->
	<div class="grid grid-cols-7">
		{#each grid as cell (cell.dateISO)}
			{@const entries = entriesByDay[cell.dateISO] ?? []}
			<div
				class="min-h-24 border-b p-1.5 not-[&:nth-child(7n)]:border-r {cell.inMonth
					? ''
					: 'bg-muted/30'}"
			>
				<div class="mb-1 flex items-center justify-between">
					<span
						class="flex size-6 items-center justify-center rounded-full text-xs {cell.isToday
							? 'bg-primary font-bold text-primary-foreground'
							: cell.inMonth
								? 'font-medium'
								: 'text-muted-foreground/50'}"
					>
						{cell.day}
					</span>
					{#if entries.length > 0}
						<Popover.Root>
							<Popover.Trigger>
								{#snippet child({ props })}
									<button
										{...props}
										class="rounded px-1 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
									>
										{entries.length} item{entries.length === 1 ? '' : 's'}
									</button>
								{/snippet}
							</Popover.Trigger>
							<Popover.Content class="w-80" align="center">
								<div class="flex flex-col gap-2">
									<h4 class="text-sm font-semibold">{formatDate(cell.dateISO)}</h4>
									<ul class="flex max-h-72 flex-col gap-1.5 overflow-y-auto">
										{#each entries as entry (entry.kind === 'deadline' ? `d-${entry.app.application_id}` : `t-${entry.task.task_id}`)}
											<li class="rounded-md border p-2">
												{#if entry.kind === 'deadline'}
													<a
														href="/application/{entry.app.application_id}"
														class="line-clamp-2 text-xs leading-snug font-medium transition-colors hover:text-primary"
													>
														{entry.app.title_of_invention}
													</a>
													<div class="mt-1 flex flex-wrap items-center gap-1.5">
														<span
															class="rounded-full px-1.5 py-0.5 text-[10px] font-medium"
															style="background-color: hsl({getStatusHsl(
																entry.app.status
															)} / 0.12); color: hsl({getStatusHsl(entry.app.status)});"
														>
															{entry.app.status}
														</span>
														<span class="text-[10px] font-medium {urgencyTextClass(entry)}">
															{getDeadlineLabel(entry.urgency, entry.app.deadline, today)}
														</span>
													</div>
												{:else}
													<p class="line-clamp-2 text-xs leading-snug font-medium">
														{entry.task.title}
													</p>
													<p class="mt-0.5 truncate text-[10px] text-muted-foreground">
														{entry.appTitle}
													</p>
													<div class="mt-1 flex flex-wrap items-center gap-1.5">
														{#if entry.task.assigned_to && users[entry.task.assigned_to]}
															<span
																class="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground"
															>
																<IconUser class="size-2.5" />
																{users[entry.task.assigned_to].short}
															</span>
														{/if}
														<span class="text-[10px] font-medium {urgencyTextClass(entry)}">
															{getDeadlineLabel(entry.urgency, entry.task.due_date, today)}
														</span>
													</div>
												{/if}
											</li>
										{/each}
									</ul>
								</div>
							</Popover.Content>
						</Popover.Root>
					{/if}
				</div>

				<!-- Entry chips -->
				<div class="flex flex-col gap-1">
					{#each entries.slice(0, MAX_CHIPS) as entry (entry.kind === 'deadline' ? `d-${entry.app.application_id}` : `t-${entry.task.task_id}`)}
						{#if entry.kind === 'deadline'}
							{@const hsl = getStatusHsl(entry.app.status)}
							<a
								href="/application/{entry.app.application_id}"
								class="truncate rounded border px-1.5 py-0.5 text-[10px] font-medium transition-opacity hover:opacity-80"
								style="background-color: hsl({hsl} / 0.12); color: hsl({hsl}); border-color: hsl({hsl} / 0.3);"
								title="Deadline: {entry.app.title_of_invention}"
							>
								{entry.app.title_of_invention}
							</a>
						{:else}
							<div
								class="flex items-center gap-1 truncate rounded border border-dashed px-1.5 py-0.5 text-[10px] {entry.urgency ===
								'overdue'
									? 'border-destructive/40 text-destructive'
									: entry.urgency === 'today'
										? 'border-amber-500/40 text-amber-600 dark:text-amber-400'
										: 'text-muted-foreground'}"
								title="Task: {entry.task.title} ({entry.appTitle})"
							>
								<IconCalendarTime class="size-2.5 shrink-0" />
								<span class="truncate">{entry.task.title}</span>
							</div>
						{/if}
					{/each}
					{#if entries.length > MAX_CHIPS}
						<span class="px-1 text-[10px] text-muted-foreground">
							+{entries.length - MAX_CHIPS} more
						</span>
					{/if}
				</div>
			</div>
		{/each}
	</div>

	<!-- Legend -->
	<div
		class="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-[11px] text-muted-foreground"
	>
		<span class="inline-flex items-center gap-1.5">
			<span class="size-2.5 rounded-sm bg-primary/30"></span> Application deadline
		</span>
		<span class="inline-flex items-center gap-1.5">
			<span class="size-2.5 rounded-sm border border-dashed"></span> Task due date
		</span>
		<span class="inline-flex items-center gap-1.5">
			<span class="size-2.5 rounded-full bg-destructive/60"></span> Overdue
		</span>
		<span class="inline-flex items-center gap-1.5">
			<span class="size-2.5 rounded-full bg-amber-500/70"></span> Due today
		</span>
	</div>
</div>
