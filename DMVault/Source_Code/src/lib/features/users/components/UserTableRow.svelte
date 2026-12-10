<script lang="ts">
	import * as Table from '$lib/shadcn/components/ui/table';
	import * as DropdownMenu from '$lib/shadcn/components/ui/dropdown-menu';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import UserStatusBadge from './UserStatusBadge.svelte';
	import { getUserDisplayName, getUserStatus, type AdminUser } from '../types';
	import { formatDate } from '$lib/utils/formatter';
	import { goto } from '$app/navigation';
	import {
		IconArchive,
		IconDotsVertical,
		IconEye,
		IconId,
		IconKey,
		IconLockPassword,
		IconRestore,
		IconSend,
		IconTrash,
		IconUserShield
	} from '@tabler/icons-svelte';

	interface Props {
		user: AdminUser;
		onQuickView: (user: AdminUser) => void;
		/** Caller holds permissions.manage → shows the Edit Access entry point. */
		canManageAccess?: boolean;
		/** Caller holds users.archive → shows Archive/Restore (never for self). */
		canArchive?: boolean;
		/** Caller holds users.delete → shows Delete (archived accounts only). */
		canDelete?: boolean;
		/** Caller holds users.reset_password → shows Reset Password (active accounts). */
		canResetPassword?: boolean;
		/** Caller holds users.create → shows Invite Again (pending invites only). */
		canInviteAgain?: boolean;
		/** Caller may change THIS row's role (System Admin, never their own). */
		canChangeRole?: boolean;
		/** Row belongs to the caller, self-targeting actions stay hidden. */
		isSelf?: boolean;
		onArchive: (user: AdminUser) => void;
		onDelete: (user: AdminUser) => void;
		onResetPassword: (user: AdminUser) => void;
		onInviteAgain: (user: AdminUser) => void;
		onChangeRole: (user: AdminUser) => void;
	}

	let {
		user,
		onQuickView,
		canManageAccess = false,
		canArchive = false,
		canDelete = false,
		canResetPassword = false,
		canInviteAgain = false,
		canChangeRole = false,
		isSelf = false,
		onArchive,
		onDelete,
		onResetPassword,
		onInviteAgain,
		onChangeRole
	}: Props = $props();

	const showResetPassword = $derived(canResetPassword && user.is_active && user.email !== null);
	const showInviteAgain = $derived(
		canInviteAgain && getUserStatus(user) === 'invited' && user.email !== null
	);
	const showArchive = $derived(canArchive && !isSelf);
	const showDelete = $derived(canDelete && !user.is_active && !isSelf);
</script>

<Table.Row
	class="cursor-pointer transition-colors"
	tabindex={0}
	onclick={() => onQuickView(user)}
	onkeydown={(e: KeyboardEvent) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			onQuickView(user);
		}
	}}
>
	<Table.Cell class="whitespace-nowrap">
		<div class="flex flex-col">
			<span class="font-medium">{getUserDisplayName(user)}</span>
			{#if user.middle_name}
				<span class="text-xs text-muted-foreground">{user.middle_name}</span>
			{/if}
		</div>
	</Table.Cell>
	<Table.Cell class="whitespace-nowrap text-muted-foreground">{user.email ?? 'N/A'}</Table.Cell>
	<Table.Cell>
		<Badge variant="outline">{user.role}</Badge>
	</Table.Cell>
	<Table.Cell><UserStatusBadge {user} /></Table.Cell>
	<Table.Cell class="whitespace-nowrap text-muted-foreground">
		{formatDate(user.created_at)}
	</Table.Cell>
	<Table.Cell class="w-10 text-right" onclick={(e: MouseEvent) => e.stopPropagation()}>
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="ghost" size="icon" aria-label="User actions">
						<IconDotsVertical />
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="end" class="w-56">
				<DropdownMenu.Group>
					<DropdownMenu.Item onclick={() => onQuickView(user)}>
						<IconEye /> Quick View
					</DropdownMenu.Item>
					<DropdownMenu.Item onclick={() => goto(`/users/${user.user_id}`)}>
						<IconId /> Open Profile
					</DropdownMenu.Item>
					{#if canManageAccess}
						<DropdownMenu.Item onclick={() => goto(`/users/${user.user_id}/permissions`)}>
							<IconKey /> Edit Access
						</DropdownMenu.Item>
					{/if}
					{#if canChangeRole}
						<DropdownMenu.Item onclick={() => onChangeRole(user)}>
							<IconUserShield /> Change Role
						</DropdownMenu.Item>
					{/if}
					{#if showInviteAgain}
						<DropdownMenu.Item onclick={() => onInviteAgain(user)}>
							<IconSend /> Invite Again
						</DropdownMenu.Item>
					{/if}
					{#if showResetPassword}
						<DropdownMenu.Item
							class="text-yellow-600 focus:bg-yellow-500/10 focus:text-yellow-600 focus:**:text-yellow-600 dark:text-yellow-400 dark:focus:bg-yellow-500/20 dark:focus:text-yellow-400 dark:focus:**:text-yellow-400"
							onclick={() => onResetPassword(user)}
						>
							<IconLockPassword /> Reset Password
						</DropdownMenu.Item>
					{/if}
					{#if showArchive}
						<DropdownMenu.Separator />
						{#if user.is_active}
							<DropdownMenu.Item variant="destructive" onclick={() => onArchive(user)}>
								<IconArchive /> Archive User
							</DropdownMenu.Item>
						{:else}
							<DropdownMenu.Item onclick={() => onArchive(user)}>
								<IconRestore /> Restore User
							</DropdownMenu.Item>
						{/if}
					{/if}
					{#if showDelete}
						<DropdownMenu.Separator />
						<DropdownMenu.Item variant="destructive" onclick={() => onDelete(user)}>
							<IconTrash /> Delete User
						</DropdownMenu.Item>
					{/if}
				</DropdownMenu.Group>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</Table.Cell>
</Table.Row>
