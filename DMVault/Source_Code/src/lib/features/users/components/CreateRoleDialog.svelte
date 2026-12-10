<script lang="ts">
	import * as Dialog from '$lib/shadcn/components/ui/dialog';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';

	interface Props {
		open: boolean;
		submitting: boolean;
		error?: string | null;
		/** Called with the trimmed field values; clears them after success. */
		onsubmit: (name: string, description: string) => Promise<boolean>;
	}

	let { open = $bindable(false), submitting, error = null, onsubmit }: Props = $props();

	let name = $state('');
	let description = $state('');

	async function handleSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const success = await onsubmit(name.trim(), description.trim());
		if (success) {
			name = '';
			description = '';
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Create New Role Preset</Dialog.Title>
			<Dialog.Description>
				Add a custom role with a unique name. You can configure its preset permissions after
				creation.
			</Dialog.Description>
		</Dialog.Header>

		<form onsubmit={handleSubmit}>
			<div class="grid gap-4 py-4">
				<div class="space-y-2">
					<label for="role-name" class="text-sm font-medium">
						Role Name <span class="text-destructive">*</span>
					</label>
					<Input
						id="role-name"
						bind:value={name}
						placeholder="e.g. Legal Assistant"
						maxlength={50}
						disabled={submitting}
					/>
				</div>
				<div class="space-y-2">
					<label for="role-description" class="text-sm font-medium">Description</label>
					<Input
						id="role-description"
						bind:value={description}
						placeholder="Brief description of this role"
						maxlength={200}
						disabled={submitting}
					/>
				</div>
			</div>

			{#if error}
				<p class="mb-3 text-sm text-destructive">{error}</p>
			{/if}

			<Dialog.Footer>
				<Button
					type="button"
					variant="outline"
					onclick={() => (open = false)}
					disabled={submitting}
				>
					Cancel
				</Button>
				<Button type="submit" disabled={submitting || name.trim() === ''}>
					{#if submitting}
						<Spinner data-icon="inline-start" />
						Creating…
					{:else}
						Create Preset
					{/if}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
