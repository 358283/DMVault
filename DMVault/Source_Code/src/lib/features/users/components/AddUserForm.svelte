<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zod4 } from 'sveltekit-superforms/adapters';
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import * as Field from '$lib/shadcn/components/ui/field';
	import * as Alert from '$lib/shadcn/components/ui/alert';
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import PhoneInput from '$lib/shared/components/PhoneInput.svelte';
	import { guardPersonNameInput } from '$lib/utils/input-guards';
	import RoleCardPicker from './RoleCardPicker.svelte';
	import { AddUserFormSchema, type AddUserFormData, type RoleWithPermissions } from '../types';
	import { IconAlertCircle, IconSend } from '@tabler/icons-svelte';

	interface Props {
		form: SuperValidated<AddUserFormData>;
		roles: RoleWithPermissions[];
		/** Mirrors dirty state upward so the page can arm navigation guards. */
		onDirtyChange: (isDirty: boolean) => void;
		/** Invoked instead of navigating away; lets the page run the dirty guard. */
		onRequestCancel: (isDirty: boolean) => void;
		/** Called after a successful invite so the page can disarm the leave guard. */
		onCompleted: () => void;
	}

	let { form: validated, roles, onDirtyChange, onRequestCancel, onCompleted }: Props = $props();

	const { form, errors, enhance, submitting, message, tainted } = superForm(
		untrack(() => validated),
		{
			validators: zod4(AddUserFormSchema),
			resetForm: false,
			onResult: ({ result }) => {
				if (result.type === 'success') {
					toast.success('Invitation sent', {
						description: 'The user will receive an email to set up their account.'
					});
					onCompleted();
					void goto('/users');
				}
			}
		}
	);

	// Phone input state, combined back into the form field
	let phoneDialCode = $state('+63');
	let phoneLocalNumber = $state('');

	$effect(() => {
		$form.contact_number = phoneLocalNumber ? `${phoneDialCode} ${phoneLocalNumber}` : '';
	});

	/**
	 * Dirty = any field actually touched by the user. Superforms' `tainted`
	 * store tracks interaction, so restoring a field to empty still counts.
	 * erring on the side of prompting beats silent data loss.
	 */
	const isDirty = $derived($tainted !== undefined && Object.keys($tainted).length > 0);

	// Mirror dirty state upward so the page can arm its navigation guards.
	$effect(() => {
		onDirtyChange(isDirty);
	});
</script>

<form method="POST" action="?/inviteUser" use:enhance class="flex flex-col gap-6">
	{#if $message}
		<Alert.Root variant="destructive">
			<IconAlertCircle />
			<Alert.Description>{$message}</Alert.Description>
		</Alert.Root>
	{/if}

	<Card.Root class="gap-0 py-0">
		<div class="flex flex-col gap-6 p-6">
			<!-- User Information -->
			<section class="flex flex-col gap-4">
				<div>
					<h3 class="text-base font-semibold">User Information</h3>
					<p class="text-sm text-muted-foreground">
						Basic details for the new staff account. An invitation email will be sent. The user sets
						their own password.
					</p>
				</div>
				<div class="grid gap-4 sm:grid-cols-2">
					<Field.Field data-invalid={$errors.first_name ? true : undefined}>
						<Field.Label for="first_name">
							First Name <span class="text-destructive">*</span>
						</Field.Label>
						<Input
							id="first_name"
							name="first_name"
							value={$form.first_name}
							oninput={(e) => ($form.first_name = guardPersonNameInput(e))}
							placeholder="Enter first name"
							aria-invalid={$errors.first_name ? true : undefined}
						/>
						{#if $errors.first_name}
							<Field.Error>{$errors.first_name[0]}</Field.Error>
						{/if}
					</Field.Field>
					<Field.Field>
						<Field.Label for="middle_name">Middle Name</Field.Label>
						<Input
							id="middle_name"
							name="middle_name"
							value={$form.middle_name}
							oninput={(e) => ($form.middle_name = guardPersonNameInput(e))}
							placeholder="Enter middle name (optional)"
						/>
					</Field.Field>
					<Field.Field data-invalid={$errors.last_name ? true : undefined} class="sm:col-span-2">
						<Field.Label for="last_name">
							Last Name <span class="text-destructive">*</span>
						</Field.Label>
						<Input
							id="last_name"
							name="last_name"
							value={$form.last_name}
							oninput={(e) => ($form.last_name = guardPersonNameInput(e))}
							placeholder="Enter last name"
							aria-invalid={$errors.last_name ? true : undefined}
						/>
						{#if $errors.last_name}
							<Field.Error>{$errors.last_name[0]}</Field.Error>
						{/if}
					</Field.Field>
					<Field.Field data-invalid={$errors.email ? true : undefined} class="sm:col-span-2">
						<Field.Label for="email">
							Email <span class="text-destructive">*</span>
						</Field.Label>
						<Input
							id="email"
							name="email"
							type="email"
							bind:value={$form.email}
							placeholder="name@dmv.ph"
							aria-invalid={$errors.email ? true : undefined}
						/>
						{#if $errors.email}
							<Field.Error>{$errors.email[0]}</Field.Error>
						{/if}
					</Field.Field>
				</div>
			</section>

			<Separator />

			<!-- Contact Details -->
			<section class="flex flex-col gap-4">
				<div>
					<h3 class="text-base font-semibold">Contact Details</h3>
					<p class="text-sm text-muted-foreground">
						Optional contact information for internal records.
					</p>
				</div>
				<div class="grid gap-4 sm:grid-cols-2">
					<Field.Field>
						<Field.Label for="contact_number">Contact Number</Field.Label>
						<PhoneInput bind:value={phoneLocalNumber} bind:dialCode={phoneDialCode} />
						<input type="hidden" name="contact_number" value={$form.contact_number} />
					</Field.Field>
					<Field.Field>
						<Field.Label for="address">Address</Field.Label>
						<Input
							id="address"
							name="address"
							bind:value={$form.address}
							placeholder="Enter full address (optional)"
						/>
					</Field.Field>
				</div>
			</section>

			<Separator />

			<!-- Role Selection -->
			<section class="flex flex-col gap-4">
				<div>
					<h3 class="text-base font-semibold">
						Role & Access <span class="text-destructive">*</span>
					</h3>
					<p class="text-sm text-muted-foreground">
						The role presets what this user can see and do. Review each role's permissions
						carefully. Expand the full breakdown before granting elevated access.
					</p>
				</div>
				<RoleCardPicker {roles} bind:value={$form.role} invalid={$errors.role ? true : undefined} />
				{#if $errors.role}
					<Field.Error>{$errors.role[0]}</Field.Error>
				{/if}
			</section>
		</div>

		<!-- Action bar -->
		<div class="flex items-center justify-between gap-3 border-t bg-muted/30 px-6 py-4">
			<Button type="button" variant="outline" onclick={() => onRequestCancel(isDirty)}>
				Cancel
			</Button>
			<Button type="submit" disabled={$submitting}>
				{#if $submitting}
					<Spinner data-icon="inline-start" /> Sending Invite…
				{:else}
					<IconSend data-icon="inline-start" /> Send Invitation
				{/if}
			</Button>
		</div>
	</Card.Root>
</form>
