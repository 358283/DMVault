<script lang="ts">
	import { enhance } from '$app/forms';
	import * as Collapsible from '$lib/shadcn/components/ui/collapsible';
	import { formatDate, formatRelativeTime } from '$lib/utils/formatter';
	import { countOpenTasks, getTaskUrgency, type DeadlineUrgency } from '../helpers';
	import { timelineEnhance } from '../form';
	import type { ApplicationTask, TimelineUserMap } from '../types';
	import {
		IconCalendarTime,
		IconChevronDown,
		IconCircle,
		IconCircleCheck,
		IconTrash,
		IconUser
	} from '@tabler/icons-svelte';

	interface Props {
		tasks: ApplicationTask[];
		users: TimelineUserMap;
		canEdit: boolean;
		/** Client-local YYYY-MM-DD (urgency math). */
		today: string;
	}

	let { tasks, users, canEdit, today }: Props = $props();

	let isOpen = $state(true);
	let confirmingDeleteId = $state<string | null>(null);
	let deleteTimer: ReturnType<typeof setTimeout> | undefined;

	const openCount = $derived(countOpenTasks(tasks));

	const URGENCY_CLASSES: Record<DeadlineUrgency, string> = {
		overdue: 'border-destructive/40 bg-destructive/10 text-destructive',
		today: 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400',
		soon: 'border-amber-500/30 bg-amber-500/5 text-amber-600/80 dark:text-amber-400/80',
		later: 'border-border bg-muted/50 text-muted-foreground',
		none: ''
	};

	/** Two-step inline delete: first click arms the confirm, 4s timeout reverts. */
	function armDelete(taskId: string): void {
		confirmingDeleteId = taskId;
		clearTimeout(deleteTimer);
		deleteTimer = setTimeout(() => (confirmingDeleteId = null), 4000);
	}
</script>

<Collapsible.Root bind:open={isOpen}>
	<div class="flex items-center gap-2 px-5 py-2.5">
		<Collapsible.Trigger
			class="flex cursor-pointer items-center gap-2 text-sm font-semibold transition-colors hover:text-primary"
		>
			<IconChevronDown
				class="size-4 transition-transform duration-200 {isOpen ? '' : '-rotate-90'}"
			/>
			Case Tasks
			<span class="text-xs font-normal text-muted-foreground">
				{tasks.length === 0 ? '' : `(${openCount} open / ${tasks.length})`}
			</span>
		</Collapsible.Trigger>
	</div>

	<Collapsible.Content>
		{#if tasks.length === 0}
			<div class="px-5 pt-1 pb-5 text-xs text-muted-foreground">
				No tasks yet. {canEdit ? 'Click "Add Task" to create one.' : ''}
			</div>
		{:else}
			<ul class="flex flex-col px-5 pb-4">
				{#each tasks as task (task.task_id)}
					{@const urgency = getTaskUrgency(task, today)}
					{@const assignee = task.assigned_to ? users[task.assigned_to] : undefined}
					{@const completedBy = task.completed_by ? users[task.completed_by] : undefined}
					<li class="group flex items-center gap-3 border-t py-2 first:border-t-0">
						<!-- Complete toggle -->
						{#if task.is_completed}
							<span class="flex size-7 items-center justify-center" title="Completed">
								<IconCircleCheck class="size-4 text-emerald-500" />
							</span>
						{:else if canEdit}
							<form method="POST" action="?/toggleTask" use:enhance={timelineEnhance()}>
								<input type="hidden" name="task_id" value={task.task_id} />
								<button
									type="submit"
									class="flex size-7 items-center justify-center rounded-md transition-colors hover:bg-accent"
									title="Mark as complete"
								>
									<IconCircle
										class="size-4 text-muted-foreground/40 transition-colors group-hover:text-primary"
									/>
								</button>
							</form>
						{:else}
							<span class="flex size-7 items-center justify-center">
								<IconCircle class="size-4 text-muted-foreground/40" />
							</span>
						{/if}

						<!-- Title + description -->
						<div class="min-w-0 flex-1">
							<p
								class="truncate text-xs font-medium"
								class:line-through={task.is_completed}
								class:text-muted-foreground={task.is_completed}
							>
								{task.title}
							</p>
							{#if task.description}
								<p class="truncate text-[11px] text-muted-foreground" title={task.description}>
									{task.description}
								</p>
							{/if}
						</div>

						<!-- Assignee + due date -->
						<div class="flex shrink-0 items-center gap-1.5">
							{#if task.is_completed && completedBy}
								<span class="text-[11px] text-muted-foreground" title="Completed by">
									{completedBy.short} · {formatRelativeTime(task.completed_at)}
								</span>
							{:else}
								{#if assignee}
									<span
										class="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground"
										title="Assigned to {assignee.full}"
									>
										<IconUser class="size-3" />
										{assignee.short}
									</span>
								{/if}
								{#if task.due_date}
									<span
										class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium {URGENCY_CLASSES[
											urgency
										]}"
										title="Due {formatDate(task.due_date)}"
									>
										<IconCalendarTime class="size-3" />
										{formatDate(task.due_date)}
									</span>
								{/if}
							{/if}

							<!-- Two-step delete -->
							{#if canEdit}
								{#if confirmingDeleteId === task.task_id}
									<form
										method="POST"
										action="?/deleteTask"
										use:enhance={timelineEnhance({
											onSuccess: () => (confirmingDeleteId = null)
										})}
									>
										<input type="hidden" name="task_id" value={task.task_id} />
										<button
											type="submit"
											class="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px] font-semibold text-destructive transition-colors hover:bg-destructive/20"
										>
											Confirm?
										</button>
									</form>
								{:else}
									<button
										type="button"
										class="flex size-7 items-center justify-center rounded-md text-muted-foreground/40 opacity-0 transition-all group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive"
										title="Delete task"
										onclick={() => armDelete(task.task_id)}
									>
										<IconTrash class="size-3.5" />
									</button>
								{/if}
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</Collapsible.Content>
</Collapsible.Root>
