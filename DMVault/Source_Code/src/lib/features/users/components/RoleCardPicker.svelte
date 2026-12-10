<script lang="ts">
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import { cn } from '$lib/shadcn/utils.js';
	import { slide } from 'svelte/transition';
	import { IconCheck, IconChevronDown, IconShieldCheck, IconShieldOff } from '@tabler/icons-svelte';
	import type { RolePermission, RoleWithPermissions } from '../types';

	interface Props {
		roles: RoleWithPermissions[];
		/** Currently selected role name ('' = none). Bindable, mirrors the form store. */
		value: string;
		invalid?: boolean;
	}

	let { roles, value = $bindable(''), invalid = false }: Props = $props();

	/** Number of permission badges shown before collapsing into "+N more". */
	const PREVIEW_COUNT = 4;

	let expandedRole = $state<string | null>(null);

	function toggleExpand(roleName: string): void {
		expandedRole = expandedRole === roleName ? null : roleName;
	}

	/** Groups a role's permissions by category, preserving first-seen order. */
	function groupByCategory(permissions: RolePermission[]): [string, RolePermission[]][] {
		const groups: [string, RolePermission[]][] = [];
		for (const permission of permissions) {
			const existing = groups.find(([category]) => category === permission.category);
			if (existing) existing[1].push(permission);
			else groups.push([permission.category, [permission]]);
		}
		return groups;
	}
</script>

<div class="flex flex-col gap-2" role="radiogroup" aria-label="Role selection">
	{#each roles as role (role.name)}
		{@const selected = value === role.name}
		{@const expanded = expandedRole === role.name}
		{@const preview = role.permissions.slice(0, PREVIEW_COUNT)}
		{@const remaining = role.permissions.length - preview.length}
		<div
			class={cn(
				'rounded-lg border transition-colors',
				selected ? 'border-primary bg-primary/5' : 'border-border bg-card',
				invalid && !selected && 'border-destructive/40'
			)}
		>
			<!-- Selectable card body -->
			<label class="flex cursor-pointer items-start gap-3 px-4 py-3">
				<input
					type="radio"
					name="role"
					value={role.name}
					checked={selected}
					onchange={() => (value = role.name)}
					class="sr-only"
				/>
				<span
					class={cn(
						'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors',
						selected ? 'border-primary bg-primary text-primary-foreground' : 'border-input'
					)}
					aria-hidden="true"
				>
					{#if selected}
						<IconCheck class="size-3" stroke={3} />
					{/if}
				</span>
				<span class="flex min-w-0 flex-1 flex-col gap-1.5">
					<span class="flex flex-wrap items-center gap-2">
						<span class="text-sm font-semibold">{role.name}</span>
						{#if role.name === 'System Admin'}
							<Badge
								class="border-destructive/30 bg-destructive/10 text-destructive dark:text-red-400"
							>
								<IconShieldCheck data-icon="inline-start" /> Full system access
							</Badge>
						{/if}
					</span>
					{#if role.description}
						<span class="text-xs text-muted-foreground">{role.description}</span>
					{/if}
					{#if role.name === 'System Admin'}
						<span class="text-xs text-muted-foreground italic">
							Bypasses every permission check; grant only to trusted administrators.
						</span>
					{:else if role.permissions.length === 0}
						<span class="flex items-center gap-1 text-xs text-muted-foreground italic">
							<IconShieldOff class="size-3.5" /> No permissions. Access must be granted manually.
						</span>
					{:else}
						<span class="flex flex-wrap gap-1 pt-0.5">
							{#each preview as permission (permission.key)}
								<Badge variant="outline" class="text-[11px] font-normal">
									{permission.label}
								</Badge>
							{/each}
							{#if remaining > 0}
								<Badge variant="secondary" class="text-[11px] font-normal">
									+{remaining} more
								</Badge>
							{/if}
						</span>
					{/if}
				</span>
			</label>

			<!-- Expandable permission breakdown -->
			{#if role.permissions.length > 0}
				<div class="border-t px-4">
					<button
						type="button"
						class="flex w-full items-center justify-between py-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
						aria-expanded={expanded}
						onclick={() => toggleExpand(role.name)}
					>
						{expanded
							? 'Hide permission breakdown'
							: `View all ${role.permissions.length} permissions`}
						<IconChevronDown
							class={cn('size-3.5 transition-transform duration-200', expanded && 'rotate-180')}
						/>
					</button>
					{#if expanded}
						<div transition:slide|local={{ duration: 150 }} class="pb-3">
							<div class="flex flex-col gap-2.5 rounded-md bg-muted/50 p-3">
								{#each groupByCategory(role.permissions) as [category, permissions] (category)}
									<div class="flex flex-col gap-1">
										<span
											class="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase"
										>
											{category}
										</span>
										<div class="flex flex-wrap gap-1">
											{#each permissions as permission (permission.key)}
												<Badge variant="outline" class="bg-background text-[11px] font-normal">
													{permission.label}
												</Badge>
											{/each}
										</div>
									</div>
								{/each}
							</div>
						</div>
					{/if}
				</div>
			{/if}
		</div>
	{/each}
</div>

{#if roles.length === 0}
	<Separator class="my-1" />
	<p class="text-sm text-muted-foreground italic">No roles available.</p>
{/if}
