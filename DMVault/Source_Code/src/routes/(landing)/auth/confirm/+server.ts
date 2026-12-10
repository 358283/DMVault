import { redirect, type RequestHandler } from '@sveltejs/kit';
import type { EmailOtpType } from '@supabase/supabase-js';

/**
 * Server-side auth confirmation endpoint.
 *
 * Handles two verification mechanisms:
 *
 * 1. **PKCE code exchange** (`?code=...`) — used by SSR-initiated flows like
 *    `resetPasswordForEmail`, where the PKCE code verifier is stored in
 *    cookies by @supabase/ssr and is therefore only reachable server-side.
 *
 * 2. **Token hash verification** (`?token_hash=...&type=...`) — used by
 *    custom email templates that link directly here via
 *    `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`.
 *
 * Implicit/hash-fragment links (`#access_token=...`) never reach the server —
 * the fragment is browser-only — so a request carrying only `type` bounces to
 * the client-side `/auth/callback` page; the browser inherits the fragment
 * across the redirect (standard 3xx fragment inheritance).
 */
export const GET: RequestHandler = async ({ url, locals: { supabase } }) => {
	const code = url.searchParams.get('code');
	const tokenHash = url.searchParams.get('token_hash');
	const type = url.searchParams.get('type');
	const next = url.searchParams.get('next') ?? '/dashboard';

	// --- Flow 1: PKCE code exchange (server-initiated auth flows) ---
	if (code) {
		const { error } = await supabase.auth.exchangeCodeForSession(code);

		if (error) {
			console.error('Auth confirm: Failed to exchange code for session:', error.message);
			redirect(303, '/login?error=auth_failed');
		}

		return routeByType(type, next);
	}

	// --- Flow 2: Token hash verification (custom email templates) ---
	if (tokenHash && type) {
		const { error } = await supabase.auth.verifyOtp({
			token_hash: tokenHash,
			type: type as EmailOtpType
		});

		if (error) {
			console.error('Auth confirm: Failed to verify token hash:', error.message);
			redirect(303, '/login?error=auth_failed');
		}

		return routeByType(type, next);
	}

	// --- Flow 3: Implicit/hash links — hand off to the client-side callback ---
	if (type) {
		redirect(303, `/auth/callback?type=${encodeURIComponent(type)}`);
	}

	console.error('Auth confirm: No code, token_hash, or type found in URL');
	redirect(303, '/login?error=no_code');
};

/** Route the user based on the auth flow type. */
function routeByType(type: string | null, fallback: string): never {
	if (type === 'recovery') {
		redirect(303, '/reset-password');
	} else if (type === 'invite') {
		redirect(303, '/setup');
	} else {
		redirect(303, fallback);
	}
}
