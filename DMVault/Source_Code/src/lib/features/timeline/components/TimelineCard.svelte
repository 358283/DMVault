<script lang="ts">
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import StatusBadge from '$lib/features/applications/components/StatusBadge.svelte';
	import ApplicationSheet from '$lib/features/applications/components/ApplicationSheet.svelte';
	import StatusPipeline from './StatusPipeline.svelte';
	import LastModifiedChip from './LastModifiedChip.svelte';
	import RemarksEditor from './RemarksEditor.svelte';
	import UpdateStatusMenu from './UpdateStatusMenu.svelte';
	import TaskList from './TaskList.svelte';
	import AddTaskDialog from './AddTaskDialog.svelte';
	import { formatDate } from '$lib/utils/formatter';
	import { getDeadlineLabel, getDeadlineUrgency } from '../helpers';
	import type { IpApplication } from '$lib/features/applications/types';
	import type { ExistingApplicationFile } from '$lib/features/applications/status-requirements';
	import type { ApplicationTask, TimelineUserMap, UserNameRecord } from '../types';
	import {
		IconCalendarPlus,
		IconClock,
		IconEye,
		IconMaximize,
		IconUsers
	} from '@tabler/icons-svelte';

	interface Props {
		application: IpApplication;
		tasks: ApplicationTask[];
		files: ExistingApplicationFile[];
		users: TimelineUserMap;
		assignees: UserNameRecord[];
		canEdit: boolean;
		canUploadFiles: boolean;
		/** Client-local YYYY-MM-DD (urgency math). */
		today: string;
	}

	let { application, tasks, files, users, assignees, canEdit, canUploadFiles, today }: Props =
		$props();

	let sheetOpen = $state(false);
	let addTaskOpen = $state(false);

	const clientName = $derived(
		application.client_profiles
			? `${application.client_profiles.first_name} ${application.client_profiles.last_name}`
			: 'Unknown client'
	);
	const urgency = $derived(getDeadlineUrgency(application.deadline, application.status, today));
	const urgencyLabel = $derived(getDeadlineLabel(urgency, application.deadline, today));
</script>

<div class="rounded-xl border bg-card shadow-sm transition-shadow hover:shadow-md">
	<!-- Header: title + status / team + deadline -->
	<div class="flex flex-wrap items-start justify-between gap-3 p-5 pb-3">
		<div class="min-w-0 flex-1">
			<div class="flex flex-wrap items-center gap-2">
				<h3 class="text-base leading-snug font-semibold">{application.title_of_invention}</h3>
				<StatusBadge status={application.status} />
			</div>
			<p class="mt-1 text-xs text-muted-foreground">
				{clientName}
				<span class="text-muted-foreground/60">·</span>
				<span class="font-mono">{application.application_number ?? 'No IPOPHIL ID'}</span>
			</p>
		</div>

		<div class="flex shrink-0 flex-wrap items-center gap-2">
			{#if application.team_assigned}
				<div class="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs">
					<IconUsers class="size-3.5 shrink-0" />
					<div class="flex flex-col leading-tight">
						<span class="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
							Team
						</span>
						<span class="font-semibold">{application.team_assigned}</span>
					</div>
				</div>
			{/if}
			{#if application.deadline}
				<div
					class="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs {urgency ===
					'overdue'
						? 'border-destructive/40 bg-destructive/5 text-destructive'
						: urgency === 'today'
							? 'border-amber-500/40 bg-amber-500/5 text-amber-600 dark:text-amber-400'
							: ''}"
				>
					<IconClock class="size-3.5 shrink-0" />
					<div class="flex flex-col leading-tight">
						<span class="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
							Deadline
						</span>
						<span class="font-semibold">{formatDate(application.deadline)}</span>
						{#if urgencyLabel}
							<span class="mt-0.5 text-[10px]">{urgencyLabel}</span>
						{/if}
					</div>
				</div>
			{/if}
		</div>
	</div>

	<!-- Status pipeline -->
	<div class="px-5">
		<StatusPipeline currentStatus={application.status} />
	</div>

	<!-- Issue 4: last-modified micro-history -->
	<div class="flex items-center px-5 pt-1">
		<LastModifiedChip
			lastModifiedBy={application.last_modified_by}
			updatedAt={application.updated_at}
			{users}
		/>
	</div>

	<RemarksEditor
		applicationId={application.application_id}
		remarks={application.remarks}
		{canEdit}
	/>

	<Separator />

	<!-- Action bar -->
	<div class="flex flex-wrap items-center gap-2 px-5 py-2.5">
		<Button
			variant="outline"
			size="sm"
			class="h-7 gap-1.5 text-xs"
			onclick={() => (sheetOpen = true)}
		>
			<IconEye class="size-3.5" /> Quick View
		</Button>
		<Button
			variant="outline"
			size="sm"
			class="h-7 gap-1.5 text-xs"
			href="/application/{application.application_id}"
		>
			<IconMaximize class="size-3.5" /> Full View
		</Button>
		{#if canEdit}
			<Button
				variant="outline"
				size="sm"
				class="h-7 gap-1.5 text-xs"
				onclick={() => (addTaskOpen = true)}
			>
				<IconCalendarPlus class="size-3.5" /> Add Task
			</Button>
			<UpdateStatusMenu
				{application}
				existingFiles={files}
				{canUploadFiles}
				invalidateKey="db:timeline"
			/>
		{/if}
	</div>

	<Separator />

	<TaskList {tasks} {users} {canEdit} {today} />
</div>

<ApplicationSheet data={application} bind:sheetOpen />
<AddTaskDialog
	bind:open={addTaskOpen}
	applicationId={application.application_id}
	applicationTitle={application.title_of_invention}
	teamAssigned={application.team_assigned}
	{assignees}
/>
