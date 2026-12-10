<script lang="ts">
	import { untrack } from 'svelte';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconAlertTriangle,
		IconChevronLeft,
		IconChevronRight,
		IconFileOff,
		IconZoomIn,
		IconZoomOut,
		IconZoomReset
	} from '@tabler/icons-svelte';
	import {
		decodeTiffDocument,
		MAX_TIFF_PAGES,
		type TiffDocument
	} from '../../viewers/tiff-decoder';

	interface Props {
		blob: Blob;
		fileName: string;
	}

	let { blob, fileName }: Props = $props();

	let tiffDoc = $state.raw<TiffDocument | null>(null);
	let currentPage = $state(0);
	let zoom = $state<number | 'fit'>('fit');
	let loading = $state(true);
	let errorMessage = $state<string | null>(null);
	let canvasEl = $state<HTMLCanvasElement | null>(null);
	let loadToken = 0;

	$effect(() => {
		const target = blob;
		untrack(() => {
			void loadTiff(target);
		});
	});

	$effect(() => {
		const doc = tiffDoc;
		const pageIdx = currentPage;
		const canvas = canvasEl;
		if (!doc || !canvas) return;
		try {
			const page = doc.decodePage(pageIdx);
			canvas.width = page.width;
			canvas.height = page.height;
			const ctx = canvas.getContext('2d');
			if (!ctx) return;
			const imgData = new ImageData(new Uint8ClampedArray(page.rgba), page.width, page.height);
			ctx.putImageData(imgData, 0, 0);
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Unable to decode TIFF frame.';
		}
	});

	async function loadTiff(target: Blob): Promise<void> {
		const token = ++loadToken;
		loading = true;
		errorMessage = null;
		tiffDoc = null;
		currentPage = 0;

		try {
			const doc = await decodeTiffDocument(target);
			if (token !== loadToken) return;
			tiffDoc = doc;
		} catch (err) {
			if (token !== loadToken) return;
			errorMessage = err instanceof Error ? err.message : 'Unable to decode TIFF image.';
		} finally {
			if (token === loadToken) loading = false;
		}
	}

	function zoomIn(): void {
		const base = zoom === 'fit' ? 1 : zoom;
		zoom = Math.min(3, Math.round((base + 0.25) * 100) / 100);
	}

	function zoomOut(): void {
		const base = zoom === 'fit' ? 1 : zoom;
		zoom = Math.max(0.25, Math.round((base - 0.25) * 100) / 100);
	}
</script>

<div class="flex h-full flex-col" aria-label={fileName}>
	<div
		class="flex flex-wrap items-center justify-between gap-2 border-b bg-background/80 px-3 py-2"
	>
		<div class="flex items-center gap-1.5">
			{#if tiffDoc && tiffDoc.pageCount > 1}
				<Button
					variant="outline"
					size="icon-sm"
					disabled={currentPage <= 0}
					onclick={() => (currentPage -= 1)}
					aria-label="Previous TIFF page"
				>
					<IconChevronLeft class="size-4" />
				</Button>
				<span class="min-w-24 text-center text-xs font-medium text-muted-foreground tabular-nums">
					Page {currentPage + 1} of {tiffDoc.pageCount}
				</span>
				<Button
					variant="outline"
					size="icon-sm"
					disabled={currentPage >= tiffDoc.pageCount - 1}
					onclick={() => (currentPage += 1)}
					aria-label="Next TIFF page"
				>
					<IconChevronRight class="size-4" />
				</Button>
			{:else}
				<span class="text-xs text-muted-foreground">TIFF image</span>
			{/if}
		</div>

		<div class="flex items-center gap-1">
			<Button variant="outline" size="icon-sm" onclick={zoomOut} aria-label="Zoom out">
				<IconZoomOut class="size-4" />
			</Button>
			<Button
				variant={zoom === 'fit' ? 'secondary' : 'outline'}
				size="sm"
				class="h-8 px-2.5 text-xs tabular-nums"
				onclick={() => (zoom = zoom === 'fit' ? 1 : 'fit')}
			>
				{zoom === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`}
			</Button>
			<Button variant="outline" size="icon-sm" onclick={zoomIn} aria-label="Zoom in">
				<IconZoomIn class="size-4" />
			</Button>
			<Button variant="ghost" size="icon-sm" onclick={() => (zoom = 'fit')} aria-label="Reset zoom">
				<IconZoomReset class="size-4" />
			</Button>
		</div>
	</div>

	{#if tiffDoc?.truncatedPages}
		<div
			class="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
		>
			<IconAlertTriangle class="size-4 shrink-0" />
			Preview limited to the first {MAX_TIFF_PAGES} pages. Download the file to view remaining pages.
		</div>
	{/if}

	<div class="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
		{#if loading}
			<div class="flex flex-col items-center justify-center gap-2 text-muted-foreground">
				<Spinner class="size-6" />
				<p class="text-sm">Decoding TIFF…</p>
			</div>
		{:else if errorMessage}
			<div class="flex flex-col items-center justify-center gap-2 text-destructive">
				<IconFileOff class="size-8" />
				<p class="max-w-md px-4 text-center text-sm">{errorMessage}</p>
			</div>
		{:else}
			<canvas
				bind:this={canvasEl}
				style={zoom === 'fit' ? undefined : `transform: scale(${zoom}); transform-origin: center;`}
				class={zoom === 'fit'
					? 'max-h-full max-w-full rounded bg-white object-contain shadow-sm'
					: 'rounded bg-white shadow-sm'}
			></canvas>
		{/if}
	</div>
</div>
