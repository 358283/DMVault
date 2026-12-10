<script lang="ts">
	import type { LayoutProps } from './$types';
	import { ArrowLeft } from '@lucide/svelte';
	import { Button } from '$lib/shadcn/components/ui/button';
	import UserProfileHeader from '$lib/features/users/components/UserProfileHeader.svelte';
	import UserProfileTabs from '$lib/features/users/components/UserProfileTabs.svelte';

	let { data, children }: LayoutProps = $props();

	const basePath = $derived(`/users/${data.target.user_id}`);
</script>

<div class="mx-auto w-full max-w-7xl space-y-6 pb-24">
	<!-- Top Navigation Bar -->
	<div class="flex items-center justify-between">
		<a href="/users">
			<Button variant="outline" size="sm" class="gap-2 text-xs">
				<ArrowLeft class="size-4" />
				Back to Users
			</Button>
		</a>
	</div>

	<!-- Hero Header Card (shared across tabs) -->
	<UserProfileHeader user={data.target} />

	<!-- Tab Navigation -->
	<UserProfileTabs {basePath} showPermissions={data.can.managePermissions} />

	<!-- Active Tab Content -->
	{@render children()}
</div>
