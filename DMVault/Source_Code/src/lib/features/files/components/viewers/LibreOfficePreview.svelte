<script lang="ts">
	import { untrack } from 'svelte';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconDownload, IconFileOff } from '@tabler/icons-svelte';
	import { convertOfficeToPdf, type LibreOfficeProgress } from '../../viewers/libreoffice-wasm';
	import PdfPreview from './PdfPreview.svelte';

	interface Props {
		bytes: Uint8Array;
		fileName: string;
		canDownload?: boolean;
		onDownload?: () => void;
	}

	let { bytes, fileName, canDownload = true, onDownload }: Props = $props();

	let pdfBytes = $state.raw<Uint8Array | null>(null);
	let loading = $state(true);
	let errorMessage = $state<string | null>(null);
	let progress = $state<LibreOfficeProgress>({
		stage: 'downloading',
		percent: 0,
		message: 'Preparing Office engine…'
	});
	let loadToken = 0;

	$effect(() => {
		const targetBytes = bytes;
		const targetName = fileName;
		untrack(() => {
			void convert(targetBytes, targetName);
		});
	});

	async function convert(targetBytes: Uint8Array, targetName: string): Promise<void> {
		const token = ++loadToken;
		loading = true;
		errorMessage = null;
		pdfBytes = null;
		progress = {
			stage: 'downloading',
			percent: 0,
			message: 'Preparing Office engine…'
		};

		try {
			const converted = await convertOfficeToPdf(targetBytes, targetName, (p) => {
				if (token === loadToken) progress = p;
			});
			if (token !== loadToken) return;
			pdfBytes = converted;
		} catch (err) {
			if (token !== loadToken) return;
			errorMessage =
				err instanceof Error ? err.message : 'Unable to render this Office document in-browser.';
		} finally {
			if (token === loadToken) loading = false;
		}
	}
</script>

{#if loading}
	<div class="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
		<Spinner class="size-7" />
		<div class="w-full max-w-sm space-y-2">
			<p class="text-sm font-medium text-foreground">{progress.message}</p>
			<div class="h-2 w-full overflow-hidden rounded-full bg-muted">
				<div
					class="h-full rounded-full bg-primary transition-all duration-300"
					style="width: {Math.max(4, Math.min(100, progress.percent))}%"
				></div>
			</div>
			<p class="text-xs text-muted-foreground">
				Runs 100% locally in your browser (~76 MB cached on first use).
			</p>
		</div>
	</div>
{:else if errorMessage}
	<div class="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
		<IconFileOff class="size-8 text-destructive" />
		<p class="max-w-md text-sm text-destructive">{errorMessage}</p>
		{#if canDownload && onDownload}
			<Button variant="outline" size="sm" class="gap-1.5" onclick={onDownload}>
				<IconDownload class="size-4" />
				Download Original File
			</Button>
		{/if}
	</div>
{:else if pdfBytes}
	<PdfPreview bytes={pdfBytes} title={fileName} />
{/if}
