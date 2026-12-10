<script lang="ts">
	import type { FormsPageState } from '../../../../routes/(admin)/new-filing/page.svelte';
	import type { ClientProfile } from '$lib/features/clients/types';
	import { getClientDisplayName } from '$lib/features/clients/types';
	import * as Card from '$lib/shadcn/components/ui/card';
	import * as Table from '$lib/shadcn/components/ui/table';
	import { Badge } from '$lib/shadcn/components/ui/badge';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import PhoneInput from '$lib/shared/components/PhoneInput.svelte';
	import NationalityInput from '$lib/shared/components/NationalityInput.svelte';
	import { cn } from '$lib/shadcn/utils';
	import { guardPersonNameInput } from '$lib/utils/input-guards';
	import {
		IconArrowLeft,
		IconBuilding,
		IconCircleCheckFilled,
		IconSearch,
		IconUser,
		IconUserPlus,
		IconUsers,
		IconX
	} from '@tabler/icons-svelte';

	interface Props {
		form: FormsPageState;
		clients: ClientProfile[];
		showErrors: boolean;
	}

	let { form, clients, showErrors }: Props = $props();

	type Mode = 'picker' | 'new' | 'existing';
	type TypeFilter = 'all' | 'individual' | 'company';

	let mode = $state<Mode>('picker');
	let searchQuery = $state('');
	let typeFilter = $state<TypeFilter>('all');

	// Phone input fragments (combined into form.client.mobileNumber)
	let phoneDialCode = $state('+63');
	let phoneLocal = $state('');

	$effect(() => {
		form.client.mobileNumber = phoneLocal.trim() ? `${phoneDialCode} ${phoneLocal}`.trim() : '';
	});

	const filteredClients = $derived(
		clients.filter((c) => {
			if (typeFilter === 'individual' && !c.is_individual) return false;
			if (typeFilter === 'company' && c.is_individual) return false;
			const q = searchQuery.trim().toLowerCase();
			if (!q) return true;
			const haystack = [
				c.first_name,
				c.middle_name ?? '',
				c.last_name,
				c.email ?? '',
				c.company_name ?? ''
			]
				.join(' ')
				.toLowerCase();
			return haystack.includes(q);
		})
	);

	const typeFilterOptions: { value: TypeFilter; label: string }[] = [
		{ value: 'all', label: 'All' },
		{ value: 'individual', label: 'Individual' },
		{ value: 'company', label: 'Company' }
	];

	function fieldInvalid(id: string): boolean {
		return showErrors && form.currentIssues.some((issue) => issue.fieldId === id);
	}

	function resetForm(keepMode: Mode): void {
		form.client = {
			clientId: null,
			isIndividual: null,
			firstName: '',
			middleName: '',
			lastName: '',
			email: '',
			mobileNumber: '',
			nationality: '',
			companyName: '',
			companyAddress: ''
		};
		phoneDialCode = '+63';
		phoneLocal = '';
		mode = keepMode;
	}

	function selectType(type: 'individual' | 'company'): void {
		form.client.isIndividual = type === 'individual';
		if (type === 'individual') {
			form.client.companyName = '';
			form.client.companyAddress = '';
		}
	}

	function selectClient(client: ClientProfile): void {
		form.client = {
			clientId: client.client_id,
			isIndividual: client.is_individual,
			firstName: client.first_name ?? '',
			middleName: client.middle_name ?? '',
			lastName: client.last_name ?? '',
			email: client.email ?? '',
			mobileNumber: client.mobile_number ?? '',
			nationality: client.nationality ?? '',
			companyName: client.company_name ?? '',
			companyAddress: client.company_address ?? ''
		};
	}

	function clearSelection(): void {
		resetForm('existing');
	}

	const selectedClient = $derived(
		form.client.clientId ? clients.find((c) => c.client_id === form.client.clientId) : undefined
	);
</script>

{#if form.client.clientId && selectedClient}
	<!-- ─── Selected client banner ─── -->
	<div class="flex flex-col items-center justify-center py-6">
		<Card.Root class="w-full max-w-lg border-primary/40">
			<Card.Content class="flex items-center gap-4 p-5">
				<span
					class="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
				>
					{#if selectedClient.is_individual}
						<IconUser class="size-5" />
					{:else}
						<IconBuilding class="size-5" />
					{/if}
				</span>
				<div class="min-w-0 flex-1">
					<p class="truncate text-sm font-semibold text-foreground">
						{getClientDisplayName(selectedClient)}
					</p>
					<p class="truncate text-xs text-muted-foreground">
						{selectedClient.email ?? 'No email on record'}
					</p>
				</div>
				<Badge variant="secondary">{selectedClient.is_individual ? 'Individual' : 'Company'}</Badge>
				<Button
					type="button"
					variant="ghost"
					size="icon-sm"
					onclick={clearSelection}
					aria-label="Change client"
				>
					<IconX class="size-4" />
				</Button>
			</Card.Content>
		</Card.Root>
		<p class="mt-3 text-xs text-muted-foreground">
			Continue to the next step, or change the selected client above.
		</p>
	</div>
{:else if mode === 'picker'}
	<!-- ─── Mode picker ─── -->
	<div class="flex flex-col items-center justify-center py-6">
		<div id="client-type-picker" class="w-full max-w-lg scroll-mt-24 space-y-4">
			<div class="mb-2 text-center">
				<h3 class="text-base font-semibold text-foreground">
					How would you like to provide the client?
				</h3>
				<p class="mt-1 text-sm text-muted-foreground">
					Register a new client record, or pick one already on file.
				</p>
			</div>

			<button
				type="button"
				class="group flex w-full cursor-pointer items-center gap-5 rounded-xl border border-border bg-card p-5 text-left transition-all hover:border-primary/50 hover:shadow-md"
				onclick={() => resetForm('new')}
			>
				<span
					class="flex size-12 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary transition-colors group-hover:bg-primary/15"
				>
					<IconUserPlus class="size-6" />
				</span>
				<span class="min-w-0 flex-1">
					<span class="block text-sm font-semibold text-foreground">New Client</span>
					<span class="mt-0.5 block text-sm text-muted-foreground">
						Enter client details manually for a new record
					</span>
				</span>
				<span
					class="text-muted-foreground/40 transition-transform group-hover:translate-x-1 group-hover:text-primary"
					>→</span
				>
			</button>

			<button
				type="button"
				class="group flex w-full cursor-pointer items-center gap-5 rounded-xl border border-border bg-card p-5 text-left transition-all hover:border-primary/50 hover:shadow-md"
				onclick={() => (mode = 'existing')}
			>
				<span
					class="flex size-12 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary transition-colors group-hover:bg-primary/15"
				>
					<IconUsers class="size-6" />
				</span>
				<span class="min-w-0 flex-1">
					<span class="block text-sm font-semibold text-foreground">Existing Client</span>
					<span class="mt-0.5 block text-sm text-muted-foreground">
						Select from previously registered clients
					</span>
				</span>
				<span
					class="text-muted-foreground/40 transition-transform group-hover:translate-x-1 group-hover:text-primary"
					>→</span
				>
			</button>

			{#if showErrors && form.currentIssues.some((i) => i.fieldId === 'client-type-picker')}
				<p class="text-center text-xs text-destructive">
					Choose one of the options above to continue.
				</p>
			{/if}
		</div>
	</div>
{:else if mode === 'new'}
	<!-- ─── New client form ─── -->
	<div class="space-y-6">
		<div class="flex items-center gap-3">
			<button
				type="button"
				class="flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
				onclick={() => resetForm('picker')}
			>
				<IconArrowLeft class="size-4" />
				Back
			</button>
			<div class="h-4 w-px bg-border"></div>
			<div>
				<h3 class="text-sm font-semibold text-foreground">New Client</h3>
				<p class="text-xs text-muted-foreground">
					Choose the client type, then fill in the details.
				</p>
			</div>
		</div>

		<!-- Client type segmented control -->
		<div id="client-type-picker" class="scroll-mt-24">
			<Label class="mb-2">
				Client Type <span class="text-destructive">*</span>
			</Label>
			<div class="grid grid-cols-2 gap-3 sm:max-w-md">
				{#each [{ value: 'individual', label: 'Individual', desc: 'Person / sole inventor', icon: IconUser }, { value: 'company', label: 'Company', desc: 'Organization / corporation', icon: IconBuilding }] as const as option (option.value)}
					{@const active =
						(option.value === 'individual') === (form.client.isIndividual ?? false) &&
						form.client.isIndividual !== null}
					<button
						type="button"
						onclick={() => selectType(option.value)}
						class={cn(
							'flex cursor-pointer items-center gap-3 rounded-lg border p-3.5 text-left transition-all',
							active
								? 'border-primary bg-primary/5 ring-1 ring-primary/40'
								: 'border-border hover:border-foreground/30'
						)}
					>
						<option.icon
							class={cn('size-5 shrink-0', active ? 'text-primary' : 'text-muted-foreground')}
						/>
						<span class="min-w-0">
							<span class="block text-sm font-medium {active ? 'text-primary' : 'text-foreground'}"
								>{option.label}</span
							>
							<span class="block truncate text-xs text-muted-foreground">{option.desc}</span>
						</span>
					</button>
				{/each}
			</div>
			{#if fieldInvalid('client-type-picker')}
				<p class="mt-1.5 text-xs text-destructive">
					Select whether this client is an individual or a company.
				</p>
			{/if}
		</div>

		{#if form.client.isIndividual !== null}
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
				{#if form.client.isIndividual}
					<div class="space-y-1.5">
						<Label for="first_name">First Name <span class="text-destructive">*</span></Label>
						<Input
							id="first_name"
							value={form.client.firstName}
							oninput={(e) => (form.client.firstName = guardPersonNameInput(e))}
							placeholder="First name"
							aria-invalid={fieldInvalid('first_name') || undefined}
						/>
						{#if fieldInvalid('first_name')}<p class="text-xs text-destructive">
								First name is required.
							</p>{/if}
					</div>
					<div class="space-y-1.5">
						<Label for="middle_name">Middle Name</Label>
						<Input
							id="middle_name"
							value={form.client.middleName}
							oninput={(e) => (form.client.middleName = guardPersonNameInput(e))}
							placeholder="Middle name"
						/>
					</div>
					<div class="space-y-1.5">
						<Label for="last_name">Last Name <span class="text-destructive">*</span></Label>
						<Input
							id="last_name"
							value={form.client.lastName}
							oninput={(e) => (form.client.lastName = guardPersonNameInput(e))}
							placeholder="Last name"
							aria-invalid={fieldInvalid('last_name') || undefined}
						/>
						{#if fieldInvalid('last_name')}<p class="text-xs text-destructive">
								Last name is required.
							</p>{/if}
					</div>
				{:else}
					<div class="space-y-1.5 md:col-span-2 lg:col-span-3">
						<Label for="company_name">Company Name <span class="text-destructive">*</span></Label>
						<Input
							id="company_name"
							bind:value={form.client.companyName}
							placeholder="Company name"
							aria-invalid={fieldInvalid('company_name') || undefined}
						/>
						{#if fieldInvalid('company_name')}<p class="text-xs text-destructive">
								Company name is required.
							</p>{/if}
					</div>
					<div class="space-y-1.5 md:col-span-2 lg:col-span-3">
						<Label for="company_address"
							>Company Address <span class="text-destructive">*</span></Label
						>
						<Input
							id="company_address"
							bind:value={form.client.companyAddress}
							placeholder="Company address"
							aria-invalid={fieldInvalid('company_address') || undefined}
						/>
						{#if fieldInvalid('company_address')}<p class="text-xs text-destructive">
								Company address is required.
							</p>{/if}
					</div>
				{/if}

				<div class="space-y-1.5">
					<Label for="email">Email <span class="text-destructive">*</span></Label>
					<Input
						id="email"
						type="email"
						bind:value={form.client.email}
						placeholder="client@example.com"
						aria-invalid={fieldInvalid('email') || undefined}
					/>
					{#if fieldInvalid('email')}<p class="text-xs text-destructive">
							A valid email is required.
						</p>{/if}
				</div>

				<div class="space-y-1.5">
					<Label for="mobile_number">Mobile Number <span class="text-destructive">*</span></Label>
					<PhoneInput
						id="mobile_number"
						bind:value={phoneLocal}
						bind:dialCode={phoneDialCode}
						invalid={fieldInvalid('mobile_number')}
					/>
					{#if fieldInvalid('mobile_number')}<p class="text-xs text-destructive">
							Mobile number is required.
						</p>{/if}
				</div>

				<div class="space-y-1.5">
					<Label for="nationality">
						{form.client.isIndividual ? 'Nationality' : 'Company Nationality'}
						<span class="text-destructive">*</span>
					</Label>
					<NationalityInput
						id="nationality"
						bind:value={form.client.nationality}
						invalid={fieldInvalid('nationality')}
					/>
					{#if fieldInvalid('nationality')}<p class="text-xs text-destructive">
							Nationality is required.
						</p>{/if}
				</div>

				{#if !form.client.isIndividual}
					<div class="space-y-1.5">
						<Label for="first_name">Contact First Name</Label>
						<Input
							id="first_name"
							value={form.client.firstName}
							oninput={(e) => (form.client.firstName = guardPersonNameInput(e))}
							placeholder="Contact first name"
						/>
					</div>
					<div class="space-y-1.5">
						<Label for="middle_name">Contact Middle Name</Label>
						<Input
							id="middle_name"
							value={form.client.middleName}
							oninput={(e) => (form.client.middleName = guardPersonNameInput(e))}
							placeholder="Contact middle name"
						/>
					</div>
					<div class="space-y-1.5">
						<Label for="last_name">Contact Last Name</Label>
						<Input
							id="last_name"
							value={form.client.lastName}
							oninput={(e) => (form.client.lastName = guardPersonNameInput(e))}
							placeholder="Contact last name"
						/>
					</div>
				{/if}
			</div>
		{/if}
	</div>
{:else}
	<!-- ─── Existing client selection ─── -->
	<div class="flex flex-col space-y-4">
		<div class="flex items-center gap-3">
			<button
				type="button"
				class="flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
				onclick={() => resetForm('picker')}
			>
				<IconArrowLeft class="size-4" />
				Back
			</button>
			<div class="h-4 w-px bg-border"></div>
			<div>
				<h3 class="text-sm font-semibold text-foreground">Select Existing Client</h3>
				<p class="text-xs text-muted-foreground">Search and select a client from the registry.</p>
			</div>
		</div>

		<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
			<div class="relative w-full max-w-md">
				<IconSearch class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
				<Input
					bind:value={searchQuery}
					type="search"
					placeholder="Search by name, email, or company…"
					class="pl-9"
				/>
			</div>

			<div class="inline-flex w-full rounded-lg border border-border p-1 sm:w-auto">
				{#each typeFilterOptions as option (option.value)}
					<button
						type="button"
						class={cn(
							'flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:flex-none',
							typeFilter === option.value
								? 'bg-primary text-primary-foreground'
								: 'text-muted-foreground hover:bg-muted hover:text-foreground'
						)}
						onclick={() => (typeFilter = option.value)}
					>
						{option.label}
					</button>
				{/each}
			</div>
		</div>

		<div class="max-h-[26rem] overflow-auto rounded-lg border border-border">
			<Table.Root>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>Name</Table.Head>
						<Table.Head>Type</Table.Head>
						<Table.Head>Email</Table.Head>
						<Table.Head>Company</Table.Head>
						<Table.Head class="w-10"><span class="sr-only">Select</span></Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#if filteredClients.length === 0}
						<Table.Row class="hover:bg-transparent">
							<Table.Cell colspan={5} class="py-12 text-center text-muted-foreground">
								{searchQuery.trim()
									? 'No clients match your search.'
									: 'No clients found in the registry.'}
							</Table.Cell>
						</Table.Row>
					{:else}
						{#each filteredClients as client (client.client_id)}
							{@const isSelected = form.client.clientId === client.client_id}
							<Table.Row
								class={cn(
									'cursor-pointer transition-colors',
									isSelected ? 'bg-primary/10 hover:bg-primary/15' : 'hover:bg-accent/50'
								)}
								onclick={() => selectClient(client)}
							>
								<Table.Cell class="font-medium">{getClientDisplayName(client)}</Table.Cell>
								<Table.Cell>
									<Badge variant="secondary"
										>{client.is_individual ? 'Individual' : 'Company'}</Badge
									>
								</Table.Cell>
								<Table.Cell>{client.email ?? 'N/A'}</Table.Cell>
								<Table.Cell>{client.company_name ?? 'N/A'}</Table.Cell>
								<Table.Cell>
									{#if isSelected}
										<IconCircleCheckFilled class="size-5 text-primary" />
									{/if}
								</Table.Cell>
							</Table.Row>
						{/each}
					{/if}
				</Table.Body>
			</Table.Root>
		</div>
	</div>
{/if}
