<script lang="ts">
	import { page } from '$app/state';
	import dmvLogoDark from '$lib/assets/dmv-logo.svg';
	import dmvLogoLight from '$lib/assets/dmv-logo-light.svg';
	import { adminNav, filterNavByPermissions, getActiveNavHref } from '$lib/constants/navigation';
	import { initWasm, isVaultUnlocked } from '$lib/features/files/crypto/vault';
	import { vaultSession } from '$lib/features/files/crypto/vault-session.svelte';
	import * as Sidebar from '$lib/shadcn/components/ui/sidebar';
	import { IconShieldLock } from '@tabler/icons-svelte';

	// Hide pages the user has no view permission for; groups left empty vanish.
	const visibleNav = $derived(filterNavByPermissions(adminNav, page.data.permissions ?? []));

	// Exactly one button stays lit: the longest matching href (a nested page
	// must not also highlight its parent sidebar entry).
	const activeHref = $derived(getActiveNavHref(page.url.pathname));

	// Pre-initialize WASM so the card mirrors the real vault session: the
	// unlocked key survives client-side navigation in WASM linear memory.
	$effect(() => {
		initWasm()
			.then(() => {
				vaultSession.unlocked = isVaultUnlocked();
			})
			.catch(() => {});
	});
</script>

<Sidebar.Root collapsible="icon">
	<Sidebar.Header>
		<Sidebar.Menu>
			<Sidebar.MenuItem>
				<Sidebar.MenuButton size="lg" tooltipContent="DMVault - Management System">
					{#snippet child({ props })}
						<a href="/dashboard" {...props}>
							<img src={dmvLogoDark} alt="DMVault" class="size-8 object-contain dark:hidden" />
							<img
								src={dmvLogoLight}
								alt="DMVault"
								class="hidden size-8 object-contain dark:block"
							/>
							<span class="flex flex-col leading-tight">
								<span class="font-heading font-semibold">DMVault</span>
								<span class="text-xs text-muted-foreground">Management System</span>
							</span>
						</a>
					{/snippet}
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
		</Sidebar.Menu>
	</Sidebar.Header>

	<Sidebar.Content>
		{#each visibleNav as group (group.label)}
			<Sidebar.Group>
				<Sidebar.GroupLabel>{group.label}</Sidebar.GroupLabel>
				<Sidebar.GroupContent>
					<Sidebar.Menu>
						{#each group.items as item (item.href)}
							<Sidebar.MenuItem>
								<Sidebar.MenuButton isActive={item.href === activeHref} tooltipContent={item.title}>
									{#snippet child({ props })}
										<a href={item.href} {...props}>
											<item.icon />
											<span>{item.title}</span>
										</a>
									{/snippet}
								</Sidebar.MenuButton>
							</Sidebar.MenuItem>
						{/each}
					</Sidebar.Menu>
				</Sidebar.GroupContent>
			</Sidebar.Group>
		{/each}
	</Sidebar.Content>

	<Sidebar.Footer>
		<!-- Expanded: full encryption status card (hidden in icon mode). -->
		<div
			class="flex items-center gap-2 rounded-xl border border-sidebar-border p-3 group-data-[collapsible=icon]:hidden"
		>
			<IconShieldLock
				class={vaultSession.unlocked
					? 'size-4 shrink-0 text-emerald-500'
					: 'size-4 shrink-0 text-amber-500'}
			/>
			<div class="flex flex-col leading-tight">
				<span class="text-xs font-medium">Vault Status</span>
				<span class="flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
					<span
						class={vaultSession.unlocked
							? 'size-1.5 rounded-full bg-emerald-500'
							: 'size-1.5 rounded-full bg-amber-500'}
					></span>
					{vaultSession.unlocked ? 'open' : 'locked'}
				</span>
			</div>
		</div>

		<!-- Collapsed: status-colored shield only (tooltip carries the label). -->
		<Sidebar.Menu class="hidden group-data-[collapsible=icon]:flex">
			<Sidebar.MenuItem>
				<Sidebar.MenuButton
					tooltipContent={vaultSession.unlocked ? 'Vault open' : 'Vault locked'}
					aria-label={vaultSession.unlocked ? 'Vault open' : 'Vault locked'}
				>
					<IconShieldLock class={vaultSession.unlocked ? 'text-emerald-500' : 'text-amber-500'} />
					<span>{vaultSession.unlocked ? 'Vault open' : 'Vault locked'}</span>
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
		</Sidebar.Menu>
	</Sidebar.Footer>
	<Sidebar.Rail />
</Sidebar.Root>
