import type { Actions, PageServerLoad } from './$types';
import { fail, message, superValidate } from 'sveltekit-superforms';
import { zod4 as zod } from 'sveltekit-superforms/adapters';
import { error, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { SupabaseClient, Session } from '@supabase/supabase-js';
import {
	ChangePasswordSchema,
	RegenerateRecoveryKeySchema,
	UpdateProfileSchema
} from '$lib/features/account/types';
import { computeProfileChanges } from '$lib/features/account/helpers';
import {
	enrichSessions,
	fetchMyActivity,
	fetchMySessions,
	getSessionIdFromJwt
} from '$lib/server/queries/account';
import { insertAuditLog } from '$lib/server/services/audit';
import { createEphemeralClient } from '$lib/server/supabase/server';
import { formatName } from '$lib/utils/formatter';
import { firstMarkupField } from '$lib/utils/input-injection';

/** Display name for audit trails, profile name, falling back to email. */
async function resolveActorName(supabase: SupabaseClient, session: Session): Promise<string> {
	const { data: profile } = await supabase
		.schema('api')
		.from('user_profiles')
		.select('first_name, middle_name, last_name')
		.eq('user_id', session.user.id)
		.single();

	return profile
		? formatName(profile.first_name ?? '', profile.middle_name, profile.last_name ?? '')
		: (session.user.email ?? 'Unknown');
}

function clientIp(getClientAddress: () => string): string {
	const ip = getClientAddress();
	return ip === '::1' ? '127.0.0.1' : ip;
}

export const load = (async ({ locals: { supabase, safeGetSession }, parent }) => {
	const { session } = await safeGetSession();
	if (!session) redirect(303, '/login');

	const { profile, isRoot } = await parent();

	// Key material is needed client-side for the password re-wrap and the
	// recovery-key regeneration WASM calls.
	const { data: userSecret, error: secretError } = await supabase
		.schema('api')
		.from('user_secret')
		.select(
			'encrypted_private_key, pk_salt, pk_nonce, recovery_encrypted_private_key, recovery_confirmed_at'
		)
		.eq('user_id', session.user.id)
		.maybeSingle();

	if (secretError) {
		console.error('Failed to fetch user secret for account settings:', secretError);
		throw error(500, 'Unable to load account security settings.');
	}

	// 2FA enrollment date (AAL2 is enforced by the route guard, so a verified
	// TOTP factor is guaranteed on this page).
	const { data: factors } = await supabase.auth.mfa.listFactors();
	const verifiedTotp = (factors?.totp ?? []).filter((f) => f.status === 'verified');
	const mfaEnrolledAt = verifiedTotp.map((f) => f.created_at).sort()[0] ?? null;

	// Sessions + personal audit trail, degrade gracefully (page still renders
	// profile + security actions even if feed read fails).
	let sessions: Awaited<ReturnType<typeof enrichSessions>> = [];
	try {
		const raw = await fetchMySessions(supabase);
		sessions = await enrichSessions(raw, getSessionIdFromJwt(session.access_token));
	} catch (e) {
		console.error('Session listing unavailable:', e);
	}

	let activity: Awaited<ReturnType<typeof fetchMyActivity>> = [];
	try {
		activity = await fetchMyActivity(supabase, session.user.id, 25);
	} catch (e) {
		console.error('Account activity unavailable:', e);
	}

	return {
		form: await superValidate(zod(ChangePasswordSchema)),
		profile,
		// Drives the "Root Account" badge instead of the stored System Admin role.
		isRoot,
		userSecret,
		hasRecoveryKey: !!userSecret?.recovery_encrypted_private_key,
		mfaEnrolledAt,
		sessions,
		activity
	};
}) satisfies PageServerLoad;

export const actions = {
	/** Self-service profile edit (name + contact number only — strict allowlist). */
	updateProfile: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Your session has expired. Please log in again.' });

		const formData = await request.formData();
		const parsed = UpdateProfileSchema.safeParse({
			first_name: formData.get('first_name')?.toString() ?? '',
			middle_name: formData.get('middle_name')?.toString().trim() || null,
			last_name: formData.get('last_name')?.toString() ?? '',
			contact_number: formData.get('contact_number')?.toString().trim() || null
		});
		if (!parsed.success) {
			return fail(400, { message: parsed.error.issues[0]?.message ?? 'Invalid profile details.' });
		}

		// Reject HTML/script markup before any database write (defense-in-depth on
		// top of Svelte auto-escaping); mirrors the client / application / users /
		// invoices / new-filing guards.
		const markup = firstMarkupField([
			['first_name', parsed.data.first_name],
			['middle_name', parsed.data.middle_name ?? ''],
			['last_name', parsed.data.last_name],
			['contact_number', parsed.data.contact_number ?? '']
		]);
		if (markup) {
			await insertAuditLog(supabase, {
				actorId: session.user.id,
				details: `${await resolveActorName(supabase, session)} attempted input injection (${markup.kind}) in "${markup.field}": "${markup.snippet}"`,
				severityLevel: 'warning',
				ipAddress: clientIp(getClientAddress),
				eventType: 'Input Injection Attempt'
			});
			return fail(400, { message: `"${markup.field}" contains disallowed HTML/script content.` });
		}

		// Re-read the stored row for the server-computed audit diff.
		const { data: current } = await supabase
			.schema('api')
			.from('user_profiles')
			.select('first_name, middle_name, last_name, contact_number')
			.eq('user_id', session.user.id)
			.single();

		const changes = computeProfileChanges(
			{
				first_name: current?.first_name ?? '',
				middle_name: current?.middle_name ?? null,
				last_name: current?.last_name ?? '',
				contact_number: current?.contact_number ?? null
			},
			parsed.data
		);

		if (!changes) return { profileSaved: true, unchanged: true };

		// RLS own-row update (user_profiles_update allows user_id = auth.uid()).
		const { error: updateError } = await supabase
			.schema('api')
			.from('user_profiles')
			.update(parsed.data)
			.eq('user_id', session.user.id);

		if (updateError) {
			console.error('Profile update failed:', updateError);
			return fail(500, { message: `Failed to update profile: ${updateError.message}` });
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${await resolveActorName(supabase, session)} updated their profile`,
			changes,
			severityLevel: 'notice',
			ipAddress: clientIp(getClientAddress),
			eventType: 'Edited Account'
		});

		return { profileSaved: true, unchanged: false };
	},

	/**
	 * Password change with master-key re-wrap. The client intercepts the post,
	 * runs WASM `re_encrypt_private_key` (verifying the current password
	 * against the stored key), and attaches the re-wrapped payload. The server
	 * re-verifies the current password against Supabase Auth, updates the auth
	 * password, persists the re-wrapped key, then revokes all OTHER sessions —
	 * the current device stays signed in.
	 */
	changePassword: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const form = await superValidate(request, zod(ChangePasswordSchema));
		if (!form.valid) return fail(400, { form });

		const { session } = await safeGetSession();
		if (!session) {
			return message(form, 'Your session has expired. Please log in again.', { status: 401 });
		}
		if (!session.user.email) {
			return message(form, 'Unable to verify your current password for this account.', {
				status: 400
			});
		}

		// Re-verify the current password through a stateless client. On the
		// cookie-wired client this sign-in would mint a fresh AAL1 session and
		// overwrite the elevated AAL2 one — the updateUser below would then
		// fail for MFA-enrolled accounts ("AAL2 session is required...").
		const { error: verifyError } = await createEphemeralClient().auth.signInWithPassword({
			email: session.user.email,
			password: form.data.current_password
		});
		if (verifyError) {
			return message(form, 'Current password is incorrect.', { status: 400 });
		}

		const { error: updatePasswordError } = await supabase.auth.updateUser({
			password: form.data.new_password
		});
		if (updatePasswordError) {
			console.error('Failed to update auth password:', updatePasswordError);
			return message(form, `Failed to update password: ${updatePasswordError.message}`, {
				status: 500
			});
		}

		// RLS own-row update of the re-wrapped master key.
		const { error: updateSecretError } = await supabase
			.schema('api')
			.from('user_secret')
			.update({
				encrypted_private_key: form.data.encrypted_private_key,
				pk_salt: form.data.pk_salt,
				pk_nonce: form.data.pk_nonce
			})
			.eq('user_id', session.user.id);

		if (updateSecretError) {
			console.error('Failed to update user secret after password change:', updateSecretError);
			return message(
				form,
				`Password updated, but key re-wrap save failed: ${updateSecretError.message}. Use your recovery key to regain file access.`,
				{ status: 500 }
			);
		}

		// Modern flow: keep this device signed in, revoke every other session.
		const { error: signOutError } = await supabase.auth.signOut({ scope: 'others' });
		if (signOutError) {
			console.error('Failed to revoke other sessions after password change:', signOutError);
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${await resolveActorName(supabase, session)} changed their password (other sessions revoked)`,
			severityLevel: 'warning',
			ipAddress: clientIp(getClientAddress),
			eventType: 'Changed Password'
		});

		return message(
			form,
			'Password changed. Other devices were signed out - this device stays signed in.'
		);
	},

	/** Starts TOTP re-enrollment: clears stale unverified factors, enrolls anew. */
	enrollMfa: async ({ locals: { supabase, safeGetSession } }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { error: 'Session expired.' });

		// ponytail: delete stale unverified factors to avoid friendly-name conflicts
		const { data: factorsData } = await supabase.auth.mfa.listFactors();
		const unverifiedTotps =
			factorsData?.all?.filter((f) => f.factor_type === 'totp' && f.status === 'unverified') ?? [];
		for (const factor of unverifiedTotps) {
			await supabase.auth.mfa.unenroll({ factorId: factor.id });
		}

		// Supabase enforces a unique friendly name per user. The current device is
		// still a *verified* factor named "Authenticator App" (removed only after
		// the replacement is confirmed), so a re-enroll with the same name would
		// fail with mfa_factor_name_conflict. Use a timestamped, always-unique name
		// (the name is not surfaced in the UI — the card uses created_at).
		const { data: enrollData, error: enrollError } = await supabase.auth.mfa.enroll({
			factorType: 'totp',
			friendlyName: `Authenticator App (${new Date().toISOString()})`
		});

		if (enrollError || !enrollData) {
			console.error('MFA re-enroll error:', enrollError);
			return fail(500, { error: 'Failed to start re-enrollment.' });
		}

		return {
			enrollData: {
				factorId: enrollData.id,
				qrCodeUri: enrollData.totp.uri,
				secret: enrollData.totp.secret
			}
		};
	},

	/** Verifies the new TOTP factor, then unenrolls the previous device(s). */
	verifyMfa: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { error: 'Session expired.' });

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
			return fail(500, { error: 'Failed to create MFA challenge.' });
		}

		const { error: verifyError } = await supabase.auth.mfa.verify({
			factorId,
			challengeId: challengeData.id,
			code
		});
		if (verifyError) {
			return fail(400, { error: 'Invalid code. Please check and try again.' });
		}

		// Keep only the newly verified factor.
		const { data: factorsData } = await supabase.auth.mfa.listFactors();
		const oldFactors = factorsData?.totp?.filter((f) => f.id !== factorId) ?? [];
		for (const old of oldFactors) {
			await supabase.auth.mfa.unenroll({ factorId: old.id });
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${await resolveActorName(supabase, session)} changed 2FA authenticator device`,
			severityLevel: 'warning',
			ipAddress: clientIp(getClientAddress),
			eventType: 'Changed 2FA Device'
		});

		return { mfaUpdated: true };
	},

	/** Persists a regenerated recovery key (payload produced client-side via WASM). */
	regenerateRecoveryKey: async ({
		request,
		locals: { supabase, safeGetSession },
		getClientAddress
	}) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { recoveryError: 'Session expired.' });

		const formData = await request.formData();
		const parsed = RegenerateRecoveryKeySchema.safeParse({
			recovery_encrypted_private_key:
				formData.get('recovery_encrypted_private_key')?.toString() ?? '',
			recovery_salt: formData.get('recovery_salt')?.toString() ?? '',
			recovery_nonce: formData.get('recovery_nonce')?.toString() ?? ''
		});
		if (!parsed.success) return fail(400, { recoveryError: 'Invalid recovery key payload.' });

		// RLS own-row update.
		const { error: updateError } = await supabase
			.schema('api')
			.from('user_secret')
			.update(parsed.data)
			.eq('user_id', session.user.id);

		if (updateError) {
			console.error('Failed to save regenerated recovery key:', updateError);
			return fail(500, { recoveryError: 'Failed to save the recovery key. Please try again.' });
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${await resolveActorName(supabase, session)} regenerated their recovery key`,
			severityLevel: 'warning',
			ipAddress: clientIp(getClientAddress),
			eventType: 'Regenerated Recovery Key'
		});

		return { recoverySaved: true };
	},

	/** Revokes every session except the current one. */
	revokeOtherSessions: async ({ locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Session expired.' });

		const { error: signOutError } = await supabase.auth.signOut({ scope: 'others' });
		if (signOutError) {
			console.error('Failed to revoke other sessions:', signOutError);
			return fail(500, { message: `Failed to revoke sessions: ${signOutError.message}` });
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${await resolveActorName(supabase, session)} revoked all other sessions`,
			severityLevel: 'warning',
			ipAddress: clientIp(getClientAddress),
			eventType: 'Revoked Other Sessions'
		});

		return { sessionsRevoked: true };
	}
} satisfies Actions;
