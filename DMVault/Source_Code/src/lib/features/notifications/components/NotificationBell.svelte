<script lang="ts">
	import { Button } from '$lib/shadcn/components/ui/button';
	import * as Popover from '$lib/shadcn/components/ui/popover';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import * as Tabs from '$lib/shadcn/components/ui/tabs';
	import { formatRelativeTime } from '$lib/utils/formatter';
	import { cn } from '$lib/shadcn/utils';
	import { IconBell, IconCheck, IconInbox } from '@tabler/icons-svelte';
	import { toast } from 'svelte-sonner';
	import { untrack } from 'svelte';
	import { NotificationsState } from '../state.svelte';
	import type { Notification } from '../types';
	import NotificationDetailDialog from './NotificationDetailDialog.svelte';

	interface Props {
		userId: string;
	}

	let { userId }: Props = $props();

	const notifs = new NotificationsState(untrack(() => userId));
	notifs.onNew = (n) => {
		toast.info(n.title, { description: n.message });
	};

	let open = $state(false);
	let tab = $state<'all' | 'unread'>('all');
	let selected = $state<Notification | null>(null);

	const visible = $derived(tab === 'unread' ? notifs.unread : notifs.notifications);

	// Reopen refetch covers any window where the socket was disconnected.
	$effect(() => {
		if (open) void notifs.refresh();
	});

	$effect(() => {
		void notifs.init();
		return () => notifs.destroy();
	});

	function openDetail(notification: Notification): void {
		void notifs.markAsRead(notification);
		selected = { ...notification, is_read: true };
	}
</script>

<Popover.Root bind:open>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button
				variant="ghost"
				size="icon"
				{...props}
				class="relative"
				aria-label={notifs.unreadCount > 0
					? `Notifications, ${notifs.unreadCount} unread`
					: 'Notifications'}
			>
				<IconBell class="size-5" />
				{#if notifs.unreadCount > 0}
					<span
						class="absolute -end-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-white ring-2 ring-background"
					>
						{notifs.unreadCount > 99 ? '99+' : notifs.unreadCount}
					</span>
				{/if}
			</Button>
		{/snippet}
	</Popover.Trigger>

	<Popover.Content align="end" sideOffset={8} class="flex w-96 flex-col gap-0 p-0">
		<div class="flex items-center justify-between px-4 pt-3 pb-1">
			<h2 class="text-sm font-semibold">Notifications</h2>
			{#if notifs.unreadCount > 0}
				<Button
					variant="ghost"
					size="sm"
					class="h-7 px-2 text-xs text-muted-foreground"
					onclick={() => notifs.markAllAsRead()}
				>
					<IconCheck data-icon="inline-start" />
					Mark all read
				</Button>
			{/if}
		</div>

		<Tabs.Root bind:value={tab}>
			<Tabs.List class="w-full justify-start rounded-none border-b bg-transparent px-3">
				<Tabs.Trigger
					value="all"
					class="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
				>
					All
				</Tabs.Trigger>
				<Tabs.Trigger
					value="unread"
					class="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
				>
					Unread{notifs.unreadCount > 0 ? ` (${notifs.unreadCount})` : ''}
				</Tabs.Trigger>
			</Tabs.List>

			<div class="h-80 overflow-y-auto">
				{#if notifs.loading}
					<div class="flex h-full items-center justify-center">
						<Spinner class="size-6" />
					</div>
				{:else if visible.length === 0}
					<div class="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
						<IconInbox class="size-8" />
						<p class="text-sm">{tab === 'unread' ? 'All caught up!' : 'No notifications yet'}</p>
					</div>
				{:else}
					<ul class="flex flex-col">
						{#each visible as notification (notification.id)}
							<li>
								<button
									type="button"
									class={cn(
										'flex w-full items-start gap-3 border-b border-border/50 px-4 py-3 text-start transition-colors last:border-b-0 hover:bg-muted/50',
										!notification.is_read && 'bg-primary/5 hover:bg-primary/10'
									)}
									onclick={() => openDetail(notification)}
								>
									<span class="flex min-w-0 flex-1 flex-col gap-0.5">
										<span class="text-sm leading-snug font-medium">{notification.title}</span>
										<span class="truncate text-xs text-muted-foreground">
											{notification.message}
										</span>
									</span>
									<span class="flex shrink-0 flex-col items-end gap-1.5 pt-0.5">
										<span class="text-[11px] whitespace-nowrap text-muted-foreground">
											{formatRelativeTime(notification.created_at)}
										</span>
										{#if !notification.is_read}
											<span class="size-2 rounded-full bg-primary"></span>
										{/if}
									</span>
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</Tabs.Root>
	</Popover.Content>
</Popover.Root>

<NotificationDetailDialog notification={selected} onClose={() => (selected = null)} />
