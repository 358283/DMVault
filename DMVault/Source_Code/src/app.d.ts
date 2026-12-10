import type { Session, SupabaseClient } from '@supabase/supabase-js';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			supabase: SupabaseClient;
			safeGetSession: () => Promise<{ session: Session | null }>;
			/** Cached per-request caller profile + archive verdict (hooks.server.ts). */
			getAccount: () => Promise<{
				status: 'active' | 'archived' | 'unavailable';
				profile: import('$lib/features/auth/types').UserProfile | null;
			}>;
			session: Session | null;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
