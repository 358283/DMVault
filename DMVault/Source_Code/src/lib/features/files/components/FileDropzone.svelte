<script lang="ts">
	import { IconCloudUpload, IconLock } from '@tabler/icons-svelte';
	import { FILE_ACCEPT_ATTR } from '../types';

	interface Props {
		/** Files dropped or picked here; the parent runs the encrypted upload. */
		onFiles: (files: File[]) => void;
		disabled?: boolean;
		/** Roomier layout used when the section has no files yet. */
		expanded?: boolean;
	}

	let { onFiles, disabled = false, expanded = false }: Props = $props();

	let dragging = $state(false);
	let dragDepth = $state(0);
	let fileInput: HTMLInputElement | undefined = $state();

	function handleDragEnter(event: DragEvent): void {
		if (disabled || !event.dataTransfer?.types.includes('Files')) return;
		event.preventDefault();
		dragDepth++;
		dragging = true;
	}

	function handleDragOver(event: DragEvent): void {
		if (disabled || !event.dataTransfer?.types.includes('Files')) return;
		event.preventDefault();
	}

	function handleDragLeave(): void {
		dragDepth = Math.max(0, dragDepth - 1);
		if (dragDepth === 0) dragging = false;
	}

	function handleDrop(event: DragEvent): void {
		event.preventDefault();
		dragging = false;
		dragDepth = 0;
		if (disabled) return;
		const files = event.dataTransfer?.files;
		if (files?.length) onFiles([...files]);
	}

	function handleInputChange(event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		if (input.files?.length) onFiles([...input.files]);
		input.value = '';
	}
</script>

<div
	role="group"
	aria-label="File upload dropzone"
	ondragenter={handleDragEnter}
	ondragover={handleDragOver}
	ondragleave={handleDragLeave}
	ondrop={handleDrop}
	class="rounded-xl border-2 border-dashed transition-all {dragging
		? 'border-primary bg-primary/5 ring-2 ring-primary/20'
		: 'border-border/70 bg-muted/20 hover:border-border hover:bg-muted/30'}"
>
	<button
		type="button"
		{disabled}
		onclick={() => fileInput?.click()}
		class="flex w-full items-center justify-center gap-3 {expanded
			? 'flex-col px-4 py-10'
			: 'px-4 py-3.5'} text-center disabled:cursor-not-allowed disabled:opacity-60"
	>
		<IconCloudUpload
			class="{expanded ? 'size-8' : 'size-5'} shrink-0 {dragging
				? 'text-primary'
				: 'text-muted-foreground/60'}"
		/>
		<span class={expanded ? 'space-y-1' : 'flex flex-wrap items-baseline gap-x-1.5 text-left'}>
			<span class="block text-sm font-medium {dragging ? 'text-primary' : 'text-foreground'}">
				{dragging ? 'Drop to upload' : 'Drop files here, or click to browse'}
			</span>
			<span class="block text-xs text-muted-foreground">
				<IconLock class="me-0.5 inline size-3 -translate-y-px" />
				Encrypted in your browser · shared with the assigned team
			</span>
		</span>
	</button>
	<input
		bind:this={fileInput}
		type="file"
		multiple
		accept={FILE_ACCEPT_ATTR}
		class="hidden"
		{disabled}
		onchange={handleInputChange}
		aria-label="Choose files to upload"
	/>
</div>
