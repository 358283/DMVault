<script lang="ts">
	import type { PageProps } from './$types';
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { ArrowLeft } from '@lucide/svelte';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { hasPermission } from '$lib/constants/permissions';
	import { getClientDisplayName } from '$lib/features/clients/types';
	import { buildClientEditData } from '$lib/features/clients/utils';

	import ClientHeader from '$lib/features/clients/components/ClientHeader.svelte';
	import ClientActionsToolbar from '$lib/features/clients/components/ClientActionsToolbar.svelte';
	import ClientApplicationFilings from '$lib/features/clients/components/ClientApplicationFilings.svelte';
	import ClientDetailSections from '$lib/features/clients/components/ClientDetailSections.svelte';
	import ClientEditDock from '$lib/features/clients/components/ClientEditDock.svelte';

	let { data }: PageProps = $props();

	const permissions = $derived((page.data.permissions as string[]) ?? []);
	const canEditClient = $derived(hasPermission(permissions, 'clients.edit'));
	const canViewApplications = $derived(hasPermission(permissions, 'applications.view'));
	const canViewFiles = $derived(hasPermission(permissions, 'files.view'));
	const canViewReports = $derived(hasPermission(permissions, 'reports.view'));

	const client = $derived(data.client);
	const clientName = $derived(getClientDisplayName(client));

	// Edit state
	let isEditing = $state(page.url.searchParams.get('edit') === 'true');
	let saving = $state(false);

	let editData = $state(untrack(() => buildClientEditData(data.client)));

	function toggleEdit(): void {
		if (!isEditing) {
			editData = buildClientEditData(client);
		}
		isEditing = !isEditing;
	}

	function handleCancelEdit(): void {
		editData = buildClientEditData(client);
		isEditing = false;
	}
</script>

<div class="mx-auto w-full max-w-7xl space-y-6 pb-24">
	<!-- Top Navigation Bar -->
	<div class="flex items-center justify-between">
		<a href="/client">
			<Button variant="outline" size="sm" class="gap-2 text-xs">
				<ArrowLeft class="size-4" />
				Back to Clients
			</Button>
		</a>
	</div>

	<!-- Hero Header Card -->
	<ClientHeader {client} />

	<!-- Form wrapping edit controls and detail sections -->
	<form
		method="POST"
		action="?/saveClient"
		use:enhance={() => {
			saving = true;
			return async ({ result }) => {
				saving = false;

				if (result.type === 'failure') {
					const msg =
						(result.data as { saveError?: string })?.saveError ??
						'Failed to save client profile updates.';
					toast.error(msg);
				} else if (result.type === 'error') {
					toast.error(result.error?.message ?? 'An unexpected error occurred.');
				} else if (result.type === 'success') {
					toast.success('Client profile updated successfully.');
					isEditing = false;
					await invalidate('db:client-detail');
				}
			};
		}}
		class="space-y-6"
	>
		<!-- Hidden Form Payload -->
		<input type="hidden" name="client_id" value={client.client_id} />
		<input type="hidden" name="payload" value={JSON.stringify(editData)} />

		<!-- Actions Bar -->
		<ClientActionsToolbar
			{isEditing}
			clientId={client.client_id}
			canEdit={canEditClient}
			{canViewFiles}
			{canViewReports}
			onToggleEdit={toggleEdit}
		/>

		<!-- Two-column Detail Cards -->
		<ClientDetailSections {client} {isEditing} bind:editData />

		<!-- Floating Sticky Bottom Edit Dock -->
		{#if isEditing}
			<ClientEditDock {clientName} {saving} onCancel={handleCancelEdit} />
		{/if}
	</form>

	<!-- Application Filings Card -->
	{#if canViewApplications}
		<ClientApplicationFilings applications={data.applications} />
	{/if}
</div>
