<script lang="ts">
	import { untrack } from 'svelte';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { formatBytes } from '$lib/utils/formatter';
	import {
		IconAlertTriangle,
		IconDownload,
		IconFile,
		IconFileOff,
		IconFolder,
		IconSearch
	} from '@tabler/icons-svelte';
	import {
		MAX_ZIP_ENTRIES,
		parseZipDirectory,
		type ZipDirectoryListing
	} from '../../viewers/zip-directory';

	interface Props {
		blob: Blob;
		fileName: string;
		canDownload?: boolean;
		onDownload?: () => void;
	}

	let { blob, fileName, canDownload = true, onDownload }: Props = $props();

	let listing = $state.raw<ZipDirectoryListing | null>(null);
	let searchQuery = $state('');
	let loading = $state(true);
	let errorMessage = $state<string | null>(null);
	let loadToken = 0;

	const filteredEntries = $derived.by(() => {
		if (!listing) return [];
		const q = searchQuery.trim().toLowerCase();
		if (!q) return listing.entries;
		return listing.entries.filter((entry) => entry.path.toLowerCase().includes(q));
	});

	$effect(() => {
		const target = blob;
		untrack(() => {
			void loadZip(target);
		});
	});

	async function loadZip(target: Blob): Promise<void> {
		const token = ++loadToken;
		loading = true;
		errorMessage = null;
		listing = null;
		searchQuery = '';

		try {
			const bytes = new Uint8Array(await target.arrayBuffer());
			if (token !== loadToken) return;
			listing = parseZipDirectory(bytes);
		} catch (err) {
			if (token !== loadToken) return;
			errorMessage = err instanceof Error ? err.message : 'Unable to read ZIP archive directory.';
		} finally {
			if (token === loadToken) loading = false;
		}
	}

	function formatModified(date: Date | null): string {
		if (!date) return '—';
		return date.toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}
</script>

<div class="flex h-full flex-col" aria-label={fileName}>
	<div
		class="flex flex-wrap items-center justify-between gap-2 border-b bg-background/80 px-3 py-2"
	>
		<div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
			{#if listing}
				<Badge variant="outline" class="font-mono text-[10px]">
					{listing.totalCount.toLocaleString()}
					{listing.totalCount === 1 ? 'item' : 'items'}
				</Badge>
				<span>Uncompressed: {formatBytes(listing.totalUncompressedBytes)}</span>
				<span>Compressed: {formatBytes(listing.totalCompressedBytes)}</span>
			{:else}
				<span>ZIP archive</span>
			{/if}
		</div>

		<div class="flex items-center gap-2">
			{#if listing}
				<div class="relative w-44">
					<IconSearch
						class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
					/>
					<Input
						type="search"
						placeholder="Filter entries…"
						bind:value={searchQuery}
						class="h-7 pl-8 text-xs"
					/>
				</div>
			{/if}
			{#if canDownload && onDownload}
				<Button variant="outline" size="sm" class="h-7 gap-1.5 text-xs" onclick={onDownload}>
					<IconDownload class="size-3.5" />
					Download ZIP
				</Button>
			{/if}
		</div>
	</div>

	{#if listing?.truncated}
		<div
			class="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
		>
			<IconAlertTriangle class="size-4 shrink-0" />
			Showing the first {MAX_ZIP_ENTRIES.toLocaleString()} entries. Download the archive to view all contents.
		</div>
	{/if}

	<div class="min-h-0 flex-1 overflow-auto">
		{#if loading}
			<div class="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
				<Spinner class="size-6" />
				<p class="text-sm">Reading archive directory…</p>
			</div>
		{:else if errorMessage}
			<div class="flex h-full flex-col items-center justify-center gap-2 text-destructive">
				<IconFileOff class="size-8" />
				<p class="max-w-md px-4 text-center text-sm">{errorMessage}</p>
			</div>
		{:else if filteredEntries.length === 0}
			<div class="flex h-full items-center justify-center text-sm text-muted-foreground">
				No archive entries match your filter.
			</div>
		{:else}
			<table class="w-full border-collapse text-xs">
				<thead class="sticky top-0 z-10 bg-muted text-left">
					<tr>
						<th class="border-b px-3 py-2 font-medium text-muted-foreground">Path</th>
						<th class="w-28 border-b px-3 py-2 text-right font-medium text-muted-foreground">
							Size
						</th>
						<th
							class="hidden w-28 border-b px-3 py-2 text-right font-medium text-muted-foreground sm:table-cell"
						>
							Compressed
						</th>
						<th
							class="hidden w-32 border-b px-3 py-2 text-right font-medium text-muted-foreground md:table-cell"
						>
							Modified
						</th>
					</tr>
				</thead>
				<tbody>
					{#each filteredEntries as entry, idx (`${idx}:${entry.path}`)}
						<tr class="border-b border-border/50 hover:bg-muted/40">
							<td class="px-3 py-1.5 font-mono text-xs break-all">
								<span class="inline-flex items-center gap-2">
									{#if entry.isDirectory}
										<IconFolder class="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
									{:else}
										<IconFile class="size-3.5 shrink-0 text-muted-foreground" />
									{/if}
									{entry.path}
								</span>
							</td>
							<td class="px-3 py-1.5 text-right text-muted-foreground tabular-nums">
								{entry.isDirectory ? '—' : formatBytes(entry.uncompressedSize)}
							</td>
							<td
								class="hidden px-3 py-1.5 text-right text-muted-foreground tabular-nums sm:table-cell"
							>
								{entry.isDirectory ? '—' : formatBytes(entry.compressedSize)}
							</td>
							<td
								class="hidden px-3 py-1.5 text-right text-muted-foreground tabular-nums md:table-cell"
							>
								{formatModified(entry.modifiedAt)}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</div>
</div>
