import { setupAccountSchema } from '$lib/features/auth/types';
import { UserSecretSchema } from '$lib/features/files/types';
import { recordSuccessfulLogin } from '$lib/server/services/login-security';
import { formatName } from '$lib/utils/formatter';
import { fail, redirect } from '@sveltejs/kit';
import { message, superValidate } from 'sveltekit-superforms';
import { zod4 as zod } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';

/**
 * First-time setup for invited users. Intentionally absent from both
 * `protectedRoutes` (invitees have no MFA yet — enforcement would bounce them
 * to setup-2fa before a password exists) and `authRoutes` (the invite link
 * grants a session, which would bounce them to /dashboard). This page
 * self-guards via `safeGetSession`.
 */
export const load = (async ({ locals: { supabase, safeGetSession } }) => {
	const { session } = await safeGetSession();
	if (!session) redirect(303, '/login');

	// A fully bootstrapped, recovery-confirmed key record means the invitee
	// already completed setup — send them on.
	const { data: userSecret } = await supabase
		.schema('api')
		.from('user_secret')
		.select(
			'user_id, encrypted_private_key, public_key, pk_salt, pk_nonce, recovery_encrypted_private_key, recovery_salt, recovery_nonce, recovery_confirmed_at'
		)
		.maybeSingle();

	if (UserSecretSchema.safeParse(userSecret).success) redirect(303, '/dashboard');

	return { form: await superValidate(zod(setupAccountSchema)) };
}) satisfies PageServerLoad;

export const actions = {
	setupAccount: async ({
		request,
		locals: { supabase, safeGetSession },
		getClientAddress,
		url
	}) => {
		const form = await superValidate(request, zod(setupAccountSchema));
		if (!form.valid) return fail(400, { form });

		const { session } = await safeGetSession();
		if (!session) {
			return message(form, 'Your session has expired. Please use the invite link again.', {
				status: 401
			});
		}

		// 1. Set the login password — the same password derived the master-key
		// KEK client-side, so it unlocks both login and file decryption.
		const { error: passwordError } = await supabase.auth.updateUser({
			password: form.data.password
		});

		if (passwordError) {
			console.error('Password update error:', passwordError);
			return message(form, `Failed to set password: ${passwordError.message}`, { status: 500 });
		}

		// 2. Persist the encrypted key material (RLS own-row insert as the invited
		// user). `recovery_confirmed_at` is set here because the one-time recovery
		// key was already acknowledged client-side before submission.
		const { error: secretError } = await supabase.schema('api').from('user_secret').insert({
			user_id: session.user.id,
			encrypted_private_key: form.data.encrypted_private_key,
			public_key: form.data.public_key,
			pk_salt: form.data.pk_salt,
			pk_nonce: form.data.pk_nonce,
			recovery_encrypted_private_key: form.data.recovery_encrypted_private_key,
			recovery_salt: form.data.recovery_salt,
			recovery_nonce: form.data.recovery_nonce,
			recovery_confirmed_at: new Date().toISOString()
		});

		if (secretError) {
			console.error('Master key save error:', secretError);
			return message(
				form,
				`Password was set but master key setup failed: ${secretError.message}. Please contact an administrator.`,
				{ status: 500 }
			);
		}

		// 3. Audit the setup completion (parity with the legacy audit trail).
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
			details: `${actorName} completed first-time account setup & logged in`,
			siteUrl: url.origin
		});

		redirect(303, '/login/setup-2fa');
	}
} satisfies Actions;
