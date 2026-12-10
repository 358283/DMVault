<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconAlertTriangle, IconFileOff, IconSparkles } from '@tabler/icons-svelte';
	import { renderDocxToSanitizedHtml } from '../../viewers/docx-renderer';
	import { parseOdtToSanitizedHtml } from '../../viewers/odt-parser';
	import { parseRtf, type RtfDocument } from '../../viewers/rtf-parser';
	import { sanitizeDocumentFragment } from '../../viewers/sanitize-html';

	interface Props {
		kind: 'docx' | 'odt' | 'rtf';
		blob: Blob;
		onRequestHighFidelity?: () => void;
	}

	let { kind, blob, onRequestHighFidelity }: Props = $props();

	let loading = $state(true);
	let errorMessage = $state<string | null>(null);
	let sanitizedFragment = $state.raw<DocumentFragment | null>(null);
	let rtfDoc = $state.raw<RtfDocument | null>(null);

	let odtBlobUrls: string[] = [];
	let loadToken = 0;

	function cleanupOdtUrls(): void {
		for (const url of odtBlobUrls) {
			URL.revokeObjectURL(url);
		}
		odtBlobUrls = [];
	}

	$effect(() => {
		const targetKind = kind;
		const targetBlob = blob;
		untrack(() => {
			void loadDocument(targetKind, targetBlob);
		});
	});

	async function loadDocument(targetKind: 'docx' | 'odt' | 'rtf', targetBlob: Blob): Promise<void> {
		const token = ++loadToken;
		loading = true;
		errorMessage = null;
		sanitizedFragment = null;
		rtfDoc = null;
		cleanupOdtUrls();

		try {
			if (targetKind === 'rtf') {
				const text = await targetBlob.text();
				if (token !== loadToken) return;
				rtfDoc = parseRtf(text);
				return;
			}

			if (targetKind === 'docx') {
				const { html } = await renderDocxToSanitizedHtml(targetBlob);
				if (token !== loadToken) return;
				const fragment = await sanitizeDocumentFragment(html);
				if (token !== loadToken) return;
				sanitizedFragment = fragment;
				return;
			}

			const { html, blobUrls } = await parseOdtToSanitizedHtml(targetBlob);
			if (token !== loadToken) {
				for (const url of blobUrls) URL.revokeObjectURL(url);
				return;
			}
			odtBlobUrls = blobUrls;
			const fragment = await sanitizeDocumentFragment(html);
			if (token !== loadToken) return;
			sanitizedFragment = fragment;
		} catch (err) {
			if (token !== loadToken) return;
			errorMessage = err instanceof Error ? err.message : 'Unable to render document.';
		} finally {
			if (token === loadToken) loading = false;
		}
	}

	function attachFragment(node: HTMLElement) {
		const frag = sanitizedFragment;
		if (frag) {
			node.replaceChildren(frag.cloneNode(true));
		} else {
			node.replaceChildren();
		}
	}

	onDestroy(() => {
		loadToken++;
		cleanupOdtUrls();
	});
</script>

<div class="flex h-full flex-col">
	{#if rtfDoc?.hasEmbeddedObjects}
		<div
			class="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
		>
			<span class="flex items-center gap-2">
				<IconAlertTriangle class="size-4 shrink-0" />
				This RTF file contains embedded images or objects omitted from fast text preview.
			</span>
			{#if onRequestHighFidelity}
				<Button
					variant="outline"
					size="sm"
					class="h-7 gap-1 text-xs"
					onclick={onRequestHighFidelity}
				>
					<IconSparkles class="size-3.5" /> High-Fidelity View
				</Button>
			{/if}
		</div>
	{/if}

	<div class="min-h-0 flex-1 overflow-auto p-4 sm:p-6">
		{#if loading}
			<div class="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
				<Spinner class="size-6" />
				<p class="text-sm">Rendering document…</p>
			</div>
		{:else if errorMessage}
			<div class="flex h-full flex-col items-center justify-center gap-2 text-destructive">
				<IconFileOff class="size-8" />
				<p class="max-w-md px-4 text-center text-sm">{errorMessage}</p>
			</div>
		{:else if rtfDoc}
			<article
				class="mx-auto max-w-3xl space-y-3 rounded-lg border bg-white p-6 text-sm leading-relaxed text-zinc-900 shadow-sm sm:p-10"
			>
				{#each rtfDoc.paragraphs as para, pIdx (pIdx)}
					<p class="min-h-[1em] whitespace-pre-wrap">
						{#each para.runs as run, rIdx (rIdx)}
							<span
								class="{run.bold ? 'font-semibold' : ''} {run.italic ? 'italic' : ''} {run.underline
									? 'underline'
									: ''}"
							>
								{run.text}
							</span>
						{/each}
					</p>
				{/each}
			</article>
		{:else}
			<article
				{@attach attachFragment}
				class="dmv-doc-prose mx-auto max-w-3xl rounded-lg border bg-white p-6 text-sm leading-relaxed text-zinc-900 shadow-sm sm:p-10"
			></article>
		{/if}
	</div>
</div>

<style>
	.dmv-doc-prose :global(h1) {
		font-size: 1.5rem;
		font-weight: 700;
		margin: 1rem 0 0.5rem;
	}
	.dmv-doc-prose :global(h2) {
		font-size: 1.25rem;
		font-weight: 600;
		margin: 0.9rem 0 0.45rem;
	}
	.dmv-doc-prose :global(h3),
	.dmv-doc-prose :global(h4) {
		font-size: 1.05rem;
		font-weight: 600;
		margin: 0.75rem 0 0.35rem;
	}
	.dmv-doc-prose :global(p) {
		margin: 0.45rem 0;
	}
	.dmv-doc-prose :global(ul),
	.dmv-doc-prose :global(ol) {
		margin: 0.5rem 0;
		padding-left: 1.5rem;
	}
	.dmv-doc-prose :global(ul) {
		list-style-type: disc;
	}
	.dmv-doc-prose :global(ol) {
		list-style-type: decimal;
	}
	.dmv-doc-prose :global(table) {
		width: 100%;
		border-collapse: collapse;
		margin: 0.75rem 0;
		font-size: 0.8125rem;
	}
	.dmv-doc-prose :global(th),
	.dmv-doc-prose :global(td) {
		border: 1px solid #d4d4d8;
		padding: 0.375rem 0.5rem;
		vertical-align: top;
	}
	.dmv-doc-prose :global(img) {
		max-width: 100%;
		height: auto;
		margin: 0.5rem 0;
	}
	.dmv-doc-prose :global(a) {
		color: #2563eb;
		text-decoration: underline;
	}
</style>
