import { PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from '$env/static/public';
import { createServerClient as createClient } from '@supabase/ssr';
import { createClient as createJsClient } from '@supabase/supabase-js';
import type { RequestEvent } from '@sveltejs/kit';

/**
 * Creates a Supabase server client wired to SvelteKit's cookie API.
 *
 * The `setAll` callback updates both the current request (so server load
 * functions see the fresh token) and the outgoing response (so the browser
 * saves it for next time).
 */
export function createServerClient(event: RequestEvent) {
	return createClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
		cookies: {
			getAll: () => event.cookies.getAll(),
			setAll: (cookiesToSet) => {
				cookiesToSet.forEach(({ name, value, options }) => {
					event.cookies.set(name, value, {
						...options,
						path: '/'
					});
				});
			}
		}
	});
}

/**
 * Creates a stateless Supabase client that never reads or writes cookies.
 *
 * Use it to re-verify credentials (e.g. `signInWithPassword` before a
 * password change) without disturbing the caller's session: on the
 * cookie-wired client a password sign-in mints a fresh AAL1 session and
 * overwrites the elevated AAL2 one — after which Supabase rejects
 * `updateUser` for MFA-enrolled users ("AAL2 session is required to update
 * email or password when MFA is enabled").
 */
export function createEphemeralClient() {
	return createJsClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
		auth: {
			persistSession: false,
			autoRefreshToken: false,
			detectSessionInUrl: false
		}
	});
}
