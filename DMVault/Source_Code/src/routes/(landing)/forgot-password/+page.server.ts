import { forgotPasswordSchema } from '$lib/features/auth/types';
import { auditEmailInjectionAttempt } from '$lib/server/services/injection-guard';
import { fail } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 as zod } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';

export const load = (async () => {
	return { form: await superValidate(zod(forgotPasswordSchema)) };
}) satisfies PageServerLoad;

export const actions = {
	forgotPassword: async ({ request, url, locals: { supabase }, getClientAddress }) => {
		// Clone before superValidate consumes the body — the raw email is needed
		// for the injection guard (schema-valid emails can never contain markup).
		const rawRequest = request.clone();
		const form = await superValidate(request, zod(forgotPasswordSchema));

		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		if (!form.valid) {
			await auditEmailInjectionAttempt(rawRequest, ipAddress);
			return fail(400, { form });
		}

		// Server-initiated recovery uses PKCE - the code verifier lives in the
		// SSR cookies, so the email link must land on the server-side
		// /auth/confirm endpoint (not the client-side /auth/callback page).
		const { error } = await supabase.auth.resetPasswordForEmail(form.data.email, {
			redirectTo: `${url.origin}/auth/confirm?type=recovery`
		});

		// Always report success, even for unknown emails or provider errors,
		// to prevent account enumeration.
		if (error) {
			console.error('Forgot password error:', error);
		}

		return { form };
	}
} satisfies Actions;
