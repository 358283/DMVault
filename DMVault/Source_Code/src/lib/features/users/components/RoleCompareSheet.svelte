<script lang="ts">
	import * as Sheet from '$lib/shadcn/components/ui/sheet';
	import * as Select from '$lib/shadcn/components/ui/select';
	import * as Table from '$lib/shadcn/components/ui/table';
	import AccessMatrixToolbar from './AccessMatrixToolbar.svelte';
	import { cn } from '$lib/shadcn/utils.js';
	import { IconCheck, IconMinus, IconSearch } from '@tabler/icons-svelte';
	import type { AccessRole, PermissionCatalogItem, PermissionGroup } from '../types';

	interface Props {
		open: boolean;
		roles: AccessRole[];
		catalog: PermissionCatalogItem[];
		groups: PermissionGroup[];
		roleA: string;
		roleB: string;
		search: string;
		category: string;
		differencesOnly: boolean;
		has: (roleName: string, permissionId: string) => boolean;
	}

	let {
		open = $bindable(false),
		roles,
		catalog,
		groups,
		roleA = $bindable(''),
		roleB = $bindable(''),
		search = $bindable(''),
		category = $bindable(''),
		differencesOnly = $bindable(false),
		has
	}: Props = $props();

	function visiblePerms(perms: readonly PermissionCatalogItem[]): PermissionCatalogItem[] {
		if (!differencesOnly) return [...perms];
		return perms.filter((p) => has(roleA, p.permission_id) !== has(roleB, p.permission_id));
	}

	function grantCounts(roleName: string): { granted: number; total: number } {
		if (roleName === 'System Admin') return { granted: catalog.length, total: catalog.length };
		const granted = catalog.filter((p) => has(roleName, p.permission_id)).length;
		return { granted, total: catalog.length };
	}

	const diffCount = $derived(
		catalog.filter((p) => has(roleA, p.permission_id) !== has(roleB, p.permission_id)).length
	);
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="right" class="flex h-full w-full flex-col gap-0 p-0 sm:max-w-2xl">
		<Sheet.Header class="border-b border-border p-6 text-left">
			<Sheet.Title class="text-lg font-semibold">Compare Role Presets</Sheet.Title>
			<Sheet.Description class="mt-0.5 text-xs text-muted-foreground">
				Audit permission coverage between two roles side by side.
			</Sheet.Description>
		</Sheet.Header>

		<div class="flex-1 space-y-4 overflow-y-auto p-6">
			<div class="grid grid-cols-2 gap-3">
				<div class="space-y-1.5">
					<span class="text-xs font-medium text-muted-foreground">Role A</span>
					<Select.Root type="single" value={roleA} onValueChange={(v: string) => (roleA = v)}>
						<Select.Trigger class="w-full">{roleA || 'Select role'}</Select.Trigger>
						<Select.Content>
							<Select.Group>
								{#each roles as role (role.role_id)}
									<Select.Item value={role.name} label={role.name} />
								{/each}
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</div>
				<div class="space-y-1.5">
					<span class="text-xs font-medium text-muted-foreground">Role B</span>
					<Select.Root type="single" value={roleB} onValueChange={(v: string) => (roleB = v)}>
						<Select.Trigger class="w-full">{roleB || 'Select role'}</Select.Trigger>
						<Select.Content>
							<Select.Group>
								{#each roles as role (role.role_id)}
									<Select.Item value={role.name} label={role.name} />
								{/each}
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</div>
			</div>

			{#if roleA && roleB}
				{@const a = grantCounts(roleA)}
				{@const b = grantCounts(roleB)}
				<div class="grid grid-cols-2 gap-3">
					<div class="rounded-lg border border-border bg-card p-3 text-center">
						<p class="text-lg font-bold">
							{a.granted}<span class="text-xs font-normal text-muted-foreground">/{a.total}</span>
						</p>
						<p
							class="truncate text-[10px] font-medium tracking-wider text-muted-foreground uppercase"
						>
							{roleA}
						</p>
					</div>
					<div class="rounded-lg border border-border bg-card p-3 text-center">
						<p class="text-lg font-bold">
							{b.granted}<span class="text-xs font-normal text-muted-foreground">/{b.total}</span>
						</p>
						<p
							class="truncate text-[10px] font-medium tracking-wider text-muted-foreground uppercase"
						>
							{roleB}
						</p>
					</div>
				</div>

				<AccessMatrixToolbar bind:search bind:category {catalog} />

				<label class="flex items-center gap-2 text-xs font-medium">
					<button
						type="button"
						role="switch"
						aria-checked={differencesOnly}
						aria-label="Show differences only"
						class={cn(
							'flex h-4.5 w-8 items-center rounded-full border px-0.5 transition-colors',
							differencesOnly ? 'justify-end border-primary bg-primary' : 'justify-start bg-muted'
						)}
						onclick={() => (differencesOnly = !differencesOnly)}
					>
						<span
							class={cn(
								'size-3 rounded-full transition-colors',
								differencesOnly ? 'bg-primary-foreground' : 'bg-muted-foreground/50'
							)}
						></span>
					</button>
					Differences only
					<span class="font-normal text-muted-foreground">
						({diffCount}
						{diffCount === 1 ? 'differs' : 'differ'})
					</span>
				</label>

				<div class="overflow-hidden rounded-lg border border-border bg-card">
					<Table.Root>
						<Table.Header>
							<Table.Row>
								<Table.Head>Permission</Table.Head>
								<Table.Head class="w-20 text-center">{roleA}</Table.Head>
								<Table.Head class="w-20 text-center">{roleB}</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{@const visibleGroups = groups
								.map((g) => ({ ...g, permissions: visiblePerms(g.permissions) }))
								.filter((g) => g.permissions.length > 0)}
							{#if visibleGroups.length === 0}
								<Table.Row>
									<Table.Cell colspan={3} class="py-10 text-center">
										<div class="flex flex-col items-center gap-2 text-muted-foreground">
											<IconSearch class="size-5" />
											<p class="text-sm">
												{differencesOnly
													? 'No differences between these roles.'
													: 'No permissions match the current search or filters.'}
											</p>
										</div>
									</Table.Cell>
								</Table.Row>
							{/if}
							{#each visibleGroups as group (group.category)}
								<Table.Row
									class="bg-muted/40 text-xs font-semibold tracking-wider text-muted-foreground uppercase hover:bg-muted/40"
								>
									<Table.Cell colspan={3}>{group.category}</Table.Cell>
								</Table.Row>
								{#each group.permissions as perm (perm.permission_id)}
									{@const aHas = has(roleA, perm.permission_id)}
									{@const bHas = has(roleB, perm.permission_id)}
									{@const differs = aHas !== bHas}
									<Table.Row class={differs ? 'bg-amber-500/5' : ''}>
										<Table.Cell>
											<div class="flex flex-col">
												<span class="text-xs font-medium">{perm.label}</span>
												<span class="font-mono text-[10px] text-muted-foreground/70">
													{perm.key}
												</span>
											</div>
										</Table.Cell>
										<Table.Cell class="text-center">
											{#if aHas}
												<IconCheck
													class={cn(
														'mx-auto size-4',
														differs ? 'text-emerald-500' : 'text-muted-foreground/50'
													)}
												/>
											{:else}
												<IconMinus
													class={cn(
														'mx-auto size-4',
														differs ? 'text-red-400' : 'text-muted-foreground/30'
													)}
												/>
											{/if}
										</Table.Cell>
										<Table.Cell class="text-center">
											{#if bHas}
												<IconCheck
													class={cn(
														'mx-auto size-4',
														differs ? 'text-emerald-500' : 'text-muted-foreground/50'
													)}
												/>
											{:else}
												<IconMinus
													class={cn(
														'mx-auto size-4',
														differs ? 'text-red-400' : 'text-muted-foreground/30'
													)}
												/>
											{/if}
										</Table.Cell>
									</Table.Row>
								{/each}
							{/each}
						</Table.Body>
					</Table.Root>
				</div>
			{:else}
				<div
					class="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground"
				>
					Select two roles above to compare their permission coverage.
				</div>
			{/if}
		</div>
	</Sheet.Content>
</Sheet.Root>
