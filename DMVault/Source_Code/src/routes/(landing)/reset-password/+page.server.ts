import { resetPasswordSchema } from '$lib/features/auth/types';
import { insertAuditLog } from '$lib/server/services/audit';
import { createServiceClient } from '$lib/server/supabase/admin';
import { formatName } from '$lib/utils/formatter';
import { fail, redirect } from '@sveltejs/kit';
import { message, superValidate } from 'sveltekit-superforms';
import { zod4 as zod } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';

/**
 * Password reset via emailed recovery link. Self-guarded like /setup: the
 * recovery link grants a session, so this page is intentionally absent from
 * both protectedRoutes (MFA is not yet verified for recovery sessions) and
 * authRoutes (a session exists). MFA-enrolled accounts instead pass a local
 * TOTP gate (verifyMfa) that elevates the AAL1 recovery session to AAL2 -
 * a Supabase requirement before the password may be updated.
 */
export const load = (async ({ locals: { supabase, safeGetSession } }) => {
	const { session } = await safeGetSession();
	if (!session) redirect(303, '/login');

	const form = await superValidate(zod(resetPasswordSchema));

	// Recovery-link sessions are AAL1, but Supabase requires AAL2 before an
	// MFA-enrolled account may update its password. Gate on a TOTP challenge
	// (verifyMfa action) first; key material is only loaded once elevated.
	const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
	if (aalData && aalData.nextLevel === 'aal2' && aalData.currentLevel !== 'aal2') {
		return { form, mfaRequired: true, hasRecoveryKey: false, recoveryData: null };
	}

	// Recovery material decides whether the master key can be re-wrapped
	// (preserving file access) or a fresh keypair is the only path.
	const { data: secret } = await supabase
		.schema('api')
		.from('user_secret')
		.select('recovery_encrypted_private_key, recovery_salt, recovery_nonce')
		.eq('user_id', session.user.id)
		.maybeSingle();

	const hasRecoveryKey = !!(
		secret?.recovery_encrypted_private_key &&
		secret?.recovery_salt &&
		secret?.recovery_nonce
	);

	return {
		form,
		mfaRequired: false,
		hasRecoveryKey,
		recoveryData: hasRecoveryKey
			? {
					recovery_encrypted_private_key: secret!.recovery_encrypted_private_key,
					recovery_salt: secret!.recovery_salt,
					recovery_nonce: secret!.recovery_nonce
				}
			: null
	};
}) satisfies PageServerLoad;

/** Maps known auth error codes to user-friendly messages. */
function getPasswordErrorMessage(error: { code?: string; message: string }): string {
	if (error.code === 'same_password') {
		return 'New password must be different from your current password.';
	}
	if (error.message.includes('AAL2')) {
		return 'Two-factor verification is required before resetting your password. Please verify and try again.';
	}
	return `Failed to set password: ${error.message}`;
}

export const actions = {
	/**
	 * Elevates the AAL1 recovery session to AAL2 (TOTP challenge + verify).
	 * Supabase requires AAL2 before an MFA-enrolled account may update its
	 * password, without this gate the resetPassword action fails with
	 * "AAL2 session is required to update email or password". On success the
	 * SSR client persists the refreshed AAL2 token and the page reloads into
	 * the password form.
	 */
	verifyMfa: async ({ request, locals: { supabase, safeGetSession } }) => {
		const { session } = await safeGetSession();
		if (!session) {
			return fail(401, { mfaError: 'Session expired. Please use the reset link again.' });
		}

		const formData = await request.formData();
		const code = formData.get('code')?.toString().trim() ?? '';
		if (!/^\d{6}$/.test(code)) {
			return fail(400, { mfaError: 'Please enter a valid 6-digit code.' });
		}

		const { data: factorsData } = await supabase.auth.mfa.listFactors();
		const factor = factorsData?.totp?.find((f) => f.status === 'verified');
		if (!factor) {
			return fail(400, { mfaError: 'No verified authenticator found for this account.' });
		}

		const { data: challengeData, error: challengeError } = await supabase.auth.mfa.challenge({
			factorId: factor.id
		});
		if (challengeError || !challengeData) {
			console.error('MFA challenge error during password reset:', challengeError);
			return fail(500, { mfaError: 'Failed to start two-factor verification. Please try again.' });
		}

		const { error: verifyError } = await supabase.auth.mfa.verify({
			factorId: factor.id,
			challengeId: challengeData.id,
			code
		});
		if (verifyError) {
			return fail(400, { mfaError: 'Invalid code. Please check and try again.' });
		}

		return { mfaVerified: true };
	},

	resetPassword: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const form = await superValidate(request, zod(resetPasswordSchema));
		if (!form.valid) return fail(400, { form });

		const { session } = await safeGetSession();
		if (!session) {
			return message(form, 'Your session has expired. Please use the reset link again.', {
				status: 401
			});
		}

		// Defense in depth: never attempt the password update while the
		// session still needs AAL2 elevation (the page's verifyMfa gate
		// handles the normal flow).
		const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
		if (aalData && aalData.nextLevel === 'aal2' && aalData.currentLevel !== 'aal2') {
			return message(form, 'Two-factor verification is required before resetting your password.', {
				status: 403
			});
		}

		// 1. Update the auth password - the same password derived the key
		// material client-side, so it unlocks both login and file decryption.
		const { error: passwordError } = await supabase.auth.updateUser({
			password: form.data.password
		});

		if (passwordError) {
			console.error('Password update error:', passwordError);
			return message(form, getPasswordErrorMessage(passwordError), { status: 422 });
		}

		// 2. Persist the key material (RLS own-row write as the recovering user).
		if (form.data.mode === 'recovery') {
			// Master key preserved - re-wrapped under the new password and the
			// recovery key was rotated client-side. public_key stays unchanged.
			const { error: updateError } = await supabase
				.schema('api')
				.from('user_secret')
				.update({
					encrypted_private_key: form.data.encrypted_private_key,
					pk_salt: form.data.pk_salt,
					pk_nonce: form.data.pk_nonce,
					recovery_encrypted_private_key: form.data.recovery_encrypted_private_key,
					recovery_salt: form.data.recovery_salt,
					recovery_nonce: form.data.recovery_nonce,
					recovery_confirmed_at: new Date().toISOString()
				})
				.eq('user_id', session.user.id);

			if (updateError) {
				console.error('Secret update error:', updateError);
				return message(
					form,
					`Password was reset but key re-encryption failed: ${updateError.message}. Please contact an administrator.`,
					{ status: 500 }
				);
			}
		} else {
			// Fresh keypair - upsert the own-row secret (no delete+insert window).
			const { error: upsertError } = await supabase.schema('api').from('user_secret').upsert(
				{
					user_id: session.user.id,
					encrypted_private_key: form.data.encrypted_private_key,
					public_key: form.data.public_key,
					pk_salt: form.data.pk_salt,
					pk_nonce: form.data.pk_nonce,
					recovery_encrypted_private_key: form.data.recovery_encrypted_private_key,
					recovery_salt: form.data.recovery_salt,
					recovery_nonce: form.data.recovery_nonce,
					recovery_confirmed_at: new Date().toISOString()
				},
				{ onConflict: 'user_id' }
			);

			if (upsertError) {
				console.error('Secret upsert error:', upsertError);
				return message(
					form,
					`Password was reset but key setup failed: ${upsertError.message}. Please contact an administrator.`,
					{ status: 500 }
				);
			}

			// The old wrapped DEKs are bound to the retired public key and can
			// never be decrypted again - purge them so file access lists stay
			// truthful. Service role required: authenticated has no DELETE grant.
			const admin = createServiceClient();
			const { error: dekError } = await admin
				.schema('api')
				.from('file_dek')
				.delete()
				.eq('user_id', session.user.id);

			if (dekError) {
				console.error('Failed to purge stale file DEKs after fresh reset:', dekError);
			}
		}

		// 3. A recovery link implies possible compromise - revoke every other
		// session; only this device stays signed in.
		const { error: signOutError } = await supabase.auth.signOut({ scope: 'others' });
		if (signOutError) {
			console.error('Failed to revoke other sessions after password reset:', signOutError);
		}

		// 4. Audit the reset (parity with the account-settings password change).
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
			details: `${actorName} reset their password via recovery link (${
				form.data.mode === 'recovery' ? 'master key preserved' : 'fresh encryption keys'
			}) - other sessions revoked`,
			severityLevel: 'warning',
			ipAddress,
			eventType: 'Changed Password'
		});

		redirect(303, '/dashboard');
	}
} satisfies Actions;
