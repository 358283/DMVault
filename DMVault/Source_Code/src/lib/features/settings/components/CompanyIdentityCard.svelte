<script lang="ts">
	import * as Card from '$lib/shadcn/components/ui/card';
	import { Input } from '$lib/shadcn/components/ui/input';
	import { Label } from '$lib/shadcn/components/ui/label';
	import * as Select from '$lib/shadcn/components/ui/select';
	import { Textarea } from '$lib/shadcn/components/ui/textarea';
	import TinInput from '$lib/shared/components/TinInput.svelte';
	import { IconBuilding } from '@tabler/icons-svelte';
	import { isValidTin } from '$lib/utils/tin';
	import { VAT_STATUSES } from '../types';

	/**
	 * Company identity fields (name, address, TIN, VAT status, contact).
	 * Read-only until `editing`, mirrors the client/user detail pages.
	 */
	interface Props {
		editing: boolean;
		companyName: string;
		registeredAddress: string;
		tin: string;
		vatStatus: string;
		contactInfo: string;
	}

	let {
		editing,
		companyName = $bindable(),
		registeredAddress = $bindable(),
		tin = $bindable(),
		vatStatus = $bindable(),
		contactInfo = $bindable()
	}: Props = $props();

	const tinInvalid = $derived(tin.trim().length > 0 && !isValidTin(tin));
	// Surface the loaded value when it isn't a standard option (legacy data).
	const vatOptions = $derived(
		!vatStatus || VAT_STATUSES.includes(vatStatus as (typeof VAT_STATUSES)[number])
			? [...VAT_STATUSES]
			: [...VAT_STATUSES, vatStatus]
	);
</script>

<Card.Root>
	<Card.Header class="flex flex-row items-center gap-2">
		<IconBuilding class="size-5 text-muted-foreground" />
		<div>
			<Card.Title>Company Information</Card.Title>
			<Card.Description>Business registration details shown on invoice headers</Card.Description>
		</div>
	</Card.Header>
	<Card.Content>
		{#if editing}
			<div class="space-y-4">
				<div class="space-y-2">
					<Label for="company_name">Company Name</Label>
					<Input
						id="company_name"
						name="company_name"
						bind:value={companyName}
						placeholder="e.g., DMV IP Consultancy Inc."
						required
						maxlength={200}
					/>
				</div>

				<div class="space-y-2">
					<Label for="registered_address">Registered Address</Label>
					<Textarea
						id="registered_address"
						name="registered_address"
						bind:value={registeredAddress}
						placeholder="Official BIR-registered address"
						rows={2}
						required
						maxlength={500}
					/>
				</div>

				<div class="grid gap-4 sm:grid-cols-2">
					<div class="space-y-2">
						<Label for="tin">TIN</Label>
						<TinInput id="tin" name="tin" bind:value={tin} required aria-invalid={tinInvalid} />
						{#if tinInvalid}
							<p class="text-xs text-destructive">TIN must be 9 or 12 digits.</p>
						{:else}
							<p class="text-xs text-muted-foreground">Auto-formatted as you type.</p>
						{/if}
					</div>
					<div class="space-y-2">
						<Label for="vat_status">VAT Status</Label>
						<Select.Root type="single" bind:value={vatStatus}>
							<Select.Trigger id="vat_status" class="w-full">{vatStatus}</Select.Trigger>
							<Select.Content>
								<Select.Group>
									{#each vatOptions as option (option)}
										<Select.Item value={option} label={option} />
									{/each}
								</Select.Group>
							</Select.Content>
						</Select.Root>
						<input type="hidden" name="vat_status" value={vatStatus} />
					</div>
				</div>

				<div class="space-y-2">
					<Label for="contact_info">Contact Info</Label>
					<Input
						id="contact_info"
						name="contact_info"
						bind:value={contactInfo}
						placeholder="Phone / Email"
						required
						maxlength={200}
					/>
				</div>
			</div>
		{:else}
			<dl class="grid gap-x-6 gap-y-4 sm:grid-cols-2">
				<div class="space-y-1 sm:col-span-2">
					<dt class="text-xs font-medium text-muted-foreground">Company Name</dt>
					<dd class="text-sm font-medium">{companyName || 'N/A'}</dd>
				</div>
				<div class="space-y-1 sm:col-span-2">
					<dt class="text-xs font-medium text-muted-foreground">Registered Address</dt>
					<dd class="text-sm font-medium whitespace-pre-wrap">{registeredAddress || 'N/A'}</dd>
				</div>
				<div class="space-y-1">
					<dt class="text-xs font-medium text-muted-foreground">TIN</dt>
					<dd class="font-mono text-sm font-medium">{tin || 'N/A'}</dd>
				</div>
				<div class="space-y-1">
					<dt class="text-xs font-medium text-muted-foreground">VAT Status</dt>
					<dd class="text-sm font-medium">{vatStatus || 'N/A'}</dd>
				</div>
				<div class="space-y-1 sm:col-span-2">
					<dt class="text-xs font-medium text-muted-foreground">Contact Info</dt>
					<dd class="text-sm font-medium">{contactInfo || 'N/A'}</dd>
				</div>
			</dl>
		{/if}
	</Card.Content>
</Card.Root>
