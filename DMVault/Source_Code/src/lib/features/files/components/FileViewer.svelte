<script lang="ts">
	import { untrack } from 'svelte';
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { formatBytes } from '$lib/utils/formatter';
	import {
		IconAlertTriangle,
		IconArrowsMaximize,
		IconArrowsMinimize,
		IconDownload,
		IconFileOff,
		IconSparkles
	} from '@tabler/icons-svelte';
	import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
	import type { ApplicationFile, FileDek } from '../types';
	import { decryptFile, saveBlob } from '../crypto/decrypt';
	import { extractFileExtension } from '../vault';
	import {
		canonicalMimeForExtension,
		canUpgradeToHighFidelity,
		resolvePreviewKind,
		type PreviewKind
	} from '../viewers/resolve-preview';
	import PdfPreview from './viewers/PdfPreview.svelte';
	import ImagePreview from './viewers/ImagePreview.svelte';
	import TiffPreview from './viewers/TiffPreview.svelte';
	import TextPreview from './viewers/TextPreview.svelte';
	import SpreadsheetPreview from './viewers/SpreadsheetPreview.svelte';
	import DocumentPreview from './viewers/DocumentPreview.svelte';
	import PresentationPreview from './viewers/PresentationPreview.svelte';
	import ZipPreview from './viewers/ZipPreview.svelte';
	import LibreOfficePreview from './viewers/LibreOfficePreview.svelte';

	interface Props {
		open: boolean;
		file: ApplicationFile | null;
		dek: FileDek | undefined;
		canDownload?: boolean;
		onClose: () => void;
	}

	let { open = $bindable(false), file, dek, canDownload = true, onClose }: Props = $props();

	let loading = $state(false);
	let errorMessage = $state<string | null>(null);
	let hashWarning = $state(false);
	let expanded = $state(false);
	let highFidelity = $state(false);
	let decryptedBlob = $state.raw<Blob | null>(null);
	let decryptedBytes = $state.raw<Uint8Array | null>(null);

	let loadedFileKey: string | null = null;
	let loadRequestId = 0;

	const fileExt = $derived(file ? extractFileExtension(file.file_name) : '');
	const previewKind = $derived<PreviewKind>(
		file ? resolvePreviewKind(file.file_name, file.mime_type) : 'other'
	);
	const effectiveKind = $derived<PreviewKind>(highFidelity ? 'libreoffice' : previewKind);
	const supportsHighFidelity = $derived(
		file ? canUpgradeToHighFidelity(file.file_name, previewKind) : false
	);

	$effect(() => {
		const targetFile = file;
		const targetDek = dek;
		const key =
			open && targetFile && targetDek
				? `${targetFile.file_id}:${targetFile.current_version}`
				: null;
		untrack(() => {
			if (key && key !== loadedFileKey && targetFile && targetDek) {
				loadedFileKey = key;
				void loadPreview(targetFile, targetDek);
			}
			if (!open) {
				loadedFileKey = null;
				resetPreview();
			}
		});
	});

	function resetPreview(): void {
		loadRequestId++;
		decryptedBlob = null;
		decryptedBytes = null;
		errorMessage = null;
		hashWarning = false;
		loading = false;
		highFidelity = false;
		expanded = false;
	}

	async function loadPreview(target: ApplicationFile, targetDek: FileDek): Promise<void> {
		resetPreview();
		const requestId = loadRequestId;
		loading = true;

		const result = await decryptFile({
			supabase: createBrowserSupabaseClient(),
			file: target,
			myDek: targetDek
		});
		if (requestId !== loadRequestId) return;

		if (!result.success) {
			loading = false;
			errorMessage = result.error;
			return;
		}

		hashWarning = !result.data.hashMatches;
		const ext = extractFileExtension(target.file_name);
		const mime = canonicalMimeForExtension(ext, target.mime_type);
		const rawBytes = new Uint8Array(await result.data.blob.arrayBuffer());
		if (requestId !== loadRequestId) return;

		decryptedBytes = rawBytes;
		const copy = new Uint8Array(rawBytes.byteLength);
		copy.set(rawBytes);
		decryptedBlob = new Blob([copy.buffer], { type: mime });
		loading = false;
	}

	function handleDownload(): void {
		if (!canDownload || !decryptedBlob || !file) return;
		saveBlob(decryptedBlob, file.file_name);
	}

	function handleOpenChange(isOpen: boolean): void {
		open = isOpen;
		if (!isOpen) onClose();
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content
		class="flex flex-col transition-all duration-150 {expanded
			? 'h-[94vh] max-w-[95vw] sm:max-w-[95vw]'
			: 'h-[85vh] sm:max-w-4xl'}"
	>
		<Dialog.Header class="pr-8">
			<div class="flex flex-wrap items-start justify-between gap-2">
				<div class="min-w-0 flex-1 space-y-1">
					<Dialog.Title class="flex items-center gap-2">
						<span class="truncate">{file?.file_name ?? 'File preview'}</span>
						{#if file}
							<Badge variant="outline" class="shrink-0 font-mono text-xs">
								v{file.current_version}
							</Badge>
							{#if fileExt}
								<Badge
									variant="secondary"
									class="hidden shrink-0 font-mono text-[10px] uppercase sm:inline-flex"
								>
									{fileExt}
								</Badge>
							{/if}
							<span class="hidden shrink-0 text-xs font-normal text-muted-foreground sm:inline">
								{formatBytes(file.size)}
							</span>
						{/if}
					</Dialog.Title>
					<Dialog.Description>
						Decrypted in your browser - plaintext never touches the server.
					</Dialog.Description>
				</div>

				<div class="flex shrink-0 items-center gap-1.5">
					{#if supportsHighFidelity && decryptedBytes && !loading}
						<Button
							variant={highFidelity ? 'secondary' : 'outline'}
							size="sm"
							class="h-8 gap-1.5 text-xs"
							onclick={() => (highFidelity = !highFidelity)}
						>
							<IconSparkles class="size-3.5" />
							{highFidelity ? 'Fast View' : 'High-Fidelity View'}
						</Button>
					{/if}
					<Button
						variant="outline"
						size="icon-sm"
						onclick={() => (expanded = !expanded)}
						aria-label={expanded ? 'Restore dialog size' : 'Expand dialog'}
						title={expanded ? 'Restore size' : 'Expand'}
					>
						{#if expanded}
							<IconArrowsMinimize class="size-4" />
						{:else}
							<IconArrowsMaximize class="size-4" />
						{/if}
					</Button>
					{#if canDownload && decryptedBlob}
						<Button
							variant="outline"
							size="sm"
							class="h-8 gap-1.5 text-xs"
							onclick={handleDownload}
						>
							<IconDownload class="size-3.5" />
							Download
						</Button>
					{/if}
				</div>
			</div>
		</Dialog.Header>

		{#if hashWarning}
			<div
				class="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
			>
				<IconAlertTriangle class="mt-0.5 size-4 shrink-0" />
				Integrity warning: the decrypted content hash does not match the recorded original hash. The file
				may have been tampered with.
			</div>
		{/if}

		<div class="min-h-0 flex-1 overflow-hidden rounded-lg border bg-muted/30">
			{#if loading}
				<div class="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
					<Spinner class="size-6" />
					<p class="text-sm">Decrypting…</p>
				</div>
			{:else if errorMessage}
				<div class="flex h-full flex-col items-center justify-center gap-2 text-destructive">
					<IconFileOff class="size-8" />
					<p class="max-w-md px-4 text-center text-sm">{errorMessage}</p>
				</div>
			{:else if file && decryptedBlob && decryptedBytes}
				{#if effectiveKind === 'pdf'}
					<PdfPreview bytes={decryptedBytes} title={file.file_name} />
				{:else if effectiveKind === 'image'}
					<ImagePreview blob={decryptedBlob} fileName={file.file_name} />
				{:else if effectiveKind === 'tiff'}
					<TiffPreview blob={decryptedBlob} fileName={file.file_name} />
				{:else if effectiveKind === 'text'}
					<TextPreview blob={decryptedBlob} />
				{:else if effectiveKind === 'spreadsheet'}
					<SpreadsheetPreview
						blob={decryptedBlob}
						fileName={file.file_name}
						isCsv={fileExt === 'csv'}
					/>
				{:else if effectiveKind === 'docx' || effectiveKind === 'odt' || effectiveKind === 'rtf'}
					<DocumentPreview
						kind={effectiveKind}
						blob={decryptedBlob}
						onRequestHighFidelity={supportsHighFidelity ? () => (highFidelity = true) : undefined}
					/>
				{:else if effectiveKind === 'pptx'}
					<PresentationPreview blob={decryptedBlob} />
				{:else if effectiveKind === 'zip'}
					<ZipPreview
						blob={decryptedBlob}
						fileName={file.file_name}
						{canDownload}
						onDownload={handleDownload}
					/>
				{:else if effectiveKind === 'libreoffice'}
					<LibreOfficePreview
						bytes={decryptedBytes}
						fileName={file.file_name}
						{canDownload}
						onDownload={handleDownload}
					/>
				{:else}
					<div class="flex h-full flex-col items-center justify-center gap-3 text-muted-foreground">
						<IconFileOff class="size-8" />
						<p class="text-sm">No preview available for this file type. Use Download instead.</p>
						{#if canDownload}
							<Button variant="outline" size="sm" class="gap-1.5" onclick={handleDownload}>
								<IconDownload class="size-4" />
								Download File
							</Button>
						{/if}
					</div>
				{/if}
			{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>
