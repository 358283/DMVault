import { PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from '$env/static/public';
import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | undefined;

/**
 * Browser Supabase client (publishable key, cookie session). Used by the
 * zero-knowledge file pipeline: ciphertext goes straight from the browser to
 * Storage/PostgREST under the caller's own JWT — RLS is the gatekeeper.
 * Singleton: one client per tab.
 */
export function createBrowserSupabaseClient(): SupabaseClient {
	client ??= createBrowserClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_PUBLISHABLE_KEY);
	return client;
}
