<script lang="ts">
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { slide } from 'svelte/transition';
	import { IconCheck, IconCircleX, IconCloudUpload, IconTrash, IconX } from '@tabler/icons-svelte';
	import { formatBytes } from '$lib/utils/formatter';
	import type { VaultUploadTask } from '../types';

	interface Props {
		tasks: VaultUploadTask[];
		onDismiss: (id: string) => void;
		/** Clears all finished tasks (done + error). */
		onClearFinished: () => void;
	}

	let { tasks, onDismiss, onClearFinished }: Props = $props();

	const activeCount = $derived(tasks.filter((t) => t.status === 'encrypting').length);
	const doneCount = $derived(tasks.filter((t) => t.status === 'done').length);
	const errorCount = $derived(tasks.filter((t) => t.status === 'error').length);
</script>

{#if tasks.length > 0}
	<div
		class="fixed right-4 bottom-4 z-40 w-80 rounded-xl border bg-background/95 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-background/85"
		transition:slide={{ duration: 200 }}
	>
		<div class="flex items-center gap-2 border-b px-3 py-2">
			<IconCloudUpload class="size-4 text-muted-foreground" />
			<span class="text-xs font-semibold">
				{#if activeCount > 0}
					Encrypting & uploading…
				{:else}
					Uploads complete
				{/if}
			</span>
			<span class="text-[11px] text-muted-foreground">
				{doneCount}/{tasks.length}
			</span>
			<Button
				variant="ghost"
				size="icon"
				class="ms-auto size-6"
				aria-label="Clear finished uploads"
				disabled={activeCount === tasks.length}
				onclick={onClearFinished}
			>
				<IconTrash class="size-3.5" />
			</Button>
		</div>
		<ul class="max-h-56 divide-y divide-border/60 overflow-y-auto">
			{#each tasks as task (task.id)}
				<li class="flex items-center gap-2.5 px-3 py-2">
					{#if task.status === 'encrypting'}
						<Spinner class="size-4 shrink-0" />
					{:else if task.status === 'done'}
						<IconCheck class="size-4 shrink-0 text-emerald-500" />
					{:else}
						<IconCircleX class="size-4 shrink-0 text-destructive" />
					{/if}
					<div class="min-w-0 flex-1">
						<p class="truncate text-xs font-medium" title={task.fileName}>{task.fileName}</p>
						<p class="truncate text-[10px] text-muted-foreground">
							{formatBytes(task.size)} · {task.applicationTitle}
							{#if task.error}
								<span class="text-destructive">- {task.error}</span>
							{/if}
						</p>
					</div>
					{#if task.status !== 'encrypting'}
						<button
							type="button"
							onclick={() => onDismiss(task.id)}
							aria-label="Dismiss {task.fileName}"
							class="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
						>
							<IconX class="size-3.5" />
						</button>
					{/if}
				</li>
			{/each}
		</ul>
		{#if errorCount > 0}
			<p class="border-t px-3 py-1.5 text-[10px] text-destructive">
				{errorCount}
				{errorCount === 1 ? 'upload' : 'uploads'} failed - no data left this device.
			</p>
		{/if}
	</div>
{/if}
