<script lang="ts">
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconAlertTriangle,
		IconCircleCheck,
		IconCircleX,
		IconHelpCircle,
		IconKey,
		IconShieldSearch
	} from '@tabler/icons-svelte';
	import type { FileIntegrityFinding } from '../types';
	import type { DecryptionEvidence, InvestigationVerdict, LedgerEvidence } from '../investigation';

	interface Props {
		finding: FileIntegrityFinding;
		/** `file_metadata.encrypted_hash` / `original_hash` when readable. */
		recordedCiphertextHash: string | null;
		recordedPlaintextHash: string | null;
		liveCiphertextHash: string | null;
		ciphertextError: string | null;
		decryption: DecryptionEvidence | null;
		ledger: LedgerEvidence | null;
		verdict: InvestigationVerdict;
		running: boolean;
		canRun: boolean;
		hasFileAccess: boolean;
		needsUnlock: boolean;
		onRun: () => void;
		onUnlock: () => void;
	}

	let {
		finding,
		recordedCiphertextHash,
		recordedPlaintextHash,
		liveCiphertextHash,
		ciphertextError,
		decryption,
		ledger,
		verdict,
		running,
		canRun,
		hasFileAccess,
		needsUnlock,
		onRun,
		onUnlock
	}: Props = $props();

	function short(hash: string | null): string {
		if (!hash) return '—';
		return `${hash.slice(0, 16)}…${hash.slice(-8)}`;
	}

	function matchBadge(matches: boolean | null): string {
		if (matches === true) return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600';
		if (matches === false) return 'border-destructive/30 bg-destructive/10 text-destructive';
		return 'border-border/60 bg-muted/50 text-muted-foreground';
	}

	const ciphertextChanged = $derived(
		liveCiphertextHash && recordedCiphertextHash
			? liveCiphertextHash !== recordedCiphertextHash
			: null
	);
	const plaintextChanged = $derived(
		decryption?.succeeded && decryption.plaintextHash && recordedPlaintextHash
			? decryption.plaintextHash !== recordedPlaintextHash
			: null
	);
	const ledgerContentMatches = $derived(
		decryption?.succeeded && decryption.plaintextHash && ledger?.currentBlockHash
			? decryption.plaintextHash === ledger.currentBlockHash
			: null
	);

	const levelClasses: Record<InvestigationVerdict['level'], string> = {
		verified: 'border-emerald-500/30 bg-emerald-500/10',
		warning: 'border-amber-500/30 bg-amber-500/10',
		danger: 'border-destructive/30 bg-destructive/10',
		inconclusive: 'border-border bg-muted/40'
	};
</script>

{#snippet hashRow(label: string, hash: string | null)}
	<li class="flex items-center justify-between gap-3 px-1 py-1">
		<span class="shrink-0 text-muted-foreground">{label}</span>
		<span class="min-w-0 truncate font-mono text-foreground" title={hash ?? 'Not available'}>
			{short(hash)}
		</span>
	</li>
{/snippet}

<div class="space-y-3">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div>
			<p class="text-sm font-semibold text-foreground">Hash evidence</p>
			<p class="text-xs text-muted-foreground">
				Compare the database baseline with the live ciphertext, the decrypted copy, and the ledger
				block. Decryption runs entirely in your browser.
			</p>
		</div>
		<div class="flex items-center gap-2">
			{#if needsUnlock}
				<Button variant="outline" size="sm" onclick={onUnlock}>
					<IconKey class="size-4" /> Unlock vault
				</Button>
			{/if}
			<Button size="sm" onclick={onRun} disabled={running || !canRun}>
				{#if running}
					<Spinner data-icon="inline-start" /> Checking…
				{:else}
					<IconShieldSearch data-icon="inline-start" /> Run checks
				{/if}
			</Button>
		</div>
	</div>

	{#if !hasFileAccess}
		<div
			class="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground"
		>
			<IconAlertTriangle class="mt-0.5 size-4 shrink-0" />
			Live ciphertext and decrypted comparisons require file access (`files.view` + `files.download`).
			The scan evidence and backup check are still available.
		</div>
	{/if}

	<div
		class="flex items-start gap-2.5 rounded-lg border p-3 {levelClasses[verdict.level]}"
		aria-live="polite"
	>
		{#if verdict.level === 'danger'}
			<IconCircleX class="mt-0.5 size-4 shrink-0 text-destructive" />
		{:else if verdict.level === 'verified'}
			<IconCircleCheck class="mt-0.5 size-4 shrink-0 text-emerald-600" />
		{:else if verdict.level === 'warning'}
			<IconAlertTriangle class="mt-0.5 size-4 shrink-0 text-amber-600" />
		{:else}
			<IconHelpCircle class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
		{/if}
		<div>
			<p class="text-sm font-semibold text-foreground">{verdict.title}</p>
			<p class="mt-0.5 text-xs text-muted-foreground">{verdict.detail}</p>
		</div>
	</div>

	<div class="grid gap-3 lg:grid-cols-2">
		<div class="rounded-lg border border-border/60 p-3">
			<p class="mb-1 text-xs font-semibold text-foreground">Database baseline</p>
			<ul class="space-y-0.5 rounded-md border border-border/50 p-2 text-xs">
				{@render hashRow('Ciphertext (encrypted_hash)', recordedCiphertextHash)}
				{@render hashRow('Plaintext (original_hash)', recordedPlaintextHash)}
				{@render hashRow('Scan expected', finding.expected_hash)}
				{@render hashRow('Scan stored', finding.actual_hash)}
			</ul>
		</div>

		<div class="rounded-lg border border-border/60 p-3">
			<p class="mb-1 text-xs font-semibold text-foreground">Live checks</p>
			<ul class="space-y-0.5 rounded-md border border-border/50 p-2 text-xs">
				<li class="flex items-center justify-between gap-3 px-1 py-1">
					<span class="shrink-0 text-muted-foreground">Live ciphertext</span>
					<div class="flex min-w-0 items-center gap-2">
						<span class="min-w-0 truncate font-mono" title={liveCiphertextHash ?? ''}>
							{short(liveCiphertextHash)}
						</span>
						<Badge variant="outline" class={matchBadge(ciphertextChanged === false)}>
							{ciphertextChanged === false ? 'Match' : ciphertextChanged ? 'Mismatch' : '—'}
						</Badge>
					</div>
				</li>
				<li class="flex items-center justify-between gap-3 px-1 py-1">
					<span class="shrink-0 text-muted-foreground">Decrypted plaintext</span>
					<div class="flex min-w-0 items-center gap-2">
						<span class="min-w-0 truncate font-mono" title={decryption?.plaintextHash ?? ''}>
							{short(decryption?.plaintextHash ?? null)}
						</span>
						<Badge variant="outline" class={matchBadge(plaintextChanged === false)}>
							{decryption?.attempted && !decryption.succeeded
								? 'Failed'
								: plaintextChanged === false
									? 'Match'
									: plaintextChanged
										? 'Mismatch'
										: '—'}
						</Badge>
					</div>
				</li>
				<li class="flex items-center justify-between gap-3 px-1 py-1">
					<span class="shrink-0 text-muted-foreground">Ledger current block</span>
					<div class="flex min-w-0 items-center gap-2">
						<span class="min-w-0 truncate font-mono" title={ledger?.currentBlockHash ?? ''}>
							{short(ledger?.currentBlockHash ?? null)}
						</span>
						<Badge variant="outline" class={matchBadge(ledgerContentMatches)}>
							{ledgerContentMatches === false ? 'Mismatch' : ledgerContentMatches ? 'Match' : '—'}
						</Badge>
					</div>
				</li>
				<li class="flex items-center justify-between gap-3 px-1 py-1">
					<span class="shrink-0 text-muted-foreground">Ledger chain</span>
					<Badge variant="outline" class={matchBadge(ledger ? ledger.valid : null)}>
						{#if !ledger}
							Not checked
						{:else if ledger.valid}
							Intact · {ledger.blocksChecked} block{ledger.blocksChecked === 1 ? '' : 's'}
						{:else}
							Broken at v{ledger.firstBrokenSequence}
						{/if}
					</Badge>
				</li>
			</ul>
			{#if decryption?.error}
				<p class="mt-2 text-xs text-destructive">{decryption.error}</p>
			{/if}
			{#if ciphertextError}
				<p class="mt-2 text-xs text-destructive">{ciphertextError}</p>
			{/if}
		</div>
	</div>
</div>
