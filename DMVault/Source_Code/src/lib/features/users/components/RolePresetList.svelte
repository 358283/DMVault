<script lang="ts">
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconGitCompare, IconLock, IconPlus } from '@tabler/icons-svelte';
	import type { AccessRole } from '../types';

	interface Props {
		roles: AccessRole[];
		activeRoleName: string | null;
		grantCounts: Record<string, number>;
		onOpenPreset: (role: AccessRole) => void;
		onCompare: () => void;
		onCreateRole: () => void;
	}

	let { roles, activeRoleName, grantCounts, onOpenPreset, onCompare, onCreateRole }: Props =
		$props();
</script>

<aside
	class="flex w-full shrink-0 flex-col gap-4 border-b border-border pb-6 md:w-64 md:border-r md:border-b-0 md:pr-6 md:pb-0"
>
	<div>
		<h2 class="mb-1 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
			Role Presets
		</h2>
		<p class="text-[11px] leading-normal text-muted-foreground">
			Click a role to view & configure its template permissions.
		</p>
	</div>

	<div class="flex flex-col gap-1.5">
		{#each roles as role (role.role_id)}
			{@const active = activeRoleName === role.name}
			<button
				type="button"
				class="flex w-full items-center justify-between gap-2 rounded-md border p-2 text-left text-sm font-medium transition-colors
					{active
					? 'border-primary/40 bg-primary/5 text-foreground'
					: 'border-border/50 bg-card hover:bg-muted/50'}"
				onclick={() => onOpenPreset(role)}
			>
				<span class="flex min-w-0 items-center gap-1.5">
					{#if role.name === 'System Admin'}
						<IconLock class="size-3.5 shrink-0 text-muted-foreground" />
					{/if}
					<span class="truncate">{role.name}</span>
					{#if !role.is_system}
						<span
							class="shrink-0 rounded bg-primary/10 px-1 py-0.5 text-[9px] font-semibold text-primary"
						>
							Custom
						</span>
					{/if}
				</span>
				<span class="shrink-0 text-[10px] font-normal text-muted-foreground">
					{role.name === 'System Admin' ? 'All' : (grantCounts[role.name] ?? 0)}
				</span>
			</button>
		{/each}
	</div>

	<div class="flex flex-col gap-2">
		<Button variant="outline" size="sm" class="justify-center gap-1.5" onclick={onCompare}>
			<IconGitCompare class="size-3.5" />
			Compare Roles
		</Button>
		<Button variant="outline" size="sm" class="justify-center gap-1.5" onclick={onCreateRole}>
			<IconPlus class="size-3.5" />
			New Role
		</Button>
	</div>
</aside>
