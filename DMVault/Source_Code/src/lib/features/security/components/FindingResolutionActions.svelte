<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Label } from '$lib/shadcn/components/ui/label';
	import { Textarea } from '$lib/shadcn/components/ui/textarea';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import {
		IconArchive,
		IconBan,
		IconCloudDownload,
		IconShieldCheck,
		IconShieldOff,
		IconX
	} from '@tabler/icons-svelte';
	import type { FileIntegrityFinding } from '../types';

	interface Props {
		finding: FileIntegrityFinding;
		canQuarantine: boolean;
		canResolve: boolean;
		canRestore: boolean;
		selectedFolder: string;
		backupMatches: boolean | null;
		onResolved: (message: string) => void;
	}

	let {
		finding,
		canQuarantine,
		canResolve,
		canRestore,
		selectedFolder,
		backupMatches,
		onResolved
	}: Props = $props();

	type FormKind = 'quarantine' | 'release' | 'dismiss' | 'restore';
	let activeForm = $state<FormKind | null>(null);
	let note = $state('');
	let submitting = $state(false);

	const isOpen = $derived(finding.status === 'open');
	const isQuarantined = $derived(finding.status === 'quarantined');
	const canAct = $derived(canQuarantine || canResolve || canRestore);

	function openForm(kind: FormKind): void {
		if (submitting) return;
		activeForm = kind;
		note = '';
	}

	function closeForm(): void {
		if (submitting) return;
		activeForm = null;
		note = '';
	}

	function toastFailure(result: { type: string; data?: unknown }): void {
		const message =
			(result.data as { message?: string } | undefined)?.message ?? 'The action failed.';
		toast.error(message);
	}

	async function afterSuccess(result: { type: string; data?: unknown }): Promise<void> {
		if (result.type === 'success') {
			const message =
				(result.data as { message?: string } | undefined)?.message ?? 'Finding updated.';
			toast.success(message);
			await invalidate('app:security');
			onResolved(message);
			return;
		}
		if (result.type === 'failure') toastFailure(result);
	}

	function enhanceAction() {
		submitting = true;
		return async ({ result }: { result: { type: string; data?: unknown } }) => {
			submitting = false;
			await afterSuccess(result);
		};
	}
</script>

<div class="space-y-3 rounded-xl border border-border/60 bg-card p-4">
	<div class="flex items-start justify-between gap-3">
		<div>
			<p class="text-sm font-semibold text-foreground">Resolution actions</p>
			<p class="text-xs text-muted-foreground">
				Quarantine contains the file without touching the ledger. Restore replaces only the current
				version's ciphertext. Evidence and previous revisions stay intact.
			</p>
		</div>
		<IconShieldCheck class="size-5 shrink-0 text-muted-foreground" />
	</div>

	{#if !canAct}
		<p class="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
			You can investigate this finding, but you do not hold a resolution permission. Ask a System
			Admin to quarantine, restore, or dismiss it.
		</p>
	{:else}
		<div class="flex flex-wrap gap-2">
			{#if isOpen && canQuarantine}
				<Button variant="destructive" size="sm" onclick={() => openForm('quarantine')}>
					<IconBan class="size-4" /> Quarantine file
				</Button>
			{/if}
			{#if isQuarantined && canQuarantine}
				<Button variant="outline" size="sm" onclick={() => openForm('release')}>
					<IconShieldOff class="size-4" /> Release quarantine
				</Button>
			{/if}
			{#if (isOpen || isQuarantined) && canRestore}
				<Button
					variant="outline"
					size="sm"
					disabled={backupMatches !== true || !selectedFolder}
					title={backupMatches === true
						? 'Restore the current version from the selected snapshot'
						: 'Run a successful backup check first'}
					onclick={() => openForm('restore')}
				>
					<IconCloudDownload class="size-4" />
					{#if backupMatches === true}
						Restore from backup
					{:else}
						Restore (check backup first)
					{/if}
				</Button>
			{/if}
			{#if (isOpen || isQuarantined) && canResolve}
				<Button variant="ghost" size="sm" onclick={() => openForm('dismiss')}>
					<IconArchive class="size-4" /> Dismiss finding
				</Button>
			{/if}
		</div>

		{#if activeForm === 'quarantine'}
			<form
				method="POST"
				action="?/quarantineFinding"
				class="space-y-3 border-t pt-3"
				use:enhance={enhanceAction}
			>
				<input type="hidden" name="finding_id" value={finding.finding_id} />
				<div class="space-y-2">
					<Label for="quarantine-reason">Why is this file being quarantined?</Label>
					<Textarea
						id="quarantine-reason"
						name="reason"
						bind:value={note}
						rows={3}
						maxlength={500}
						placeholder="e.g. Ciphertext hash mismatch confirmed by the decrypted comparison"
						disabled={submitting}
						required
					/>
					<p class="text-xs text-muted-foreground">
						Downloads and revisions are blocked immediately. The blob and ledger are preserved.
					</p>
				</div>
				<div class="flex justify-end gap-2">
					<Button type="button" variant="ghost" size="sm" onclick={closeForm} disabled={submitting}>
						Cancel
					</Button>
					<Button type="submit" variant="destructive" size="sm" disabled={submitting}>
						{#if submitting}
							<Spinner data-icon="inline-start" /> Quarantining…
						{:else}
							<IconBan class="size-4" /> Quarantine
						{/if}
					</Button>
				</div>
			</form>
		{:else if activeForm === 'release'}
			<form
				method="POST"
				action="?/releaseFinding"
				class="space-y-3 border-t pt-3"
				use:enhance={enhanceAction}
			>
				<input type="hidden" name="finding_id" value={finding.finding_id} />
				<div class="space-y-2">
					<Label for="release-note">Why is access being restored?</Label>
					<Textarea
						id="release-note"
						name="note"
						bind:value={note}
						rows={3}
						maxlength={1000}
						placeholder="e.g. Verified the blob against the recorded original hash"
						disabled={submitting}
						required
					/>
					<p class="text-xs text-muted-foreground">
						The finding stays open so it can be re-checked or dismissed afterwards.
					</p>
				</div>
				<div class="flex justify-end gap-2">
					<Button type="button" variant="ghost" size="sm" onclick={closeForm} disabled={submitting}>
						Cancel
					</Button>
					<Button type="submit" size="sm" disabled={submitting}>
						{#if submitting}
							<Spinner data-icon="inline-start" /> Releasing…
						{:else}
							<IconShieldOff class="size-4" /> Release
						{/if}
					</Button>
				</div>
			</form>
		{:else if activeForm === 'dismiss'}
			<form
				method="POST"
				action="?/dismissFinding"
				class="space-y-3 border-t pt-3"
				use:enhance={enhanceAction}
			>
				<input type="hidden" name="finding_id" value={finding.finding_id} />
				<div class="space-y-2">
					<Label for="dismiss-note">Investigation note</Label>
					<Textarea
						id="dismiss-note"
						name="note"
						bind:value={note}
						rows={3}
						maxlength={1000}
						placeholder="Explain why this finding is a false positive or otherwise resolved"
						disabled={submitting}
						required
					/>
					<p class="text-xs text-muted-foreground">
						A later scan reopens this finding if the mismatch persists. Dismissing also lifts an
						active quarantine.
					</p>
				</div>
				<div class="flex justify-end gap-2">
					<Button type="button" variant="ghost" size="sm" onclick={closeForm} disabled={submitting}>
						Cancel
					</Button>
					<Button type="submit" variant="outline" size="sm" disabled={submitting}>
						{#if submitting}
							<Spinner data-icon="inline-start" /> Dismissing…
						{:else}
							<IconArchive class="size-4" /> Dismiss
						{/if}
					</Button>
				</div>
			</form>
		{:else if activeForm === 'restore'}
			<form
				method="POST"
				action="?/restoreFinding"
				class="space-y-3 border-t pt-3"
				use:enhance={enhanceAction}
			>
				<input type="hidden" name="finding_id" value={finding.finding_id} />
				<input type="hidden" name="backup_folder" value={selectedFolder} />
				<div
					class="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-400"
				>
					<p class="font-medium">
						Restore v{finding.version} from snapshot {selectedFolder}
					</p>
					<p>
						Only the current version's ciphertext is replaced, and only if its SHA-256 matches the
						recorded baseline. The ledger, `original_hash`, and earlier version blobs are not
						touched.
					</p>
				</div>
				<div class="flex justify-end gap-2">
					<Button type="button" variant="ghost" size="sm" onclick={closeForm} disabled={submitting}>
						Cancel
					</Button>
					<Button type="submit" size="sm" disabled={submitting}>
						{#if submitting}
							<Spinner data-icon="inline-start" /> Starting…
						{:else}
							<IconCloudDownload class="size-4" /> Restore file
						{/if}
					</Button>
				</div>
			</form>
		{/if}

		{#if activeForm}
			<button
				type="button"
				class="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
				onclick={closeForm}
				disabled={submitting}
			>
				<IconX class="size-3.5" /> Close action
			</button>
		{/if}
	{/if}
</div>
