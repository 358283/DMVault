<script lang="ts">
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import { Button } from '$lib/shadcn/components/ui/button';
	import {
		APPLICATION_STATUS,
		type ApplicationStatus,
		type IpApplication
	} from '$lib/features/applications/types';
	import { getStatusHsl } from '$lib/features/applications/status-styles';
	import type { ExistingApplicationFile } from '$lib/features/applications/status-requirements';
	import UpdateStatusDialog from '$lib/features/applications/components/UpdateStatusDialog.svelte';
	import { IconArrowsSort, IconCheck } from '@tabler/icons-svelte';

	type StatusMenuApplication = Pick<
		IpApplication,
		| 'application_id'
		| 'title_of_invention'
		| 'status'
		| 'team_assigned'
		| 'type_of_invention'
		| 'type_of_office_action'
	>;

	interface Props {
		application: StatusMenuApplication;
		existingFiles: ExistingApplicationFile[];
		canUploadFiles: boolean;
		invalidateKey?: string;
		buttonClass?: string;
	}

	let {
		application,
		existingFiles,
		canUploadFiles,
		invalidateKey = 'db:timeline',
		buttonClass = 'h-7 gap-1.5 text-xs'
	}: Props = $props();

	let menuOpen = $state(false);
	let dialogOpen = $state(false);
	let pendingStatus = $state<ApplicationStatus | null>(null);

	function selectStatus(option: ApplicationStatus): void {
		pendingStatus = option;
		menuOpen = false;
		dialogOpen = true;
	}
</script>

<Popover.Root bind:open={menuOpen}>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button {...props} type="button" variant="outline" size="sm" class={buttonClass}>
				<IconArrowsSort class="size-3.5" /> Update Status
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-56 p-1.5" align="start">
		<div class="flex flex-col">
			{#each APPLICATION_STATUS as option (option)}
				{@const hsl = getStatusHsl(option)}
				<button
					type="button"
					onclick={() => selectStatus(option)}
					class="flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors not-disabled:hover:bg-accent disabled:cursor-default disabled:opacity-50"
					disabled={option === application.status}
				>
					<span class="flex items-center gap-2">
						<span class="size-2 shrink-0 rounded-full" style="background-color: hsl({hsl})"></span>
						{option}
					</span>
					{#if option === application.status}
						<IconCheck class="size-3.5 text-primary" />
					{/if}
				</button>
			{/each}
		</div>
	</Popover.Content>
</Popover.Root>

<UpdateStatusDialog
	bind:open={dialogOpen}
	{application}
	targetStatus={pendingStatus}
	{existingFiles}
	{canUploadFiles}
	{invalidateKey}
/>
