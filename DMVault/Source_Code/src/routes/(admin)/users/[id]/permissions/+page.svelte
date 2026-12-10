<script lang="ts">
	import type { PageProps } from './$types';
	import { UserAccessPageState } from './page.svelte';
	import { enhance } from '$app/forms';
	import { beforeNavigate, invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/shadcn/components/ui/button';
	import AccessMatrix from '$lib/features/users/components/AccessMatrix.svelte';
	import AccessMatrixToolbar from '$lib/features/users/components/AccessMatrixToolbar.svelte';
	import RolePresetList from '$lib/features/users/components/RolePresetList.svelte';
	import RolePresetSheet from '$lib/features/users/components/RolePresetSheet.svelte';
	import RoleCompareSheet from '$lib/features/users/components/RoleCompareSheet.svelte';
	import ReviewAccessChangesDialog from '$lib/features/users/components/ReviewAccessChangesDialog.svelte';
	import CreateRoleDialog from '$lib/features/users/components/CreateRoleDialog.svelte';
	import DeleteRoleDialog from '$lib/features/users/components/DeleteRoleDialog.svelte';
	import DiscardChangesDialog from '$lib/features/users/components/DiscardChangesDialog.svelte';
	import { getUserDisplayName } from '$lib/features/users/types';
	import { untrack } from 'svelte';

	let { data }: PageProps = $props();

	const pageState = new UserAccessPageState();

	// Server data is the source of truth, re-seed editable state on every
	// load/invalidation. untrack() keeps the effect from subscribing to
	// pageState internals (activeRole/editable sets) that syncData touches, so
	// opening a drawer or toggling a row never triggers a destructive re-seed.
	$effect(() => {
		const { override_ids } = data.target;
		const { rolePermissionMap, catalog } = data;
		untrack(() => pageState.syncData(override_ids, rolePermissionMap, catalog));
	});

	const displayName = $derived(getUserDisplayName(data.target));
	const inheritedIds = $derived(new Set(data.rolePermissionMap[data.target.role] ?? []));
	const isSystemAdminTarget = $derived(data.target.role === 'System Admin');
	const grantCounts = $derived(
		Object.fromEntries(
			Object.entries(data.rolePermissionMap).map(([role, ids]) => [role, ids.length])
		)
	);
	const matrixFiltered = $derived(pageState.search.trim() !== '' || pageState.category !== 'all');
	const presetFiltered = $derived(
		pageState.presetSearch.trim() !== '' || pageState.presetCategory !== 'all'
	);

	// ─── Submission plumbing ────────────────────────────────────────────────
	// All four mutations post through hidden forms so use:enhance handles the
	// request lifecycle; dialogs/review just stage values and requestSubmit().

	let createRoleError = $state<string | null>(null);
	let deleteRoleError = $state<string | null>(null);
	let createRoleName = $state('');
	let createRoleDescription = $state('');

	let overridesForm = $state<HTMLFormElement>();
	let presetForm = $state<HTMLFormElement>();
	let createRoleForm = $state<HTMLFormElement>();
	let deleteRoleForm = $state<HTMLFormElement>();

	function errorOf(result: { data?: unknown }, fallback: string): string {
		return (result.data as { error?: string } | undefined)?.error ?? fallback;
	}

	function createRoleSubmit(name: string, description: string): Promise<boolean> {
		createRoleError = null;
		createRoleName = name;
		createRoleDescription = description;
		// Hidden-input values must be staged one microtask before submit.
		queueMicrotask(() => createRoleForm?.requestSubmit());
		// Success/failure resolves in the enhance callback (closes on success);
		// returning true lets the dialog clear its fields immediately.
		return Promise.resolve(true);
	}

	// ─── Unsaved-changes guard ──────────────────────────────────────────────
	beforeNavigate((navigation) => {
		if (!pageState.anyDirty) return;
		navigation.cancel();
		pageState.requestLeave(navigation.to?.url.href ?? '/users');
	});

	function handleBeforeUnload(event: BeforeUnloadEvent): void {
		if (pageState.anyDirty) event.preventDefault();
	}
</script>

<svelte:window onbeforeunload={handleBeforeUnload} />

<div class="flex w-full flex-col gap-6">
	<p class="text-sm text-muted-foreground">
		Configure individual overrides for {data.target.email ?? 'this account'} · inherited grants come from
		the <span class="font-medium">{data.target.role}</span> role preset.
	</p>

	<div class="flex flex-col items-start gap-8 md:flex-row">
		<RolePresetList
			roles={data.roles}
			activeRoleName={pageState.activeRole?.name ?? null}
			{grantCounts}
			onOpenPreset={(role) => pageState.openPreset(role)}
			onCompare={() => pageState.openCompare(data.roles)}
			onCreateRole={() => {
				createRoleError = null;
				pageState.createRoleOpen = true;
			}}
		/>

		<!-- Main: individual override matrix -->
		<section class="flex w-full flex-1 flex-col gap-4">
			<div>
				<h3 class="text-base font-semibold">Individual Permission Overrides</h3>
				<p class="text-xs text-muted-foreground">
					Overrides stack on top of the
					<span class="font-medium">{data.target.role}</span>
					role preset. Inherited grants are locked. Change the role or edit its preset to adjust them.
				</p>
			</div>

			{#if isSystemAdminTarget}
				<div
					class="rounded-lg border border-blue-200 bg-blue-50/50 p-4 text-sm text-blue-700 dark:border-blue-800/40 dark:bg-blue-950/20 dark:text-blue-300"
				>
					System Admin accounts automatically hold every permission. Individual overrides are
					unnecessary and disabled.
				</div>
			{:else}
				<AccessMatrixToolbar
					bind:search={pageState.search}
					bind:category={pageState.category}
					catalog={data.catalog}
				/>

				<AccessMatrix
					groups={pageState.groups}
					{inheritedIds}
					filtered={matrixFiltered}
					isChecked={(id) => pageState.overrideIds.has(id)}
					onToggle={(id) => pageState.toggleOverride(id, inheritedIds)}
					onToggleCategory={(perms) => pageState.toggleOverrideCategory(perms, inheritedIds)}
				/>

				<div class="flex items-center gap-3">
					<Button
						type="button"
						disabled={pageState.saving || !pageState.overridesDirty}
						onclick={() => pageState.requestSaveOverrides()}
					>
						Save Overrides
					</Button>
					{#if pageState.overridesDirty}
						<span class="text-xs font-medium text-amber-600 dark:text-amber-400">
							You have unsaved changes to this user's permissions
						</span>
					{/if}
				</div>
			{/if}
		</section>
	</div>
</div>

<RolePresetSheet
	role={pageState.activeRole}
	catalog={data.catalog}
	groups={pageState.presetGroups}
	filtered={presetFiltered}
	bind:search={pageState.presetSearch}
	bind:category={pageState.presetCategory}
	isChecked={(id) => pageState.presetIds.has(id)}
	dirty={pageState.presetDirty}
	saving={pageState.saving}
	onToggle={(id) => pageState.togglePreset(id)}
	onToggleCategory={(perms) => pageState.togglePresetCategory(perms)}
	onRequestSave={() => pageState.requestSavePreset()}
	onDelete={() => {
		deleteRoleError = null;
		pageState.deleteRoleOpen = true;
	}}
	onClose={() => pageState.requestClosePreset()}
/>

<RoleCompareSheet
	bind:open={pageState.compareOpen}
	roles={data.roles}
	catalog={data.catalog}
	groups={pageState.compareGroups}
	bind:roleA={pageState.compareA}
	bind:roleB={pageState.compareB}
	bind:search={pageState.compareSearch}
	bind:category={pageState.compareCategory}
	bind:differencesOnly={pageState.differencesOnly}
	has={(roleName, id) => pageState.compareHas(roleName, id)}
/>

<ReviewAccessChangesDialog
	bind:open={pageState.reviewOpen}
	context={pageState.reviewContext}
	targetLabel={pageState.reviewContext === 'overrides'
		? `${displayName}'s overrides`
		: `the "${pageState.activeRole?.name}" preset`}
	added={pageState.reviewAdded}
	removed={pageState.reviewRemoved}
	bind:note={pageState.noteDraft}
	saving={pageState.saving}
	onconfirm={() => {
		pageState.saving = true;
		if (pageState.reviewContext === 'overrides') {
			overridesForm?.requestSubmit();
		} else {
			presetForm?.requestSubmit();
		}
	}}
/>

<CreateRoleDialog
	bind:open={pageState.createRoleOpen}
	submitting={pageState.creatingRole}
	error={createRoleError}
	onsubmit={createRoleSubmit}
/>

<DeleteRoleDialog
	bind:open={pageState.deleteRoleOpen}
	role={pageState.activeRole}
	submitting={pageState.deletingRole}
	error={deleteRoleError}
	onconfirm={() => {
		pageState.deletingRole = true;
		deleteRoleForm?.requestSubmit();
	}}
	oncancel={() => {
		pageState.deleteRoleOpen = false;
		deleteRoleError = null;
	}}
/>

<DiscardChangesDialog
	bind:open={pageState.discardOpen}
	onConfirm={() => pageState.confirmDiscard()}
	onCancel={() => pageState.cancelDiscard()}
/>

<!-- Hidden mutation forms (progressive-enhancement POST targets) -->
<form
	bind:this={overridesForm}
	method="POST"
	action="?/saveOverrides"
	class="hidden"
	use:enhance={() => {
		return async ({ result }) => {
			pageState.saving = false;
			if (result.type === 'failure') {
				toast.error(errorOf(result, 'Failed to save permissions.'));
				return;
			}
			pageState.reviewOpen = false;
			pageState.markOverridesSaved();
			toast.success('Permission overrides updated.');
			await invalidate('db:user-access');
		};
	}}
>
	<input
		type="hidden"
		name="payload"
		value={JSON.stringify({
			permission_ids: [...pageState.overrideIds],
			note: pageState.noteDraft
		})}
	/>
</form>

<form
	bind:this={presetForm}
	method="POST"
	action="?/saveRolePreset"
	class="hidden"
	use:enhance={() => {
		return async ({ result }) => {
			pageState.saving = false;
			if (result.type === 'failure') {
				toast.error(errorOf(result, 'Failed to save the preset.'));
				return;
			}
			pageState.reviewOpen = false;
			pageState.markPresetSaved();
			toast.success(`Preset for "${pageState.activeRole?.name}" updated.`);
			await invalidate('db:user-access');
		};
	}}
>
	<input
		type="hidden"
		name="payload"
		value={JSON.stringify({
			role: pageState.activeRole?.name ?? '',
			permission_ids: [...pageState.presetIds],
			note: pageState.noteDraft
		})}
	/>
</form>

<form
	bind:this={createRoleForm}
	method="POST"
	action="?/createRole"
	class="hidden"
	use:enhance={() => {
		return async ({ result }) => {
			pageState.creatingRole = false;
			if (result.type === 'failure') {
				createRoleError = errorOf(result, 'Failed to create role.');
				return;
			}
			createRoleError = null;
			pageState.createRoleOpen = false;
			toast.success(`Role "${createRoleName}" created.`);
			await invalidate('db:user-access');
		};
	}}
>
	<input type="hidden" name="name" value={createRoleName} />
	<input type="hidden" name="description" value={createRoleDescription} />
</form>

<form
	bind:this={deleteRoleForm}
	method="POST"
	action="?/deleteRole"
	class="hidden"
	use:enhance={() => {
		return async ({ result }) => {
			pageState.deletingRole = false;
			if (result.type === 'failure') {
				deleteRoleError = errorOf(result, 'Failed to delete role.');
				return;
			}
			deleteRoleError = null;
			pageState.deleteRoleOpen = false;
			pageState.closePreset();
			toast.success('Role deleted.');
			await invalidate('db:user-access');
		};
	}}
>
	<input type="hidden" name="role" value={pageState.activeRole?.name ?? ''} />
</form>
