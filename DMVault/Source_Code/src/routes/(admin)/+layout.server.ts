import { canAccessRoute, getDefaultRoute } from '$lib/constants/navigation';
import { UserSecretSchema } from '$lib/features/files/types';
import { isRootUser } from '$lib/server/queries/users';
import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';

export const load = (async ({ locals: { supabase, safeGetSession, getAccount }, url }) => {
	const { session } = await safeGetSession();
	if (!session) redirect(303, '/login');

	// Reuses the hook's per-request cached lookup (the same row that decided
	// the session is active) instead of issuing a second get_my_profile RPC.
	const { profile } = await getAccount();

	// Effective permission keys for UI gating (RLS remains the enforcement layer).
	const { data: permissions, error: permError } = await supabase
		.schema('api')
		.rpc('get_my_permissions');

	if (permError) console.error('Failed to load user permissions:', permError);

	// View-permission route guard (ported from the old system): a user without
	// the page's `.view` key is redirected to their first permitted page.
	// `url.pathname` is referenced so this load re-runs on every navigation.
	// Fail-open when the RPC errored — a transient failure must not lock out
	// every user, and RLS/RPC checks remain the enforcement layer.
	if (!permError && !canAccessRoute(permissions ?? [], url.pathname)) {
		redirect(303, getDefaultRoute(permissions ?? []));
	}

	const { data: userSecret } = await supabase
		.schema('api')
		.from('user_secret')
		.select(
			'user_id, encrypted_private_key, public_key, pk_salt, pk_nonce, recovery_encrypted_private_key, recovery_salt, recovery_nonce, recovery_confirmed_at'
		)
		.maybeSingle();

	return {
		user: session.user,
		profile: profile ?? null,
		permissions: permissions ?? [],
		// Drives the navbar's "Root Account" label (D8). Fail-closed oracle.
		isRoot: await isRootUser(supabase),
		hasKeys: UserSecretSchema.safeParse(userSecret).success
	};
}) satisfies LayoutServerLoad;
