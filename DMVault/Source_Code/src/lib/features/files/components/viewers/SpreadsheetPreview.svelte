<script lang="ts">
	import { untrack } from 'svelte';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconAlertTriangle,
		IconCode,
		IconFileOff,
		IconSearch,
		IconTable
	} from '@tabler/icons-svelte';
	import {
		MAX_SHEET_COLS,
		MAX_SHEET_ROWS,
		parseSpreadsheet,
		type ParsedWorkbook
	} from '../../viewers/spreadsheet-parser';

	interface Props {
		blob: Blob;
		fileName: string;
		isCsv?: boolean;
	}

	let { blob, fileName, isCsv = false }: Props = $props();

	let workbook = $state.raw<ParsedWorkbook | null>(null);
	let activeSheetIndex = $state(0);
	let searchQuery = $state('');
	let rawMode = $state(false);
	let rawText = $state('');
	let loading = $state(true);
	let errorMessage = $state<string | null>(null);
	let loadToken = 0;

	const activeSheet = $derived(workbook?.sheets[activeSheetIndex] ?? null);

	const filteredRows = $derived.by(() => {
		if (!activeSheet) return [];
		const q = searchQuery.trim().toLowerCase();
		const indexed = activeSheet.rows.map((cells, idx) => ({ rowNumber: idx + 1, cells }));
		if (!q) return indexed;
		return indexed.filter((row) => row.cells.some((cell) => cell.toLowerCase().includes(q)));
	});

	$effect(() => {
		const target = blob;
		const name = fileName;
		const csv = isCsv;
		untrack(() => {
			void loadSheet(target, name, csv);
		});
	});

	async function loadSheet(target: Blob, name: string, csv: boolean): Promise<void> {
		const token = ++loadToken;
		loading = true;
		errorMessage = null;
		workbook = null;
		activeSheetIndex = 0;
		searchQuery = '';
		rawMode = false;
		rawText = '';

		try {
			const [parsed, text] = await Promise.all([
				parseSpreadsheet(target, name),
				csv ? target.text() : Promise.resolve('')
			]);
			if (token !== loadToken) return;
			workbook = parsed;
			rawText = text.slice(0, 200_000);
		} catch (err) {
			if (token !== loadToken) return;
			errorMessage = err instanceof Error ? err.message : 'Unable to parse spreadsheet.';
		} finally {
			if (token === loadToken) loading = false;
		}
	}

	function columnLabel(index: number): string {
		let label = '';
		let n = index + 1;
		while (n > 0) {
			const rem = (n - 1) % 26;
			label = String.fromCharCode(65 + rem) + label;
			n = Math.floor((n - 1) / 26);
		}
		return label;
	}
</script>

<div class="flex h-full flex-col">
	<div
		class="flex flex-wrap items-center justify-between gap-2 border-b bg-background/80 px-3 py-2"
	>
		<div class="flex min-w-0 flex-wrap items-center gap-1.5">
			{#if workbook && workbook.sheets.length > 0}
				{#each workbook.sheets as sheet, idx (`${idx}:${sheet.name}`)}
					<Button
						variant={idx === activeSheetIndex && !rawMode ? 'secondary' : 'ghost'}
						size="sm"
						class="h-7 px-2.5 text-xs"
						onclick={() => {
							rawMode = false;
							activeSheetIndex = idx;
						}}
					>
						{sheet.name}
					</Button>
				{/each}
			{/if}
			{#if isCsv}
				<Button
					variant={rawMode ? 'secondary' : 'outline'}
					size="sm"
					class="h-7 gap-1 px-2.5 text-xs"
					onclick={() => (rawMode = !rawMode)}
				>
					{#if rawMode}
						<IconTable class="size-3.5" /> Table
					{:else}
						<IconCode class="size-3.5" /> Raw
					{/if}
				</Button>
			{/if}
		</div>

		<div class="flex items-center gap-2">
			{#if activeSheet && !rawMode}
				<Badge variant="outline" class="font-mono text-[10px]">
					{activeSheet.totalRows} × {activeSheet.totalCols}
				</Badge>
				<div class="relative w-44">
					<IconSearch
						class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
					/>
					<Input
						type="search"
						placeholder="Filter rows…"
						bind:value={searchQuery}
						class="h-7 pl-8 text-xs"
					/>
				</div>
			{/if}
		</div>
	</div>

	{#if activeSheet && (activeSheet.truncatedRows || activeSheet.truncatedCols) && !rawMode}
		<div
			class="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
		>
			<IconAlertTriangle class="size-4 shrink-0" />
			Preview capped at {MAX_SHEET_ROWS.toLocaleString()} rows × {MAX_SHEET_COLS} columns. Download the
			workbook to inspect all data.
		</div>
	{/if}

	<div class="min-h-0 flex-1 overflow-auto">
		{#if loading}
			<div class="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
				<Spinner class="size-6" />
				<p class="text-sm">Parsing spreadsheet…</p>
			</div>
		{:else if errorMessage}
			<div class="flex h-full flex-col items-center justify-center gap-2 text-destructive">
				<IconFileOff class="size-8" />
				<p class="max-w-md px-4 text-center text-sm">{errorMessage}</p>
			</div>
		{:else if rawMode}
			<pre class="p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">{rawText}</pre>
		{:else if !activeSheet || activeSheet.rows.length === 0}
			<div class="flex h-full items-center justify-center text-sm text-muted-foreground">
				This sheet is empty.
			</div>
		{:else}
			{@const colCount = activeSheet.rows[0]?.length ?? 0}
			<table class="w-max min-w-full border-collapse text-xs">
				<thead class="sticky top-0 z-10 bg-muted">
					<tr>
						<th
							class="w-12 border-r border-b bg-muted px-2 py-1.5 text-center font-mono text-[10px] text-muted-foreground"
						>
							#
						</th>
						{#each Array.from({ length: colCount }, (_, idx) => idx) as colIdx (colIdx)}
							<th
								class="max-w-64 min-w-24 border-r border-b px-2.5 py-1.5 text-left font-mono text-[10px] font-semibold text-muted-foreground"
							>
								{columnLabel(colIdx)}
							</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each filteredRows as row (row.rowNumber)}
						<tr class="hover:bg-muted/40">
							<td
								class="border-r border-b bg-muted/40 px-2 py-1 text-center font-mono text-[10px] text-muted-foreground tabular-nums"
							>
								{row.rowNumber}
							</td>
							{#each row.cells as cell, cIdx (cIdx)}
								<td class="max-w-72 truncate border-r border-b px-2.5 py-1" title={cell}>
									{cell}
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</div>
</div>
