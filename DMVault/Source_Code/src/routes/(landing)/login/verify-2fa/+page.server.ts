import { recordSuccessfulLogin } from '$lib/server/services/login-security';
import { issueStepUpCookie } from '$lib/server/services/step-up';
import { formatName } from '$lib/utils/formatter';
import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';

export const load = (async ({ locals: { supabase, safeGetSession } }) => {
	const { session } = await safeGetSession();
	if (!session) redirect(303, '/login');

	// Get assurance level - if already aal2, go to dashboard
	const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
	if (aalData?.currentLevel === 'aal2') redirect(303, '/dashboard');

	// Must have at least one verified factor to be on this page
	const { data: factorsData } = await supabase.auth.mfa.listFactors();
	const verifiedTotps = factorsData?.totp?.filter((f) => f.status === 'verified') ?? [];
	if (verifiedTotps.length === 0) redirect(303, '/login/setup-2fa');

	return {
		factorId: verifiedTotps[0].id
	};
}) satisfies PageServerLoad;

export const actions = {
	verify: async ({
		request,
		locals: { supabase, safeGetSession },
		url,
		cookies,
		getClientAddress
	}) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { error: 'Session expired. Please log in again.' });

		const formData = await request.formData();
		const code = formData.get('code')?.toString().trim() ?? '';
		const factorId = formData.get('factorId')?.toString() ?? '';

		if (!/^\d{6}$/.test(code)) {
			return fail(400, { error: 'Please enter a valid 6-digit code.' });
		}
		if (!z.uuid().safeParse(factorId).success) {
			return fail(400, { error: 'Invalid MFA factor.' });
		}

		const { data: challengeData, error: challengeError } = await supabase.auth.mfa.challenge({
			factorId
		});

		if (challengeError || !challengeData) {
			console.error('MFA challenge error:', challengeError);
			return fail(500, { error: 'Failed to create MFA challenge. Please try again.' });
		}

		const { error: verifyError } = await supabase.auth.mfa.verify({
			factorId,
			challengeId: challengeData.id,
			code
		});

		if (verifyError) {
			return fail(400, { error: 'Invalid code. Please check and try again.' });
		}

		// Step-up marker: a fresh second factor. hooks.server.ts already trusts
		// the native AAL2 elevation, but the RC-3/I5 governance gate needs the
		// issued-at instant — without this, an authenticator-app login could
		// never satisfy a governance step-up.
		issueStepUpCookie(session.user.id, cookies, url.protocol === 'https:');

		// Audit log for 2FA login verification
		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		const { data: profile } = await supabase
			.schema('api')
			.from('user_profiles')
			.select('first_name, middle_name, last_name')
			.eq('user_id', session.user.id)
			.single();

		const actorName = profile
			? formatName(profile.first_name ?? '', profile.middle_name, profile.last_name ?? '')
			: (session.user.email ?? 'Unknown');

		await recordSuccessfulLogin({
			supabase,
			actorId: session.user.id,
			actorName,
			actorEmail: session.user.email ?? null,
			ipAddress,
			details: `${actorName} Logged In (2FA Verified)`,
			siteUrl: url.origin
		});

		redirect(303, '/dashboard');
	}
} satisfies Actions;
