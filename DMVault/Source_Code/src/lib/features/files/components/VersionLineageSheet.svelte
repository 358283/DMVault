<script lang="ts">
	import * as Sheet from '$lib/shadcn/components/ui/sheet';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { toast } from 'svelte-sonner';
	import {
		IconCheck,
		IconCopy,
		IconGitBranch,
		IconLink,
		IconLinkOff,
		IconScale,
		IconShieldCheck,
		IconShieldX
	} from '@tabler/icons-svelte';
	import * as wasm from '$lib/pkg/rust';
	import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
	import { formatName } from '$lib/utils/formatter';
	import { FILE_BUCKET, type ApplicationFile, type FileLedger } from '../types';
	import { fetchLedger, verifyLedgerChain, type LedgerVerification } from '../crypto/integrity';
	import { fetchKeyDirectory } from '../crypto/share';
	import { initWasm } from '../crypto/vault';
	import { buildVersionDiffRows, formatLedgerTimestamp, truncateHash } from '../vault';

	interface Props {
		open: boolean;
		file: ApplicationFile | null;
		onClose: () => void;
	}

	let { open = $bindable(false), file, onClose }: Props = $props();

	let loading = $state(false);
	let blocks = $state<FileLedger[]>([]);
	let verification = $state<LedgerVerification | null>(null);
	let uploaderNames = $state<Map<string, string>>(new Map());
	let versionSizes = $state<Map<number, number>>(new Map());
	let compareSeq = $state<number[]>([]);
	let copiedHash = $state<string | null>(null);

	/** Newest-first node list; the chain head (current version) sits on top. */
	const nodes = $derived([...blocks].sort((a, b) => b.sequence - a.sequence));
	const blockStatus = $derived(
		new Map((verification?.blocks ?? []).map((status) => [status.sequence, status.ok]))
	);
	const comparePair = $derived.by(() => {
		if (compareSeq.length !== 2) return null;
		const [first, second] = [...compareSeq].sort((a, b) => a - b);
		const older = blocks.find((block) => block.sequence === first);
		const newer = blocks.find((block) => block.sequence === second);
		return older && newer ? { older, newer } : null;
	});
	const diffRows = $derived(
		comparePair
			? buildVersionDiffRows(comparePair.older, comparePair.newer, uploaderNames, versionSizes)
			: []
	);

	$effect(() => {
		const target = open ? file : null;
		if (target) void load(target);
		if (!open) reset();
	});

	function reset(): void {
		blocks = [];
		verification = null;
		uploaderNames = new Map();
		versionSizes = new Map();
		compareSeq = [];
		copiedHash = null;
		loading = false;
	}

	async function load(target: ApplicationFile): Promise<void> {
		reset();
		loading = true;
		const supabase = createBrowserSupabaseClient();
		const [ledger, directory] = await Promise.all([
			fetchLedger(supabase, target.file_id),
			fetchKeyDirectory(supabase)
		]);
		blocks = ledger;
		uploaderNames = new Map(
			directory.map((entry) => [
				entry.user_id,
				formatName(entry.first_name ?? '', entry.middle_name, entry.last_name ?? '') || 'Unknown'
			])
		);

		// Per-version blob sizes are best-effort (needs files.download scope).
		try {
			const { data } = await supabase.storage.from(FILE_BUCKET).list(target.file_id, {
				limit: 100
			});
			versionSizes = new Map(
				(data ?? []).flatMap((object) => {
					const sequence = Number(object.name);
					const size = object.metadata?.size;
					return Number.isInteger(sequence) && typeof size === 'number'
						? [[sequence, size] as [number, number]]
						: [];
				})
			);
		} catch {
			versionSizes = new Map();
		}

		// Recompute the hash chain locally - signatures are vault-free.
		await initWasm();
		verification = verifyLedgerChain(ledger, (uploaderId, timestampMs, fileHash, previousBlock) => {
			const sig = wasm.generate_block_signature(uploaderId, timestampMs, fileHash, previousBlock);
			const hex = sig.success ? sig.signature_hex : '';
			sig.free();
			return hex;
		});
		loading = false;
	}

	function toggleCompare(sequence: number): void {
		if (compareSeq.includes(sequence)) {
			compareSeq = compareSeq.filter((seq) => seq !== sequence);
		} else {
			compareSeq = [...compareSeq, sequence].slice(-2);
		}
	}

	async function copyHash(hash: string): Promise<void> {
		await navigator.clipboard.writeText(hash);
		copiedHash = hash;
		toast.success('Hash copied to clipboard.');
		setTimeout(() => {
			if (copiedHash === hash) copiedHash = null;
		}, 2000);
	}

	function handleOpenChange(isOpen: boolean): void {
		open = isOpen;
		if (!isOpen) onClose();
	}
</script>

{#snippet hashChip(label: string, hash: string)}
	<button
		type="button"
		onclick={(e) => {
			e.stopPropagation();
			void copyHash(hash);
		}}
		title="{label}: {hash}"
		class="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border/60 bg-muted/50 px-2 py-1 font-mono text-[10px] text-muted-foreground transition-colors hover:border-border hover:text-foreground"
	>
		<span class="font-sans font-medium">{label}</span>
		<span class="truncate">{truncateHash(hash, 8, 6)}</span>
		{#if copiedHash === hash}
			<IconCheck class="size-3 shrink-0 text-emerald-500" />
		{:else}
			<IconCopy class="size-3 shrink-0" />
		{/if}
	</button>
{/snippet}

<Sheet.Root {open} onOpenChange={handleOpenChange}>
	<Sheet.Content side="right" class="flex w-full flex-col sm:max-w-xl">
		<Sheet.Header class="border-b px-6 py-4">
			<Sheet.Title class="flex items-center gap-2">
				<IconGitBranch class="size-5" />
				Version Lineage
			</Sheet.Title>
			<Sheet.Description>
				<span class="font-medium">{file?.file_name}</span> · currently at v{file?.current_version}
				- every node is a hash-chained ledger block.
			</Sheet.Description>
		</Sheet.Header>

		<div class="flex-1 space-y-4 overflow-y-auto px-6 py-4">
			{#if loading}
				<div class="flex items-center gap-2 py-10 text-sm text-muted-foreground">
					<Spinner class="size-4" /> Loading and verifying the ledger…
				</div>
			{:else if file}
				<!-- Chain integrity banner -->
				{#if verification}
					<div
						class="flex items-center gap-2.5 rounded-lg border px-3 py-2.5 {verification.valid
							? 'border-emerald-500/30 bg-emerald-500/10'
							: 'border-destructive/30 bg-destructive/10'}"
					>
						{#if verification.valid}
							<IconShieldCheck class="size-4.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
							<p class="text-xs font-medium text-emerald-700 dark:text-emerald-400">
								Chain intact - {verification.blocksChecked}
								{verification.blocksChecked === 1 ? 'block' : 'blocks'} verified against recomputed signatures.
							</p>
						{:else}
							<IconShieldX class="size-4.5 shrink-0 text-destructive" />
							<p class="text-xs font-medium text-destructive">
								Chain broken at v{verification.firstBrokenSequence} - a stored hash does not match its
								recomputed signature.
							</p>
						{/if}
					</div>
				{/if}

				{#if nodes.length > 1}
					<p class="flex items-center gap-1.5 text-[11px] text-muted-foreground">
						<IconScale class="size-3.5" />
						Select two versions to compare their metadata side by side.
					</p>
				{/if}

				<!-- Node graph -->
				<ol class="relative space-y-3">
					{#each nodes as node, index (node.block_id)}
						{@const ok = blockStatus.get(node.sequence) ?? true}
						{@const isCurrent = node.sequence === file.current_version}
						{@const isGenesis = node.sequence === 1}
						{@const isSelected = compareSeq.includes(node.sequence)}
						<li class="relative flex gap-3">
							<!-- Rail: connector + node dot -->
							<div class="flex w-5 shrink-0 flex-col items-center">
								<div
									class="w-0.5 flex-1 {index === 0
										? 'bg-transparent'
										: ok
											? 'bg-emerald-500/40'
											: 'bg-destructive/50'}"
								></div>
								<div
									class="my-1 size-3.5 shrink-0 rounded-full border-2 {ok
										? 'border-emerald-500 bg-emerald-500/25'
										: 'border-destructive bg-destructive/25'} {isCurrent
										? 'ring-2 ring-primary ring-offset-2 ring-offset-background'
										: ''}"
								></div>
								<div
									class="w-0.5 flex-1 {index === nodes.length - 1 ? 'bg-transparent' : 'bg-border'}"
								></div>
							</div>

							<!-- Node card -->
							<button
								type="button"
								onclick={() => toggleCompare(node.sequence)}
								aria-pressed={isSelected}
								class="min-w-0 flex-1 rounded-lg border p-3 text-left transition-all {isSelected
									? 'border-primary/50 bg-primary/5 ring-1 ring-primary/30'
									: 'border-border/70 bg-card hover:border-border hover:bg-muted/40'}"
							>
								<div class="flex flex-wrap items-center gap-2">
									<Badge variant="outline" class="font-mono">v{node.sequence}</Badge>
									{#if isCurrent}
										<Badge class="bg-primary/15 text-primary hover:bg-primary/15">Current</Badge>
									{:else if isGenesis}
										<Badge variant="secondary">Genesis</Badge>
									{/if}
									<span class="ms-auto text-[11px] text-muted-foreground">
										{formatLedgerTimestamp(node.timestamp_ms)}
									</span>
								</div>
								<p class="mt-1.5 text-xs text-muted-foreground">
									Uploaded by <span class="font-medium text-foreground"
										>{uploaderNames.get(node.uploader_id ?? '') ?? 'Unknown'}</span
									>
								</p>
								<div class="mt-2 flex flex-wrap gap-1.5">
									{@render hashChip('block', node.hash)}
									{@render hashChip('file', node.file_hash)}
								</div>
								<p
									class="mt-2 flex items-center gap-1.5 text-[11px] font-medium {ok
										? 'text-emerald-600 dark:text-emerald-400'
										: 'text-destructive'}"
								>
									{#if isGenesis}
										<IconLink class="size-3.5" /> Genesis block - chain origin
									{:else if ok}
										<IconLink class="size-3.5" /> Links to v{node.sequence - 1} · signature valid
									{:else}
										<IconLinkOff class="size-3.5" /> Broken link - signature mismatch
									{/if}
								</p>
							</button>
						</li>
					{/each}
				</ol>

				<!-- Side-by-side metadata diff -->
				{#if comparePair}
					<div class="rounded-lg border bg-card">
						<div
							class="flex items-center gap-2 border-b px-3 py-2 text-xs font-semibold text-foreground"
						>
							<IconScale class="size-4" />
							Comparing v{comparePair.older.sequence} → v{comparePair.newer.sequence}
						</div>
						<div class="divide-y divide-border/60">
							{#each diffRows as row (row.label)}
								<div
									class="grid grid-cols-[7rem_1fr_1fr] gap-2 px-3 py-2 text-xs {row.changed
										? 'bg-primary/5'
										: ''}"
								>
									<span class="font-medium text-muted-foreground">{row.label}</span>
									<span
										class="min-w-0 truncate font-mono text-[11px] {row.changed
											? 'text-foreground'
											: 'text-muted-foreground'}"
										title={row.a}
									>
										{row.a.length > 24 ? truncateHash(row.a, 8, 6) : row.a}
									</span>
									<span
										class="min-w-0 truncate font-mono text-[11px] {row.changed
											? 'font-semibold text-foreground'
											: 'text-muted-foreground'}"
										title={row.b}
									>
										{row.b.length > 24 ? truncateHash(row.b, 8, 6) : row.b}
									</span>
								</div>
							{/each}
						</div>
					</div>
				{/if}
			{/if}
		</div>
	</Sheet.Content>
</Sheet.Root>
