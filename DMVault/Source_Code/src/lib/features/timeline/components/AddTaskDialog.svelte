<script lang="ts">
	import { enhance } from '$app/forms';
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { Textarea } from '$lib/shadcn/components/ui/textarea';
	import DatePicker from '$lib/shared/components/DatePicker.svelte';
	import { sortAssigneesForTeam } from '../helpers';
	import { timelineEnhance } from '../form';
	import type { UserNameRecord } from '../types';

	/** Sentinel for "no assignee" (bits-ui forbids empty-string item values). */
	const UNASSIGNED = '__none__';

	interface Props {
		open: boolean;
		applicationId: string;
		applicationTitle: string;
		teamAssigned: string | null;
		assignees: UserNameRecord[];
	}

	let {
		open = $bindable(false),
		applicationId,
		applicationTitle,
		teamAssigned,
		assignees
	}: Props = $props();

	let title = $state('');
	let description = $state('');
	let assignedTo = $state(UNASSIGNED);
	let dueDate = $state<string | null>(null);
	let submitting = $state(false);

	const sortedAssignees = $derived(sortAssigneesForTeam(assignees, teamAssigned));
	const assigneeLabel = $derived(
		assignedTo === UNASSIGNED
			? 'Unassigned (team-wide)'
			: fullName(sortedAssignees.find((p) => p.user_id === assignedTo))
	);

	function fullName(person: UserNameRecord | undefined): string {
		if (!person) return 'Unknown';
		return [person.first_name, person.last_name].filter(Boolean).join(' ') || 'Unknown';
	}

	function reset(): void {
		title = '';
		description = '';
		assignedTo = UNASSIGNED;
		dueDate = null;
		submitting = false;
	}
</script>

<Dialog.Root
	bind:open
	onOpenChange={(isOpen) => {
		if (!isOpen) reset();
	}}
>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Add Task</Dialog.Title>
			<Dialog.Description>
				New case task for <span class="font-medium">"{applicationTitle}"</span>. The assignee is
				notified immediately; due dates feed the deadline calendar and daily reminders.
			</Dialog.Description>
		</Dialog.Header>

		<form
			method="POST"
			action="?/addTask"
			use:enhance={timelineEnhance({
				onSubmittingChange: (s) => (submitting = s),
				onSuccess: () => {
					open = false;
				}
			})}
			class="mt-2 flex flex-col gap-4"
		>
			<input type="hidden" name="application_id" value={applicationId} />
			<input type="hidden" name="assigned_to" value={assignedTo === UNASSIGNED ? '' : assignedTo} />
			<input type="hidden" name="due_date" value={dueDate ?? ''} />

			<div class="flex flex-col gap-2">
				<Label for="task-title">Title</Label>
				<Input
					id="task-title"
					name="title"
					bind:value={title}
					placeholder="e.g. Draft response to office action"
					required
					maxlength={200}
				/>
			</div>

			<div class="flex flex-col gap-2">
				<Label for="task-description">
					Additional Details <span class="text-muted-foreground">(optional)</span>
				</Label>
				<Textarea
					id="task-description"
					name="description"
					bind:value={description}
					rows={2}
					placeholder="Links, references, or instructions for the assignee"
					maxlength={2000}
				/>
			</div>

			<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
				<div class="flex flex-col gap-2">
					<Label>Assignee</Label>
					<Select.Root type="single" bind:value={assignedTo}>
						<Select.Trigger class="w-full truncate">
							{assigneeLabel}
						</Select.Trigger>
						<Select.Content>
							<Select.Item value={UNASSIGNED} label="Unassigned (team-wide)">
								Unassigned (team-wide)
							</Select.Item>
							{#each sortedAssignees as person (person.user_id)}
								{@const name = fullName(person)}
								<Select.Item value={person.user_id} label={name}>
									<span class="flex items-center justify-between gap-2">
										{name}
										<span class="text-xs text-muted-foreground">{person.role}</span>
									</span>
								</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
					{#if teamAssigned}
						<p class="text-[11px] text-muted-foreground">{teamAssigned} members listed first.</p>
					{/if}
				</div>

				<div class="flex flex-col gap-2">
					<Label>Due Date <span class="text-muted-foreground">(optional)</span></Label>
					<DatePicker bind:value={dueDate} placeholder="No due date" />
				</div>
			</div>

			<Dialog.Footer>
				<Button
					variant="outline"
					type="button"
					disabled={submitting}
					onclick={() => (open = false)}
				>
					Cancel
				</Button>
				<Button type="submit" disabled={title.trim() === '' || submitting}>
					{#if submitting}
						<Spinner data-icon="inline-start" /> Adding…
					{:else}
						Add Task
					{/if}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
