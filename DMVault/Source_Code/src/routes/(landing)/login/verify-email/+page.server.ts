import { createServiceClient } from '$lib/server/supabase/admin';
import { insertAuditLog } from '$lib/server/services/audit';
import { sendLoginCodeEmail } from '$lib/server/services/email';
import { recordSuccessfulLogin } from '$lib/server/services/login-security';
import { issueStepUpCookie } from '$lib/server/services/step-up';
import { formatName } from '$lib/utils/formatter';
import { fail, redirect } from '@sveltejs/kit';
import { createHash, randomInt } from 'node:crypto';
import type { Actions, PageServerLoad } from './$types';

/** Lifetime of an email verification code, in minutes. */
const CODE_TTL_MINUTES = 5;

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

	// If the session is already fully verified, skip the email code step.
	const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
	if (aalData?.currentLevel === 'aal2') redirect(303, '/dashboard');

	return {
		email: session.user.email ? maskEmail(session.user.email) : null
	};
}) satisfies PageServerLoad;

export const actions = {
	sendCode: async ({ locals: { supabase, safeGetSession }, url, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { error: 'Session expired. Please log in again.' });

		const userEmail = session.user.email;
		if (!userEmail) {
			return fail(400, { error: 'No email address is on file for this account.' });
		}

		const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
		const codeHash = createHash('sha256').update(code).digest('hex');

		const { error: issueError } = await createServiceClient()
			.schema('api')
			.rpc('issue_email_otp', { p_user_id: session.user.id, p_code_hash: codeHash });

		if (issueError) {
			if (issueError.message.includes('EMAIL_OTP_RATE_LIMITED')) {
				return fail(429, {
					error: 'A code was sent recently. Please wait a minute and try again.'
				});
			}
			console.error('issue_email_otp failed:', issueError);
			return fail(500, { error: 'Could not issue a verification code. Please try again.' });
		}

		const emailResult = await sendLoginCodeEmail({
			to: userEmail,
			code,
			expiresInMinutes: CODE_TTL_MINUTES,
			siteUrl: url.origin
		});
		if (!emailResult.success) {
			return fail(500, { error: emailResult.error });
		}

		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: 'Email Login Code Sent',
			severityLevel: 'notice',
			ipAddress,
			eventType: 'Email Login Code Sent'
		});

		return { sent: true };
	},

	verifyCode: async ({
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

		if (!/^\d{6}$/.test(code)) {
			return fail(400, { error: 'Please enter a valid 6-digit code.' });
		}

		const codeHash = createHash('sha256').update(code).digest('hex');

		const { data: verified, error: verifyError } = await createServiceClient()
			.schema('api')
			.rpc('verify_email_otp', { p_user_id: session.user.id, p_code_hash: codeHash });

		if (verifyError || verified !== true) {
			return fail(400, { error: 'Invalid or expired code. Please check and try again.' });
		}

		// Step-up marker: a fresh second factor. Accepted by hooks.server.ts
		// alongside real AAL2 and read by the RC-3/I5 governance freshness gate.
		issueStepUpCookie(session.user.id, cookies, url.protocol === 'https:');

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
			details: `${actorName} Logged In (Email Code Verified)`,
			siteUrl: url.origin
		});

		redirect(303, '/dashboard');
	}
} satisfies Actions;
