<script lang="ts">
	import { IconChevronRight, IconMail, IconShieldCheck } from '@tabler/icons-svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// Add a new verification method by adding an entry here and creating its route.
	// `available` keys off the flags returned by `+page.server.ts` so methods the
	// current account cannot use are hidden automatically.
	const methods = $derived([
		{
			id: 'authenticator',
			label: 'Authenticator app',
			description: 'Enter a 6-digit code from your authenticator app.',
			icon: IconShieldCheck,
			href: '/login/verify-2fa',
			available: data.hasAuthenticator
		},
		{
			id: 'email',
			label: 'Email code',
			description: `Send a 6-digit code to ${data.email ?? 'your email'}.`,
			icon: IconMail,
			href: '/login/verify-email',
			available: data.hasEmail
		}
	]);

	const availableMethods = $derived(methods.filter((method) => method.available));
</script>

<div
	class="flex min-h-[calc(100svh-4rem)] w-full flex-col items-center justify-center gap-6 bg-muted/40 p-6 md:p-10"
>
	<div class="flex w-full max-w-sm flex-col gap-6">
		<div class="flex flex-col items-center gap-2 text-center">
			<IconShieldCheck class="size-8 text-primary" />
			<h1 class="text-2xl font-bold tracking-tight">Choose a Verification Method</h1>
			<p class="text-sm text-muted-foreground">Select how you'd like to verify it's you.</p>
		</div>

		<div class="flex flex-col gap-3">
			{#each availableMethods as method (method.id)}
				{@const MethodIcon = method.icon}
				<a
					href={method.href}
					class="group flex items-center gap-4 rounded-2xl border border-border bg-card p-4 text-left shadow-sm ring-1 ring-foreground/5 transition-colors hover:bg-muted dark:ring-foreground/10"
				>
					<div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
						<MethodIcon class="size-5 text-primary" />
					</div>
					<div class="min-w-0 flex-1">
						<p class="text-sm font-medium">{method.label}</p>
						<p class="text-xs text-muted-foreground">{method.description}</p>
					</div>
					<IconChevronRight
						class="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
					/>
				</a>
			{/each}
		</div>
	</div>
</div>
