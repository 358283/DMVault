<script lang="ts">
	import type { PageProps } from './$types';
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconArrowLeft, IconUser } from '@tabler/icons-svelte';
	import ApplicationHeroCard from '$lib/features/applications/components/ApplicationHeroCard.svelte';
	import ProsecutionTimeline from '$lib/features/applications/components/ProsecutionTimeline.svelte';
	import ApplicationDetailSections from '$lib/features/applications/components/ApplicationDetailSections.svelte';
	import ApplicationActionsToolbar from '$lib/features/applications/components/ApplicationActionsToolbar.svelte';
	import ApplicationEditDock from '$lib/features/applications/components/ApplicationEditDock.svelte';
	import ReviewChangesDialog from '$lib/features/applications/components/ReviewChangesDialog.svelte';
	import VaultWorkspace from '$lib/features/files/components/VaultWorkspace.svelte';

	import { hasPermission } from '$lib/constants/permissions';
	import type { ClientVaultApplication } from '$lib/features/files/types';
	import { ApplicationDetailState } from './page.svelte.js';

	let { data }: PageProps = $props();

	const app = $derived(data.application);
	const canEdit = $derived(hasPermission(page.data.permissions ?? [], 'applications.edit'));
	const canUploadFiles = $derived(hasPermission(page.data.permissions ?? [], 'files.upload'));
	const canReassignTeam = $derived(page.data.profile?.role === 'System Admin');

	const state = new ApplicationDetailState(
		untrack(() => data.application),
		untrack(() => ({
			inventionTypes: data.inventionTypes,
			protectionStatuses: data.protectionStatuses,
			officeActions: data.officeActions
		})),
		untrack(() => page.url.searchParams.get('edit') === 'true' && canEdit)
	);

	// Re-sync the edit snapshot whenever the record refreshes outside edit mode
	// (e.g. after a successful save + invalidation).
	$effect(() => {
		const current = app;
		untrack(() => {
			if (!state.isEditing) state.syncFrom(current);
		});
	});

	/** The shared vault workspace renders one section per application. */
	const vaultApp = $derived<ClientVaultApplication>({
		application_id: app.application_id,
		application_number: app.application_number,
		title_of_invention: app.title_of_invention,
		status: app.status,
		filling_date: app.filling_date,
		team_assigned: app.team_assigned,
		created_at: app.created_at,
		type_of_invention: app.type_of_invention ?? null
	});

	// Plain let - bind:this needs no rune (and $state would clash with `state`)
	let saveForm: HTMLFormElement | undefined;

	/** Arms the one-shot submit gate and posts the save form. */
	function confirmSave(): void {
		state.confirmingSave = true;
		saveForm?.requestSubmit();
	}

	function preventImplicitSubmit(event: KeyboardEvent): void {
		if (
			event.key === 'Enter' &&
			event.target instanceof HTMLInputElement &&
			saveForm?.contains(event.target)
		) {
			event.preventDefault();
		}
	}
</script>

<svelte:window onkeydown={preventImplicitSubmit} />

<svelte:head><title>{app.title_of_invention} - Application | DMVault</title></svelte:head>

<div class="mx-auto w-full max-w-7xl space-y-6 pb-24">
	<!-- Top navigation bar (the hero card carries the h1) -->
	<div class="flex items-center justify-between">
		<Button variant="outline" size="sm" href="/application" class="gap-2 text-xs">
			<IconArrowLeft class="size-4" />
			Back to Applications
		</Button>
		<Button variant="outline" size="sm" href="/client/{app.client_id}" class="gap-2 text-xs">
			<IconUser class="size-4" />
			View Client Profile
		</Button>
	</div>

	<!-- Hero: identity + key stats (deadline carries the countdown badge) -->
	<ApplicationHeroCard {app} isEditing={state.isEditing} />

	<!-- Lifecycle milestones + upcoming task deadlines -->
	<ProsecutionTimeline {app} tasks={data.tasks} />

	<form
		method="POST"
		action="?/saveApplication"
		bind:this={saveForm}
		use:enhance={({ formData, cancel }) => {
			// Hard gate: only the review dialog's Confirm arms this flag
			if (!state.confirmingSave) {
				cancel();
				return;
			}
			state.confirmingSave = false;
			formData.set('payload', JSON.stringify(state.buildPayload()));
			state.saving = true;
			return async ({ result }) => {
				state.saving = false;
				state.reviewOpen = false;
				if (result.type === 'success') {
					state.isEditing = false;
					if ((result.data as { changed?: boolean } | undefined)?.changed === false) {
						toast.info('No changes to save.');
					} else {
						toast.success('Application updated successfully.');
					}
					await invalidate('db:application-detail');
				} else if (result.type === 'failure') {
					toast.error((result.data?.saveError as string | undefined) ?? 'Failed to save changes.');
				} else {
					toast.error('An unexpected error occurred while saving.');
				}
			};
		}}
		class="space-y-6"
	>
		<input type="hidden" name="application_id" value={app.application_id} />

		<!-- Actions bar -->
		<ApplicationActionsToolbar
			application={app}
			existingFiles={data.files}
			isEditing={state.isEditing}
			{canEdit}
			{canUploadFiles}
			onToggleEdit={() => (state.isEditing ? state.cancelEditing() : state.startEditing(app))}
		/>

		<!-- Detail card -->
		<div class="rounded-xl border bg-card p-6 text-card-foreground shadow-sm">
			<ApplicationDetailSections
				{app}
				isEditing={state.isEditing}
				inventionTypes={data.inventionTypes}
				protectionStatuses={data.protectionStatuses}
				officeActions={data.officeActions}
				teamRoles={data.teamRoles}
				{canReassignTeam}
				bind:editData={state.editData}
			/>
		</div>

		<!-- Floating sticky bottom edit dock -->
		{#if state.isEditing}
			<ApplicationEditDock
				appTitle={app.title_of_invention}
				saving={state.saving}
				hasChanges={state.hasChanges}
				onCancel={() => state.cancelEditing()}
				onReview={() => {
					if (state.hasChanges) state.reviewOpen = true;
				}}
			/>
		{/if}
	</form>

	<!-- Shared vault workspace (own forms - must stay outside the save form) -->
	{#if hasPermission(page.data.permissions ?? [], 'files.view')}
		<VaultWorkspace
			applications={[vaultApp]}
			files={data.files}
			deks={data.myFileDeks}
			invalidateKey="db:application-detail"
			showSectionLinks={false}
			sectionTitle="Documents"
			dockVisible={!state.isEditing}
		/>
	{/if}
</div>

<ReviewChangesDialog
	bind:open={state.reviewOpen}
	changes={state.changes ?? {}}
	saving={state.saving}
	onconfirm={confirmSave}
/>
