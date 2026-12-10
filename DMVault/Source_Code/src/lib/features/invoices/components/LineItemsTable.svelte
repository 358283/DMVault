<script lang="ts">
	import * as Table from '$lib/shadcn/components/ui/table';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { formatCurrency } from '$lib/utils/formatter';
	import {
		createLineItem,
		duplicateLineItem,
		LINE_ITEM_TYPE_LABELS,
		LINE_ITEM_TYPES,
		moveLineItem,
		type LineItemDraft,
		type LineItemType
	} from '../create';
	import {
		IconChevronDown,
		IconChevronUp,
		IconCopy,
		IconGripVertical,
		IconPlus,
		IconTrash
	} from '@tabler/icons-svelte';

	/**
	 * Line-item editor rendered as a data table (application-page pattern).
	 * Rows reorder via grip-handle drag-and-drop OR the hover/focus chevron
	 * buttons (keyboard-accessible), and each row can be duplicated in place.
	 */
	interface Props {
		items: LineItemDraft[];
	}

	let { items = $bindable() }: Props = $props();

	// ── Drag-and-drop state ──────────────────────────────────────────────────
	let dragIndex = $state<number | null>(null);
	let dropIndex = $state<number | null>(null);

	function handleDragStart(e: DragEvent, index: number): void {
		dragIndex = index;
		if (e.dataTransfer) {
			e.dataTransfer.effectAllowed = 'move';
			e.dataTransfer.setData('text/plain', String(index));
		}
	}

	function handleDragOver(e: DragEvent, index: number): void {
		if (dragIndex === null) return;
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
		dropIndex = index;
	}

	function handleDrop(e: DragEvent, index: number): void {
		e.preventDefault();
		if (dragIndex !== null) items = moveLineItem(items, dragIndex, index);
		dragIndex = null;
		dropIndex = null;
	}

	function handleDragEnd(): void {
		dragIndex = null;
		dropIndex = null;
	}

	// ── Row operations ───────────────────────────────────────────────────────

	function addItem(): void {
		items = [...items, createLineItem()];
	}

	function removeItem(index: number): void {
		items = items.filter((_, i) => i !== index);
	}

	function duplicateItem(index: number): void {
		items = duplicateLineItem(items, index);
	}

	function move(index: number, delta: -1 | 1): void {
		items = moveLineItem(items, index, index + delta);
	}

	function setLineType(item: LineItemDraft, type: LineItemType): void {
		item.line_type = type;
		// Disbursements (IPOPHL fees) are VAT-exempt; professional fees are vatable.
		item.is_vatable = type === 'professional_fee';
	}

	function lineTotal(item: LineItemDraft): number {
		return (Number(item.quantity) || 0) * (Number(item.unit_cost) || 0);
	}
</script>

<div class="overflow-x-auto">
	<Table.Root class="min-w-[860px]">
		<Table.Header>
			<Table.Row>
				<Table.Head class="w-12"><span class="sr-only">Reorder</span></Table.Head>
				<Table.Head class="w-8">#</Table.Head>
				<Table.Head class="min-w-56">Description</Table.Head>
				<Table.Head class="w-52">Type</Table.Head>
				<Table.Head class="w-20">Qty</Table.Head>
				<Table.Head class="w-32">Unit Cost (₱)</Table.Head>
				<Table.Head class="w-28 text-right">Total</Table.Head>
				<Table.Head class="w-20"><span class="sr-only">Actions</span></Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#if items.length === 0}
				<Table.Row>
					<Table.Cell colspan={8} class="py-8 text-center text-sm text-muted-foreground">
						No line items yet. Add your first fee or disbursement below.
					</Table.Cell>
				</Table.Row>
			{/if}
			{#each items as item, i (item.id)}
				<Table.Row
					class="group {dropIndex === i && dragIndex !== null && dragIndex !== i
						? 'bg-primary/5 shadow-[inset_0_2px_0_0_var(--color-primary)]'
						: ''} {dragIndex === i ? 'opacity-40' : ''}"
					ondragover={(e) => handleDragOver(e, i)}
					ondrop={(e) => handleDrop(e, i)}
				>
					<!-- Reorder handle + keyboard-accessible move buttons -->
					<Table.Cell class="w-12 py-2 pr-0">
						<div class="flex items-center gap-0.5">
							<button
								type="button"
								draggable="true"
								class="cursor-grab rounded-sm p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
								aria-label="Drag to reorder line item {i + 1}"
								ondragstart={(e) => handleDragStart(e, i)}
								ondragend={handleDragEnd}
							>
								<IconGripVertical class="size-4" />
							</button>
							<div
								class="flex flex-col opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
							>
								<button
									type="button"
									class="rounded-sm p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
									aria-label="Move line item {i + 1} up"
									disabled={i === 0}
									onclick={() => move(i, -1)}
								>
									<IconChevronUp class="size-3" />
								</button>
								<button
									type="button"
									class="rounded-sm p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
									aria-label="Move line item {i + 1} down"
									disabled={i === items.length - 1}
									onclick={() => move(i, 1)}
								>
									<IconChevronDown class="size-3" />
								</button>
							</div>
						</div>
					</Table.Cell>

					<Table.Cell class="py-2 text-xs text-muted-foreground">{i + 1}</Table.Cell>

					<Table.Cell class="min-w-56 py-2">
						<Input
							placeholder="e.g., Professional Fee: Patent Drafting"
							bind:value={item.description}
							aria-label="Line item {i + 1} description"
							class="h-8"
						/>
					</Table.Cell>

					<Table.Cell class="w-52 py-2">
						<Select.Root
							type="single"
							value={item.line_type}
							onValueChange={(v: string) => setLineType(item, v as LineItemType)}
						>
							<Select.Trigger class="h-8 w-full" aria-label="Line item {i + 1} type">
								{LINE_ITEM_TYPE_LABELS[item.line_type]}
							</Select.Trigger>
							<Select.Content>
								<Select.Group>
									{#each LINE_ITEM_TYPES as type (type)}
										<Select.Item value={type} label={LINE_ITEM_TYPE_LABELS[type]} />
									{/each}
								</Select.Group>
							</Select.Content>
						</Select.Root>
					</Table.Cell>

					<Table.Cell class="w-20 py-2">
						<Input
							type="number"
							min="1"
							step="1"
							bind:value={item.quantity}
							aria-label="Line item {i + 1} quantity"
							class="h-8"
						/>
					</Table.Cell>

					<Table.Cell class="w-32 py-2">
						<Input
							type="number"
							min="0"
							step="0.01"
							bind:value={item.unit_cost}
							aria-label="Line item {i + 1} unit cost"
							class="h-8"
						/>
					</Table.Cell>

					<Table.Cell class="w-28 py-2 text-right text-sm font-medium tabular-nums">
						{formatCurrency(lineTotal(item))}
					</Table.Cell>

					<Table.Cell class="w-20 py-2">
						<div class="flex items-center justify-end gap-0.5">
							<Button
								variant="ghost"
								size="icon"
								class="size-7 text-muted-foreground hover:text-foreground"
								onclick={() => duplicateItem(i)}
								title="Duplicate item"
								aria-label="Duplicate line item {i + 1}"
							>
								<IconCopy class="size-3.5" />
							</Button>
							<Button
								variant="ghost"
								size="icon"
								class="size-7 text-muted-foreground hover:text-destructive"
								onclick={() => removeItem(i)}
								title="Remove item"
								aria-label="Remove line item {i + 1}"
							>
								<IconTrash class="size-3.5" />
							</Button>
						</div>
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>

<div class="border-t p-3">
	<Button variant="outline" size="sm" class="w-full border-dashed" onclick={addItem}>
		<IconPlus data-icon="inline-start" /> Add Line Item
	</Button>
</div>
