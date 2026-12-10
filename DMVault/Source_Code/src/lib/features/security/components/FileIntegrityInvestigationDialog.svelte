<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconFileSearch, IconKey, IconLock, IconShieldSearch, IconX } from '@tabler/icons-svelte';
	import { formatDate, formatTime } from '$lib/utils/formatter';
	import type { BackupSnapshotOption } from '$lib/features/backups/types';
	import MasterPasswordDialog from '$lib/features/files/components/MasterPasswordDialog.svelte';
	import { FileIntegrityInvestigationState } from '../investigation-state.svelte';
	import {
		FILE_FINDING_KIND_LABELS,
		FILE_FINDING_STATUS_LABELS,
		type FileIntegrityFinding
	} from '../types';
	import BackupComparisonPanel from './BackupComparisonPanel.svelte';
	import FileHashEvidencePanel from './FileHashEvidencePanel.svelte';
	import FindingResolutionActions from './FindingResolutionActions.svelte';

	interface Props {
		finding: FileIntegrityFinding | null;
		canQuarantine: boolean;
		canRestore: boolean;
		canResolve: boolean;
		canLiveCheck: boolean;
		backupSnapshots: BackupSnapshotOption[];
		onClose: () => void;
	}

	let {
		finding,
		canQuarantine,
		canRestore,
		canResolve,
		canLiveCheck,
		backupSnapshots,
		onClose
	}: Props = $props();

	const state = new FileIntegrityInvestigationState();

	$effect(() => {
		const target = finding;
		if (!target) {
			state.close();
			return;
		}
		void state.open(target, canLiveCheck);
		return () => state.dispose();
	});

	function handleOpenChange(open: boolean): void {
		if (!open) onClose();
	}
</script>

<Dialog.Root open={finding !== null} onOpenChange={handleOpenChange}>
	<Dialog.Content class="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-3xl">
		{#if finding}
			<Dialog.Header>
				<div class="flex items-start justify-between gap-3">
					<div class="flex items-start gap-3">
						<div
							class="flex size-10 items-center justify-center rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-600"
						>
							<IconFileSearch class="size-5" />
						</div>
						<div>
							<Dialog.Title class="text-lg font-bold">
								Investigate file integrity finding
							</Dialog.Title>
							<Dialog.Description class="text-xs text-muted-foreground">
								{finding.file_name} · v{finding.version} · {finding.storage_path}
							</Dialog.Description>
						</div>
					</div>
					<Badge variant="outline">{FILE_FINDING_KIND_LABELS[finding.kind]}</Badge>
				</div>
			</Dialog.Header>

			<div class="-mx-2 flex-1 space-y-4 overflow-y-auto px-2 py-2">
				<div
					class="grid gap-2 rounded-xl border border-border/60 bg-muted/20 p-3 text-xs sm:grid-cols-3"
				>
					<div>
						<p class="text-muted-foreground">Status</p>
						<p class="font-semibold text-foreground">
							{FILE_FINDING_STATUS_LABELS[finding.status]}
						</p>
					</div>
					<div>
						<p class="text-muted-foreground">Detected</p>
						<p class="font-semibold text-foreground">
							{formatDate(finding.first_detected_at)} → {formatDate(finding.last_detected_at)}
						</p>
					</div>
					<div>
						<p class="text-muted-foreground">Detections</p>
						<p class="font-semibold text-foreground">{finding.detection_count}</p>
					</div>
					<div class="sm:col-span-3">
						<p class="text-muted-foreground">Last scan</p>
						<p class="font-semibold text-foreground">
							{formatDate(finding.last_detected_at)} · {formatTime(finding.last_detected_at)}
						</p>
					</div>
				</div>

				{#if state.metadataError}
					<div
						class="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground"
					>
						<IconLock class="mt-0.5 size-4 shrink-0" />
						{state.metadataError}
					</div>
				{:else if canLiveCheck && state.fileMeta && !state.myDek}
					<div
						class="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground"
					>
						<IconKey class="mt-0.5 size-4 shrink-0" />
						You do not hold a wrapped decryption key for this file. The live ciphertext and ledger checks
						still run; ask a key holder to compare the decrypted copy.
					</div>
				{/if}

				<FileHashEvidencePanel
					{finding}
					recordedCiphertextHash={state.recordedCiphertextHash}
					recordedPlaintextHash={state.recordedPlaintextHash}
					liveCiphertextHash={state.liveCiphertextHash}
					ciphertextError={state.ciphertextError}
					decryption={state.decryption}
					ledger={state.ledger}
					verdict={state.verdict}
					running={state.running}
					canRun={canLiveCheck && state.fileMeta !== null}
					hasFileAccess={canLiveCheck}
					needsUnlock={state.needsUnlock}
					onRun={() => state.runChecks()}
					onUnlock={() => (state.unlockOpen = true)}
				/>

				<BackupComparisonPanel
					{finding}
					snapshots={backupSnapshots}
					{canRestore}
					bind:selectedFolder={state.selectedFolder}
					onMatchChange={(folder, matches) => state.setBackupMatch(folder, matches)}
				/>

				<FindingResolutionActions
					{finding}
					{canQuarantine}
					{canRestore}
					{canResolve}
					selectedFolder={state.selectedFolder}
					backupMatches={state.backupMatches}
					onResolved={onClose}
				/>

				{#if state.hasRun && !state.running}
					<p class="flex items-center gap-1.5 text-[11px] text-muted-foreground">
						<IconShieldSearch class="size-3.5" />
						Decryption and hashing run locally. The server only sees ciphertext and SHA-256 digests.
					</p>
				{/if}
			</div>

			<Dialog.Footer class="border-t pt-3">
				<Button variant="outline" onclick={onClose}>
					<IconX class="size-4" /> Close
				</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<MasterPasswordDialog
	bind:open={state.unlockOpen}
	onUnlocked={() => state.handleUnlocked()}
	onCancel={() => (state.unlockOpen = false)}
/>
