<script lang="ts">
	import { goto } from '$app/navigation';
	import { Folder, User, Building2, EllipsisVertical, Eye, Layers, Archive } from '@lucide/svelte';
	import * as Table from '$lib/shadcn/components/ui/table';
	import * as DropdownMenu from '$lib/shadcn/components/ui/dropdown-menu';
	import type { ClientProfileWithApps } from '$lib/features/files/types';
	import { getClientDisplayName } from '$lib/features/clients/types';

	interface Props {
		clients: ClientProfileWithApps[];
		onArchive: (client: ClientProfileWithApps) => void;
		canArchive?: boolean;
	}

	let { clients, onArchive, canArchive = false }: Props = $props();

	function formatBytes(bytes: number): string {
		if (bytes === 0) return '0 B';
		const k = 1024;
		const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
		const i = Math.floor(Math.log(bytes) / Math.log(k));
		const val = bytes / Math.pow(k, i);
		return `${val.toFixed(val >= 10 || i === 0 ? 0 : 1)} ${sizes[i]}`;
	}

	function handleRowClick(clientId: string, event: MouseEvent) {
		const target = event.target as HTMLElement;
		if (target.closest('[data-dropdown-trigger]') || target.closest('[role="menu"]')) {
			return;
		}
		goto(`/files/${clientId}`);
	}
</script>

<div class="overflow-x-auto">
	<Table.Root>
		<Table.Header class="bg-muted/40">
			<Table.Row class="hover:bg-transparent">
				<Table.Head class="w-[320px] font-semibold text-foreground">Client Name & Email</Table.Head>
				<Table.Head class="font-semibold text-foreground">Type</Table.Head>
				<Table.Head class="font-semibold text-foreground">Applications</Table.Head>
				<Table.Head class="font-semibold text-foreground">Files</Table.Head>
				<Table.Head class="font-semibold text-foreground">Storage Used</Table.Head>
				<Table.Head class="w-[80px] text-right font-semibold text-foreground">Actions</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each clients as client (client.client_id)}
				{@const name = getClientDisplayName(client)}
				{@const appCount = client.applications_count ?? client.ip_applications?.length ?? 0}
				{@const filesCount = client.files_count ?? 0}
				{@const storageText = formatBytes(client.storage_used_bytes ?? 0)}

				<Table.Row
					onclick={(e) => handleRowClick(client.client_id, e)}
					class="group cursor-pointer transition-colors hover:bg-muted/40"
				>
					<!-- Client Name & Email -->
					<Table.Cell class="py-3.5">
						<div class="flex items-center gap-3">
							<div
								class="relative flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/40 bg-muted/60 text-muted-foreground"
							>
								<Folder class="size-5 text-muted-foreground/80" />
								{#if client.is_individual}
									<div
										class="absolute -right-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/20 text-emerald-400"
									>
										<User class="size-2" />
									</div>
								{:else}
									<div
										class="absolute -right-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full border border-blue-500/40 bg-blue-500/20 text-blue-400"
									>
										<Building2 class="size-2" />
									</div>
								{/if}
							</div>
							<div class="min-w-0">
								<div
									class="truncate text-sm font-bold text-foreground transition-colors group-hover:text-primary"
								>
									{name}
								</div>
								<div class="truncate text-xs text-muted-foreground">
									{client.email ?? 'No email address'}
								</div>
							</div>
						</div>
					</Table.Cell>

					<!-- Entity Type Pill Badge -->
					<Table.Cell class="py-3.5">
						{#if client.is_individual}
							<span
								class="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
							>
								<User class="size-3 text-emerald-600 dark:text-emerald-400" />
								Individual
							</span>
						{:else}
							<span
								class="inline-flex items-center gap-1.5 rounded-full border border-blue-500/30 bg-blue-500/10 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:text-blue-300"
							>
								<Building2 class="size-3 text-blue-600 dark:text-blue-400" />
								Company / Org
							</span>
						{/if}
					</Table.Cell>

					<!-- Applications Count -->
					<Table.Cell class="py-3.5 text-sm">
						<strong class="font-bold text-foreground">{appCount}</strong>
						<span class="ml-1 text-muted-foreground">applications</span>
					</Table.Cell>

					<!-- Files Count -->
					<Table.Cell class="py-3.5 text-sm">
						<strong class="font-bold text-foreground">{filesCount}</strong>
						<span class="ml-1 text-muted-foreground">files</span>
					</Table.Cell>

					<!-- Storage Used -->
					<Table.Cell class="py-3.5 text-sm font-bold text-foreground">
						{storageText}
					</Table.Cell>

					<!-- Actions 3-Dots Menu -->
					<Table.Cell class="py-3.5 text-right">
						<div data-dropdown-trigger class="inline-block">
							<DropdownMenu.Root>
								<DropdownMenu.Trigger
									class="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/80 hover:text-foreground"
								>
									<EllipsisVertical class="size-4" />
									<span class="sr-only">Open client actions menu</span>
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
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>
