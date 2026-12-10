<script lang="ts">
	import * as Field from '$lib/shadcn/components/ui/field';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { IconAlertTriangle, IconCheck, IconCopy } from '@tabler/icons-svelte';
	import { toast } from 'svelte-sonner';

	/**
	 * One-time recovery-key acknowledgment step. Must be rendered INSIDE a
	 * `<form>` - the confirm button submits it. Shown only after the client
	 * has generated/rotated the key payload via WASM; unmounting resets the
	 * copy/confirmation state.
	 */
	interface Props {
		/** The one-time recovery key to display. */
		recoveryKey: string;
		/** Heading next to the warning icon. */
		title?: string;
		/** Mode-specific explanation of why this key matters. */
		description: string;
		submitting: boolean;
		submitLabel: string;
		submittingLabel: string;
		/** Called on final submit - the parent marks the key payload ready. */
		onacknowledge: () => void;
		onback: () => void;
	}

	let {
		recoveryKey,
		title = 'Save Your Recovery Key',
		description,
		submitting,
		submitLabel,
		submittingLabel,
		onacknowledge,
		onback
	}: Props = $props();

	let copied = $state(false);
	let confirmedSaved = $state(false);

	async function copyRecoveryKey(): Promise<void> {
		try {
			await navigator.clipboard.writeText(recoveryKey);
			copied = true;
			toast.success('Recovery key copied to clipboard');
			setTimeout(() => {
				copied = false;
			}, 2500);
		} catch {
			toast.error('Failed to copy recovery key to clipboard');
		}
	}
</script>

<Field.Group>
	<div class="flex flex-col items-center gap-2 text-center">
		<div class="flex items-center gap-2">
			<IconAlertTriangle class="size-6 text-amber-500" />
			<h1 class="text-2xl font-bold tracking-tight">{title}</h1>
		</div>
		<p class="text-sm text-balance text-muted-foreground">
			{description}
		</p>
	</div>

	<div
		class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-400"
	>
		<div class="mb-1 flex items-center gap-1.5 font-medium">
			<IconAlertTriangle class="size-4 shrink-0" />
			Important Backup Requirement
		</div>
		Store this key in a secure password manager or physical safe. It cannot be displayed again after you
		continue.
	</div>

	<div class="space-y-1.5">
		<span class="text-sm leading-none font-medium">Your Recovery Key</span>
		<div class="flex items-center gap-2">
			<code class="flex-1 rounded border bg-muted px-3 py-2 font-mono text-xs break-all select-all">
				{recoveryKey}
			</code>
			<Button
				type="button"
				variant="outline"
				size="icon"
				onclick={copyRecoveryKey}
				title="Copy Recovery Key"
			>
				{#if copied}
					<IconCheck class="size-4 text-green-500" />
				{:else}
					<IconCopy class="size-4" />
				{/if}
			</Button>
		</div>
	</div>

	<label class="flex cursor-pointer items-start gap-2.5 pt-1 text-xs select-none">
		<input
			type="checkbox"
			bind:checked={confirmedSaved}
			class="mt-0.5 rounded border-muted-foreground/30 accent-primary"
		/>
		<span class="text-muted-foreground">
			I have copied and securely saved my Recovery Key offline.
		</span>
	</label>

	<Field.Field>
		<Button
			type="submit"
			onclick={onacknowledge}
			disabled={!confirmedSaved || submitting}
			class="w-full"
		>
			{#if submitting}
				<Spinner data-icon="inline-start" />
				{submittingLabel}
			{:else}
				{submitLabel}
			{/if}
		</Button>
		<Button type="button" variant="ghost" onclick={onback} disabled={submitting} class="w-full">
			Back
		</Button>
	</Field.Field>
</Field.Group>
