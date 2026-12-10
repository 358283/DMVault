<script lang="ts">
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { USER_STATUS, type UserStatus } from '../types';
	import { IconFilter } from '@tabler/icons-svelte';

	interface Props {
		/** Current role filter ('all' or a role name) */
		role: string;
		/** Current status filter ('all' or a UserStatus) */
		status: string;
		/** Distinct roles present in the directory */
		roles: string[];
		activeCount: number;
		onRoleChange: (value: string) => void;
		onStatusChange: (value: string) => void;
		onClear: () => void;
	}

	let { role, status, roles, activeCount, onRoleChange, onStatusChange, onClear }: Props = $props();

	const roleLabel = $derived(role === 'all' ? 'All Roles' : role);
	const statusLabel = $derived(
		status === 'all' ? 'Active & Invited' : status.charAt(0).toUpperCase() + status.slice(1)
	);
	const statusOptions: { value: UserStatus; label: string }[] = USER_STATUS.map((s) => ({
		value: s,
		label: s.charAt(0).toUpperCase() + s.slice(1)
	}));
</script>

<Popover.Root>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline" class="relative">
				<IconFilter data-icon="inline-start" /> Filters
				{#if activeCount > 0}
					<span
						class="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-bold text-primary-foreground shadow-sm"
					>
						{activeCount}
					</span>
				{/if}
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-80" align="start">
		<div class="flex flex-col gap-4">
			<div class="flex items-center justify-between border-b pb-2">
				<h4 class="text-sm font-semibold">Filter Users</h4>
				{#if activeCount > 0}
					<Button
						variant="ghost"
						size="sm"
						class="h-auto p-0 text-xs text-muted-foreground hover:text-foreground"
						onclick={onClear}
					>
						Clear all
					</Button>
				{/if}
			</div>

			<div class="flex flex-col gap-2">
				<Label for="role-filter" class="text-xs text-muted-foreground">Role</Label>
				<Select.Root type="single" value={role} onValueChange={(v: string) => onRoleChange(v)}>
					<Select.Trigger id="role-filter" class="w-full">{roleLabel}</Select.Trigger>
					<Select.Content>
						<Select.Group>
							<Select.Item value="all" label="All Roles" />
							{#each roles as r (r)}
								<Select.Item value={r} label={r} />
							{/each}
						</Select.Group>
					</Select.Content>
				</Select.Root>
			</div>

			<div class="flex flex-col gap-2">
				<Label for="status-filter" class="text-xs text-muted-foreground">Status</Label>
				<Select.Root type="single" value={status} onValueChange={(v: string) => onStatusChange(v)}>
					<Select.Trigger id="status-filter" class="w-full">{statusLabel}</Select.Trigger>
					<Select.Content>
						<Select.Group>
							<Select.Item value="all" label="Active & Invited" />
							{#each statusOptions as s (s.value)}
								<Select.Item value={s.value} label={s.label} />
							{/each}
						</Select.Group>
					</Select.Content>
				</Select.Root>
			</div>
		</div>
	</Popover.Content>
</Popover.Root>
