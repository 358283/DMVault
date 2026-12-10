<script lang="ts">
	import type { ClientEditData, ClientProfile } from '../types';
	import { parsePhone } from '../utils';
	import { Building2, FileText, Globe, Mail, MapPin, Phone, User } from '@lucide/svelte';
	import PhoneInput from '$lib/shared/components/PhoneInput.svelte';
	import { guardPersonNameInput } from '$lib/utils/input-guards';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Textarea } from '$lib/shadcn/components/ui/textarea';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import * as Select from '$lib/shadcn/components/ui/select';

	interface Props {
		client: ClientProfile;
		isEditing: boolean;
		editData: ClientEditData;
	}

	let { client, isEditing, editData = $bindable() }: Props = $props();

	// Derived names for View Mode
	const contactFullName = $derived(
		[client.first_name, client.middle_name, client.last_name].filter(Boolean).join(' ') ||
			client.company_name ||
			'N/A'
	);
	const isIndividual = $derived(isEditing ? editData.is_individual : client.is_individual);

	let phoneDialCode = $state('+63');
	let phoneLocalNumber = $state('');

	$effect(() => {
		if (isEditing) {
			const parsed = parsePhone(client.mobile_number);
			phoneDialCode = parsed.dialCode;
			phoneLocalNumber = parsed.localNumber;
		}
	});

	$effect(() => {
		if (phoneLocalNumber.trim()) {
			editData.mobile_number = `${phoneDialCode} ${phoneLocalNumber.trim()}`;
		} else {
			editData.mobile_number = '';
		}
	});
</script>

<div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
	<!-- Card 1: Entity Identity & Profile Details -->
	<div
		class="flex flex-col justify-between rounded-xl border bg-card p-6 text-card-foreground shadow-sm"
	>
		<div>
			<!-- Card Header -->
			<div class="flex items-center justify-between border-b pb-4">
				<div class="flex items-center gap-3">
					<div
						class="flex size-9 items-center justify-center rounded-lg border bg-muted text-foreground"
					>
						{#if isIndividual}
							<User class="size-4 text-primary" />
						{:else}
							<Building2 class="size-4 text-primary" />
						{/if}
					</div>
					<h2 class="text-base font-bold text-foreground">Entity Identity & Profile Details</h2>
				</div>
				<Badge variant="outline" class="text-[10px] font-bold tracking-wider uppercase">
					{editData.is_individual ? 'INDIVIDUAL' : 'COMPANY'}
				</Badge>
			</div>

			<!-- Form / View Content -->
			<div class="mt-6 space-y-5">
				{#if isEditing}
					<!-- EDIT MODE -->
					<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
						<!-- Entity Category -->
						<div class="space-y-1.5">
							<label for="is_individual" class="text-xs font-semibold text-muted-foreground"
								>Entity Category</label
							>
							<Select.Root
								type="single"
								value={editData.is_individual ? 'true' : 'false'}
								onValueChange={(value: string) => {
									editData.is_individual = value === 'true';
								}}
							>
								<Select.Trigger class="w-full text-sm">
									{editData.is_individual ? 'Individual' : 'Company / Organization'}
								</Select.Trigger>
								<Select.Content>
									<Select.Group>
										<Select.Item value="false" label="Company / Organization" />
										<Select.Item value="true" label="Individual" />
									</Select.Group>
								</Select.Content>
							</Select.Root>
						</div>

						<!-- Organization Name -->
						<div class="space-y-1.5">
							<label for="company_name" class="text-xs font-semibold text-muted-foreground"
								>Organization Name</label
							>
							<Input
								id="company_name"
								type="text"
								bind:value={editData.company_name}
								placeholder="e.g. Aether Technologies Inc."
								maxlength={200}
								disabled={editData.is_individual}
								class="text-sm disabled:opacity-40"
							/>
						</div>
					</div>

					<!-- Names Grid -->
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
						<div class="space-y-1.5">
							<label for="first_name" class="text-xs font-semibold text-muted-foreground"
								>First Name</label
							>
							<Input
								id="first_name"
								type="text"
								value={editData.first_name}
								oninput={(e) => (editData.first_name = guardPersonNameInput(e))}
								placeholder="Robert"
								maxlength={100}
								class="text-sm"
							/>
						</div>
						<div class="space-y-1.5">
							<label for="middle_name" class="text-xs font-semibold text-muted-foreground"
								>Middle Name</label
							>
							<Input
								id="middle_name"
								type="text"
								value={editData.middle_name}
								oninput={(e) => (editData.middle_name = guardPersonNameInput(e))}
								placeholder="Alexander"
								maxlength={100}
								class="text-sm"
							/>
						</div>
						<div class="space-y-1.5">
							<label for="last_name" class="text-xs font-semibold text-muted-foreground"
								>Last Name</label
							>
							<Input
								id="last_name"
								type="text"
								value={editData.last_name}
								oninput={(e) => (editData.last_name = guardPersonNameInput(e))}
								placeholder="Sterling"
								maxlength={100}
								class="text-sm"
							/>
						</div>
					</div>

					<!-- Nationality -->
					<div class="space-y-1.5">
						<label for="nationality" class="text-xs font-semibold text-muted-foreground"
							>Nationality</label
						>
						<Input
							id="nationality"
							type="text"
							bind:value={editData.nationality}
							placeholder="American"
							maxlength={100}
							class="text-sm"
						/>
					</div>

					<!-- Principal Business Address -->
					<div class="space-y-1.5">
						<label for="company_address" class="text-xs font-semibold text-muted-foreground"
							>Principal Business Address</label
						>
						<Textarea
							id="company_address"
							bind:value={editData.company_address}
							rows={3}
							maxlength={500}
							placeholder="100 Silicon Valley Way, Suite 400, San Jose, CA 95110"
							class="resize-none text-sm"
						/>
					</div>
				{:else}
					<!-- VIEW MODE -->
					<!-- Primary Contact Person Box -->
					<div class="space-y-3 rounded-lg border bg-muted/40 p-4">
						<p class="text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
							PRIMARY CONTACT PERSON
						</p>
						<div class="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
							<div>
								<span class="text-xs text-muted-foreground">Full Name:</span>
								<p class="font-semibold text-foreground">{contactFullName}</p>
							</div>
							<div>
								<span class="text-xs text-muted-foreground">Nationality:</span>
								<p class="flex items-center gap-1.5 font-medium text-foreground">
									<Globe class="size-3.5 text-muted-foreground" />
									{client.nationality || 'N/A'}
								</p>
							</div>
						</div>
					</div>

					<!-- Corporate Organization Name -->
					{#if !client.is_individual}
						<div class="space-y-1">
							<span class="text-xs font-medium text-muted-foreground"
								>Corporate Organization Name</span
							>
							<p class="text-base font-bold text-foreground">
								{client.company_name || 'N/A'}
							</p>
						</div>
					{/if}

					<!-- Principal Business Address -->
					<div class="space-y-1">
						<span class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
							<MapPin class="size-3.5 text-muted-foreground" />
							Principal Business Address
						</span>
						<p class="text-sm leading-relaxed font-medium text-foreground">
							{client.company_address || 'N/A'}
						</p>
					</div>
				{/if}
			</div>
		</div>
	</div>

	<!-- Card 2: Direct Contact & BIR Tax Details -->
	<div
		class="flex flex-col justify-between rounded-xl border bg-card p-6 text-card-foreground shadow-sm"
	>
		<div>
			<!-- Card Header -->
			<div class="flex items-center justify-between border-b pb-4">
				<div class="flex items-center gap-3">
					<div
						class="flex size-9 items-center justify-center rounded-lg border bg-muted text-foreground"
					>
						<FileText class="size-4 text-primary" />
					</div>
					<h2 class="text-base font-bold text-foreground">Direct Contact & BIR Tax Details</h2>
				</div>
				<Badge variant="secondary" class="text-[10px] font-bold tracking-wider uppercase">
					COMPLIANCE & CHANNELS
				</Badge>
			</div>

			<!-- Form / View Content -->
			<div class="mt-6 space-y-5">
				{#if isEditing}
					<!-- EDIT MODE -->
					<!-- Primary Email -->
					<div class="space-y-1.5">
						<label for="email" class="text-xs font-semibold text-muted-foreground"
							>Primary Email Address</label
						>
						<Input
							id="email"
							type="email"
							bind:value={editData.email}
							placeholder="contact@aethertech.io"
							maxlength={254}
							class="text-sm"
						/>
					</div>

					<!-- Mobile Number -->
					<div class="space-y-1.5">
						<label for="mobile_number" class="text-xs font-semibold text-muted-foreground"
							>Mobile Number</label
						>
						<PhoneInput
							id="mobile_number"
							bind:value={phoneLocalNumber}
							bind:dialCode={phoneDialCode}
						/>
					</div>

					<!-- Tax Identification Number (TIN) -->
					<div class="space-y-1.5">
						<label for="tin" class="text-xs font-semibold text-muted-foreground"
							>Tax Identification Number (TIN)</label
						>
						<Input
							id="tin"
							type="text"
							bind:value={editData.tin}
							placeholder="008-123-456-000"
							maxlength={30}
							class="text-sm"
						/>
					</div>

					<!-- Registered Business Style -->
					<div class="space-y-1.5">
						<label for="business_style" class="text-xs font-semibold text-muted-foreground"
							>Registered Business Style</label
						>
						<Input
							id="business_style"
							type="text"
							bind:value={editData.business_style}
							placeholder="Software & Hardware IP Solutions"
							maxlength={200}
							class="text-sm"
						/>
					</div>

					<!-- BIR Registered Tax Address -->
					<div class="space-y-1.5">
						<label for="registered_address" class="text-xs font-semibold text-muted-foreground"
							>BIR Registered Tax Address</label
						>
						<Textarea
							id="registered_address"
							bind:value={editData.registered_address}
							rows={2}
							maxlength={500}
							placeholder="100 Silicon Valley Way, Suite 400, San Jose, CA 95110"
							class="resize-none text-sm"
						/>
					</div>
				{:else}
					<!-- VIEW MODE -->
					<!-- Email & Phone Sub-cards -->
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div class="rounded-lg border bg-muted/40 p-4">
							<div class="flex items-center gap-2 text-xs text-muted-foreground">
								<Mail class="size-3.5 text-muted-foreground" />
								<span>Primary Email</span>
							</div>
							<p class="mt-1 truncate font-medium text-foreground">{client.email || 'N/A'}</p>
						</div>
						<div class="rounded-lg border bg-muted/40 p-4">
							<div class="flex items-center gap-2 text-xs text-muted-foreground">
								<Phone class="size-3.5 text-muted-foreground" />
								<span>Mobile / Line</span>
							</div>
							<p class="mt-1 truncate font-medium text-foreground">
								{client.mobile_number || 'N/A'}
							</p>
						</div>
					</div>

					<!-- Tax Identification Number (TIN) -->
					<div class="space-y-1 border-t pt-3">
						<span class="font-mono text-xs font-medium text-muted-foreground"
							>Tax Identification Number (TIN)</span
						>
						<p class="font-mono text-sm font-semibold text-foreground">
							{client.tin || 'N/A'}
						</p>
					</div>

					<!-- Registered Business Style -->
					<div class="space-y-1">
						<span class="text-xs font-medium text-muted-foreground">Registered Business Style</span>
						<p class="text-sm font-medium text-foreground">
							{client.business_style || 'N/A'}
						</p>
					</div>

					<!-- BIR Registered Tax Address -->
					<div class="space-y-1">
						<span class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
							<MapPin class="size-3.5 text-muted-foreground" />
							BIR Registered Tax Address
						</span>
						<p class="text-sm leading-relaxed font-medium text-foreground">
							{client.registered_address || 'N/A'}
						</p>
					</div>
				{/if}
			</div>
		</div>
	</div>
</div>
