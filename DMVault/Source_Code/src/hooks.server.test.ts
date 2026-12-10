import type { RequestEvent } from '@sveltejs/kit';
import type { Session } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
	mockedCreateServerClient,
	mockedGetAccountStatus,
	mockedVerifyStepUpCookie,
	mockedConsumeRateLimit,
	mockedRateLimitResponse,
	mockedIsIpBlocked
} = vi.hoisted(() => ({
	mockedCreateServerClient: vi.fn(),
	mockedGetAccountStatus: vi.fn(),
	mockedVerifyStepUpCookie: vi.fn(),
	mockedConsumeRateLimit: vi.fn(),
	mockedRateLimitResponse: vi.fn(),
	mockedIsIpBlocked: vi.fn()
}));

vi.mock('$lib/server/supabase/server', () => ({
	createServerClient: mockedCreateServerClient
}));
vi.mock('$lib/server/services/account-status', () => ({
	getAccountStatus: mockedGetAccountStatus
}));
vi.mock('$lib/server/services/step-up', () => ({
	verifyStepUpCookie: mockedVerifyStepUpCookie
}));
vi.mock('$lib/server/services/blocked-ip', () => ({
	isIpBlocked: mockedIsIpBlocked
}));
vi.mock('$lib/server/services/rate-limit', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/services/rate-limit')>();

	return {
		...actual,
		consumeRateLimit: mockedConsumeRateLimit,
		rateLimitResponse: mockedRateLimitResponse
	};
});

const { handle } = await import('./hooks.server');

const USER_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';

const SESSION = {
	access_token: 'access',
	refresh_token: 'refresh',
	token_type: 'bearer',
	expires_in: 3600,
	expires_at: 9999999999,
	user: { id: USER_ID, email: 'staff@example.com' }
} as unknown as Session;

const ALLOWED_DECISION = {
	allowed: true,
	limit: 600,
	remaining: 599,
	retryAfterSeconds: 0,
	resetAtSeconds: 1_800_000_000
};

function makeSupabase(session: Session | null) {
	const signOut = vi.fn().mockResolvedValue({ error: null });
	const getUser = vi.fn().mockResolvedValue({
		data: { user: session?.user ?? null },
		error: session ? null : { message: 'not authenticated' }
	});
	const getSession = vi.fn().mockResolvedValue({ data: { session } });
	const getAuthenticatorAssuranceLevel = vi.fn().mockResolvedValue({
		data: { nextLevel: 'aal2', currentLevel: 'aal2' }
	});

	return {
		supabase: {
			auth: {
				getUser,
				getSession,
				signOut,
				mfa: { getAuthenticatorAssuranceLevel }
			}
		},
		signOut,
		getSession,
		getAuthenticatorAssuranceLevel
	};
}

interface EventOptions {
	method?: string;
	address?: string;
	addressFails?: boolean;
}

function makeEvent(pathname: string, options: EventOptions = {}) {
	const setHeaders = vi.fn();
	const getClientAddress = vi.fn(() => {
		if (options.addressFails) throw new Error('no address');
		return options.address ?? '::1';
	});

	return {
		url: new URL(`https://dmvault.test${pathname}`),
		request: new Request(`https://dmvault.test${pathname}`, {
			method: options.method ?? 'GET',
			headers: { accept: 'text/html' }
		}),
		getClientAddress,
		setHeaders,
		cookies: {
			getAll: vi.fn(() => []),
			get: vi.fn(),
			set: vi.fn(),
			delete: vi.fn(),
			serialize: vi.fn()
		},
		locals: {}
	} as unknown as RequestEvent;
}

async function run(pathname: string, session: Session | null, options: EventOptions = {}) {
	const event = makeEvent(pathname, options);
	const fake = makeSupabase(session);
	mockedCreateServerClient.mockReturnValue(fake.supabase);
	const resolve = vi.fn().mockResolvedValue(new Response('ok'));

	return { event, fake, resolve, result: handle({ event, resolve }) };
}

beforeEach(() => {
	vi.clearAllMocks();
	mockedGetAccountStatus.mockResolvedValue({ status: 'active', profile: null });
	mockedVerifyStepUpCookie.mockReturnValue(true);
	mockedConsumeRateLimit.mockReturnValue(ALLOWED_DECISION);
	mockedIsIpBlocked.mockResolvedValue(false);
});

describe('handle - rate limiting', () => {
	it('returns the 429 response before resolving the request', async () => {
		const denied = { ...ALLOWED_DECISION, allowed: false, remaining: 0, retryAfterSeconds: 300 };
		mockedConsumeRateLimit.mockReturnValue(denied);
		mockedRateLimitResponse.mockReturnValue(
			new Response('Too many requests', { status: 429, headers: { 'retry-after': '300' } })
		);

		const { resolve, result } = await run('/dashboard', SESSION);
		const response = await result;

		expect(response.status).toBe(429);
		expect(response.headers.get('retry-after')).toBe('300');
		expect(resolve).not.toHaveBeenCalled();
		expect(mockedRateLimitResponse).toHaveBeenCalledWith('/dashboard', denied, 'text/html');
	});

	it('sets the rate-limit headers on an allowed response', async () => {
		const { event, resolve, result } = await run('/dashboard', SESSION);

		await result;

		expect(resolve).toHaveBeenCalledTimes(1);
		expect(event.setHeaders).toHaveBeenCalledWith({
			'X-RateLimit-Limit': '600',
			'X-RateLimit-Remaining': '599',
			'X-RateLimit-Reset': '1800000000'
		});
	});

	it('bypasses SvelteKit internals', async () => {
		const { resolve, result } = await run('/_app/immutable/entry.js', null);

		await result;

		expect(resolve).toHaveBeenCalledTimes(1);
		expect(mockedConsumeRateLimit).not.toHaveBeenCalled();
	});

	it('bypasses cron endpoints', async () => {
		const { resolve, result } = await run('/api/cron/purge-archived', null, {
			method: 'POST'
		});

		await result;

		expect(resolve).toHaveBeenCalledTimes(1);
		expect(mockedConsumeRateLimit).not.toHaveBeenCalled();
	});

	it('keys authenticated requests by user id', async () => {
		await run('/dashboard', SESSION).then(({ result }) => result);

		expect(mockedConsumeRateLimit).toHaveBeenCalledWith(
			'page',
			`user:${USER_ID}`,
			expect.objectContaining({ bucket: 'page' })
		);
	});

	it('keys unauthenticated requests by normalized IP', async () => {
		await run('/login', null, { address: '::1' }).then(({ result }) => result);

		expect(mockedConsumeRateLimit).toHaveBeenCalledWith(
			'auth',
			'ip:127.0.0.1',
			expect.objectContaining({ bucket: 'auth' })
		);
	});

	it('falls back to a shared unknown-IP bucket when the address is unavailable', async () => {
		await run('/login', null, { addressFails: true }).then(({ result }) => result);

		expect(mockedConsumeRateLimit).toHaveBeenCalledWith(
			'auth',
			'ip:unknown',
			expect.objectContaining({ bucket: 'auth' })
		);
	});

	it('fails open when the limiter throws', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		mockedConsumeRateLimit.mockImplementation(() => {
			throw new Error('store unavailable');
		});

		const { resolve, result } = await run('/dashboard', SESSION);

		await expect(result).resolves.toBeInstanceOf(Response);
		expect(resolve).toHaveBeenCalledTimes(1);
		expect(errorSpy).toHaveBeenCalledWith(
			'Rate limiter failed; allowing request:',
			expect.any(Error)
		);

		errorSpy.mockRestore();
	});

	it('reads the session once for the limiter and the route guard', async () => {
		const { fake, result } = await run('/dashboard', SESSION);

		await result;

		expect(fake.getSession).toHaveBeenCalledTimes(1);
	});
});

describe('handle - blocked IPs', () => {
	it('redirects a blocked page request without reading the session', async () => {
		mockedIsIpBlocked.mockResolvedValue(true);
		const { fake, resolve, result } = await run('/dashboard', null);

		await expect(result).rejects.toMatchObject({ status: 303, location: '/blocked' });
		expect(mockedIsIpBlocked).toHaveBeenCalledWith('127.0.0.1');
		expect(fake.getSession).not.toHaveBeenCalled();
		expect(resolve).not.toHaveBeenCalled();
	});

	it('returns a JSON 403 for a blocked API request', async () => {
		mockedIsIpBlocked.mockResolvedValue(true);
		const { resolve, result } = await run('/api/search', null);

		const response = await result;

		expect(response.status).toBe(403);
		expect(response.headers.get('cache-control')).toBe('no-store');
		await expect(response.json()).resolves.toEqual({ error: 'This IP is blocked' });
		expect(resolve).not.toHaveBeenCalled();
	});

	it('leaves the blocked page and static assets reachable', async () => {
		mockedIsIpBlocked.mockResolvedValue(true);

		const blockedPage = await run('/blocked', null);
		await expect(blockedPage.result).resolves.toBeInstanceOf(Response);
		expect(blockedPage.resolve).toHaveBeenCalledTimes(1);

		const asset = await run('/logo.png', null);
		await expect(asset.result).resolves.toBeInstanceOf(Response);
		expect(asset.resolve).toHaveBeenCalledTimes(1);
	});

	it('fails open when the client address is unavailable', async () => {
		mockedIsIpBlocked.mockResolvedValue(true);
		const { resolve, result } = await run('/', null, { addressFails: true });

		await expect(result).resolves.toBeInstanceOf(Response);
		expect(mockedIsIpBlocked).not.toHaveBeenCalled();
		expect(resolve).toHaveBeenCalledTimes(1);
	});

	it('fails open when the denylist lookup throws', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		mockedIsIpBlocked.mockRejectedValue(new Error('store unavailable'));
		const { resolve, result } = await run('/', null);

		await expect(result).resolves.toBeInstanceOf(Response);
		expect(resolve).toHaveBeenCalledTimes(1);
		expect(errorSpy).toHaveBeenCalledWith(
			'Blocked-IP check failed; allowing request:',
			expect.any(Error)
		);
		errorSpy.mockRestore();
	});
});

describe('handle - archived accounts', () => {
	it('redirects unauthenticated protected requests to /login', async () => {
		const { resolve, result } = await run('/dashboard', null);

		await expect(result).rejects.toMatchObject({ status: 303, location: '/login' });
		expect(resolve).not.toHaveBeenCalled();
	});

	it('signs out an archived session before the MFA gate on protected routes', async () => {
		mockedGetAccountStatus.mockResolvedValue({ status: 'archived', profile: null });
		const { fake, resolve, result } = await run('/dashboard', SESSION);

		await expect(result).rejects.toMatchObject({ status: 303, location: '/login' });
		expect(fake.signOut).toHaveBeenCalledTimes(1);
		expect(fake.getAuthenticatorAssuranceLevel).not.toHaveBeenCalled();
		expect(resolve).not.toHaveBeenCalled();
	});

	it('sends an archived session on an MFA route back to /login', async () => {
		mockedGetAccountStatus.mockResolvedValue({ status: 'archived', profile: null });
		const { resolve, result } = await run('/login/verify-2fa', SESSION);

		await expect(result).rejects.toMatchObject({ status: 303, location: '/login' });
		expect(resolve).not.toHaveBeenCalled();
	});

	it('lets the login page render after clearing an archived session', async () => {
		mockedGetAccountStatus.mockResolvedValue({ status: 'archived', profile: null });
		const { event, fake, resolve, result } = await run('/login', SESSION);

		await expect(result).resolves.toBeInstanceOf(Response);
		expect(fake.signOut).toHaveBeenCalledTimes(1);
		expect(resolve).toHaveBeenCalledTimes(1);
		expect(event.locals.session).toBeNull();
	});

	it('resolves an active protected request', async () => {
		const { fake, resolve, result } = await run('/dashboard', SESSION);

		await expect(result).resolves.toBeInstanceOf(Response);
		expect(fake.signOut).not.toHaveBeenCalled();
		expect(resolve).toHaveBeenCalledTimes(1);
	});

	it('fails open (and does not sign out) when the status lookup is unavailable', async () => {
		mockedGetAccountStatus.mockResolvedValue({ status: 'unavailable', profile: null });
		const { fake, resolve, result } = await run('/dashboard', SESSION);

		await expect(result).resolves.toBeInstanceOf(Response);
		expect(fake.signOut).not.toHaveBeenCalled();
		expect(resolve).toHaveBeenCalledTimes(1);
	});

	it('evicts an archived session through safeGetSession on an unguarded route', async () => {
		mockedGetAccountStatus.mockResolvedValue({ status: 'archived', profile: null });
		const event = makeEvent('/');
		const fake = makeSupabase(SESSION);
		mockedCreateServerClient.mockReturnValue(fake.supabase);

		let sessionResult: { session: Session | null } | undefined;
		const resolve = vi.fn(async (ev: RequestEvent) => {
			sessionResult = await ev.locals.safeGetSession();
			return new Response('ok');
		});

		await expect(handle({ event, resolve })).resolves.toBeInstanceOf(Response);

		expect(sessionResult).toEqual({ session: null });
		expect(fake.signOut).toHaveBeenCalledTimes(1);
	});

	it('attaches COOP and COEP isolation headers to resolved responses', async () => {
		const { result } = await run('/dashboard', SESSION);
		const response = await result;

		expect(response.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
		expect(response.headers.get('Cross-Origin-Embedder-Policy')).toBe('require-corp');
	});
});
