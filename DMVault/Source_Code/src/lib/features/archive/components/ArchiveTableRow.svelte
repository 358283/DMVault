<script lang="ts">
	import * as Table from '$lib/shadcn/components/ui/table';
	import * as DropdownMenu from '$lib/shadcn/components/ui/dropdown-menu';
	import { Button } from '$lib/shadcn/components/ui/button';
	import ArchiveTypeBadge from './ArchiveTypeBadge.svelte';
	import DaysLeftBadge from './DaysLeftBadge.svelte';
	import { formatDate } from '$lib/utils/formatter';
	import { IconDotsVertical, IconRestore, IconTrash } from '@tabler/icons-svelte';
	import { ARCHIVE_KIND_LABELS, type ArchivedItem } from '../types';

	interface Props {
		item: ArchivedItem;
		selected: boolean;
		canPurge: boolean;
		onToggleSelected: (key: string) => void;
		onRestore: (item: ArchivedItem) => void;
		onPurge: (item: ArchivedItem) => void;
	}

	let { item, selected, canPurge, onToggleSelected, onRestore, onPurge }: Props = $props();

	/** "Application · Client" style lineage shown under the name. */
	const lineage = $derived.by(() => {
		const parts: string[] = [];
		if (item.parent) parts.push(item.parent.name);
		if (item.kind === 'file' && item.context) parts.push(item.context);
		if (item.kind === 'application' && item.context) parts.push(`#${item.context}`);
		if (item.kind === 'client' && item.context) parts.push(item.context);
		return parts.join(' · ');
	});

	const linkedCount = $derived(item.linkedChildren.length);
</script>

<Table.Row class={selected ? 'bg-primary/5' : undefined}>
	<Table.Cell class="w-10">
		<input
			type="checkbox"
			checked={selected}
			onchange={() => onToggleSelected(item.key)}
			aria-label="Select {item.name}"
			class="size-4 cursor-pointer accent-primary"
		/>
	</Table.Cell>
	<Table.Cell class="overflow-hidden">
		<div class="flex min-w-0 flex-col">
			<span class="truncate font-medium">{item.name}</span>
			{#if lineage}
				<span class="truncate text-xs text-muted-foreground">{lineage}</span>
			{/if}
			{#if linkedCount > 0}
				<span class="text-xs text-muted-foreground/80">
					+{linkedCount} archived {item.kind === 'client' ? 'application' : 'file'}{linkedCount ===
					1
						? ''
						: 's'} linked
				</span>
			{/if}
		</div>
	</Table.Cell>
	<Table.Cell class="whitespace-nowrap">
		<ArchiveTypeBadge kind={item.kind} />
	</Table.Cell>
	<Table.Cell class="overflow-hidden">
		{#if item.parent}
			<div class="flex min-w-0 flex-col">
				<span class="truncate text-sm">{item.parent.name}</span>
				<span class="text-xs text-muted-foreground">
					{ARCHIVE_KIND_LABELS[item.parent.kind]}
					{item.parent.isArchived ? '· also archived' : ''}
				</span>
			</div>
		{:else}
			<span class="text-muted-foreground">N/A</span>
		{/if}
	</Table.Cell>
	<Table.Cell class="whitespace-nowrap text-muted-foreground">
		{formatDate(item.archivedAt)}
	</Table.Cell>
	<Table.Cell class="whitespace-nowrap">
		<DaysLeftBadge days={item.daysRemaining} />
	</Table.Cell>
	<Table.Cell class="w-10 text-right">
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="ghost" size="icon" aria-label="Actions for {item.name}">
						<IconDotsVertical />
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="end" class="w-56">
				<DropdownMenu.Group>
					<DropdownMenu.Item onclick={() => onRestore(item)}>
						<IconRestore /> Restore…
					</DropdownMenu.Item>
					{#if canPurge}
						<DropdownMenu.Item
							class="text-destructive focus:text-destructive"
							onclick={() => onPurge(item)}
						>
							<IconTrash /> Delete Permanently…
						</DropdownMenu.Item>
					{/if}
				</DropdownMenu.Group>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</Table.Cell>
</Table.Row>
