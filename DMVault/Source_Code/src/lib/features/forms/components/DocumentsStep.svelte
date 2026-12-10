<script lang="ts">
	import type { FormsPageState } from '../../../../routes/(admin)/new-filing/page.svelte';
	import { FILE_ACCEPT_ATTR, FILE_CATEGORIES } from '$lib/features/files/types';
	import { formatBytes } from '$lib/utils/formatter';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { cn } from '$lib/shadcn/utils';
	import {
		IconCloudUpload,
		IconFileDescription,
		IconFileOff,
		IconLock,
		IconTrash
	} from '@tabler/icons-svelte';

	interface Props {
		form: FormsPageState;
		showErrors: boolean;
	}

	let { form, showErrors }: Props = $props();

	let dragging = $state(false);
	let fileInput = $state<HTMLInputElement | undefined>();

	const dropzoneInvalid = $derived(
		showErrors && form.currentIssues.some((issue) => issue.fieldId === 'documents-dropzone')
	);

	function handleDrop(e: DragEvent): void {
		dragging = false;
		if (e.dataTransfer?.files?.length) form.addFiles(e.dataTransfer.files);
	}

	function handleFileInput(e: Event): void {
		const input = e.target as HTMLInputElement;
		if (input.files?.length) {
			form.addFiles(input.files);
			input.value = '';
		}
	}

	function handleDropzoneKeydown(e: KeyboardEvent): void {
		if (e.key === 'Enter' || e.key === ' ') fileInput?.click();
	}
</script>

<div class="space-y-6">
	<div
		class="flex items-start gap-3 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm"
	>
		<IconLock class="mt-0.5 size-4 shrink-0 text-primary" />
		<p class="text-muted-foreground">
			Files are encrypted in your browser with AES-256-GCM before upload. The server only ever
			stores ciphertext. Staged files are also saved to your local draft, so they survive a browser
			restart.
		</p>
	</div>

	{#if form.skipFiles}
		<!-- Skip state -->
		<div
			class="flex min-h-48 flex-col items-center justify-center rounded-lg border-2 border-dashed border-muted-foreground/30 bg-muted/30 p-8"
		>
			<IconFileOff class="mb-3 size-10 text-muted-foreground/50" />
			<p class="text-sm font-medium text-muted-foreground">No documents to upload</p>
			<p class="mt-1 text-xs text-muted-foreground/70">
				This step will be marked complete without files. You can upload them later.
			</p>
			<Button
				type="button"
				variant="outline"
				size="sm"
				class="mt-4"
				onclick={() => form.toggleSkipFiles()}
			>
				Upload Files Instead
			</Button>
		</div>
	{:else}
		<!-- Dropzone -->
		<div
			id="documents-dropzone"
			class={cn(
				'flex min-h-48 cursor-pointer scroll-mt-24 items-center justify-center rounded-lg border-2 border-dashed p-8 transition-colors',
				dragging
					? 'border-primary bg-primary/5'
					: dropzoneInvalid
						? 'border-destructive/60 bg-destructive/5'
						: 'border-muted-foreground/30 hover:border-muted-foreground/50'
			)}
			ondragover={(e) => {
				e.preventDefault();
				dragging = true;
			}}
			ondragleave={() => (dragging = false)}
			ondrop={(e) => {
				e.preventDefault();
				handleDrop(e);
			}}
			onclick={() => fileInput?.click()}
			onkeydown={handleDropzoneKeydown}
			role="button"
			tabindex="0"
		>
			<div class="text-center">
				<IconCloudUpload class="mx-auto mb-2 size-10 text-muted-foreground/50" />
				<p class="text-sm font-medium text-muted-foreground">
					{dragging ? 'Drop files here' : 'Drag & drop files here, or click to browse'}
				</p>
				<p class="mt-1 text-xs text-muted-foreground/70">
					Specifications, claims, drawings, and other filing documents
				</p>
			</div>
		</div>

		{#if form.files.length === 0}
			<div class="flex items-center justify-center">
				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="text-muted-foreground hover:text-foreground"
					onclick={() => form.toggleSkipFiles()}
				>
					<IconFileOff data-icon="inline-start" />
					No files to upload. Skip this step
				</Button>
			</div>
		{/if}
	{/if}

	<input
		bind:this={fileInput}
		type="file"
		multiple
		accept={FILE_ACCEPT_ATTR}
		class="hidden"
		onchange={handleFileInput}
	/>

	<!-- Staged files -->
	{#if form.files.length > 0}
		<div>
			<h3 class="text-sm font-semibold text-foreground">
				Staged Files <span class="font-normal text-muted-foreground">({form.files.length})</span>
			</h3>
			<ul class="mt-2 space-y-2">
				{#each form.files as staged (staged.id)}
					<li
						class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border px-3 py-2.5"
					>
						<IconFileDescription class="size-4 shrink-0 text-muted-foreground" />
						<span class="min-w-0 flex-1">
							<span class="block truncate text-sm text-foreground">{staged.file.name}</span>
							<span class="text-xs text-muted-foreground">{formatBytes(staged.file.size)}</span>
						</span>

						<Select.Root
							type="single"
							value={staged.category}
							onValueChange={(value: string) =>
								form.setFileCategory(staged.id, value as (typeof FILE_CATEGORIES)[number])}
						>
							<Select.Trigger size="sm" class="w-44" aria-label="Document category">
								{staged.category}
							</Select.Trigger>
							<Select.Content>
								<Select.Group>
									{#each FILE_CATEGORIES as category (category)}
										<Select.Item value={category} label={category} />
									{/each}
								</Select.Group>
							</Select.Content>
						</Select.Root>

						<Button
							type="button"
							variant="ghost"
							size="icon-sm"
							class="text-destructive hover:text-destructive"
							onclick={() => form.removeFile(staged.id)}
							aria-label="Remove {staged.file.name}"
						>
							<IconTrash class="size-4" />
						</Button>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
</div>
