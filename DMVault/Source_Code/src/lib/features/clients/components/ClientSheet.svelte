<script lang="ts">
	import * as Sheet from '$lib/shadcn/components/ui/sheet';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import { Button } from '$lib/shadcn/components/ui/button';
	import ClientTypeBadge from './ClientTypeBadge.svelte';
	import { getClientDisplayName, type ClientProfile } from '../types';
	import { formatDate } from '$lib/utils/formatter';

	interface Props {
		data: ClientProfile | null;
		sheetOpen: boolean;
	}

	let { data, sheetOpen = $bindable(false) }: Props = $props();

	const displayName = $derived(data ? getClientDisplayName(data) : '');
</script>

<Sheet.Root bind:open={sheetOpen}>
	<Sheet.Content side="right" class="overflow-y-auto sm:max-w-md">
		{#if data === null}
			<Sheet.Header>
				<Sheet.Title class="sr-only">Client Profile Details</Sheet.Title>
			</Sheet.Header>
			<div class="flex h-full items-center justify-center">
				<p class="text-muted-foreground">No Client Data Selected</p>
			</div>
		{:else}
			<Sheet.Header>
				<div class="flex flex-col gap-1.5">
					<div class="flex min-w-0 items-center justify-between gap-2">
						<Sheet.Title class="min-w-0 text-xl font-bold break-words">{displayName}</Sheet.Title>
						<ClientTypeBadge isIndividual={data.is_individual} />
					</div>
					<Sheet.Description>
						Recorded on {formatDate(data.created_at)}
					</Sheet.Description>
				</div>
			</Sheet.Header>

			<div class="flex flex-col gap-6 px-4 pb-8">
				<section>
					<h3 class="mb-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
						Contact Information
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						<div class="min-w-0 sm:col-span-2">
							<dt class="text-muted-foreground">Email</dt>
							<dd class="font-medium break-all">{data.email ?? 'N/A'}</dd>
						</div>
						<div class="min-w-0">
							<dt class="text-muted-foreground">Mobile Number</dt>
							<dd class="font-medium break-words">{data.mobile_number ?? 'N/A'}</dd>
						</div>
						<div class="min-w-0">
							<dt class="text-muted-foreground">Nationality</dt>
							<dd class="font-medium break-words">{data.nationality ?? 'N/A'}</dd>
						</div>
					</dl>
				</section>

				<Separator />

				<section>
					<h3 class="mb-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
						Identity & Registration
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						{#if data.is_individual}
							<div class="min-w-0">
								<dt class="text-muted-foreground">First Name</dt>
								<dd class="font-medium break-words">{data.first_name}</dd>
							</div>
							<div class="min-w-0">
								<dt class="text-muted-foreground">Last Name</dt>
								<dd class="font-medium break-words">{data.last_name}</dd>
							</div>
							<div class="min-w-0">
								<dt class="text-muted-foreground">Middle Name</dt>
								<dd class="font-medium break-words">{data.middle_name ?? 'N/A'}</dd>
							</div>
						{:else}
							<div class="min-w-0 sm:col-span-2">
								<dt class="text-muted-foreground">Company Name</dt>
								<dd class="font-medium break-words">{data.company_name ?? 'N/A'}</dd>
							</div>
							<div class="min-w-0 sm:col-span-2">
								<dt class="text-muted-foreground">Business Style</dt>
								<dd class="font-medium break-words">{data.business_style ?? 'N/A'}</dd>
							</div>
						{/if}
						<div class="min-w-0">
							<dt class="text-muted-foreground">Tax ID (TIN)</dt>
							<dd class="font-medium break-words">{data.tin ?? 'N/A'}</dd>
						</div>
					</dl>
				</section>

				<Separator />

				<section>
					<h3 class="mb-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
						Addresses
					</h3>
					<dl class="grid gap-x-6 gap-y-3 text-sm">
						<div class="min-w-0">
							<dt class="text-muted-foreground">Company Address</dt>
							<dd class="font-medium break-words">{data.company_address ?? 'N/A'}</dd>
						</div>
						<div class="min-w-0">
							<dt class="text-muted-foreground">Registered Address</dt>
							<dd class="font-medium break-words">{data.registered_address ?? 'N/A'}</dd>
						</div>
					</dl>
				</section>

				<Separator />

				<a href="/client/{data.client_id}" class="w-full">
					<Button variant="default" class="w-full gap-2">View Full Profile & Edit</Button>
				</a>
			</div>
		{/if}
	</Sheet.Content>
</Sheet.Root>
