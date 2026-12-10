<script lang="ts">
	import {
		CAPABILITY_SPOTLIGHT,
		effectivePermissionMap,
		groupEffectivePermissions,
		type EffectivePermissionSource,
		type UserProfileDetail
	} from '../types';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import {
		IconCheck,
		IconChevronDown,
		IconKey,
		IconShieldCheck,
		IconX
	} from '@tabler/icons-svelte';
	import { slide } from 'svelte/transition';
	import { cn } from '$lib/shadcn/utils.js';

	interface Props {
		user: UserProfileDetail;
		/** Link target for the full editor (Permissions tab). Null hides the link. */
		permissionsHref?: string | null;
	}

	let { user, permissionsHref = null }: Props = $props();

	let expanded = $state(false);

	const byKey = $derived(effectivePermissionMap(user.effective_permissions));
	const groups = $derived(groupEffectivePermissions(user.effective_permissions));
	const isSystemAdmin = $derived(user.role === 'System Admin');
	const overrideCount = $derived(
		user.effective_permissions.filter((p) => p.source === 'override').length
	);

	const SOURCE_BADGE: Record<EffectivePermissionSource, { label: string; class: string }> = {
		system: {
			label: 'System',
			class: 'border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400'
		},
		role: {
			label: 'Role',
			class: 'border-slate-500/30 bg-slate-500/10 text-slate-600 dark:text-slate-400'
		},
		override: {
			label: 'Override',
			class: 'border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400'
		}
	};
</script>

{#snippet sourceBadge(source: EffectivePermissionSource)}
	{@const meta = SOURCE_BADGE[source]}
	<Badge variant="outline" class={cn('text-[10px] font-semibold uppercase', meta.class)}>
		{meta.label}
	</Badge>
{/snippet}

<div class="rounded-xl border bg-card text-card-foreground shadow-sm">
	<!-- Card Header (click to collapse/expand the full matrix) -->
	<button
		type="button"
		class="flex w-full items-center justify-between gap-3 p-6 pb-4 text-left"
		onclick={() => (expanded = !expanded)}
		aria-expanded={expanded}
	>
		<div class="flex items-center gap-3">
			<div
				class="flex size-9 items-center justify-center rounded-lg border bg-muted text-foreground"
			>
				<IconShieldCheck class="size-4 text-primary" />
			</div>
			<div>
				<h2 class="text-base font-bold text-foreground">Effective Permissions Preview</h2>
				<p class="text-xs text-muted-foreground">
					{user.effective_permissions.length} grant{user.effective_permissions.length === 1
						? ''
						: 's'}
					{#if isSystemAdmin}
						· full system access
					{:else if overrideCount > 0}
						· includes {overrideCount} individual override{overrideCount === 1 ? '' : 's'}
					{:else}
						· inherited from the {user.role} role
					{/if}
				</p>
			</div>
		</div>
		<IconChevronDown
			class={cn(
				'size-4 shrink-0 text-muted-foreground transition-transform',
				expanded && 'rotate-180'
			)}
		/>
	</button>

	<div class="px-6 pb-6">
		{#if isSystemAdmin}
			<div
				class="rounded-lg border border-blue-200 bg-blue-50/50 p-4 text-sm text-blue-700 dark:border-blue-800/40 dark:bg-blue-950/20 dark:text-blue-300"
			>
				System Admin accounts automatically hold every permission. This account bypasses all
				permission checks.
			</div>
		{:else}
			<!-- Capability spotlight: high-signal operational privileges -->
			<div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
				{#each CAPABILITY_SPOTLIGHT as capability (capability.key)}
					{@const grant = byKey.get(capability.key)}
					<div
						class={cn(
							'flex items-center justify-between gap-2 rounded-lg border p-2.5',
							grant ? 'bg-muted/40' : 'opacity-55'
						)}
					>
						<span class="flex min-w-0 items-center gap-2 text-xs font-medium">
							{#if grant}
								<IconCheck class="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
							{:else}
								<IconX class="size-3.5 shrink-0 text-muted-foreground" />
							{/if}
							<span class="truncate">{capability.label}</span>
						</span>
						{#if grant && grant.source !== 'role'}
							{@render sourceBadge(grant.source)}
						{/if}
					</div>
				{/each}
			</div>
		{/if}

		<!-- Expanded: every effective grant grouped by category -->
		{#if expanded && !isSystemAdmin}
			<div transition:slide={{ duration: 200 }} class="mt-4 space-y-4 border-t pt-4">
				{#each groups as group (group.category)}
					<div>
						<h3 class="mb-2 text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
							{group.category}
						</h3>
						<div class="flex flex-wrap gap-1.5">
							{#each group.permissions as permission (permission.key)}
								<span
									class="inline-flex items-center gap-1.5 rounded-md border bg-muted/40 px-2 py-1 text-xs font-medium"
								>
									<IconKey class="size-3 text-muted-foreground" />
									{permission.label}
									{#if permission.source !== 'role'}
										{@render sourceBadge(permission.source)}
									{/if}
								</span>
							{/each}
						</div>
					</div>
				{/each}
			</div>
		{/if}

		{#if permissionsHref}
			<div class="mt-4 border-t pt-4">
				<Button
					variant="outline"
					size="sm"
					href={permissionsHref}
					class="h-8 gap-2 text-xs font-medium"
				>
					<IconShieldCheck class="size-3.5 text-muted-foreground" />
					Manage in Permissions & Roles
				</Button>
			</div>
		{/if}
	</div>
</div>
