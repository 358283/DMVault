import { loginSchema } from '$lib/features/auth/types';
import { getAccountStatus } from '$lib/server/services/account-status';
import { insertAuditLog } from '$lib/server/services/audit';
import { auditEmailInjectionAttempt } from '$lib/server/services/injection-guard';
import { createServiceClient } from '$lib/server/supabase/admin';
import { formatName } from '$lib/utils/formatter';
import { fail, redirect } from '@sveltejs/kit';
import { message, superValidate } from 'sveltekit-superforms';
import { zod4 as zod } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';

export const load = (async () => {
	return { form: await superValidate(zod(loginSchema)) };
}) satisfies PageServerLoad;

export const actions = {
	login: async ({ request, locals: { supabase }, getClientAddress }) => {
		// Clone before superValidate consumes the body — the raw email is needed
		// for the injection guard (schema-valid emails can never contain markup).
		const rawRequest = request.clone();
		const form = await superValidate(request, zod(loginSchema));

		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		if (!form.valid) {
			await auditEmailInjectionAttempt(rawRequest, ipAddress);
			return fail(400, { form });
		}

		const email = form.data.email;

		const serviceClient = createServiceClient();

		// 1. Check lockout status: skip signIn if already locked (DoS guard)
		const { data: lockStatus } = await serviceClient
			.schema('api')
			.rpc('pre_check_login_lockout', { p_email: email });

		if (lockStatus?.locked) {
			return message(form, 'Invalid email or password.', { status: 401 });
		}

		// 2. Attempt sign-in via Supabase Auth
		const { error } = await supabase.auth.signInWithPassword({
			email,
			password: form.data.password
		});

		// 3. On success: verify the account is still active, then clear the
		// lockout and proceed to MFA.
		if (!error) {
			// GoTrue's ban (applied when the profile is archived) normally stops
			// this earlier. The check is the fallback for legacy archives or a
			// failed ban call, and it runs before MFA so an archived account is
			// signed back out before it can proceed into the app.
			const account = await getAccountStatus(supabase);

			if (account.status === 'archived') {
				const profile = account.profile;
				const displayName =
					(profile &&
						formatName(profile.first_name ?? '', profile.middle_name, profile.last_name ?? '')) ||
					email;

				await insertAuditLog(serviceClient, {
					// Use the profile id (FK target), not the auth id: a missing
					// profile row must not make the audit insert fail.
					actorId: profile?.user_id ?? null,
					details: `${displayName} attempted to sign in to an archived account`,
					severityLevel: 'warning',
					ipAddress,
					eventType: 'Archived Account Login Blocked'
				});

				try {
					await supabase.auth.signOut();
				} catch (signOutError) {
					console.error('Failed to sign out archived account after blocked login:', signOutError);
				}

				// Same generic response as a bad password: enumeration-safe.
				return message(form, 'Invalid email or password.', { status: 401 });
			}

			// `unavailable` (transport/DB blip) deliberately falls through: the
			// route guard and the RLS has_permission gate are the backstops.
			await serviceClient.schema('api').rpc('reset_login_attempts', { p_email: email });

			// Check MFA assurance level to decide where to redirect
			const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

			if (aalData?.nextLevel === 'aal2') {
				redirect(303, '/login/verify-2fa');
			}

			redirect(303, '/login/setup-2fa');
		}

		// 4. On failure: record attempt, check threshold, write audit log if needed
		await serviceClient.schema('api').rpc('process_failed_login', {
			p_email: email,
			p_ip_address: ipAddress
		});

		// Always generic error: enumeration-safe
		return message(form, 'Invalid email or password.', { status: 401 });
	}
} satisfies Actions;
