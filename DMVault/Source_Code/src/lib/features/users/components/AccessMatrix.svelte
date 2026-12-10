<script lang="ts">
	import * as Table from '$lib/shadcn/components/ui/table';
	import { cn } from '$lib/shadcn/utils.js';
	import { IconCheck, IconLock, IconSearch } from '@tabler/icons-svelte';
	import type { PermissionCatalogItem, PermissionGroup } from '../types';

	interface Props {
		groups: PermissionGroup[];
		/**
		 * Permission ids granted by the target's role preset. Inherited rows are
		 * locked (checked + Role Default badge), there is no per-user deny.
		 * Pass an empty set in preset mode.
		 */
		inheritedIds?: ReadonlySet<string>;
		/** Empty-state hint under the table when filters match nothing. */
		filtered?: boolean;
		compact?: boolean;
		onToggle: (id: string, inherited: boolean) => void;
		onToggleCategory: (perms: readonly PermissionCatalogItem[]) => void;
		/** Checked-state lookup, supplied by the parent (SvelteSet.has). */
		isChecked: (id: string) => boolean;
	}

	let {
		groups,
		inheritedIds = new Set<string>(),
		filtered = false,
		compact = false,
		onToggle,
		onToggleCategory,
		isChecked
	}: Props = $props();

	function categoryAllOn(perms: readonly PermissionCatalogItem[]): boolean {
		return perms.every((p) => inheritedIds.has(p.permission_id) || isChecked(p.permission_id));
	}

	function categoryPartial(perms: readonly PermissionCatalogItem[]): boolean {
		const on = perms.filter(
			(p) => inheritedIds.has(p.permission_id) || isChecked(p.permission_id)
		).length;
		return on > 0 && on < perms.length;
	}
</script>

{#snippet box(interactive: boolean, checked: boolean, small = false, partial = false)}
	<span
		class={cn(
			'flex shrink-0 items-center justify-center rounded border transition-colors',
			small ? 'size-4' : 'size-4.5',
			checked
				? 'border-primary bg-primary text-primary-foreground'
				: partial
					? 'border-primary bg-primary/30'
					: 'border-muted-foreground/30',
			interactive && !checked && 'hover:border-primary/50',
			!interactive && 'cursor-not-allowed opacity-70'
		)}
	>
		{#if checked}
			<IconCheck class="size-3" />
		{:else if partial}
			<span class="size-1.5 rounded-sm bg-primary"></span>
		{/if}
	</span>
{/snippet}

<div class="overflow-hidden rounded-lg border border-border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head class={compact ? 'w-10' : 'w-12'}></Table.Head>
				<Table.Head>Permission</Table.Head>
				<Table.Head class="hidden sm:table-cell">Description</Table.Head>
				<Table.Head class="w-24 text-right">Source</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#if groups.length === 0}
				<Table.Row>
					<Table.Cell colspan={4} class="py-10 text-center">
						<div class="flex flex-col items-center gap-2 text-muted-foreground">
							<IconSearch class="size-5" />
							<p class="text-sm">
								{filtered
									? 'No permissions match the current search or filters.'
									: 'No permissions found.'}
							</p>
						</div>
					</Table.Cell>
				</Table.Row>
			{/if}
			{#each groups as group (group.category)}
				{@const allOn = categoryAllOn(group.permissions)}
				{@const partial = categoryPartial(group.permissions)}
				<Table.Row
					class="bg-muted/40 text-xs font-semibold tracking-wider text-muted-foreground uppercase hover:bg-muted/40"
				>
					<Table.Cell class={compact ? 'w-10' : 'w-12'}>
						<button
							type="button"
							class="inline-flex"
							onclick={() => onToggleCategory(group.permissions)}
							aria-label="Toggle all {group.category} permissions"
						>
							{@render box(true, allOn, true, partial)}
						</button>
					</Table.Cell>
					<Table.Cell colspan={3}>
						{group.category}
						<span class="ml-2 font-normal normal-case opacity-70">
							{group.permissions.filter(
								(p) => inheritedIds.has(p.permission_id) || isChecked(p.permission_id)
							).length}/{group.permissions.length}
						</span>
					</Table.Cell>
				</Table.Row>

				{#each group.permissions as perm (perm.permission_id)}
					{@const inherited = inheritedIds.has(perm.permission_id)}
					{@const checked = isChecked(perm.permission_id)}
					<Table.Row
						class={cn('transition-colors', !inherited && 'cursor-pointer hover:bg-accent/40')}
						onclick={() => onToggle(perm.permission_id, inherited)}
					>
						<Table.Cell class={cn(compact ? 'w-10 pl-5' : 'w-12 pl-8')}>
							{@render box(!inherited, inherited || checked)}
						</Table.Cell>
						<Table.Cell>
							<div class="flex flex-col">
								<span class={compact ? 'text-xs font-medium' : 'text-sm font-medium'}>
									{perm.label}
								</span>
								<span class="font-mono text-[10px] text-muted-foreground/70">{perm.key}</span>
							</div>
						</Table.Cell>
						<Table.Cell class="hidden text-xs text-muted-foreground sm:table-cell">
							{perm.description ?? ''}
						</Table.Cell>
						<Table.Cell class="text-right">
							{#if inherited}
								<span
									class="inline-flex items-center gap-1 rounded bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-blue-600 dark:text-blue-400"
								>
									<IconLock class="size-2.5" />
									Role Default
								</span>
							{:else if checked}
								<span
									class="inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-primary"
								>
									Override
								</span>
							{/if}
						</Table.Cell>
					</Table.Row>
				{/each}
			{/each}
		</Table.Body>
	</Table.Root>
</div>
