import { clearStepUpCookie } from '$lib/server/services/step-up';
import { fail, redirect, type Actions } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/**
 * Logout is a form action, NOT a +server.ts endpoint. `use:enhance` expects
 * an ActionResult; an endpoint that throws redirect makes fetch follow to the
 * target HTML page, which then fails JSON parsing ("Unexpected token '<'").
 * Actions serialize redirects properly, so enhance can navigate client-side.
 */

// GET must never sign anyone out (state change requires POST, CSRF-safe).
export const load: PageServerLoad = async () => {
	redirect(303, '/dashboard');
};

export const actions = {
	default: async ({ locals: { supabase }, cookies }) => {
		const { error } = await supabase.auth.signOut();
		if (error) {
			console.error('Sign-out failed:', error);
			return fail(500, { message: 'Sign-out failed. Please try again.' });
		}
		clearStepUpCookie(cookies);
		redirect(303, '/login');
	}
} satisfies Actions;
