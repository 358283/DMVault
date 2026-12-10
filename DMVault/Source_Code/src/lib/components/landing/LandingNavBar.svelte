<script lang="ts">
	import dmvLogoDark from '$lib/assets/dmv-logo.svg';
	import dmvLogoLight from '$lib/assets/dmv-logo-light.svg';
	import { page } from '$app/stores';
	import { toggleMode } from 'mode-watcher';
	import { Button } from '$lib/shadcn/components/ui/button';
	import { IconMoon, IconSun } from '@tabler/icons-svelte';
</script>

<header
	class="sticky top-0 z-10 flex h-16 shrink-0 items-center gap-2 bg-background/20 px-4 backdrop-blur-xl sm:px-6 lg:px-8"
>
	<!-- Logo -->
	<a href="/" class="flex items-center gap-2 transition-opacity hover:opacity-80">
		<img src={dmvLogoDark} alt="DMVault Logo" class="h-22 w-22 object-contain dark:hidden" />
		<img src={dmvLogoLight} alt="DMVault Logo" class="hidden h-22 w-22 object-contain dark:block" />
	</a>

	<!-- Actions -->
	<div class="ms-auto flex items-center gap-2">
		<!-- Light / Dark Mode Toggle Button -->
		<Button
			variant="ghost"
			size="icon"
			onclick={toggleMode}
			aria-label="Toggle light/dark theme"
			class="relative size-9 rounded-full text-muted-foreground transition-colors hover:text-foreground"
		>
			<IconSun class="h-5 w-5 scale-100 rotate-0 transition-all dark:scale-0 dark:-rotate-90" />
			<IconMoon
				class="absolute h-5 w-5 scale-0 rotate-90 transition-all dark:scale-100 dark:rotate-0"
			/>
			<span class="sr-only">Toggle theme</span>
		</Button>

		{#if !$page.url.pathname.startsWith('/login')}
			<a href="/login">
				<Button size="sm" class="h-9 px-4">Log In</Button>
			</a>
		{:else}
			<a
				href="/"
				class="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
			>
				Back to Home
			</a>
		{/if}
	</div>
</header>
