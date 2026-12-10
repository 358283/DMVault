<script lang="ts">
	import type { ClientVaultProfile } from '../types';
	import { getClientDisplayName } from '$lib/features/clients/types';
	import { formatBytes, formatDate } from '$lib/utils/formatter';
	import {
		IconBuilding,
		IconCalendar,
		IconFileText,
		IconFolder,
		IconDatabase,
		IconMail,
		IconUser
	} from '@tabler/icons-svelte';

	interface Props {
		client: ClientVaultProfile;
		applicationsCount: number;
		filesCount: number;
		storageBytes: number;
	}

	let { client, applicationsCount, filesCount, storageBytes }: Props = $props();

	const displayName = $derived(getClientDisplayName(client));
	const secondaryLine = $derived(
		!client.is_individual && client.company_name?.trim()
			? [client.first_name, client.middle_name, client.last_name]
					.filter((part) => part && part.trim())
					.join(' ')
			: ''
	);
</script>

<div class="rounded-xl border bg-card p-6 text-card-foreground shadow-sm">
	<div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
		<div class="flex items-start gap-4">
			<!-- Folder mark with entity badge -->
			<div
				class="relative flex size-14 shrink-0 items-center justify-center rounded-xl border bg-muted shadow-xs"
			>
				<IconFolder class="size-7 text-muted-foreground" />
				<div
					class="absolute -right-1.5 -bottom-1.5 flex size-5 items-center justify-center rounded-full border {client.is_individual
						? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
						: 'border-blue-500/40 bg-blue-500/20 text-blue-600 dark:text-blue-400'}"
				>
					{#if client.is_individual}
						<IconUser class="size-3" />
					{:else}
						<IconBuilding class="size-3" />
					{/if}
				</div>
			</div>
			<div class="min-w-0 space-y-1.5">
				<div class="flex flex-wrap items-center gap-3">
					<h1 class="truncate text-2xl font-bold tracking-tight text-foreground">
						{displayName}
					</h1>
					<span
						class="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium {client.is_individual
							? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
							: 'border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400'}"
					>
						{client.is_individual ? 'Individual' : 'Company'}
					</span>
				</div>
				<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
					{#if secondaryLine}
						<span class="inline-flex items-center gap-1.5">
							<IconUser class="size-3.5" />
							{secondaryLine}
						</span>
						<span class="text-muted-foreground/40">•</span>
					{/if}
					<span class="inline-flex items-center gap-1.5">
						<IconMail class="size-3.5" />
						{client.email ?? 'No email address'}
					</span>
					<span class="text-muted-foreground/40">•</span>
					<span class="inline-flex items-center gap-1.5">
						<IconCalendar class="size-3.5" />
						Client since
						<strong class="font-medium text-foreground">{formatDate(client.created_at)}</strong>
					</span>
				</div>
			</div>
		</div>
	</div>

	<!-- Vault summary pills -->
	<div class="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
		<div class="flex items-center gap-3 rounded-lg border bg-muted/40 p-4">
			<div
				class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/40 bg-muted/60 text-muted-foreground"
			>
				<IconFolder class="size-4.5" />
			</div>
			<div class="min-w-0">
				<span class="block text-lg leading-tight font-bold text-foreground"
					>{applicationsCount}</span
				>
				<span class="text-[11px] font-medium text-muted-foreground">
					{applicationsCount === 1 ? 'Application' : 'Applications'}
				</span>
			</div>
		</div>
		<div class="flex items-center gap-3 rounded-lg border bg-muted/40 p-4">
			<div
				class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/40 bg-muted/60 text-muted-foreground"
			>
				<IconFileText class="size-4.5" />
			</div>
			<div class="min-w-0">
				<span class="block text-lg leading-tight font-bold text-foreground">{filesCount}</span>
				<span class="text-[11px] font-medium text-muted-foreground">
					{filesCount === 1 ? 'Encrypted File' : 'Encrypted Files'}
				</span>
			</div>
		</div>
		<div class="flex items-center gap-3 rounded-lg border bg-muted/40 p-4">
			<div
				class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/40 bg-muted/60 text-muted-foreground"
			>
				<IconDatabase class="size-4.5" />
			</div>
			<div class="min-w-0">
				<span class="block text-lg leading-tight font-bold text-foreground"
					>{formatBytes(storageBytes)}</span
				>
				<span class="text-[11px] font-medium text-muted-foreground">Storage Used</span>
			</div>
		</div>
	</div>
</div>
