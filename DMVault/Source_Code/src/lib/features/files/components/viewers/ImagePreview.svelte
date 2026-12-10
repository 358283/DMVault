<script lang="ts">
	import { onDestroy } from 'svelte';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconZoomIn, IconZoomOut, IconZoomReset } from '@tabler/icons-svelte';

	interface Props {
		blob: Blob;
		fileName: string;
	}

	let { blob, fileName }: Props = $props();

	let zoom = $state<number | 'fit'>('fit');
	let imageUrl = $state<string | null>(null);

	$effect(() => {
		const url = URL.createObjectURL(blob);
		imageUrl = url;
		return () => {
			URL.revokeObjectURL(url);
		};
	});

	onDestroy(() => {
		if (imageUrl) URL.revokeObjectURL(imageUrl);
	});

	function zoomIn(): void {
		const base = zoom === 'fit' ? 1 : zoom;
		zoom = Math.min(3, Math.round((base + 0.25) * 100) / 100);
	}

	function zoomOut(): void {
		const base = zoom === 'fit' ? 1 : zoom;
		zoom = Math.max(0.25, Math.round((base - 0.25) * 100) / 100);
	}
</script>

<div class="flex h-full flex-col">
	<div class="flex items-center justify-end gap-1 border-b bg-background/80 px-3 py-2">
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

	<div class="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
		{#if imageUrl}
			<img
				src={imageUrl}
				alt={fileName}
				style={zoom === 'fit' ? undefined : `transform: scale(${zoom}); transform-origin: center;`}
				class={zoom === 'fit'
					? 'max-h-full max-w-full rounded object-contain shadow-sm'
					: 'rounded object-contain shadow-sm transition-transform'}
			/>
		{/if}
	</div>
</div>
