<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconAlertTriangle,
		IconCircleCheck,
		IconCircleX,
		IconShieldSearch
	} from '@tabler/icons-svelte';
	import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
	import { formatBytes } from '$lib/utils/formatter';
	import type { ApplicationFile, FileDek } from '../types';
	import { runIntegrityScan, type IntegrityScanReport } from '../crypto/integrity-scan';

	interface Props {
		open: boolean;
		/** Cloud file the uploaded copy is compared against (fixed per dialog). */
		file: ApplicationFile | null;
		dek: FileDek | undefined;
		onClose: () => void;
	}

	let { open = $bindable(false), file, dek, onClose }: Props = $props();

	let localFile = $state<File | null>(null);
	let scanning = $state(false);
	let report = $state<IntegrityScanReport | null>(null);
	let errorMessage = $state<string | null>(null);

	// Closed dialogs keep no state. Reopening starts a fresh scan.
	$effect(() => {
		if (!open) {
			localFile = null;
			scanning = false;
			report = null;
			errorMessage = null;
		}
	});

	function handleOpenChange(isOpen: boolean): void {
		open = isOpen;
		if (!isOpen) onClose();
	}

	function handleFileChange(event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		localFile = input.files?.[0] ?? null;
		report = null;
		errorMessage = null;
	}

	async function runScan(): Promise<void> {
		if (!file || !dek || !localFile || scanning) return;
		scanning = true;
		errorMessage = null;
		report = null;

		const result = await runIntegrityScan({
			supabase: createBrowserSupabaseClient(),
			file,
			myDek: dek,
			localFile
		});

		scanning = false;
		if (result.success) report = result.data;
		else errorMessage = result.error;
	}

	function shortHash(hash: string): string {
		return `${hash.slice(0, 20)}…`;
	}
</script>

{#snippet hashRow(label: string, hash: string)}
	<li class="flex items-center justify-between gap-2 px-1 py-1">
		<span class="shrink-0 text-muted-foreground">{label}</span>
		<span class="truncate font-mono" title={hash}>{shortHash(hash)}</span>
	</li>
{/snippet}

{#snippet pairRow(label: string, matches: boolean)}
	<li class="flex items-center gap-2 px-1 py-1">
		{#if matches}
			<IconCircleCheck class="size-4 shrink-0 text-emerald-600" />
		{:else}
			<IconCircleX class="size-4 shrink-0 text-destructive" />
		{/if}
		<span class="min-w-0 flex-1 truncate">{label}</span>
		<Badge variant={matches ? 'secondary' : 'destructive'} class="shrink-0 text-[10px]">
			{matches ? 'Match' : 'Mismatch'}
		</Badge>
	</li>
{/snippet}

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2">
				<IconShieldSearch class="size-5" />
				File Integrity Scan
			</Dialog.Title>
			<Dialog.Description>
				Upload a local copy to compare its SHA-256 against the decrypted cloud content of
				<span class="font-medium">{file?.file_name}</span> (v{file?.current_version}) and the
				original hash recorded in the vault.
			</Dialog.Description>
		</Dialog.Header>

		<div class="mt-2 space-y-4">
			<div class="space-y-2">
				<Label for="scan-file">Local file to compare</Label>
				<Input id="scan-file" type="file" disabled={scanning} onchange={handleFileChange} />
				{#if localFile}
					<p class="text-xs text-muted-foreground">
						{localFile.name} · {formatBytes(localFile.size)}
					</p>
				{/if}
			</div>

			{#if errorMessage}
				<p class="text-sm text-destructive">{errorMessage}</p>
			{/if}

			{#if report}
				{#if report.identical}
					<div
						class="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
					>
						<IconCircleCheck class="size-4 shrink-0" />
						Integrity verified. The uploaded file is identical to the cloud copy, and both match the recorded
						original hash.
					</div>
				{:else if !report.cloudMatchesStored}
					<div
						class="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
					>
						<IconCircleX class="size-4 shrink-0" />
						The decrypted cloud content does not match the recorded original hash. The stored file may
						be corrupted or tampered with.
						{report.localMatchesCloud ? 'The uploaded file matches the altered cloud copy.' : ''}
					</div>
				{:else}
					<div
						class="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400"
					>
						<IconAlertTriangle class="size-4 shrink-0" />
						The cloud file is intact, but the uploaded file's content differs. It is likely a different
						version or a different file.
					</div>
				{/if}

				<div>
					<p class="mb-1 text-xs font-medium text-muted-foreground">SHA-256 digests</p>
					<ul class="space-y-1 rounded-md border p-2 text-xs">
						{@render hashRow('Uploaded file', report.localHash)}
						{@render hashRow('Cloud file (decrypted)', report.cloudHash)}
						{@render hashRow('Recorded original', report.storedHash)}
					</ul>
				</div>

				<div>
					<p class="mb-1 text-xs font-medium text-muted-foreground">Comparisons</p>
					<ul class="space-y-1 rounded-md border p-2 text-xs">
						{@render pairRow('Uploaded ↔ Cloud', report.localMatchesCloud)}
						{@render pairRow('Cloud ↔ Recorded original', report.cloudMatchesStored)}
						{@render pairRow('Uploaded ↔ Recorded original', report.localMatchesStored)}
					</ul>
				</div>
			{/if}
		</div>

		<Dialog.Footer class="mt-4">
			<Button
				type="button"
				variant="outline"
				onclick={() => handleOpenChange(false)}
				disabled={scanning}
			>
				Close
			</Button>
			<Button onclick={runScan} disabled={scanning || !localFile || !dek}>
				{#if scanning}
					<Spinner data-icon="inline-start" /> Scanning…
				{:else}
					Run Scan
				{/if}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
