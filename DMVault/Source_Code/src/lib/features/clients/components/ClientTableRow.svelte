<script lang="ts">
	import * as Table from '$lib/shadcn/components/ui/table';
	import * as DropdownMenu from '$lib/shadcn/components/ui/dropdown-menu';
	import { Button } from '$lib/shadcn/components/ui/button';
	import ClientTypeBadge from './ClientTypeBadge.svelte';
	import { getClientDisplayName, type ClientProfile } from '../types';
	import { formatDate } from '$lib/utils/formatter';
	import { IconArchive, IconDotsVertical, IconEye, IconUser } from '@tabler/icons-svelte';

	interface Props {
		client: ClientProfile;
		canArchive?: boolean;
		onQuickView: (client: ClientProfile) => void;
		onArchive: (client: ClientProfile) => void;
	}

	let { client, canArchive = false, onQuickView, onArchive }: Props = $props();

	const displayName = $derived(getClientDisplayName(client));
</script>

<Table.Row
	class="cursor-pointer transition-colors"
	tabindex={0}
	onclick={() => onQuickView(client)}
	onkeydown={(e: KeyboardEvent) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			onQuickView(client);
		}
	}}
>
	<Table.Cell class="font-medium whitespace-nowrap">{displayName}</Table.Cell>
	<Table.Cell class="whitespace-nowrap">
		<ClientTypeBadge isIndividual={client.is_individual} />
	</Table.Cell>
	<Table.Cell class="whitespace-nowrap">{client.email ?? 'N/A'}</Table.Cell>
	<Table.Cell class="whitespace-nowrap">{client.mobile_number ?? 'N/A'}</Table.Cell>
	<Table.Cell class="whitespace-nowrap text-muted-foreground"
		>{formatDate(client.created_at)}</Table.Cell
	>
	<Table.Cell class="w-10 text-right" onclick={(e: MouseEvent) => e.stopPropagation()}>
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="ghost" size="icon" aria-label="Client actions">
						<IconDotsVertical class="size-4" />
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="end" class="w-48">
				<DropdownMenu.Group>
					<DropdownMenu.Item onclick={() => onQuickView(client)}>
						<IconEye class="size-4" /> Quick View
					</DropdownMenu.Item>
					<DropdownMenu.Item>
						<a href="/client/{client.client_id}" class="flex w-full items-center gap-2">
							<IconUser class="size-4" /> View Full Profile
						</a>
					</DropdownMenu.Item>
					<DropdownMenu.Separator />
					<DropdownMenu.Item
						variant="destructive"
						disabled={!canArchive}
						onclick={() => onArchive(client)}
					>
						<IconArchive class="size-4" /> Archive Client
					</DropdownMenu.Item>
				</DropdownMenu.Group>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</Table.Cell>
</Table.Row>
