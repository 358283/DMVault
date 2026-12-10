<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconChevronLeft,
		IconChevronRight,
		IconFileOff,
		IconZoomIn,
		IconZoomOut,
		IconZoomReset
	} from '@tabler/icons-svelte';

	interface Props {
		bytes: Uint8Array;
		title?: string;
	}

	let { bytes, title = 'PDF preview' }: Props = $props();

	let pdfDoc = $state.raw<PDFDocumentProxy | null>(null);
	let totalPages = $state(0);
	let currentPage = $state(1);
	let zoom = $state<number | 'fit'>('fit');
	let loading = $state(true);
	let rendering = $state(false);
	let errorMessage = $state<string | null>(null);

	let canvasEl = $state<HTMLCanvasElement | null>(null);
	let scrollContainerEl = $state<HTMLDivElement | null>(null);
	let activeRenderTask: RenderTask | null = null;
	let loadToken = 0;

	$effect(() => {
		const targetBytes = bytes;
		untrack(() => {
			void loadPdf(targetBytes);
		});
	});

	$effect(() => {
		const doc = pdfDoc;
		const pageNum = currentPage;
		const currentZoom = zoom;
		const canvas = canvasEl;
		const container = scrollContainerEl;
		if (doc && canvas && container) {
			untrack(() => {
				void renderPage(doc, pageNum, currentZoom, canvas, container);
			});
		}
	});

	async function loadPdf(targetBytes: Uint8Array): Promise<void> {
		const token = ++loadToken;
		loading = true;
		errorMessage = null;
		currentPage = 1;
		totalPages = 0;

		if (activeRenderTask) {
			activeRenderTask.cancel();
			activeRenderTask = null;
		}
		if (pdfDoc) {
			void pdfDoc.loadingTask.destroy();
			pdfDoc = null;
		}

		try {
			const [pdfjs, workerUrlMod] = await Promise.all([
				import('pdfjs-dist'),
				import('pdfjs-dist/build/pdf.worker.min.mjs?url')
			]);
			if (token !== loadToken) return;

			pdfjs.GlobalWorkerOptions.workerSrc = workerUrlMod.default;
			const task = pdfjs.getDocument({
				data: targetBytes.slice()
			});
			const doc = await task.promise;
			if (token !== loadToken) {
				void task.destroy();
				return;
			}
			pdfDoc = doc;
			totalPages = doc.numPages;
			currentPage = 1;
		} catch (err) {
			if (token !== loadToken) return;
			errorMessage = err instanceof Error ? err.message : 'Unable to render PDF document.';
		} finally {
			if (token === loadToken) loading = false;
		}
	}

	async function renderPage(
		doc: PDFDocumentProxy,
		pageNumber: number,
		mode: number | 'fit',
		canvas: HTMLCanvasElement,
		container: HTMLDivElement
	): Promise<void> {
		if (activeRenderTask) {
			activeRenderTask.cancel();
			activeRenderTask = null;
		}
		rendering = true;
		try {
			const page = await doc.getPage(pageNumber);
			const baseViewport = page.getViewport({ scale: 1 });
			const availableWidth = Math.max(320, container.clientWidth - 48);
			const scale = mode === 'fit' ? Math.min(2.2, availableWidth / baseViewport.width) : mode;
			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			const viewport = page.getViewport({ scale });

			canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
			canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
			canvas.style.width = `${Math.floor(viewport.width)}px`;
			canvas.style.height = `${Math.floor(viewport.height)}px`;

			const ctx = canvas.getContext('2d');
			if (!ctx) return;
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

			const task = page.render({ canvas, canvasContext: ctx, viewport });
			activeRenderTask = task;
			await task.promise;
		} catch (err) {
			if (err instanceof Error && err.name === 'RenderingCancelledException') return;
			errorMessage = err instanceof Error ? err.message : 'Failed to render PDF page.';
		} finally {
			rendering = false;
		}
	}

	function prevPage(): void {
		if (currentPage > 1) currentPage -= 1;
	}

	function nextPage(): void {
		if (currentPage < totalPages) currentPage += 1;
	}

	function zoomIn(): void {
		const base = zoom === 'fit' ? 1 : zoom;
		zoom = Math.min(2.5, Math.round((base + 0.25) * 100) / 100);
	}

	function zoomOut(): void {
		const base = zoom === 'fit' ? 1 : zoom;
		zoom = Math.max(0.5, Math.round((base - 0.25) * 100) / 100);
	}

	function handleKeydown(event: KeyboardEvent): void {
		if (totalPages <= 1) return;
		const tag = (event.target as HTMLElement | null)?.tagName;
		if (tag === 'INPUT' || tag === 'TEXTAREA') return;
		if (event.key === 'ArrowLeft') prevPage();
		if (event.key === 'ArrowRight') nextPage();
	}

	onDestroy(() => {
		loadToken++;
		if (activeRenderTask) activeRenderTask.cancel();
		if (pdfDoc) void pdfDoc.loadingTask.destroy();
	});
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="flex h-full flex-col" aria-label={title}>
	<div
		class="flex flex-wrap items-center justify-between gap-2 border-b bg-background/80 px-3 py-2"
	>
		<div class="flex items-center gap-1.5">
			<Button
				variant="outline"
				size="icon-sm"
				disabled={currentPage <= 1 || loading}
				onclick={prevPage}
				aria-label="Previous page"
			>
				<IconChevronLeft class="size-4" />
			</Button>
			<span class="min-w-24 text-center text-xs font-medium text-muted-foreground tabular-nums">
				{#if totalPages > 0}
					Page {currentPage} of {totalPages}
				{:else}
					Loading…
				{/if}
			</span>
			<Button
				variant="outline"
				size="icon-sm"
				disabled={currentPage >= totalPages || loading}
				onclick={nextPage}
				aria-label="Next page"
			>
				<IconChevronRight class="size-4" />
			</Button>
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

	<div bind:this={scrollContainerEl} class="relative min-h-0 flex-1 overflow-auto p-4">
		{#if loading}
			<div class="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
				<Spinner class="size-6" />
				<p class="text-sm">Rendering PDF…</p>
			</div>
		{:else if errorMessage}
			<div class="flex h-full flex-col items-center justify-center gap-2 text-destructive">
				<IconFileOff class="size-8" />
				<p class="max-w-md px-4 text-center text-sm">{errorMessage}</p>
			</div>
		{:else}
			<div class="flex min-h-full items-start justify-center">
				<canvas
					bind:this={canvasEl}
					class="rounded border bg-white shadow-sm {rendering ? 'opacity-70' : ''}"
				></canvas>
			</div>
		{/if}
	</div>
</div>
