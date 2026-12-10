<script lang="ts">
	import type { PageProps } from './$types';
	import { navigating, page } from '$app/state';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { hasPermission } from '$lib/constants/permissions';
	import { getClientDisplayName } from '$lib/features/clients/types';
	import ClientVaultHeader from '$lib/features/files/components/ClientVaultHeader.svelte';
	import VaultWorkspace from '$lib/features/files/components/VaultWorkspace.svelte';
	import LoadingOverlay from '$lib/shared/components/LoadingOverlay.svelte';
	import { IconArchive, IconArrowLeft, IconUser } from '@tabler/icons-svelte';

	let { data }: PageProps = $props();

	const canArchive = $derived(hasPermission(page.data.permissions ?? [], 'files.archive'));
	const clientName = $derived(getClientDisplayName(data.client));
	const storageBytes = $derived(data.files.reduce((sum, file) => sum + file.size, 0));
	const isNavigatingAway = $derived(
		navigating.to !== null && navigating.to.route.id !== page.route.id
	);
</script>

<svelte:head><title>{clientName} - Client Vault | DMVault</title></svelte:head>

<div class="mx-auto w-full max-w-7xl space-y-6 pb-24">
	<!-- Top navigation bar (the hero card carries the h1) -->
	<div class="flex items-center justify-between">
		<Button variant="outline" size="sm" href="/files" class="gap-2 text-xs">
			<IconArrowLeft class="size-4" />
			Back to Directory
		</Button>
		<div class="flex items-center gap-2">
			<Button
				variant="outline"
				size="sm"
				href="/client/{data.client.client_id}"
				class="gap-2 text-xs"
			>
				<IconUser class="size-4" /> View Client Profile
			</Button>
			{#if canArchive}
				<Button variant="outline" size="sm" href="/archive?type=files" class="gap-2 text-xs">
					<IconArchive class="size-4" /> View Archived
				</Button>
			{/if}
		</div>
	</div>

	<ClientVaultHeader
		client={data.client}
		applicationsCount={data.applications.length}
		filesCount={data.files.length}
		{storageBytes}
	/>

	<!-- Shared vault workspace: toolbar + sections + dock + tray + dialogs -->
	<VaultWorkspace
		applications={data.applications}
		files={data.files}
		deks={data.myFileDeks}
		invalidateKey="db:client-vault"
		mirrorFiltersToUrl
		initialSearch={page.url.searchParams.get('search') ?? ''}
		initialCategories={page.url.searchParams.get('category')?.split(',') ?? []}
	/>
</div>

<LoadingOverlay open={isNavigatingAway} label="Leaving vault…" />
