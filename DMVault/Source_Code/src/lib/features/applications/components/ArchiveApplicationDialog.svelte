<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { IconAlertTriangle } from '@tabler/icons-svelte';
	import type { IpApplication } from '../types';

	interface Props {
		open: boolean;
		app: IpApplication | null;
		onClose: () => void;
	}

	let { open = $bindable(false), app, onClose }: Props = $props();

	let confirmText = $state('');
	let submitting = $state(false);
	let errorMessage = $state<string | null>(null);

	const canConfirm = $derived(confirmText.trim().toUpperCase() === 'ARCHIVE');

	function handleOpenChange(isOpen: boolean): void {
		open = isOpen;
		if (!isOpen) {
			confirmText = '';
			errorMessage = null;
			onClose();
		}
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<form
			method="POST"
			action="?/archiveApplication"
			use:enhance={() => {
				submitting = true;
				errorMessage = null;
				return async ({ result }) => {
					submitting = false;
					if (result.type === 'success') {
						toast.success('Application archived', {
							description: `"${app?.title_of_invention}" was moved to the archive.`
						});
						handleOpenChange(false);
						await invalidate('db:ip-applications');
					} else if (result.type === 'failure') {
						errorMessage =
							(result.data?.archiveError as string | undefined) ?? 'Failed to archive application.';
					} else {
						errorMessage = 'An unexpected error occurred.';
					}
				};
			}}
		>
			<input type="hidden" name="application_id" value={app?.application_id ?? ''} />

			<Dialog.Header>
				<Dialog.Title>Archive Application</Dialog.Title>
				<Dialog.Description>
					This application will be archived and hidden from the system immediately.
				</Dialog.Description>
			</Dialog.Header>

			<div
				class="mt-2 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950"
			>
				<IconAlertTriangle class="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
				<div>
					<p class="text-sm font-medium text-amber-800 dark:text-amber-200">
						{app?.title_of_invention}
					</p>
					<p class="mt-1 text-xs text-amber-700 dark:text-amber-300">
						{app?.application_number ?? 'No application number'} · {app?.status}
					</p>
				</div>
			</div>

			<div class="mt-3 flex flex-col gap-2">
				<p class="text-sm text-muted-foreground">
					Type <span class="font-mono font-semibold text-foreground">ARCHIVE</span> to confirm:
				</p>
				<Input
					bind:value={confirmText}
					placeholder="ARCHIVE"
					disabled={submitting}
					autocomplete="off"
				/>
			</div>

			{#if errorMessage}
				<p class="mt-3 text-sm text-destructive">{errorMessage}</p>
			{/if}

			<Dialog.Footer class="mt-4">
				<Button
					type="button"
					variant="outline"
					onclick={() => handleOpenChange(false)}
					disabled={submitting}
				>
					Cancel
				</Button>
				<Button type="submit" variant="destructive" disabled={submitting || !canConfirm}>
					{#if submitting}
						<Spinner data-icon="inline-start" /> Archiving…
					{:else}
						Archive Application
					{/if}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
