<script lang="ts">
	import * as Sheet from '$lib/shadcn/components/ui/sheet';
	import { Button } from '$lib/shadcn/components/ui/button';
	import AccessMatrix from './AccessMatrix.svelte';
	import AccessMatrixToolbar from './AccessMatrixToolbar.svelte';
	import { IconLock, IconTrash } from '@tabler/icons-svelte';
	import type { AccessRole, PermissionCatalogItem, PermissionGroup } from '../types';

	interface Props {
		role: AccessRole | null;
		catalog: PermissionCatalogItem[];
		groups: PermissionGroup[];
		filtered: boolean;
		search: string;
		category: string;
		isChecked: (id: string) => boolean;
		dirty: boolean;
		saving: boolean;
		onToggle: (id: string) => void;
		onToggleCategory: (perms: readonly PermissionCatalogItem[]) => void;
		onRequestSave: () => void;
		onDelete: () => void;
		onClose: () => void;
	}

	let {
		role,
		catalog,
		groups,
		filtered,
		search = $bindable(''),
		category = $bindable(''),
		isChecked,
		dirty,
		saving,
		onToggle,
		onToggleCategory,
		onRequestSave,
		onDelete,
		onClose
	}: Props = $props();

	const isSystemAdmin = $derived(role?.name === 'System Admin');
</script>

<Sheet.Root
	open={role !== null}
	onOpenChange={(open) => {
		if (!open) onClose();
	}}
>
	<Sheet.Content side="right" class="flex h-full w-full flex-col gap-0 p-0 sm:max-w-xl">
		{#if role}
			<Sheet.Header class="border-b border-border p-6 pr-12 text-left">
				<div class="flex items-center gap-2">
					<Sheet.Title class="text-lg font-semibold">{role.name}</Sheet.Title>
					{#if isSystemAdmin}
						<span
							class="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground"
						>
							<IconLock class="size-2.5" />
							Read-only
						</span>
					{:else if !role.is_system}
						<span
							class="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary"
						>
							Custom
						</span>
					{/if}
				</div>
				<Sheet.Description class="mt-0.5 text-xs text-muted-foreground">
					{role.description ?? 'Configure the default permissions for this role.'}
				</Sheet.Description>
			</Sheet.Header>

			<div class="flex-1 space-y-4 overflow-y-auto p-6">
				{#if isSystemAdmin}
					<div
						class="rounded-lg border border-border bg-muted/40 p-4 text-center text-sm text-muted-foreground italic"
					>
						System Admin automatically holds every permission. Its preset is read-only.
					</div>
				{:else}
					<div
						class="rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 text-xs text-blue-700 dark:border-blue-800/40 dark:bg-blue-950/20 dark:text-blue-300"
					>
						<strong>Note:</strong> Preset changes apply instantly to
						<strong>every user</strong>
						assigned the "{role.name}" role.
					</div>
				{/if}

				<AccessMatrixToolbar bind:search bind:category {catalog} />

				{#if isSystemAdmin}
					<AccessMatrix
						{groups}
						{filtered}
						compact
						inheritedIds={new Set(catalog.map((p) => p.permission_id))}
						isChecked={() => false}
						onToggle={() => {}}
						onToggleCategory={() => {}}
					/>
				{:else}
					<AccessMatrix {groups} {filtered} compact {isChecked} {onToggle} {onToggleCategory} />
				{/if}
			</div>

			<Sheet.Footer
				class="flex shrink-0 flex-row items-center justify-between gap-3 border-t border-border bg-card p-4"
			>
				<div>
					{#if role && !role.is_system}
						<Button
							variant="outline"
							size="sm"
							class="hover:text-destructive-foreground gap-1.5 text-destructive hover:bg-destructive"
							onclick={onDelete}
							disabled={saving}
						>
							<IconTrash class="size-3.5" />
							Delete Role
						</Button>
					{/if}
				</div>
				<div class="flex items-center gap-3">
					{#if dirty}
						<span class="text-xs font-medium text-amber-600 dark:text-amber-400">
							Unsaved changes
						</span>
					{/if}
					{#if !isSystemAdmin}
						<Button size="sm" onclick={onRequestSave} disabled={saving || !dirty}>
							Save Preset
						</Button>
					{/if}
				</div>
			</Sheet.Footer>
		{/if}
	</Sheet.Content>
</Sheet.Root>
