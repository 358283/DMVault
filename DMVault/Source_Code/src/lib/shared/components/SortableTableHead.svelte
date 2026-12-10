<script lang="ts">
	import * as Table from '$lib/shadcn/components/ui/table';
	import { cn } from '$lib/shadcn/utils.js';
	import { IconArrowsSort, IconSortAscending, IconSortDescending } from '@tabler/icons-svelte';

	interface Props {
		label: string;
		/** Current direction this column contributes, null when not sorted. */
		direction?: 'asc' | 'desc' | null;
		/** 1-based position in the sort stack; pass null to hide the badge. */
		priority?: number | null;
		class?: string;
		/** Fixed pixel width for the column (table-fixed layout). */
		width?: number;
		/** Lower bound while drag-resizing (defaults to 72px). */
		minWidth?: number;
		/** Width restored when the resize handle is double-clicked. */
		defaultWidth?: number;
		/** Sort click handler; `additive` is true for shift-clicks (stack the sort). Omit for a non-sortable column. */
		onSort?: (additive: boolean) => void;
		/** When set, a drag handle on the right edge resizes the column. */
		onResize?: (width: number) => void;
	}

	let {
		label,
		direction = null,
		priority = null,
		class: className,
		width,
		minWidth = 72,
		defaultWidth,
		onSort,
		onResize
	}: Props = $props();

	/** Pointer-capture drag: track movement on the handle until pointerup. */
	function startResize(event: PointerEvent): void {
		if (!onResize || width === undefined) return;
		// Keep the header's own sort click from firing.
		event.preventDefault();
		event.stopPropagation();
		const handle = event.currentTarget as HTMLElement;
		const startX = event.clientX;
		const startWidth = width;
		const onMove = (ev: PointerEvent) => {
			ev.preventDefault();
			onResize(Math.max(minWidth, Math.round(startWidth + ev.clientX - startX)));
		};
		const onUp = (ev: PointerEvent) => {
			handle.releasePointerCapture(ev.pointerId);
			handle.removeEventListener('pointermove', onMove);
			handle.removeEventListener('pointerup', onUp);
		};
		handle.setPointerCapture(event.pointerId);
		handle.addEventListener('pointermove', onMove);
		handle.addEventListener('pointerup', onUp);
	}
	/** Keyboard resize: arrow keys nudge by 8px, Home restores the default. */
	function keyResize(event: KeyboardEvent): void {
		if (!onResize || width === undefined) return;
		if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
			event.preventDefault();
			event.stopPropagation();
			const delta = event.key === 'ArrowRight' ? 8 : -8;
			onResize(Math.max(minWidth, width + delta));
		} else if (event.key === 'Home' && defaultWidth !== undefined) {
			event.preventDefault();
			event.stopPropagation();
			onResize(defaultWidth);
		}
	}
</script>

<Table.Head
	class={cn('group/th relative select-none', className)}
	style={width !== undefined ? `width:${width}px;min-width:${width}px` : undefined}
	aria-sort={onSort
		? direction === 'asc'
			? 'ascending'
			: direction === 'desc'
				? 'descending'
				: 'none'
		: undefined}
>
	{#if onSort}
		<button
			type="button"
			class="flex w-full items-center gap-1 text-left hover:text-foreground"
			title="Click to sort; shift-click to stack sorts"
			onclick={(e) => onSort(e.shiftKey)}
		>
			<span class="truncate">{label}</span>
			{#if direction === 'asc'}
				<IconSortAscending class="size-4 shrink-0 text-primary" />
			{:else if direction === 'desc'}
				<IconSortDescending class="size-4 shrink-0 text-primary" />
			{:else}
				<IconArrowsSort
					class="size-4 shrink-0 text-muted-foreground/40 transition-colors group-hover/th:text-muted-foreground"
				/>
			{/if}
			{#if priority !== null}
				<span
					class="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-primary/10 px-1 text-[10px] leading-none font-bold text-primary"
					title="Sort priority"
				>
					{priority}
				</span>
			{/if}
		</button>
	{:else}
		<span class="block truncate">{label}</span>
	{/if}
	{#if onResize}
		<!-- ARIA window-splitter pattern: focusable slider, arrows/Home resize. -->
		<span
			role="slider"
			tabindex="0"
			aria-orientation="vertical"
			aria-label="Resize {label} column"
			aria-valuenow={width ?? minWidth}
			aria-valuemin={minWidth}
			title="Drag to resize; double-click or Home to reset"
			class="absolute top-1/2 -right-1 z-10 h-5 w-2 -translate-y-1/2 cursor-col-resize rounded-full opacity-0 transition-opacity group-hover/th:bg-border group-hover/th:opacity-100 hover:!bg-primary/60 focus-visible:!bg-primary/60 focus-visible:!opacity-100"
			onpointerdown={startResize}
			onkeydown={keyResize}
			ondblclick={(e) => {
				e.stopPropagation();
				if (defaultWidth !== undefined) onResize(defaultWidth);
			}}
			onclick={(e) => e.stopPropagation()}
		></span>
	{/if}
</Table.Head>
