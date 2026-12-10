import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

function maskEmail(email: string): string {
	const at = email.indexOf('@');
	if (at <= 0) return email;
	const local = email.slice(0, at);
	const visible = local.slice(0, Math.min(2, local.length));
	return `${visible}${'*'.repeat(Math.max(3, local.length - visible.length))}${email.slice(at)}`;
}

export const load = (async ({ locals: { supabase, safeGetSession } }) => {
	const { session } = await safeGetSession();
	if (!session) redirect(303, '/login');

	// If the session is already fully verified, skip the choice entirely.
	const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
	if (aalData?.currentLevel === 'aal2') redirect(303, '/dashboard');

	const { data: factorsData } = await supabase.auth.mfa.listFactors();
	const verifiedTotps = factorsData?.totp?.filter((f) => f.status === 'verified') ?? [];

	return {
		email: session.user.email ? maskEmail(session.user.email) : null,
		hasAuthenticator: verifiedTotps.length > 0,
		hasEmail: Boolean(session.user.email)
	};
}) satisfies PageServerLoad;
