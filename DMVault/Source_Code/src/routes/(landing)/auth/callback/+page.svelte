<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
	import { Spinner } from '$lib/shadcn/components/ui/spinner';

	const supabase = createBrowserSupabaseClient();

	let error = $state('');

	/**
	 * Landing route for Supabase email links (invite / recovery).
	 *
	 * Tokens arrive either in the URL hash fragment (implicit flow — only
	 * readable client-side) or as a PKCE `?code=` param. Both are exchanged
	 * for a session here, then the user is routed by link type. Server-side
	 * PKCE exchanges (e.g. `resetPasswordForEmail`) land on `/auth/confirm`
	 * instead, which redirects here only for hash-fragment links.
	 */
	function routeByType(type: string | null): void {
		if (type === 'invite') {
			goto('/setup', { replaceState: true });
		} else if (type === 'recovery') {
			goto('/reset-password', { replaceState: true });
		} else {
			goto('/login', { replaceState: true });
		}
	}

	onMount(async () => {
		const hashParams = new URLSearchParams(window.location.hash.substring(1));
		const accessToken = hashParams.get('access_token');
		const refreshToken = hashParams.get('refresh_token');

		if (accessToken && refreshToken) {
			const { error: sessionError } = await supabase.auth.setSession({
				access_token: accessToken,
				refresh_token: refreshToken
			});
			if (sessionError) {
				console.error('Auth callback: Failed to set session:', sessionError.message);
				error = 'Failed to authenticate. Please try the link again.';
				return;
			}
			routeByType(hashParams.get('type'));
			return;
		}

		const searchParams = new URLSearchParams(window.location.search);
		const code = searchParams.get('code');
		if (code) {
			const { error: codeError } = await supabase.auth.exchangeCodeForSession(code);
			if (codeError) {
				console.error('Auth callback: Failed to exchange code:', codeError.message);
				error = 'Failed to authenticate. Please try the link again.';
				return;
			}
			routeByType(searchParams.get('type'));
			return;
		}

		error = 'No authentication tokens found. Please check your link.';
	});
</script>

<div class="flex min-h-screen items-center justify-center">
	<div class="flex flex-col items-center gap-3 text-center">
		{#if error}
			<div class="rounded-lg border border-destructive/30 bg-destructive/10 p-6">
				<p class="text-sm text-destructive">{error}</p>
				<a href="/login" class="mt-4 inline-block text-sm font-medium text-primary underline">
					Go to login
				</a>
			</div>
		{:else}
			<Spinner class="size-8 text-primary" />
			<p class="text-sm text-muted-foreground">Setting up your account…</p>
		{/if}
	</div>
</div>
