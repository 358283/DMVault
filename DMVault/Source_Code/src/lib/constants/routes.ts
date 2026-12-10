/**
 * Route classifications used by the auth guard in `hooks.server.ts`.
 * All lists are prefix-matched against `url.pathname`.
 */

/** Routes that require an authenticated session. */
export const protectedRoutes = [
	'/dashboard',
	'/application',
	'/client',
	'/files',
	'/new-filing',
	'/forms',
	'/users',
	'/invoices',
	'/reports',
	'/archive',
	'/system',
	'/account'
];

/** Routes that authenticated (and MFA-complete) users are redirected away from. */
export const authRoutes = ['/login'];

/** Routes that require a session but are exempt from MFA enforcement (avoids redirect loops). */
export const mfaRoutes = [
	'/login/setup-2fa',
	'/login/verify-2fa',
	'/login/verify-options',
	'/login/verify-email'
];
