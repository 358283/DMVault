<script lang="ts">
	import { goto } from '$app/navigation';
	import {
		Folder,
		User,
		Building2,
		EllipsisVertical,
		Layers,
		FileText,
		Archive,
		Eye,
		HardDrive
	} from '@lucide/svelte';
	import * as DropdownMenu from '$lib/shadcn/components/ui/dropdown-menu';
	import type { ClientProfileWithApps } from '$lib/features/files/types';
	import { getClientDisplayName } from '$lib/features/clients/types';
	import { formatBytes } from '$lib/utils/formatter';

	interface Props {
		clients: ClientProfileWithApps[];
		onArchive: (client: ClientProfileWithApps) => void;
		canArchive?: boolean;
	}

	let { clients, onArchive, canArchive = false }: Props = $props();

	function handleCardClick(clientId: string, event: MouseEvent) {
		const target = event.target as HTMLElement;
		// Don't navigate if clicking the 3-dots dropdown menu trigger or content
		if (target.closest('[data-dropdown-trigger]') || target.closest('[role="menu"]')) {
			return;
		}
		goto(`/files/${clientId}`);
	}
</script>

<div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
	{#each clients as client (client.client_id)}
		{@const name = getClientDisplayName(client)}
		{@const appCount = client.applications_count ?? client.ip_applications?.length ?? 0}
		{@const filesCount = client.files_count ?? 0}

		<!-- Folder Card Container -->
		<div
			onclick={(e) => handleCardClick(client.client_id, e)}
			onkeydown={(e) => e.key === 'Enter' && goto(`/files/${client.client_id}`)}
			role="button"
			tabindex="0"
			class="group relative flex cursor-pointer flex-col justify-between rounded-2xl border border-border/60 bg-card p-5 shadow-xs transition-all hover:border-border hover:shadow-md"
		>
			<!-- Top Header Row -->
			<div class="flex items-start justify-between gap-3">
				<div class="flex min-w-0 items-center gap-3.5">
					<!-- Folder Icon with Entity Badge -->
					<div
						class="relative flex size-11 shrink-0 items-center justify-center rounded-xl border border-border/40 bg-muted/60 text-muted-foreground"
					>
						<Folder class="size-6 text-muted-foreground/80" />
						{#if client.is_individual}
							<div
								class="absolute -right-1 -bottom-1 flex size-4.5 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/20 text-emerald-400"
							>
								<User class="size-2.5" />
							</div>
						{:else}
							<div
								class="absolute -right-1 -bottom-1 flex size-4.5 items-center justify-center rounded-full border border-blue-500/40 bg-blue-500/20 text-blue-400"
							>
								<Building2 class="size-2.5" />
							</div>
						{/if}
					</div>

					<!-- Client Name and Email -->
					<div class="min-w-0 flex-1">
						<h3
							class="truncate text-base font-bold text-foreground transition-colors group-hover:text-primary"
						>
							{name}
						</h3>
						<p class="truncate text-xs font-medium text-muted-foreground">
							{client.email ?? 'No email address'}
						</p>
					</div>
				</div>

				<!-- 3-Dots Action Menu -->
				<div data-dropdown-trigger>
					<DropdownMenu.Root>
						<DropdownMenu.Trigger
							class="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/80 hover:text-foreground"
						>
							<EllipsisVertical class="size-4" />
							<span class="sr-only">Open client folder actions menu</span>
						</DropdownMenu.Trigger>
						<DropdownMenu.Content align="end" class="w-48">
							<DropdownMenu.Item
								onclick={() => goto(`/client/${client.client_id}`)}
								class="cursor-pointer gap-2"
							>
								<Eye class="size-4 text-muted-foreground" />
								<span>View Client Details</span>
							</DropdownMenu.Item>
							<DropdownMenu.Item
								onclick={() => goto(`/files/${client.client_id}`)}
								class="cursor-pointer gap-2"
							>
								<Layers class="size-4 text-muted-foreground" />
								<span>Open Vault</span>
							</DropdownMenu.Item>
							{#if canArchive}
								<DropdownMenu.Separator />
								<DropdownMenu.Item
									onclick={() => onArchive(client)}
									class="cursor-pointer gap-2 text-destructive focus:text-destructive"
								>
									<Archive class="size-4" />
									<span>Archive Folder</span>
								</DropdownMenu.Item>
							{/if}
						</DropdownMenu.Content>
					</DropdownMenu.Root>
				</div>
			</div>

			<!-- Bottom Inset Metrics Container -->
			<div class="mt-5 flex flex-col gap-2.5 rounded-xl border border-border/40 bg-muted/30 p-3">
				<!-- Top Row: Applications & Files -->
				<div class="grid grid-cols-2 gap-3">
					<!-- Applications Metric -->
					<div class="flex items-center gap-2.5">
						<div
							class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/40 bg-muted/60 text-muted-foreground"
						>
							<Layers class="size-4" />
						</div>
						<div class="min-w-0">
							<span class="block text-sm leading-none font-bold text-foreground">{appCount}</span>
							<span class="mt-0.5 block text-[11px] font-medium text-muted-foreground"
								>Applications</span
							>
						</div>
					</div>

					<!-- Files Metric -->
					<div class="flex items-center gap-2.5">
						<div
							class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/40 bg-muted/60 text-muted-foreground"
						>
							<FileText class="size-4" />
						</div>
						<div class="min-w-0">
							<span class="block text-sm leading-none font-bold text-foreground">{filesCount}</span>
							<span class="mt-0.5 block text-[11px] font-medium text-muted-foreground">Files</span>
						</div>
					</div>
				</div>

				<!-- Bottom Row: Storage Used Metric -->
				<div class="flex items-center justify-between border-t border-border/40 px-0.5 pt-2">
					<div class="flex items-center gap-1.5">
						<HardDrive class="size-3.5 text-muted-foreground/80" />
						<span class="text-[11px] font-medium text-muted-foreground">Storage Used</span>
					</div>
					<span class="text-xs font-bold text-foreground"
						>{formatBytes(client.storage_used_bytes ?? 0)}</span
					>
				</div>
			</div>
		</div>
	{/each}
</div>
