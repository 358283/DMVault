<script lang="ts">
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconDownload,
		IconRotateClockwise,
		IconZoomIn,
		IconZoomOut,
		IconZoomReset,
		IconX
	} from '@tabler/icons-svelte';
	import { toast } from 'svelte-sonner';
	import { createBrowserSupabaseClient } from '$lib/services/supabase/client';

	interface Props {
		open: boolean;
		/** `payment-proofs` object path of the proof image. */
		path: string | null;
		/** Receipt number used for the title and download filename. */
		receiptNumber?: string | null;
	}

	let { open = $bindable(false), path, receiptNumber = null }: Props = $props();

	const MIN_SCALE = 0.25;
	const MAX_SCALE = 5;

	let imageUrl = $state<string | null>(null);
	let loading = $state(false);
	let loadError = $state<string | null>(null);

	let scale = $state(1);
	let rotation = $state(0);
	let panX = $state(0);
	let panY = $state(0);
	let dragging = $state(false);
	let dragStart = { x: 0, y: 0, panX: 0, panY: 0 };

	const transform = $derived(
		`translate(${panX}px, ${panY}px) scale(${scale}) rotate(${rotation}deg)`
	);

	function resetView() {
		scale = 1;
		rotation = 0;
		panX = 0;
		panY = 0;
	}

	function zoomBy(factor: number) {
		scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
	}

	// Fetch a fresh signed URL whenever the lightbox opens on a new path.
	$effect(() => {
		if (!open || !path) return;
		resetView();
		loading = true;
		loadError = null;
		imageUrl = null;

		const supabase = createBrowserSupabaseClient();
		supabase.storage
			.from('payment-proofs')
			.createSignedUrl(path, 300)
			.then(({ data, error }) => {
				if (error || !data?.signedUrl) {
					loadError = error?.message ?? 'Failed to load the proof image.';
				} else {
					imageUrl = data.signedUrl;
				}
				loading = false;
			});
	});

	async function handleDownload() {
		if (!imageUrl || !path) return;
		try {
			const res = await fetch(imageUrl);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const blob = await res.blob();
			const ext = path.split('.').pop() ?? 'png';
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = `proof-${receiptNumber ?? 'payment'}.${ext}`;
			a.click();
			URL.revokeObjectURL(url);
		} catch {
			toast.error('Failed to download the proof image.');
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			open = false;
		} else if (e.key === '+' || e.key === '=') {
			zoomBy(1.25);
		} else if (e.key === '-') {
			zoomBy(0.8);
		} else if (e.key === '0') {
			resetView();
		} else if (e.key === 'r' || e.key === 'R') {
			rotation = (rotation + 90) % 360;
		}
	}

	function handleWheel(e: WheelEvent) {
		e.preventDefault();
		zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15);
	}

	function handlePointerDown(e: PointerEvent) {
		dragging = true;
		dragStart = { x: e.clientX, y: e.clientY, panX, panY };
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}

	function handlePointerMove(e: PointerEvent) {
		if (!dragging) return;
		panX = dragStart.panX + (e.clientX - dragStart.x);
		panY = dragStart.panY + (e.clientY - dragStart.y);
	}
</script>

{#if open}
	<!-- Full-screen interactive proof viewer: zoom/pan/rotate/download -->
	<div
		class="fixed inset-0 z-50 flex flex-col bg-background/95 backdrop-blur-sm"
		role="dialog"
		aria-modal="true"
		aria-label="Proof of transaction viewer"
		tabindex="-1"
		onkeydown={handleKeydown}
	>
		<!-- Toolbar -->
		<div class="flex items-center justify-between gap-2 border-b bg-card/60 px-4 py-2">
			<div class="min-w-0">
				<p class="truncate text-sm font-semibold">Proof of Transaction</p>
				{#if receiptNumber}
					<p class="font-mono text-xs text-muted-foreground">{receiptNumber}</p>
				{/if}
			</div>
			<div class="flex items-center gap-1">
				<Button variant="ghost" size="icon" onclick={() => zoomBy(0.8)} title="Zoom out (-)">
					<IconZoomOut class="size-4" />
				</Button>
				<span class="w-12 text-center text-xs font-medium tabular-nums">
					{Math.round(scale * 100)}%
				</span>
				<Button variant="ghost" size="icon" onclick={() => zoomBy(1.25)} title="Zoom in (+)">
					<IconZoomIn class="size-4" />
				</Button>
				<Button
					variant="ghost"
					size="icon"
					onclick={() => (rotation = (rotation + 90) % 360)}
					title="Rotate 90° (R)"
				>
					<IconRotateClockwise class="size-4" />
				</Button>
				<Button variant="ghost" size="icon" onclick={resetView} title="Reset view (0)">
					<IconZoomReset class="size-4" />
				</Button>
				<Button
					variant="ghost"
					size="icon"
					onclick={handleDownload}
					disabled={!imageUrl}
					title="Download image"
				>
					<IconDownload class="size-4" />
				</Button>
				<Button variant="ghost" size="icon" onclick={() => (open = false)} title="Close (Esc)">
					<IconX class="size-4" />
				</Button>
			</div>
		</div>

		<!-- Viewport -->
		<div
			class="relative flex-1 overflow-hidden"
			class:cursor-grab={!dragging && !!imageUrl}
			class:cursor-grabbing={dragging}
			onwheel={handleWheel}
			onpointerdown={handlePointerDown}
			onpointermove={handlePointerMove}
			onpointerup={() => (dragging = false)}
			onpointercancel={() => (dragging = false)}
			role="presentation"
		>
			{#if loading}
				<div class="flex h-full flex-col items-center justify-center gap-3">
					<Spinner class="size-6" />
					<p class="text-sm text-muted-foreground">Loading proof image…</p>
				</div>
			{:else if loadError}
				<div class="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
					<p class="text-sm font-medium text-destructive">Could not load the proof image</p>
					<p class="text-xs text-muted-foreground">{loadError}</p>
				</div>
			{:else if imageUrl}
				<div class="flex h-full items-center justify-center">
					<img
						src={imageUrl}
						alt="Proof of transaction"
						class="max-h-full max-w-full object-contain select-none"
						style="transform: {transform}; transition: {dragging
							? 'none'
							: 'transform 120ms ease-out'};"
						draggable="false"
					/>
				</div>
			{/if}
		</div>

		<div class="border-t bg-card/60 px-4 py-1.5 text-center text-[11px] text-muted-foreground">
			Scroll to zoom · Drag to pan · R to rotate · 0 to reset · Esc to close
		</div>
	</div>
{/if}
