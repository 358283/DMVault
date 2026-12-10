<script lang="ts">
	import { goto } from '$app/navigation';
	import { Button } from '$lib/shadcn/components/ui/button';
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { formatDate, formatRelativeTime, formatTime } from '$lib/utils/formatter';
	import { IconArrowRight, IconBell } from '@tabler/icons-svelte';
	import type { Notification } from '../types';

	interface Props {
		notification: Notification | null;
		onClose: () => void;
	}

	let { notification, onClose }: Props = $props();

	function openLink(): void {
		// Capture the link BEFORE onClose(): closing nulls the parent's
		// `selected`, and this reactive prop would already read as null by the
		// time goto() ran. The old order threw a TypeError and never navigated.
		const link = notification?.link;
		if (!link) return;
		onClose();
		void goto(link);
	}
</script>

<Dialog.Root
	open={notification !== null}
	onOpenChange={(open) => {
		if (!open) onClose();
	}}
>
	<Dialog.Content class="sm:max-w-md">
		{#if notification}
			<Dialog.Header>
				<Dialog.Title class="flex items-center gap-2 pe-6">
					<IconBell class="size-5 shrink-0 text-primary" />
					<span class="leading-snug">{notification.title}</span>
				</Dialog.Title>
				<Dialog.Description>
					{formatDate(notification.created_at)} at {formatTime(notification.created_at)}
					&middot; {formatRelativeTime(notification.created_at)}
				</Dialog.Description>
			</Dialog.Header>

			<p class="text-sm leading-relaxed whitespace-pre-wrap text-foreground">
				{notification.message}
			</p>

			{#if notification.link}
				<Dialog.Footer class="mt-2">
					<Button type="button" onclick={openLink}>
						Open related page
						<IconArrowRight data-icon="inline-end" />
					</Button>
				</Dialog.Footer>
			{/if}
		{/if}
	</Dialog.Content>
</Dialog.Root>
