import { insertAuditLog } from '$lib/server/services/audit';
import { issueStepUpCookie } from '$lib/server/services/step-up';
import { formatName } from '$lib/utils/formatter';
import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';

export const load = (async ({ locals: { supabase, safeGetSession } }) => {
	const { session } = await safeGetSession();
	if (!session) redirect(303, '/login');

	// If user already has a verified TOTP factor, skip to dashboard
	const { data: factorsData } = await supabase.auth.mfa.listFactors();
	const verifiedTotps = factorsData?.totp ?? [];
	if (verifiedTotps.length > 0) redirect(303, '/dashboard');

	// ponytail: delete stale unverified factors to avoid name conflicts
	const unverifiedTotps =
		factorsData?.all?.filter((f) => f.factor_type === 'totp' && f.status === 'unverified') ?? [];
	for (const factor of unverifiedTotps) {
		await supabase.auth.mfa.unenroll({ factorId: factor.id });
	}

	// Enroll a new TOTP factor
	const { data: enrollData, error: enrollError } = await supabase.auth.mfa.enroll({
		factorType: 'totp',
		friendlyName: 'Authenticator App'
	});

	if (enrollError || !enrollData) {
		console.error('MFA enroll error:', enrollError);
		redirect(303, '/login');
	}

	return {
		factorId: enrollData.id,
		qrCodeUri: enrollData.totp.uri,
		secret: enrollData.totp.secret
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
			return fail(400, { error: 'Invalid code. Please try again.' });
		}

		// Step-up marker: the first-time enrolment just proved possession of a
		// second factor, so the session starts with a fresh governance step-up.
		issueStepUpCookie(session.user.id, cookies, url.protocol === 'https:');

		// Audit log for 2FA setup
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

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} enabled Two-Factor Authentication`,
			severityLevel: 'warning',
			ipAddress,
			eventType: 'Enabled 2FA'
		});

		redirect(303, '/dashboard');
	}
} satisfies Actions;
