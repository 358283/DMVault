<script lang="ts">
	import { untrack } from 'svelte';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconAlertTriangle, IconTextWrap } from '@tabler/icons-svelte';

	interface Props {
		blob: Blob;
	}

	const MAX_CHARS = 200_000;

	let { blob }: Props = $props();

	let text = $state('');
	let truncated = $state(false);
	let loading = $state(true);
	let wordWrap = $state(true);
	let loadToken = 0;

	$effect(() => {
		const target = blob;
		untrack(() => {
			void loadText(target);
		});
	});

	async function loadText(target: Blob): Promise<void> {
		const token = ++loadToken;
		loading = true;
		try {
			const full = await target.text();
			if (token !== loadToken) return;
			truncated = full.length > MAX_CHARS;
			text = truncated ? full.slice(0, MAX_CHARS) : full;
		} finally {
			if (token === loadToken) loading = false;
		}
	}
</script>

<div class="flex h-full flex-col">
	<div class="flex items-center justify-between border-b bg-background/80 px-3 py-2">
		<span class="text-xs text-muted-foreground">Plain text preview</span>
		<Button
			variant={wordWrap ? 'secondary' : 'outline'}
			size="sm"
			class="h-8 gap-1.5 px-2.5 text-xs"
			onclick={() => (wordWrap = !wordWrap)}
		>
			<IconTextWrap class="size-3.5" />
			Wrap lines
		</Button>
	</div>

	{#if truncated}
		<div
			class="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
		>
			<IconAlertTriangle class="size-4 shrink-0" />
			Showing the first {MAX_CHARS.toLocaleString()} characters. Use Download for the full file.
		</div>
	{/if}

	<div class="min-h-0 flex-1 overflow-auto">
		{#if loading}
			<div class="flex h-full items-center justify-center text-muted-foreground">
				<Spinner class="size-6" />
			</div>
		{:else}
			<pre
				class="p-4 font-mono text-xs leading-relaxed {wordWrap
					? 'break-words whitespace-pre-wrap'
					: 'whitespace-pre'}">{text}</pre>
		{/if}
	</div>
</div>
