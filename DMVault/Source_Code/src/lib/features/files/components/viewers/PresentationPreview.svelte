<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import type { LoadedPresentation } from 'pptx-viewer';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconChevronLeft, IconChevronRight, IconFileOff } from '@tabler/icons-svelte';
	import { sanitizeSvgFragment } from '../../viewers/sanitize-html';

	interface Props {
		blob: Blob;
	}

	let { blob }: Props = $props();

	let presentation = $state.raw<LoadedPresentation | null>(null);
	let currentSlide = $state(0);
	let loading = $state(true);
	let errorMessage = $state<string | null>(null);
	let slideFragment = $state.raw<DocumentFragment | null>(null);
	let thumbFragments = $state.raw<DocumentFragment[]>([]);

	let loadToken = 0;

	const slideCount = $derived(presentation?.slides.length ?? 0);

	$effect(() => {
		const target = blob;
		untrack(() => {
			void loadSlides(target);
		});
	});

	$effect(() => {
		const pres = presentation;
		const idx = currentSlide;
		if (pres) {
			untrack(() => {
				void renderSlideAt(pres, idx);
			});
		}
	});

	async function loadSlides(target: Blob): Promise<void> {
		const token = ++loadToken;
		loading = true;
		errorMessage = null;
		slideFragment = null;
		thumbFragments = [];
		currentSlide = 0;

		if (presentation) {
			presentation.cleanup();
			presentation = null;
		}

		try {
			const pptx = await import('pptx-viewer');
			const buffer = await target.arrayBuffer();
			const loaded = await pptx.loadPresentation(buffer);
			if (token !== loadToken) {
				loaded.cleanup();
				return;
			}
			presentation = loaded;

			if (loaded.slides.length > 1) {
				const serializer = new XMLSerializer();
				const rawThumbs = pptx.getThumbnails(loaded, 140);
				const frags = await Promise.all(
					rawThumbs.map((svg) => sanitizeSvgFragment(serializer.serializeToString(svg)))
				);
				if (token !== loadToken) return;
				thumbFragments = frags;
			}
		} catch (err) {
			if (token !== loadToken) return;
			errorMessage = err instanceof Error ? err.message : 'Unable to load PowerPoint file.';
		} finally {
			if (token === loadToken) loading = false;
		}
	}

	async function renderSlideAt(pres: LoadedPresentation, index: number): Promise<void> {
		const slide = pres.slides[index];
		if (!slide) return;
		const pptx = await import('pptx-viewer');
		const layout = slide.layoutId ? pres.slideLayouts.get(slide.layoutId) : undefined;
		let master = layout?.masterId ? pres.slideMasters.get(layout.masterId) : undefined;
		if (!master && pres.slideMasters.size > 0) {
			master = pres.slideMasters.values().next().value;
		}
		const svg = pptx.renderSlideWithInheritance(slide, pres.slideSize, layout, master, {
			width: 960
		});
		const serialized = new XMLSerializer().serializeToString(svg);
		const sanitized = await sanitizeSvgFragment(serialized);
		if (presentation === pres && currentSlide === index) {
			slideFragment = sanitized;
		}
	}

	function attachSlide(node: HTMLElement) {
		const frag = slideFragment;
		if (frag) {
			node.replaceChildren(frag.cloneNode(true));
		} else {
			node.replaceChildren();
		}
	}

	function attachThumbnail(frag: DocumentFragment) {
		return (node: HTMLElement) => {
			node.replaceChildren(frag.cloneNode(true));
		};
	}

	function prevSlide(): void {
		if (currentSlide > 0) currentSlide -= 1;
	}

	function nextSlide(): void {
		if (currentSlide < slideCount - 1) currentSlide += 1;
	}

	function handleKeydown(event: KeyboardEvent): void {
		if (slideCount <= 1) return;
		const tag = (event.target as HTMLElement | null)?.tagName;
		if (tag === 'INPUT' || tag === 'TEXTAREA') return;
		if (event.key === 'ArrowLeft') prevSlide();
		if (event.key === 'ArrowRight') nextSlide();
	}

	onDestroy(() => {
		loadToken++;
		if (presentation) presentation.cleanup();
	});
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="flex h-full flex-col">
	<div class="flex items-center justify-between border-b bg-background/80 px-3 py-2">
		<div class="flex items-center gap-1.5">
			<Button
				variant="outline"
				size="icon-sm"
				disabled={currentSlide <= 0 || loading}
				onclick={prevSlide}
				aria-label="Previous slide"
			>
				<IconChevronLeft class="size-4" />
			</Button>
			<span class="min-w-24 text-center text-xs font-medium text-muted-foreground tabular-nums">
				{#if slideCount > 0}
					Slide {currentSlide + 1} of {slideCount}
				{:else}
					Loading…
				{/if}
			</span>
			<Button
				variant="outline"
				size="icon-sm"
				disabled={currentSlide >= slideCount - 1 || loading}
				onclick={nextSlide}
				aria-label="Next slide"
			>
				<IconChevronRight class="size-4" />
			</Button>
		</div>
		<span class="text-xs text-muted-foreground">Use arrow keys to navigate slides</span>
	</div>

	<div class="flex min-h-0 flex-1 flex-col">
		{#if loading}
			<div class="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground">
				<Spinner class="size-6" />
				<p class="text-sm">Parsing presentation…</p>
			</div>
		{:else if errorMessage}
			<div class="flex flex-1 flex-col items-center justify-center gap-2 text-destructive">
				<IconFileOff class="size-8" />
				<p class="max-w-md px-4 text-center text-sm">{errorMessage}</p>
			</div>
		{:else}
			<div class="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
				<div
					{@attach attachSlide}
					class="dmv-pptx-stage max-h-full max-w-full overflow-hidden rounded border bg-white shadow-md"
				></div>
			</div>

			{#if thumbFragments.length > 1}
				<div class="flex shrink-0 gap-2 overflow-x-auto border-t bg-background/80 p-2">
					{#each thumbFragments as frag, idx (idx)}
						<button
							type="button"
							onclick={() => (currentSlide = idx)}
							class="relative shrink-0 overflow-hidden rounded border bg-white transition-all {idx ===
							currentSlide
								? 'ring-2 ring-primary'
								: 'opacity-75 hover:opacity-100'}"
							aria-label="Go to slide {idx + 1}"
						>
							<div {@attach attachThumbnail(frag)} class="pointer-events-none"></div>
							<span
								class="absolute right-1 bottom-1 rounded bg-black/70 px-1 font-mono text-[9px] text-white"
							>
								{idx + 1}
							</span>
						</button>
					{/each}
				</div>
			{/if}
		{/if}
	</div>
</div>

<style>
	.dmv-pptx-stage :global(svg) {
		display: block;
		max-width: 100%;
		max-height: 100%;
		height: auto;
	}
</style>
