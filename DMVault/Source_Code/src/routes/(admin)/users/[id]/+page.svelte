<script lang="ts">
	import type { PageProps } from './$types';
	import { untrack } from 'svelte';
	import { goto, invalidateAll, beforeNavigate } from '$app/navigation';
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconArchive, IconPencil, IconRestore, IconSparkles } from '@tabler/icons-svelte';
	import { getUserDisplayName } from '$lib/features/users/types';
	import {
		buildUserEditData,
		canGovernStatus,
		canGovernTarget,
		editDataToPayload,
		isUserEditDirty,
		validateUserEditData,
		validateUserField,
		type UserFieldErrors
	} from '$lib/features/users/profile';
	import UserDetailSections from '$lib/features/users/components/UserDetailSections.svelte';
	import UserEditDock from '$lib/features/users/components/UserEditDock.svelte';
	import EffectivePermissionsCard from '$lib/features/users/components/EffectivePermissionsCard.svelte';
	import UserSecuritySummaryCard from '$lib/features/users/components/UserSecuritySummaryCard.svelte';
	import ArchiveUserDialog from '$lib/features/users/components/ArchiveUserDialog.svelte';
	import DiscardChangesDialog from '$lib/features/users/components/DiscardChangesDialog.svelte';

	let { data }: PageProps = $props();

	const target = $derived(data.target);
	const displayName = $derived(getUserDisplayName(target));
	const isSelf = $derived(data.viewer.id === target.user_id);
	const roleEditable = $derived(
		canGovernTarget(
			{ id: data.viewer.id, role: data.viewer.role, isRoot: data.viewer.isRoot },
			{ id: target.user_id, role: target.role }
		)
	);

	// ─── Edit state ─────────────────────────────────────────────────────────
	let isEditing = $state(false);
	let saving = $state(false);
	let editData = $state(untrack(() => buildUserEditData(data.target)));
	let originalData = $state(untrack(() => buildUserEditData(data.target)));
	let errors = $state<UserFieldErrors>({});

	const dirty = $derived(isUserEditDirty(originalData, editData));
	const canSave = $derived(
		dirty && Object.keys(validateUserEditData(editData, phoneParts())).length === 0
	);

	// Never throws, an invalid form renders an empty payload (Save is
	// disabled in that state anyway; the server rejects empty payloads).
	const payloadJson = $derived.by(() => {
		try {
			return JSON.stringify(editDataToPayload(editData));
		} catch {
			return '';
		}
	});

	let sectionsRef: ReturnType<typeof UserDetailSections> | undefined = $state();

	function phoneParts(): { dialCode: string; localNumber: string } {
		return sectionsRef?.getPhoneParts() ?? { dialCode: '+63', localNumber: '' };
	}

	function toggleEdit(): void {
		if (!isEditing) {
			editData = buildUserEditData(target);
			originalData = buildUserEditData(target);
			errors = {};
			isEditing = true;
		}
	}

	function cancelEdit(): void {
		editData = buildUserEditData(target);
		errors = {};
		isEditing = false;
	}

	function handleBlurField(field: keyof typeof editData): void {
		const message = validateUserField(field, editData, phoneParts());
		if (message === null) {
			const next = { ...errors };
			delete next[field];
			errors = next;
		} else {
			errors = { ...errors, [field]: message };
		}
	}

	function handlePhoneBlur(): void {
		handleBlurField('contact_number');
	}

	// ─── Dirty-state navigation guard ───────────────────────────────────────
	let discardOpen = $state(false);
	let pendingHref = $state<string | null>(null);

	beforeNavigate((navigation) => {
		if (!isEditing || !dirty) return;
		navigation.cancel();
		pendingHref = navigation.to?.url.href ?? '/users';
		discardOpen = true;
	});

	function handleBeforeUnload(event: BeforeUnloadEvent): void {
		if (isEditing && dirty) event.preventDefault();
	}

	function confirmDiscard(): void {
		discardOpen = false;
		const href = pendingHref;
		pendingHref = null;
		isEditing = false;
		if (href) goto(href);
	}

	function cancelDiscard(): void {
		discardOpen = false;
		pendingHref = null;
	}

	// ─── Archive / restore ──────────────────────────────────────────────────
	let archiveOpen = $state(false);
	let archiving = $state(false);
	let statusForm = $state<HTMLFormElement>();

	function requestToggleStatus(): void {
		archiveOpen = true;
	}

	function confirmToggleStatus(): void {
		archiving = true;
		statusForm?.requestSubmit();
	}

	function errorOf(result: { data?: unknown }, fallback: string): string {
		const data = result.data as { saveError?: string; statusError?: string } | undefined;
		return data?.saveError ?? data?.statusError ?? fallback;
	}
</script>

<svelte:window onbeforeunload={handleBeforeUnload} />

<!-- Profile edit form -->
<form
	method="POST"
	action="?/saveUser"
	use:enhance={() => {
		saving = true;
		return async ({ result }) => {
			saving = false;
			if (result.type === 'failure') {
				toast.error(errorOf(result, 'Failed to save user changes.'));
				return;
			}
			if (result.type === 'error') {
				toast.error(result.error?.message ?? 'An unexpected error occurred.');
				return;
			}
			toast.success('User profile updated.');
			isEditing = false;
			errors = {};
			await invalidateAll();
		};
	}}
	class="space-y-6"
>
	<input type="hidden" name="payload" value={payloadJson} />

	<!-- ACTIONS toolbar -->
	<div class="flex items-center gap-3 rounded-xl border bg-card p-3 text-card-foreground shadow-sm">
		<Badge variant="outline" class="text-xs font-semibold text-muted-foreground uppercase">
			Actions
		</Badge>

		{#if isEditing}
			<Badge variant="secondary" class="h-8 gap-1.5 px-3 text-xs font-medium">
				<IconSparkles class="size-3.5 text-primary" />
				Currently Editing
			</Badge>
		{:else}
			<Button
				variant="outline"
				size="sm"
				type="button"
				disabled={!data.can.edit}
				onclick={toggleEdit}
				class="h-8 gap-2 text-xs font-medium"
			>
				<IconPencil class="size-3.5 text-muted-foreground" />
				Edit Profile
			</Button>

			{#if data.can.archive && canGovernStatus(data.viewer, { id: target.user_id, role: target.role })}
				<Button
					variant="outline"
					size="sm"
					type="button"
					onclick={requestToggleStatus}
					class="h-8 gap-2 text-xs font-medium {target.is_active
						? 'text-destructive hover:text-destructive'
						: ''}"
				>
					{#if target.is_active}
						<IconArchive class="size-3.5" />
						Archive Account
					{:else}
						<IconRestore class="size-3.5" />
						Restore Account
					{/if}
				</Button>
			{/if}
		{/if}
	</div>

	<!-- Two-column detail cards -->
	<UserDetailSections
		bind:this={sectionsRef}
		user={target}
		{isEditing}
		bind:editData
		{errors}
		availableRoles={data.availableRoles}
		{roleEditable}
		{isSelf}
		onBlurField={handleBlurField}
		onPhoneBlur={handlePhoneBlur}
	/>

	<!-- Floating sticky bottom edit dock -->
	{#if isEditing}
		<UserEditDock userName={displayName} {saving} {canSave} onCancel={cancelEdit} />
	{/if}
</form>

<!-- Capability + security insight cards (view-mode context) -->
{#if !isEditing}
	<EffectivePermissionsCard
		user={target}
		permissionsHref={data.can.managePermissions ? `/users/${target.user_id}/permissions` : null}
	/>

	<UserSecuritySummaryCard
		user={target}
		activity={data.activity}
		activityHref={`/users/${target.user_id}/activity`}
	/>
{/if}

<!-- Hidden archive/restore form -->
<form
	bind:this={statusForm}
	method="POST"
	action="?/setUserStatus"
	class="hidden"
	use:enhance={() => {
		return async ({ result }) => {
			archiving = false;
			if (result.type === 'failure') {
				toast.error(errorOf(result, 'Failed to update the account status.'));
				return;
			}
			if (result.type === 'error') {
				toast.error(result.error?.message ?? 'An unexpected error occurred.');
				return;
			}
			archiveOpen = false;
			toast.success(target.is_active ? 'Account archived.' : 'Account restored.');
			await invalidateAll();
		};
	}}
>
	<input type="hidden" name="status" value={target.is_active ? 'archived' : 'active'} />
</form>

<ArchiveUserDialog
	bind:open={archiveOpen}
	userName={displayName}
	isActive={target.is_active}
	submitting={archiving}
	onConfirm={confirmToggleStatus}
	onCancel={() => (archiveOpen = false)}
/>

<DiscardChangesDialog bind:open={discardOpen} onConfirm={confirmDiscard} onCancel={cancelDiscard} />
