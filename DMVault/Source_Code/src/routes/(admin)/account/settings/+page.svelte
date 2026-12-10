<script lang="ts">
	import type { PageProps } from './$types';
	import { untrack } from 'svelte';
	import * as Tabs from '$lib/shadcn/components/ui/tabs';
	import ProfileCard from '$lib/features/account/components/ProfileCard.svelte';
	import ChangePasswordCard from '$lib/features/account/components/ChangePasswordCard.svelte';
	import MfaCard from '$lib/features/account/components/MfaCard.svelte';
	import RecoveryKeyCard from '$lib/features/account/components/RecoveryKeyCard.svelte';
	import ActiveSessionsCard from '$lib/features/account/components/ActiveSessionsCard.svelte';
	import SecurityActivityCard from '$lib/features/account/components/SecurityActivityCard.svelte';
	import { AccountSettingsPageState } from './page.svelte';

	let { data }: PageProps = $props();

	// The loaded feed is stable for the page lifetime, capture once, then
	// re-sync on invalidation (audited actions refresh `data.activity`).
	const pageState = new AccountSettingsPageState(untrack(() => data.activity));

	$effect(() => {
		pageState.syncActivity(data.activity);
	});
</script>

<div class="mx-auto w-full max-w-7xl space-y-6">
	<!-- Header -->
	<div>
		<h1 class="text-lg font-semibold">Account Settings</h1>
		<p class="text-sm text-muted-foreground">
			Your profile, sign-in security, active sessions, and recent account activity
		</p>
	</div>

	<Tabs.Root bind:value={pageState.tab}>
		<Tabs.List>
			<Tabs.Trigger value="security">Security</Tabs.Trigger>
			<Tabs.Trigger value="sessions">Sessions & Activity</Tabs.Trigger>
		</Tabs.List>

		<Tabs.Content value="security" class="mt-6 space-y-6">
			<ProfileCard profile={data.profile} email={data.user.email ?? ''} isRoot={data.isRoot} />

			<div class="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
				<ChangePasswordCard form={data.form} userSecret={data.userSecret} />
				<div class="space-y-6">
					<MfaCard enrolledAt={data.mfaEnrolledAt} />
					<RecoveryKeyCard
						hasRecoveryKey={data.hasRecoveryKey}
						recoveryConfirmedAt={data.userSecret?.recovery_confirmed_at ?? null}
						userSecret={data.userSecret}
					/>
				</div>
			</div>
		</Tabs.Content>

		<Tabs.Content value="sessions" class="mt-6 space-y-6">
			<ActiveSessionsCard sessions={data.sessions} />
			<SecurityActivityCard
				entries={pageState.filteredActivity}
				filter={pageState.activityFilter}
				onFilterChange={(next) => (pageState.activityFilter = next)}
			/>
		</Tabs.Content>
	</Tabs.Root>
</div>
