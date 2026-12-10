import { authRoutes, mfaRoutes, protectedRoutes } from '$lib/constants/routes';
import { getAccountStatus, type AccountState } from '$lib/server/services/account-status';
import { isIpBlocked } from '$lib/server/services/blocked-ip';
import {
	buildRateLimitHeaders,
	consumeRateLimit,
	normalizeClientAddress,
	rateLimitResponse,
	resolveRateLimitPolicy
} from '$lib/server/services/rate-limit';
import { createServerClient } from '$lib/server/supabase/server';
import { verifyStepUpCookie } from '$lib/server/services/step-up';
import { isBlockedIpExemptPath } from '$lib/utils/blocked-path';
import type { Session } from '@supabase/supabase-js';
import { type Handle, json, redirect } from '@sveltejs/kit';

/**
 * SvelteKit server hook - runs on **every** server request.
 *
 * ### Auth strategy (two tiers)
 *
 * 1. **Fast path (route guarding)** - reads the JWT from cookies via
 *    `getSession()`. Local operation, zero network overhead; sufficient
 *    for redirect decisions.
 *
 * 2. **Verified path (on-demand)** - `safeGetSession()` calls `getUser()`
 *    which verifies the JWT with the Supabase Auth server, then checks the
 *    account's `is_active` flag. Lazy: only runs when a loader or action
 *    explicitly calls it. Cached per-request so multiple callers trigger a
 *    single round-trip.
 *
 * ### Archived accounts
 *
 * `is_active = false` means the account was archived. An archived user must
 * not keep using a still-valid access token: every guarded route is checked
 * against the profile (and the plain login page is allowed to render after
 * the session is cleared). On a definitive archived verdict the session is
 * signed out globally, which clears this device's cookies and revokes the
 * account's refresh tokens. A failed account-status lookup (`unavailable`) is
 * not treated as archived - it fails open and logs, while the GoTrue ban and
 * the RLS `has_permission` gate remain the enforcement layers.
 *
 * ### Rate limiting
 *
 * A per-instance token bucket runs after the local JWT read and before the
 * account-status/MFA gates. Sessions are keyed by user id, anonymous requests
 * by IP. Unexpected limiter failures fail open and log (throttled).
 *
 * ### Blocked IPs
 *
 * A pre-authentication denylist check runs before the Supabase client and the
 * session read. The active list is cached per instance for 30 seconds (see
 * `$lib/server/services/blocked-ip.ts`). A blocked page request redirects to
 * `/blocked`; a blocked `/api/*` request gets a JSON 403. The check is a soft
 * gate: it does not stop direct Supabase access. Failures fail open (stale
 * cache preferred when available) and log (throttled).
 */
const RATE_LIMIT_LOG_INTERVAL_MS = 60_000;
let lastRateLimitLogAt = 0;
const BLOCKED_IP_LOG_INTERVAL_MS = 60_000;
let lastBlockedIpLogAt = 0;

/** Throttles limiter-failure logging so a broken store cannot spam the logs. */
function logRateLimitFailure(error: unknown): void {
	const now = Date.now();
	if (now - lastRateLimitLogAt < RATE_LIMIT_LOG_INTERVAL_MS) return;
	lastRateLimitLogAt = now;
	console.error('Rate limiter failed; allowing request:', error);
}

/** Throttles blocked-IP check logging so a broken lookup cannot spam the logs. */
function logBlockedIpFailure(error: unknown): void {
	const now = Date.now();
	if (now - lastBlockedIpLogAt < BLOCKED_IP_LOG_INTERVAL_MS) return;
	lastBlockedIpLogAt = now;
	console.error('Blocked-IP check failed; allowing request:', error);
}

export const handle: Handle = async ({ event, resolve }) => {
	const { pathname } = event.url;

	// Skip auth entirely for static assets and SvelteKit internals
	if (pathname.startsWith('/_app') || pathname === '/favicon.ico') {
		return resolve(event);
	}

	// ── 1. IP denylist (soft gate; see blocked-ip.ts) ──
	// Runs before the Supabase client and session read: a blocked request
	// costs one in-memory lookup. Any failure fails open.
	if (!isBlockedIpExemptPath(pathname)) {
		let address: string | null = null;
		try {
			address = normalizeClientAddress(event.getClientAddress());
		} catch {
			// Adapters without client-address support cannot be checked.
		}

		if (address) {
			let blocked = false;
			try {
				blocked = await isIpBlocked(address);
			} catch (blockedIpError) {
				logBlockedIpFailure(blockedIpError);
			}

			// `redirect()` throws, so it must stay outside the try/catch above.
			if (blocked) {
				if (pathname.startsWith('/api/')) {
					return json(
						{ error: 'This IP is blocked' },
						{ status: 403, headers: { 'cache-control': 'no-store' } }
					);
				}
				redirect(303, '/blocked');
			}
		}
	}

	// ── 2. Build the server client (reads & writes cookies) ──
	const supabase = createServerClient(event);
	event.locals.supabase = supabase;

	// ── 3. Fast JWT check (local only, no network call) ──
	// Shared by the rate limiter (subject keying) and the route guard below.
	const {
		data: { session: localSession }
	} = await supabase.auth.getSession();

	// ── 4. Per-instance flood gate (see rate-limit.ts for the caveat) ──
	// Runs before the archived-account lookup and MFA gate. Any unexpected
	// limiter failure fails open so a broken store cannot take the app down.
	const policy = resolveRateLimitPolicy(pathname, event.request.method);

	if (policy) {
		try {
			let subject: string;

			if (localSession) {
				// Keying by user avoids one office NAT exhausting the team budget.
				subject = `user:${localSession.user.id}`;
			} else {
				let address = 'unknown';
				try {
					address = normalizeClientAddress(event.getClientAddress());
				} catch {
					// Adapters without client-address support share one bucket.
				}
				subject = `ip:${address}`;
			}

			const decision = consumeRateLimit(policy.bucket, subject, policy);

			if (!decision.allowed) {
				return rateLimitResponse(pathname, decision, event.request.headers.get('accept'));
			}

			event.setHeaders(buildRateLimitHeaders(decision));
		} catch (rateLimitError) {
			logRateLimitFailure(rateLimitError);
		}
	}

	// ── 5. Lazy, cached account-status lookup ──
	// The admin layout reuses this instead of issuing a second get_my_profile
	// call, so page loads pay no extra round-trip for the archived check.
	let cachedAccount: Promise<AccountState> | null = null;
	const getAccount = () => (cachedAccount ??= getAccountStatus(supabase));
	event.locals.getAccount = getAccount;

	/** Clears an archived session (cookies + the account's refresh tokens). */
	const signOutArchivedSession = async (): Promise<void> => {
		try {
			// `global` (the default) revokes every refresh token for the account,
			// so other devices cannot keep refreshing either.
			await supabase.auth.signOut();
		} catch (signOutError) {
			console.error('Failed to sign out archived account:', signOutError);
		}
		event.locals.session = null;
	};

	// ── 6. Lazy, cached safeGetSession helper ──
	let cachedSession: { session: Session | null } | null = null;

	event.locals.safeGetSession = async () => {
		if (cachedSession) return cachedSession;

		const UNAUTHENTICATED = { session: null };

		// Verify the token with the Auth server (network call)
		const {
			data: { user },
			error
		} = await supabase.auth.getUser();

		if (error || !user) {
			cachedSession = UNAUTHENTICATED;
			return UNAUTHENTICATED;
		}

		// Only if valid, retrieve the session (which contains the tokens)
		const {
			data: { session }
		} = await supabase.auth.getSession();

		if (!session) {
			cachedSession = UNAUTHENTICATED;
			return UNAUTHENTICATED;
		}

		// Override the insecure user proxy inside the session with the verified user object
		session.user = user;

		// An archived account is unauthenticated even while its access token is
		// still valid. The cached check is shared with the route guard below.
		const account = await getAccount();
		if (account.status === 'archived') {
			await signOutArchivedSession();
			cachedSession = UNAUTHENTICATED;
			return UNAUTHENTICATED;
		}

		cachedSession = { session };
		event.locals.session = session;
		return cachedSession;
	};

	// ── 7. Route guard using the local JWT fetched above ──
	const isProtected = protectedRoutes.some((route) => pathname.startsWith(route));
	const isAuthRoute = authRoutes.some((route) => pathname.startsWith(route));
	const isMfaRoute = mfaRoutes.some((route) => pathname.startsWith(route));

	// ── 7b. Archived-account block (before MFA / redirect decisions) ──
	// A definitive archived verdict signs the user out and sends them back to
	// the login page. The plain login page itself is allowed to render (with
	// the cookies already cleared) so there is no /login <-> /dashboard loop.
	let blockedArchivedSession = false;
	if (localSession && (isProtected || isMfaRoute || isAuthRoute)) {
		const account = await getAccount();
		if (account.status === 'archived') {
			blockedArchivedSession = true;
			await signOutArchivedSession();
			if (!(isAuthRoute && !isMfaRoute)) {
				redirect(303, '/login');
			}
		}
	}

	// Redirect unauthenticated users away from protected pages
	if (isProtected && !localSession) {
		redirect(303, '/login');
	}

	// Redirect authenticated users away from auth pages (login)
	// but NOT away from MFA pages (setup-2fa, verify-2fa) which are sub-routes of /login
	if (isAuthRoute && !isMfaRoute && localSession && !blockedArchivedSession) {
		redirect(303, '/dashboard');
	}

	// ── 8. MFA enforcement on protected routes ──
	// ponytail: only check MFA factors if user has a session and wants
	// a protected route. MFA routes themselves are exempt to avoid loops.
	if (isProtected && localSession && !isMfaRoute && !blockedArchivedSession) {
		// Alternative second-factor step-up: a valid signed cookie counts as
		// second-factor-satisfied, so we skip the native TOTP/AAL2 gate.
		const satisfiedViaStepUp = verifyStepUpCookie(localSession.user.id, event.cookies);

		if (!satisfiedViaStepUp) {
			const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

			if (aalData) {
				if (aalData.nextLevel === 'aal2' && aalData.currentLevel !== 'aal2') {
					// Has enrolled factors but session not yet elevated, so verify
					redirect(303, '/login/verify-2fa');
				}
				if (aalData.nextLevel === 'aal1' && aalData.currentLevel === 'aal1') {
					// No factors enrolled, so must set up 2FA
					redirect(303, '/login/setup-2fa');
				}
			}
		}
	}

	// ── 9. Resolve the request ──
	// safeGetSession() is intentionally NOT called here; loaders/actions
	// invoke it explicitly to avoid auth server round-trips on preloads.
	const response = await resolve(event, {
		filterSerializedResponseHeaders(name) {
			return name === 'content-range' || name === 'x-supabase-api-version';
		}
	});
	// Ensure SvelteKit SSR responses carry COOP/COEP in local dev/preview as well as Vercel.
	response.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
	response.headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
	return response;
};
