<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { getNavTitle } from '$lib/constants/navigation';
	import LoadingOverlay from '$lib/shared/components/LoadingOverlay.svelte';
	import { roleDisplayLabel, type UserProfile } from '$lib/features/auth/types';
	import * as Avatar from '$lib/shadcn/components/ui/avatar';
	import { Button } from '$lib/shadcn/components/ui/button';
	import * as DropdownMenu from '$lib/shadcn/components/ui/dropdown-menu';
	import { Separator } from '$lib/shadcn/components/ui/separator';
	import * as Sidebar from '$lib/shadcn/components/ui/sidebar';
	import type { User } from '@supabase/supabase-js';
	import {
		IconChevronDown,
		IconLogout,
		IconMoon,
		IconSearch,
		IconSun,
		IconUserCog,
		IconX
	} from '@tabler/icons-svelte';
	import { mode, toggleMode } from 'mode-watcher';
	import { lockVault } from '$lib/features/files/crypto/vault';
	import NotificationBell from '$lib/features/notifications/components/NotificationBell.svelte';
	import UniversalSearch from '$lib/features/search/components/UniversalSearch.svelte';

	interface Props {
		user: User;
		profile: UserProfile | null;
		permissions: string[];
		/** Root is a marker, not a role (D3), so it needs its own label flag. */
		isRoot?: boolean;
	}

	let { user, profile, permissions, isRoot = false }: Props = $props();

	let loggingOut = $state(false);
	let mobileSearchOpen = $state(false);

	const title = $derived(getNavTitle(page.url.pathname));
	const displayName = $derived(
		[profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || user.email || 'Account'
	);
	const initials = $derived.by(() => {
		const first = profile?.first_name?.[0] ?? '';
		const last = profile?.last_name?.[0] ?? '';
		return (first + last || (user.email?.[0] ?? '?')).toUpperCase();
	});
	// Root is a marker on a System Admin login (D3), so the stored role alone
	// would mislabel the one governance authority above System Admin.
	const roleLabel = $derived(roleDisplayLabel(profile?.role, isRoot));

	// Any navigation (search result picked, sidebar link) closes the mobile search row.
	$effect(() => {
		if (page.url.pathname) mobileSearchOpen = false;
	});
</script>

<!-- z-50 keeps the navbar (and the UniversalSearch dropdown inside it) above page-level
	 sticky chrome: vault toolbar (z-20), new-filing bar (z-30), edit docks (z-40).
	 Portaled overlays (dialogs, sheets, select/dropdown content) still paint above
	 it via DOM order at the same z-50. -->
<header
	class="sticky top-0 z-50 flex h-16 shrink-0 items-center gap-2 border-b border-border/40 bg-background/80 px-4 backdrop-blur-md"
>
	<Sidebar.Trigger class="-ms-1" />
	<Separator orientation="vertical" class="me-2 data-[orientation=vertical]:h-4" />
	<h1 class="font-heading text-lg font-semibold">{title}</h1>

	<div class="hidden flex-1 justify-center px-4 md:flex">
		<UniversalSearch {permissions} />
	</div>

	<div class="ms-auto flex items-center gap-2">
		<Button
			variant="ghost"
			size="icon"
			class="md:hidden"
			aria-label={mobileSearchOpen ? 'Close search' : 'Search'}
			onclick={() => (mobileSearchOpen = !mobileSearchOpen)}
		>
			{#if mobileSearchOpen}
				<IconX class="size-5" />
			{:else}
				<IconSearch class="size-5" />
			{/if}
		</Button>
		<NotificationBell userId={user.id} />
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button variant="ghost" {...props} class="h-auto gap-2 px-2 py-1.5">
						<Avatar.Root class="size-8">
							<Avatar.Fallback>{initials}</Avatar.Fallback>
						</Avatar.Root>
						<span class="hidden flex-col items-start leading-tight md:flex">
							<span class="max-w-40 truncate text-sm font-medium">{displayName}</span>
							<span class="text-xs text-muted-foreground">{roleLabel}</span>
						</span>
						<IconChevronDown class="hidden md:block" />
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="end" class="w-56">
				<DropdownMenu.Group>
					<DropdownMenu.Label class="flex flex-col">
						<span class="truncate font-medium">{displayName}</span>
						<span class="truncate text-xs font-normal text-muted-foreground">{user.email}</span>
					</DropdownMenu.Label>
				</DropdownMenu.Group>
				<DropdownMenu.Separator />
				<DropdownMenu.Group>
					<DropdownMenu.Item onclick={toggleMode}>
						{#if mode.current === 'dark'}
							<IconSun />
							Light Mode
						{:else}
							<IconMoon />
							Dark Mode
						{/if}
					</DropdownMenu.Item>
					<DropdownMenu.Item>
						{#snippet child({ props })}
							<a href="/account/settings" {...props}>
								<IconUserCog />
								Account Settings
							</a>
						{/snippet}
					</DropdownMenu.Item>
					<DropdownMenu.Item variant="destructive" class="p-0">
						<form
							method="POST"
							action="/logout"
							class="w-full"
							use:enhance={() => {
								loggingOut = true;
								// Scrub the in-WASM private key before the session ends
								lockVault();
								return async ({ result, update }) => {
									if (result.type === 'failure') {
										// Sign-out is best-effort — reload so the route guards
										// re-evaluate and reflect the real auth state
										window.location.reload();
										return;
									}
									await update(); // follows the redirect to /login
								};
							}}
						>
							<button
								type="submit"
								disabled={loggingOut}
								class="flex w-full items-center gap-2 px-2 py-1.5 text-start"
							>
								<IconLogout />
								Log out
							</button>
						</form>
					</DropdownMenu.Item>
				</DropdownMenu.Group>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</div>
	<!-- Mobile search row: drops down over the page below the sticky header -->
	{#if mobileSearchOpen}
		<div
			class="absolute inset-x-0 top-full border-b border-border/40 bg-background/95 px-4 py-2 backdrop-blur-md md:hidden"
		>
			<UniversalSearch {permissions} class="max-w-none" autofocus shortcut={false} />
		</div>
	{/if}
</header>

<LoadingOverlay open={loggingOut} label="Signing you out…" />
