import { describe, expect, it } from 'vitest';
import { getSessionIdFromJwt } from './account';

function makeJwt(payload: Record<string, unknown>): string {
	const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
	const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
	return `${header}.${body}.fakesig`;
}

describe('getSessionIdFromJwt', () => {
	it('extracts the session_id claim', () => {
		const token = makeJwt({ session_id: 'b3f1c2a4-1234-4abc-9def-000000000042', sub: 'user' });
		expect(getSessionIdFromJwt(token)).toBe('b3f1c2a4-1234-4abc-9def-000000000042');
	});

	it('returns null when the claim is missing', () => {
		expect(getSessionIdFromJwt(makeJwt({ sub: 'user' }))).toBeNull();
	});

	it('returns null for malformed tokens', () => {
		expect(getSessionIdFromJwt('not-a-jwt')).toBeNull();
		expect(getSessionIdFromJwt('a.b.c')).toBeNull();
		expect(getSessionIdFromJwt('')).toBeNull();
	});

	it('returns null when session_id is not a string', () => {
		expect(getSessionIdFromJwt(makeJwt({ session_id: 42 }))).toBeNull();
	});
});
