<script lang="ts">
	import * as Table from '$lib/shadcn/components/ui/table';
	import * as DropdownMenu from '$lib/shadcn/components/ui/dropdown-menu';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import StatusBadge from './StatusBadge.svelte';
	import { getClientName } from '../utils';
	import { formatDate } from '$lib/utils/formatter';
	import { goto } from '$app/navigation';
	import {
		IconArchive,
		IconDotsVertical,
		IconEye,
		IconFolder,
		IconPencil
	} from '@tabler/icons-svelte';
	import type { IpApplication } from '../types';

	interface Props {
		app: IpApplication;
		canEdit?: boolean;
		canArchive?: boolean;
		onQuickView: (app: IpApplication) => void;
		onArchive: (app: IpApplication) => void;
	}

	let { app, canEdit = false, canArchive = false, onQuickView, onArchive }: Props = $props();

	const detailsHref = $derived(`/application/${app.application_id}`);
</script>

<Table.Row
	class="cursor-pointer transition-colors"
	tabindex={0}
	onclick={() => goto(detailsHref)}
	onkeydown={(e: KeyboardEvent) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			goto(detailsHref);
		}
	}}
>
	<Table.Cell class="font-medium whitespace-nowrap">
		{#if app.application_number}
			{app.application_number}
		{:else}
			<Badge variant="secondary">No App. #</Badge>
		{/if}
	</Table.Cell>
	<Table.Cell class="max-w-md">
		<div class="flex flex-col">
			<span class="truncate font-medium">{app.title_of_invention}</span>
			<span class="text-xs text-muted-foreground">{app.type_of_invention?.name ?? 'N/A'}</span>
		</div>
	</Table.Cell>
	<Table.Cell class="whitespace-nowrap">{getClientName(app)}</Table.Cell>
	<Table.Cell><StatusBadge status={app.status} /></Table.Cell>
	<Table.Cell class="whitespace-nowrap text-muted-foreground"
		>{formatDate(app.created_at)}</Table.Cell
	>
	<Table.Cell class="w-10 text-right" onclick={(e: MouseEvent) => e.stopPropagation()}>
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="ghost" size="icon" aria-label="Application actions">
						<IconDotsVertical />
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="end" class="w-56">
				<DropdownMenu.Group>
					<DropdownMenu.Item onclick={() => onQuickView(app)}>
						<IconEye /> Quick View
					</DropdownMenu.Item>
					<DropdownMenu.Item onclick={() => goto(detailsHref)}>
						<IconFolder /> View Application
					</DropdownMenu.Item>
					<DropdownMenu.Item disabled={!canEdit} onclick={() => goto(`${detailsHref}?edit=true`)}>
						<IconPencil /> Edit Application
					</DropdownMenu.Item>
					<DropdownMenu.Separator />
					<DropdownMenu.Item
						variant="destructive"
						disabled={!canArchive}
						onclick={() => onArchive(app)}
					>
						<IconArchive /> Archive Application
					</DropdownMenu.Item>
				</DropdownMenu.Group>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</Table.Cell>
</Table.Row>
