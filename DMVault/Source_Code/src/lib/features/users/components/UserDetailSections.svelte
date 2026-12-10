<script lang="ts">
	import type { UserEditData, UserProfileDetail } from '../types';
	import { parseUserPhone, type UserFieldErrors } from '../profile';
	import PhoneInput from '$lib/shared/components/PhoneInput.svelte';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Textarea } from '$lib/shadcn/components/ui/textarea';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import * as Select from '$lib/shadcn/components/ui/select';
	import {
		IconAddressBook,
		IconIdBadge2,
		IconMail,
		IconMapPin,
		IconPhone,
		IconUser
	} from '@tabler/icons-svelte';
	import { formatDate } from '$lib/utils/formatter';
	import { guardPersonNameInput } from '$lib/utils/input-guards';

	interface Props {
		user: UserProfileDetail;
		isEditing: boolean;
		editData: UserEditData;
		errors: UserFieldErrors;
		availableRoles: string[];
		/** Only System Admins editing someone ELSE may change roles. */
		roleEditable: boolean;
		isSelf: boolean;
		onBlurField: (field: keyof UserEditData) => void;
		onPhoneBlur: () => void;
	}

	let {
		user,
		isEditing,
		editData = $bindable(),
		errors,
		availableRoles,
		roleEditable,
		isSelf,
		onBlurField,
		onPhoneBlur
	}: Props = $props();

	let phoneDialCode = $state('+63');
	let phoneLocalNumber = $state('');

	$effect(() => {
		if (isEditing) {
			const parsed = parseUserPhone(user.contact_number);
			phoneDialCode = parsed.dialCode;
			phoneLocalNumber = parsed.localNumber;
		}
	});

	$effect(() => {
		const local = phoneLocalNumber.trim();
		editData.contact_number = local ? `${phoneDialCode} ${local}` : '';
	});

	const phoneInvalid = $derived(errors.contact_number !== undefined);

	export function getPhoneParts(): { dialCode: string; localNumber: string } {
		return { dialCode: phoneDialCode, localNumber: phoneLocalNumber };
	}
</script>

<div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
	<!-- Card 1: Personal Information & Access -->
	<div
		class="flex flex-col justify-between rounded-xl border bg-card p-6 text-card-foreground shadow-sm"
	>
		<div>
			<div class="flex items-center justify-between border-b pb-4">
				<div class="flex items-center gap-3">
					<div
						class="flex size-9 items-center justify-center rounded-lg border bg-muted text-foreground"
					>
						<IconIdBadge2 class="size-4 text-primary" />
					</div>
					<h2 class="text-base font-bold text-foreground">Personal Information & Access</h2>
				</div>
				<Badge variant="outline" class="text-[10px] font-bold tracking-wider uppercase">
					{user.is_active ? 'ACTIVE' : 'ARCHIVED'}
				</Badge>
			</div>

			<div class="mt-6 space-y-5">
				{#if isEditing}
					<!-- EDIT MODE -->
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
						<div class="space-y-1.5">
							<label for="first_name" class="text-xs font-semibold text-muted-foreground"
								>First Name</label
							>
							<Input
								id="first_name"
								type="text"
								maxlength={100}
								value={editData.first_name}
								oninput={(e) => (editData.first_name = guardPersonNameInput(e))}
								onblur={() => onBlurField('first_name')}
								aria-invalid={errors.first_name !== undefined}
								placeholder="Maria"
								class="text-sm"
							/>
							{#if errors.first_name}
								<p class="text-xs text-destructive">{errors.first_name}</p>
							{/if}
						</div>
						<div class="space-y-1.5">
							<label for="middle_name" class="text-xs font-semibold text-muted-foreground"
								>Middle Name</label
							>
							<Input
								id="middle_name"
								type="text"
								maxlength={100}
								value={editData.middle_name}
								oninput={(e) => (editData.middle_name = guardPersonNameInput(e))}
								onblur={() => onBlurField('middle_name')}
								aria-invalid={errors.middle_name !== undefined}
								placeholder="Santos"
								class="text-sm"
							/>
							{#if errors.middle_name}
								<p class="text-xs text-destructive">{errors.middle_name}</p>
							{/if}
						</div>
						<div class="space-y-1.5">
							<label for="last_name" class="text-xs font-semibold text-muted-foreground"
								>Last Name</label
							>
							<Input
								id="last_name"
								type="text"
								maxlength={100}
								value={editData.last_name}
								oninput={(e) => (editData.last_name = guardPersonNameInput(e))}
								onblur={() => onBlurField('last_name')}
								aria-invalid={errors.last_name !== undefined}
								placeholder="Dela Cruz"
								class="text-sm"
							/>
							{#if errors.last_name}
								<p class="text-xs text-destructive">{errors.last_name}</p>
							{/if}
						</div>
					</div>

					<!-- Role -->
					<div class="space-y-1.5">
						<label for="role" class="text-xs font-semibold text-muted-foreground">Role</label>
						{#if roleEditable}
							<Select.Root
								type="single"
								value={editData.role}
								onValueChange={(value: string) => {
									editData.role = value;
								}}
							>
								<Select.Trigger id="role" class="w-full text-sm">
									{editData.role}
								</Select.Trigger>
								<Select.Content>
									<Select.Group>
										{#each availableRoles as role (role)}
											<Select.Item value={role} label={role} />
										{/each}
									</Select.Group>
								</Select.Content>
							</Select.Root>
						{:else}
							<div
								class="flex h-9 items-center justify-between rounded-md border bg-muted/40 px-3 text-sm"
							>
								<span class="font-medium">{editData.role}</span>
								<Badge variant="outline" class="text-[10px] uppercase">Locked</Badge>
							</div>
							<p class="text-xs text-muted-foreground">
								{#if isSelf}
									You can't change your own role.
								{:else}
									Only System Admins can change user roles.
								{/if}
							</p>
						{/if}
					</div>

					<!-- Account Status -->
					<div class="space-y-1.5">
						<label for="is_active" class="text-xs font-semibold text-muted-foreground"
							>Account Status</label
						>
						<Select.Root
							type="single"
							value={editData.is_active ? 'active' : 'archived'}
							onValueChange={(value: string) => {
								editData.is_active = value === 'active';
							}}
						>
							<Select.Trigger id="is_active" class="w-full text-sm">
								{editData.is_active ? 'Active' : 'Archived'}
							</Select.Trigger>
							<Select.Content>
								<Select.Group>
									<Select.Item value="active" label="Active" />
									<Select.Item value="archived" label="Archived" />
								</Select.Group>
							</Select.Content>
						</Select.Root>
					</div>
				{:else}
					<!-- VIEW MODE -->
					<div class="space-y-3 rounded-lg border bg-muted/40 p-4">
						<p class="text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
							FULL NAME
						</p>
						<div class="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
							<div>
								<span class="text-xs text-muted-foreground">First:</span>
								<p class="font-semibold text-foreground">{user.first_name ?? 'N/A'}</p>
							</div>
							<div>
								<span class="text-xs text-muted-foreground">Middle:</span>
								<p class="font-semibold text-foreground">{user.middle_name ?? 'N/A'}</p>
							</div>
							<div>
								<span class="text-xs text-muted-foreground">Last:</span>
								<p class="font-semibold text-foreground">{user.last_name ?? 'N/A'}</p>
							</div>
						</div>
					</div>

					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div class="rounded-lg border bg-muted/40 p-4">
							<div class="flex items-center gap-2 text-xs text-muted-foreground">
								<IconUser class="size-3.5 text-muted-foreground" />
								<span>Role</span>
							</div>
							<p class="mt-1 truncate font-medium text-foreground">{user.role}</p>
						</div>
						<div class="rounded-lg border bg-muted/40 p-4">
							<div class="flex items-center gap-2 text-xs text-muted-foreground">
								<IconIdBadge2 class="size-3.5 text-muted-foreground" />
								<span>Account Status</span>
							</div>
							<p class="mt-1 truncate font-medium text-foreground">
								{user.is_active ? 'Active' : 'Archived'}
							</p>
						</div>
					</div>
				{/if}
			</div>
		</div>
	</div>

	<!-- Card 2: Contact Details & Account -->
	<div
		class="flex flex-col justify-between rounded-xl border bg-card p-6 text-card-foreground shadow-sm"
	>
		<div>
			<div class="flex items-center justify-between border-b pb-4">
				<div class="flex items-center gap-3">
					<div
						class="flex size-9 items-center justify-center rounded-lg border bg-muted text-foreground"
					>
						<IconAddressBook class="size-4 text-primary" />
					</div>
					<h2 class="text-base font-bold text-foreground">Contact Details & Account</h2>
				</div>
				<Badge variant="secondary" class="text-[10px] font-bold tracking-wider uppercase">
					CHANNELS
				</Badge>
			</div>

			<div class="mt-6 space-y-5">
				{#if isEditing}
					<!-- EDIT MODE -->
					<div class="space-y-1.5">
						<label for="email" class="text-xs font-semibold text-muted-foreground">Email</label>
						<div
							class="flex h-9 items-center rounded-md border bg-muted/40 px-3 text-sm text-muted-foreground"
						>
							{user.email ?? 'N/A'}
						</div>
						<p class="text-xs text-muted-foreground">
							Email is managed through Supabase Auth and can't be edited here.
						</p>
					</div>

					<div class="space-y-1.5">
						<label for="contact_number" class="text-xs font-semibold text-muted-foreground"
							>Contact Number</label
						>
						<PhoneInput
							id="contact_number"
							bind:value={phoneLocalNumber}
							bind:dialCode={phoneDialCode}
							invalid={phoneInvalid}
						/>
						{#if errors.contact_number}
							<p class="text-xs text-destructive">{errors.contact_number}</p>
						{/if}
					</div>

					<div class="space-y-1.5">
						<label for="address" class="text-xs font-semibold text-muted-foreground">Address</label>
						<Textarea
							id="address"
							maxlength={500}
							bind:value={editData.address}
							onblur={() => {
								onBlurField('address');
								onPhoneBlur();
							}}
							rows={2}
							placeholder="123 IP Ophas Ave., Taguig City"
							class="resize-none text-sm"
						/>
						{#if errors.address}
							<p class="text-xs text-destructive">{errors.address}</p>
						{/if}
					</div>
				{:else}
					<!-- VIEW MODE -->
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div class="rounded-lg border bg-muted/40 p-4">
							<div class="flex items-center gap-2 text-xs text-muted-foreground">
								<IconMail class="size-3.5 text-muted-foreground" />
								<span>Email</span>
							</div>
							<p class="mt-1 truncate font-medium break-all text-foreground">
								{user.email ?? 'N/A'}
							</p>
						</div>
						<div class="rounded-lg border bg-muted/40 p-4">
							<div class="flex items-center gap-2 text-xs text-muted-foreground">
								<IconPhone class="size-3.5 text-muted-foreground" />
								<span>Contact Number</span>
							</div>
							<p class="mt-1 truncate font-medium text-foreground">
								{user.contact_number ?? 'N/A'}
							</p>
						</div>
					</div>

					<div class="space-y-1">
						<span class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
							<IconMapPin class="size-3.5 text-muted-foreground" />
							Address
						</span>
						<p class="text-sm leading-relaxed font-medium text-foreground">
							{user.address ?? 'N/A'}
						</p>
					</div>

					<div class="border-t pt-3">
						<span class="text-xs text-muted-foreground">Date Added</span>
						<p class="text-sm font-medium text-foreground">{formatDate(user.created_at)}</p>
					</div>
				{/if}
			</div>
		</div>
	</div>
</div>
