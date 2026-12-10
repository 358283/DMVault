<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Field from '$lib/shadcn/components/ui/field';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import PhoneInput from '$lib/shared/components/PhoneInput.svelte';
	import { combineUserPhone, isValidUserPhone, parseUserPhone } from '$lib/features/users/profile';
	import { guardPersonNameInput } from '$lib/utils/input-guards';
	import { roleDisplayLabel, type UserProfile } from '$lib/features/auth/types';
	import { IconPencil, IconUserCircle, IconX } from '@tabler/icons-svelte';

	interface Props {
		profile: UserProfile | null;
		email: string;
		/** True for the Root account (marker, not a role — D3). */
		isRoot?: boolean;
	}

	let { profile, email, isRoot = false }: Props = $props();

	interface FormFields {
		first_name: string;
		middle_name: string;
		last_name: string;
		dialCode: string;
		localNumber: string;
	}

	function snapshot(): FormFields {
		const phone = parseUserPhone(profile?.contact_number);
		return {
			first_name: profile?.first_name ?? '',
			middle_name: profile?.middle_name ?? '',
			last_name: profile?.last_name ?? '',
			dialCode: phone.dialCode,
			localNumber: phone.localNumber
		};
	}

	let editing = $state(false);
	let saving = $state(false);
	// Baseline for dirty tracking, captured once; re-seeded after each save.
	let saved = $state<FormFields>(untrack(snapshot));
	let form = $state<FormFields>(untrack(snapshot));

	const dirty = $derived(
		form.first_name !== saved.first_name ||
			form.middle_name !== saved.middle_name ||
			form.last_name !== saved.last_name ||
			form.dialCode !== saved.dialCode ||
			form.localNumber !== saved.localNumber
	);
	const namesValid = $derived(
		form.first_name.trim().length > 0 && form.last_name.trim().length > 0
	);
	const phoneValid = $derived(isValidUserPhone(form.dialCode, form.localNumber));
	const canSave = $derived(dirty && namesValid && phoneValid && !saving);
	const combinedPhone = $derived(combineUserPhone(form.dialCode, form.localNumber));
	const roleLabel = $derived(roleDisplayLabel(profile?.role, isRoot));

	function startEdit(): void {
		form = { ...saved };
		editing = true;
	}

	function cancelEdit(): void {
		form = { ...saved };
		editing = false;
	}
</script>

<Card.Root>
	<Card.Header class="flex-row items-start justify-between gap-4 space-y-0">
		<div class="flex items-start gap-3">
			<div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
				<IconUserCircle class="size-5 text-primary" />
			</div>
			<div>
				<Card.Title>Profile</Card.Title>
				<Card.Description
					>Your name and contact details as shown across the admin panel.</Card.Description
				>
			</div>
		</div>
		{#if !editing}
			<Button variant="outline" size="sm" class="gap-2" onclick={startEdit}>
				<IconPencil class="size-4" />
				Edit
			</Button>
		{/if}
	</Card.Header>

	<Card.Content>
		{#if !editing}
			<dl class="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
				<div>
					<dt class="text-xs font-medium text-muted-foreground">First Name</dt>
					<dd class="mt-1 text-sm">{profile?.first_name || 'N/A'}</dd>
				</div>
				<div>
					<dt class="text-xs font-medium text-muted-foreground">Last Name</dt>
					<dd class="mt-1 text-sm">{profile?.last_name || 'N/A'}</dd>
				</div>
				<div>
					<dt class="text-xs font-medium text-muted-foreground">Middle Name</dt>
					<dd class="mt-1 text-sm">{profile?.middle_name || 'N/A'}</dd>
				</div>
				<div>
					<dt class="text-xs font-medium text-muted-foreground">Contact Number</dt>
					<dd class="mt-1 text-sm">{profile?.contact_number || 'N/A'}</dd>
				</div>
				<div>
					<dt class="text-xs font-medium text-muted-foreground">Email</dt>
					<dd class="mt-1 text-sm break-all">{email}</dd>
				</div>
				<div>
					<dt class="text-xs font-medium text-muted-foreground">Role</dt>
					<dd class="mt-1">
						<Badge variant="secondary">{roleLabel}</Badge>
					</dd>
				</div>
			</dl>
		{:else}
			<form
				method="POST"
				action="?/updateProfile"
				use:enhance={() => {
					saving = true;
					return async ({ result, update }) => {
						saving = false;
						if (result.type === 'success') {
							const data = result.data as { unchanged?: boolean } | undefined;
							toast.success(data?.unchanged ? 'No changes to save.' : 'Profile updated.');
							saved = { ...form };
							editing = false;
							await update();
						} else if (result.type === 'failure') {
							toast.error(
								(result.data as { message?: string } | undefined)?.message ??
									'Failed to update profile.'
							);
						}
					};
				}}
			>
				<input type="hidden" name="contact_number" value={combinedPhone} />

				<Field.Group>
					<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
						<Field.Field>
							<Field.Label for="first_name">First Name</Field.Label>
							<Input
								id="first_name"
								name="first_name"
								maxlength={100}
								value={form.first_name}
								oninput={(e) => (form.first_name = guardPersonNameInput(e))}
								required
							/>
						</Field.Field>
						<Field.Field>
							<Field.Label for="last_name">Last Name</Field.Label>
							<Input
								id="last_name"
								name="last_name"
								maxlength={100}
								value={form.last_name}
								oninput={(e) => (form.last_name = guardPersonNameInput(e))}
								required
							/>
						</Field.Field>
					</div>
					<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
						<Field.Field>
							<Field.Label for="middle_name"
								>Middle Name <span class="text-muted-foreground">(optional)</span></Field.Label
							>
							<Input
								id="middle_name"
								name="middle_name"
								maxlength={100}
								value={form.middle_name}
								oninput={(e) => (form.middle_name = guardPersonNameInput(e))}
							/>
						</Field.Field>
						<Field.Field data-invalid={!phoneValid ? true : undefined}>
							<Field.Label for="contact_number">Contact Number</Field.Label>
							<PhoneInput
								id="contact_number"
								bind:value={form.localNumber}
								bind:dialCode={form.dialCode}
								invalid={!phoneValid}
							/>
							{#if !phoneValid}
								<Field.Error>Phone number doesn’t match the selected country’s format</Field.Error>
							{/if}
						</Field.Field>
					</div>
					<p class="text-xs text-muted-foreground">
						Email and role can only be changed by an administrator.
					</p>
				</Field.Group>

				<div class="mt-4 flex justify-end gap-2">
					<Button type="button" variant="ghost" size="sm" onclick={cancelEdit} disabled={saving}>
						<IconX class="size-4" />
						Cancel
					</Button>
					<Button type="submit" size="sm" disabled={!canSave}>
						{#if saving}
							<Spinner data-icon="inline-start" />
							Saving…
						{:else}
							Save Changes
						{/if}
					</Button>
				</div>
			</form>
		{/if}
	</Card.Content>
</Card.Root>
