<script lang="ts">
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconArchive, IconDownload, IconShare, IconX } from '@tabler/icons-svelte';
	import { slide } from 'svelte/transition';

	interface Props {
		count: number;
		/** Selected files the caller holds a DEK for (share/download scope). */
		accessibleCount: number;
		canShare: boolean;
		canDownload: boolean;
		canArchive: boolean;
		downloading: boolean;
		onShare: () => void;
		onDownload: () => void;
		onArchive: () => void;
		onClear: () => void;
	}

	let {
		count,
		accessibleCount,
		canShare,
		canDownload,
		canArchive,
		downloading,
		onShare,
		onDownload,
		onArchive,
		onClear
	}: Props = $props();
</script>

{#if count > 0}
	<div
		class="fixed inset-x-0 bottom-6 z-40 flex justify-center px-4"
		transition:slide={{ duration: 200 }}
	>
		<div
			class="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-2xl border bg-background/95 px-4 py-2.5 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:rounded-full"
		>
			<span class="text-sm font-medium">
				{count} selected
				{#if accessibleCount < count}
					<span class="text-xs font-normal text-muted-foreground">
						· {accessibleCount} with keys
					</span>
				{/if}
			</span>
			<div class="hidden h-4 w-px bg-border sm:block"></div>
			{#if canShare}
				<Button
					size="sm"
					variant="outline"
					class="gap-1.5 rounded-full"
					disabled={accessibleCount === 0}
					onclick={onShare}
				>
					<IconShare class="size-4" />
					Share
				</Button>
			{/if}
			{#if canDownload}
				<Button
					size="sm"
					variant="outline"
					class="gap-1.5 rounded-full"
					disabled={accessibleCount === 0 || downloading}
					onclick={onDownload}
				>
					{#if downloading}
						<Spinner class="size-4" />
						Downloading…
					{:else}
						<IconDownload class="size-4" />
						Download
					{/if}
				</Button>
			{/if}
			{#if canArchive}
				<Button
					size="sm"
					variant="outline"
					class="gap-1.5 rounded-full text-destructive hover:bg-destructive/10 hover:text-destructive"
					onclick={onArchive}
				>
					<IconArchive class="size-4" />
					Archive
				</Button>
			{/if}
			<Button
				size="sm"
				variant="ghost"
				class="gap-1.5 rounded-full text-muted-foreground"
				onclick={onClear}
			>
				<IconX class="size-4" />
				Clear
			</Button>
		</div>
	</div>
{/if}
