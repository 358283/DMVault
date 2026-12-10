<script lang="ts">
	import type { ClientProfile } from '../types';
	import { getClientDisplayName } from '../types';
	import { formatDateLabel } from '../utils';
	import ClientTypeBadge from './ClientTypeBadge.svelte';
	import { Building2, Calendar, Clock, Globe, Mail, Phone, Receipt, User } from '@lucide/svelte';

	interface Props {
		client: ClientProfile;
	}

	let { client }: Props = $props();

	const displayName = $derived(getClientDisplayName(client));
</script>

<div class="rounded-xl border bg-card p-6 text-card-foreground shadow-sm">
	<!-- Top Info Header -->
	<div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
		<div class="flex items-start gap-4">
			<div
				class="flex size-14 shrink-0 items-center justify-center rounded-xl border bg-muted text-foreground shadow-xs"
			>
				{#if client.is_individual}
					<User class="size-7 text-primary" />
				{:else}
					<Building2 class="size-7 text-primary" />
				{/if}
			</div>
			<div class="space-y-1.5">
				<div class="flex flex-wrap items-center gap-3">
					<h1 class="text-2xl font-bold tracking-tight text-foreground">{displayName}</h1>
					<ClientTypeBadge isIndividual={client.is_individual} />
				</div>
				<div class="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
					<span class="inline-flex items-center gap-1.5">
						<Calendar class="size-3.5 text-muted-foreground" />
						Recorded Date:
						<strong class="font-medium text-foreground">{formatDateLabel(client.created_at)}</strong
						>
					</span>
					<span class="text-muted-foreground/40">•</span>
					<span class="inline-flex items-center gap-1.5">
						<Clock class="size-3.5 text-muted-foreground" />
						Last Updated:
						<strong class="font-medium text-foreground">{formatDateLabel(client.updated_at)}</strong
						>
					</span>
				</div>
			</div>
		</div>
	</div>

	<!-- 4 Quick Stats / Summary Pills -->
	<div class="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
		<!-- Primary Email -->
		<div
			class="flex flex-col justify-center rounded-lg border bg-muted/40 p-4 transition-colors hover:bg-muted/60"
		>
			<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
				<Mail class="size-3.5 text-muted-foreground" />
				<span>Primary Email</span>
			</div>
			<p class="mt-1.5 truncate text-sm font-semibold text-foreground">
				{client.email || 'N/A'}
			</p>
		</div>

		<!-- Mobile / Direct Line -->
		<div
			class="flex flex-col justify-center rounded-lg border bg-muted/40 p-4 transition-colors hover:bg-muted/60"
		>
			<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
				<Phone class="size-3.5 text-muted-foreground" />
				<span>Mobile / Direct Line</span>
			</div>
			<p class="mt-1.5 truncate text-sm font-semibold text-foreground">
				{client.mobile_number || 'N/A'}
			</p>
		</div>

		<!-- Nationality / Jurisdiction -->
		<div
			class="flex flex-col justify-center rounded-lg border bg-muted/40 p-4 transition-colors hover:bg-muted/60"
		>
			<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
				<Globe class="size-3.5 text-muted-foreground" />
				<span>Nationality / Jurisdiction</span>
			</div>
			<p class="mt-1.5 truncate text-sm font-semibold text-foreground">
				{client.nationality || 'N/A'}
			</p>
		</div>

		<!-- BIR Tax ID (TIN) -->
		<div
			class="flex flex-col justify-center rounded-lg border bg-muted/40 p-4 transition-colors hover:bg-muted/60"
		>
			<div class="flex items-center gap-2 text-xs font-medium text-muted-foreground">
				<Receipt class="size-3.5 text-muted-foreground" />
				<span>BIR Tax ID (TIN)</span>
			</div>
			<p class="mt-1.5 truncate text-sm font-semibold text-foreground">
				{client.tin || 'N/A'}
			</p>
		</div>
	</div>
</div>
