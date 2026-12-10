import { describe, expect, it } from 'vitest';
import { isBlockedIpExemptPath } from './blocked-path';

describe('isBlockedIpExemptPath', () => {
	it.each([
		'/blocked',
		'/blocked/__data.json',
		'/_app/immutable/entry.js',
		'/favicon.ico',
		'/robots.txt',
		'/logo.png',
		'/api/cron/purge-archived'
	])('exempts %s', (pathname) => {
		expect(isBlockedIpExemptPath(pathname)).toBe(true);
	});

	it.each(['/dashboard', '/login', '/audit-logs', '/api/search'])(
		'does not exempt %s',
		(pathname) => {
			expect(isBlockedIpExemptPath(pathname)).toBe(false);
		}
	);
});
