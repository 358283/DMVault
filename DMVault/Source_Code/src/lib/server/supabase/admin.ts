import { SUPABASE_SECRET_KEY } from '$env/static/private';
import { PUBLIC_SUPABASE_URL } from '$env/static/public';
import { createClient } from '@supabase/supabase-js';

/**
 * Creates a Supabase client authenticated with the secret key (service_role).
 *
 * SERVER-ONLY: this client bypasses RLS. Never import it from client-side
 * code, and never return its data verbatim to the browser without checks.
 *
 * Use it only for privileged operations that run outside the context of a
 * signed-in user, e.g. the `api.process_failed_login` RPC, which executes with
 * service_role before any session exists. Functions in the `api` schema that
 * require this client are granted to `service_role` exclusively.
 */
export function createServiceClient() {
	return createClient(PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, {
		auth: {
			persistSession: false,
			autoRefreshToken: false,
			detectSessionInUrl: false
		}
	});
}
