<script lang="ts">
	import type { ApplicationFile } from '../types';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import * as DropdownMenu from '$lib/shadcn/components/ui/dropdown-menu';
	import * as Tooltip from '$lib/shadcn/components/ui/tooltip';
	import { formatBytes, formatDate } from '$lib/utils/formatter';
	import { extractFileExtension } from '../vault';
	import {
		IconArchive,
		IconDotsVertical,
		IconDownload,
		IconEye,
		IconFile,
		IconFileTypeCsv,
		IconFileTypeDoc,
		IconFileTypeDocx,
		IconFileTypePdf,
		IconFileTypePpt,
		IconFileTypeTxt,
		IconFileTypeXls,
		IconFileZip,
		IconGitBranch,
		IconHistory,
		IconPencil,
		IconPhoto,
		IconShare,
		IconShieldCheck,
		IconShieldSearch,
		IconUsers
	} from '@tabler/icons-svelte';

	interface Props {
		file: ApplicationFile;
		hasDek: boolean;
		selected: boolean;
		downloading?: boolean;
		canDownload: boolean;
		canRevision: boolean;
		canShare: boolean;
		canArchive: boolean;
		/** Uploader, revisor, or System Admin - gates Rename. */
		canRename: boolean;
		/** Uploader or System Admin - gates View Access. */
		canManageAccess: boolean;
		onToggleSelect: () => void;
		onPreview: () => void;
		onDownload: () => void;
		/** Dropping a file onto the row pre-fills the revision dialog. */
		onAddRevision: (droppedFile: File | null) => void;
		onShare: () => void;
		onViewAccess: () => void;
		onVerify: () => void;
		onIntegrityScan: () => void;
		onRename: () => void;
		onArchive: () => void;
		onViewLineage: () => void;
	}

	let {
		file,
		hasDek,
		selected,
		downloading = false,
		canDownload,
		canRevision,
		canShare,
		canArchive,
		canRename,
		canManageAccess,
		onToggleSelect,
		onPreview,
		onDownload,
		onAddRevision,
		onShare,
		onViewAccess,
		onVerify,
		onIntegrityScan,
		onRename,
		onArchive,
		onViewLineage
	}: Props = $props();

	let revisionDragging = $state(false);
	let dragDepth = $state(0);

	const FileIcon = $derived(iconForFile(file.file_name, file.mime_type));
	const quarantined = $derived(file.is_quarantined === true);

	function iconForFile(fileName: string, mime: string) {
		const ext = extractFileExtension(fileName);
		switch (ext) {
			case 'pdf':
				return IconFileTypePdf;
			case 'png':
			case 'jpg':
			case 'jpeg':
			case 'gif':
			case 'bmp':
			case 'webp':
			case 'tif':
			case 'tiff':
				return IconPhoto;
			case 'docx':
			case 'odt':
				return IconFileTypeDocx;
			case 'doc':
			case 'rtf':
				return IconFileTypeDoc;
			case 'xlsx':
			case 'xls':
			case 'ods':
				return IconFileTypeXls;
			case 'csv':
				return IconFileTypeCsv;
			case 'ppt':
			case 'pptx':
				return IconFileTypePpt;
			case 'txt':
				return IconFileTypeTxt;
			case 'zip':
				return IconFileZip;
		}
		if (mime === 'application/pdf') return IconFileTypePdf;
		if (mime.startsWith('image/')) return IconPhoto;
		if (mime.includes('word') || mime.includes('officedocument.word')) return IconFileTypeDocx;
		if (mime.includes('presentation') || mime.includes('powerpoint')) return IconFileTypePpt;
		if (mime.includes('sheet') || mime.includes('excel') || mime.includes('csv'))
			return IconFileTypeXls;
		if (mime.includes('zip') || mime.includes('compressed')) return IconFileZip;
		if (mime.startsWith('text/')) return IconFileTypeTxt;
		return IconFile;
	}

	function handleDragEnter(event: DragEvent): void {
		if (quarantined || !canRevision || !hasDek || !event.dataTransfer?.types.includes('Files'))
			return;
		event.preventDefault();
		event.stopPropagation();
		dragDepth++;
		revisionDragging = true;
	}

	function handleDragOver(event: DragEvent): void {
		if (quarantined || !canRevision || !hasDek || !event.dataTransfer?.types.includes('Files'))
			return;
		event.preventDefault();
		event.stopPropagation();
	}

	function handleDragLeave(event: DragEvent): void {
		if (!revisionDragging) return;
		event.stopPropagation();
		dragDepth = Math.max(0, dragDepth - 1);
		if (dragDepth === 0) revisionDragging = false;
	}

	function handleDrop(event: DragEvent): void {
		if (quarantined || !canRevision || !hasDek) return;
		event.preventDefault();
		event.stopPropagation();
		revisionDragging = false;
		dragDepth = 0;
		const dropped = event.dataTransfer?.files?.[0] ?? null;
		if (dropped) onAddRevision(dropped);
	}
</script>

<div
	role="button"
	tabindex="0"
	onclick={() => hasDek && !quarantined && onPreview()}
	onkeydown={(e) => {
		if (e.key === 'Enter' && hasDek && !quarantined) onPreview();
	}}
	ondragenter={handleDragEnter}
	ondragover={handleDragOver}
	ondragleave={handleDragLeave}
	ondrop={handleDrop}
	class="group relative flex items-center gap-3 px-3 py-2.5 transition-colors {revisionDragging
		? 'bg-primary/5 ring-2 ring-primary/30 ring-inset'
		: selected
			? 'bg-primary/5'
			: hasDek && !quarantined
				? 'cursor-pointer hover:bg-muted/50'
				: 'opacity-80'}"
>
	{#if revisionDragging}
		<div
			class="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-background/60"
		>
			<span class="flex items-center gap-1.5 text-xs font-semibold text-primary">
				<IconHistory class="size-4" /> Drop to add as v{file.current_version + 1}
			</span>
		</div>
	{/if}

	<!-- Multi-select checkbox -->
	<input
		type="checkbox"
		checked={selected}
		disabled={quarantined}
		onclick={(e) => e.stopPropagation()}
		onchange={onToggleSelect}
		aria-label="Select {file.file_name}"
		class="size-4 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-40"
	/>

	<FileIcon class="size-4.5 shrink-0 text-muted-foreground" />

	<!-- Name + badges -->
	<div class="flex min-w-0 flex-1 items-center gap-2">
		<span class="truncate text-sm font-medium" title={file.file_name}>{file.file_name}</span>
		<Badge variant="outline" class="shrink-0 font-mono text-[10px]">v{file.current_version}</Badge>
		<Badge variant="secondary" class="hidden shrink-0 text-[10px] sm:inline-flex">
			{file.category}
		</Badge>
		{#if quarantined}
			<Tooltip.Root>
				<Tooltip.Trigger class="shrink-0">
					<Badge
						variant="outline"
						class="border-destructive/40 bg-destructive/10 text-[10px] text-destructive"
					>
						Quarantined
					</Badge>
				</Tooltip.Trigger>
				<Tooltip.Content side="top">
					<p class="max-w-56 text-xs text-balance">
						A security investigation blocked downloads and revisions for this file. Resolve it from
						the Security page.
					</p>
				</Tooltip.Content>
			</Tooltip.Root>
		{/if}
		{#if !hasDek}
			<Tooltip.Root>
				<Tooltip.Trigger class="shrink-0">
					<Badge
						variant="outline"
						class="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-600 dark:text-amber-400"
					>
						No key
					</Badge>
				</Tooltip.Trigger>
				<Tooltip.Content side="top">
					<p class="max-w-56 text-xs text-balance">
						You can see this file but hold no decryption key for it. Ask a key holder to share it.
					</p>
				</Tooltip.Content>
			</Tooltip.Root>
		{/if}
	</div>

	<!-- Meta columns -->
	<div class="hidden shrink-0 items-center gap-4 text-xs text-muted-foreground md:flex">
		<span class="w-20 text-end">{formatBytes(file.size)}</span>
		<span class="w-28 truncate text-end">{file.uploader_name}</span>
		<span class="w-24 text-end">{formatDate(file.created_at)}</span>
	</div>

	<!-- Actions menu -->
	<DropdownMenu.Root>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Button
					{...props}
					variant="ghost"
					size="icon"
					aria-label="File actions"
					onclick={(e: MouseEvent) => e.stopPropagation()}
				>
					{#if downloading}
						<Spinner class="size-4" />
					{:else}
						<IconDotsVertical />
					{/if}
				</Button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="w-56">
			<DropdownMenu.Group>
				<DropdownMenu.Item disabled={quarantined || !canDownload || !hasDek} onclick={onPreview}>
					<IconEye /> Preview
				</DropdownMenu.Item>
				<DropdownMenu.Item disabled={quarantined || !canDownload || !hasDek} onclick={onDownload}>
					<IconDownload /> Download
				</DropdownMenu.Item>
			</DropdownMenu.Group>
			<DropdownMenu.Separator />
			<DropdownMenu.Group>
				<DropdownMenu.Item onclick={onViewLineage}>
					<IconGitBranch /> Version History
				</DropdownMenu.Item>
				<DropdownMenu.Item
					disabled={quarantined || !canRevision || !hasDek}
					onclick={() => onAddRevision(null)}
				>
					<IconHistory /> Add Revision
				</DropdownMenu.Item>
				<DropdownMenu.Item disabled={quarantined || !canShare || !hasDek} onclick={onShare}>
					<IconShare /> Share
				</DropdownMenu.Item>
				<DropdownMenu.Item disabled={!canManageAccess} onclick={onViewAccess}>
					<IconUsers /> View Access
				</DropdownMenu.Item>
				<DropdownMenu.Item onclick={onVerify}>
					<IconShieldCheck /> Verify Integrity
				</DropdownMenu.Item>
				<DropdownMenu.Item
					disabled={quarantined || !canDownload || !hasDek}
					onclick={onIntegrityScan}
				>
					<IconShieldSearch /> File Integrity Scan
				</DropdownMenu.Item>
			</DropdownMenu.Group>
			<DropdownMenu.Separator />
			<DropdownMenu.Group>
				<DropdownMenu.Item disabled={!canRename} onclick={onRename}>
					<IconPencil /> Rename
				</DropdownMenu.Item>
				<DropdownMenu.Item variant="destructive" disabled={!canArchive} onclick={onArchive}>
					<IconArchive /> Archive
				</DropdownMenu.Item>
			</DropdownMenu.Group>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
</div>
