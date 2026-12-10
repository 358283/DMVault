<script lang="ts">
	import type { PageProps } from './$types';
	import { AddUserPageState } from './page.svelte';
	import AddUserForm from '$lib/features/users/components/AddUserForm.svelte';
	import DiscardChangesDialog from '$lib/features/users/components/DiscardChangesDialog.svelte';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { beforeNavigate } from '$app/navigation';
	import { IconArrowLeft } from '@tabler/icons-svelte';

	let { data }: PageProps = $props();

	// Named pageState, `state` collides with Svelte's reserved $state prefix
	const pageState = new AddUserPageState();

	/** Dirty state mirrored up from the form (superforms tainted tracking). */
	let formDirty = $state(false);

	// Intercept in-app navigation (sidebar links, navbar menu, programmatic
	// goto), Cancel/back-arrow go through onRequestCancel instead.
	beforeNavigate((navigation) => {
		if (!formDirty || pageState.completed) return;
		navigation.cancel();
		pageState.requestLeave(navigation.to?.url.href ?? '/users', true);
	});

	// Browser refresh/close: the native prompt is the only option here.
	function handleBeforeUnload(event: BeforeUnloadEvent): void {
		if (formDirty && !pageState.completed) event.preventDefault();
	}
</script>

<svelte:window onbeforeunload={handleBeforeUnload} />

<div class="mx-auto flex w-full max-w-3xl flex-col gap-4">
	<div class="flex items-center gap-3">
		<Button
			variant="ghost"
			size="icon"
			onclick={() => pageState.requestLeave('/users', formDirty)}
			aria-label="Back to user management"
		>
			<IconArrowLeft />
		</Button>
		<div class="flex flex-col gap-1">
			<h2 class="font-heading text-2xl font-bold tracking-tight">Invite New User</h2>
			<p class="text-sm text-muted-foreground">
				Send an email invitation to onboard a staff member
			</p>
		</div>
	</div>

	<AddUserForm
		form={data.form}
		roles={data.roles}
		onDirtyChange={(isDirty) => (formDirty = isDirty)}
		onRequestCancel={(isDirty) => pageState.requestLeave('/users', isDirty)}
		onCompleted={() => (pageState.completed = true)}
	/>
</div>

<DiscardChangesDialog
	bind:open={pageState.discardOpen}
	onConfirm={() => pageState.confirmDiscard()}
	onCancel={() => pageState.cancelDiscard()}
/>
