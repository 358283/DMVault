<script lang="ts">
	import AdminNavBar from '$lib/components/admin/AdminNavBar.svelte';
	import AppSidebar from '$lib/components/admin/AppSidebar.svelte';
	import GenerateKeyDialog from '$lib/features/files/components/GenerateKeyDialog.svelte';
	import * as Sidebar from '$lib/shadcn/components/ui/sidebar';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	let completedBootstrap = $state(false);
	let hasKeys = $derived(data.hasKeys || completedBootstrap);
</script>

<Sidebar.Provider>
	<AppSidebar />
	<Sidebar.Inset>
		<AdminNavBar
			user={data.user}
			profile={data.profile}
			permissions={data.permissions}
			isRoot={data.isRoot}
		/>
		<main class="flex flex-1 flex-col gap-4 p-4 md:p-6">
			{@render children()}
		</main>
	</Sidebar.Inset>
</Sidebar.Provider>

{#if !hasKeys}
	<GenerateKeyDialog
		open={true}
		mandatory={true}
		onCompleted={() => {
			completedBootstrap = true;
		}}
	/>
{/if}
