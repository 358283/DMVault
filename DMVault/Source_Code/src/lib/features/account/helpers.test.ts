import { describe, expect, it } from 'vitest';
import {
	computeProfileChanges,
	formatGeoLabel,
	isPrivateIp,
	isSecurityEvent,
	parseUserAgent,
	severityBadgeClass
} from './helpers';

const CHROME_WIN =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const SAFARI_IPHONE =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const EDGE_MAC =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0';
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0';
const IPAD =
	'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

describe('parseUserAgent', () => {
	it('parses Chrome on Windows as a desktop', () => {
		expect(parseUserAgent(CHROME_WIN)).toEqual({
			browser: 'Chrome 126',
			os: 'Windows',
			deviceType: 'desktop'
		});
	});

	it('parses Safari on iPhone as mobile', () => {
		expect(parseUserAgent(SAFARI_IPHONE)).toEqual({
			browser: 'Safari 17',
			os: 'iOS',
			deviceType: 'mobile'
		});
	});

	it('checks Edge before Chrome (derivative engine)', () => {
		expect(parseUserAgent(EDGE_MAC)).toEqual({
			browser: 'Edge 126',
			os: 'macOS',
			deviceType: 'desktop'
		});
	});

	it('parses Firefox on Linux', () => {
		expect(parseUserAgent(FIREFOX_LINUX)).toEqual({
			browser: 'Firefox 127',
			os: 'Linux',
			deviceType: 'desktop'
		});
	});

	it('detects iPad as a tablet', () => {
		expect(parseUserAgent(IPAD).deviceType).toBe('tablet');
	});

	it('handles null / empty user agents', () => {
		expect(parseUserAgent(null)).toEqual({
			browser: 'Unknown browser',
			os: 'Unknown OS',
			deviceType: 'unknown'
		});
	});

	it('handles garbage strings without throwing', () => {
		const parsed = parseUserAgent('some-custom-agent');
		expect(parsed.browser).toBe('Unknown browser');
		expect(parsed.os).toBe('Unknown OS');
	});
});

describe('isPrivateIp', () => {
	it.each(['127.0.0.1', '10.0.0.5', '192.168.1.20', '172.16.0.1', '172.31.255.254', '::1'])(
		'flags %s as private',
		(ip) => {
			expect(isPrivateIp(ip)).toBe(true);
		}
	);

	it.each(['8.8.8.8', '172.15.0.1', '172.32.0.1', '203.0.113.10'])('flags %s as public', (ip) => {
		expect(isPrivateIp(ip)).toBe(false);
	});

	it('handles null', () => {
		expect(isPrivateIp(null)).toBe(false);
	});
});

describe('formatGeoLabel', () => {
	it('builds "City, Country"', () => {
		expect(formatGeoLabel({ city: 'Seoul', region: 'Seoul', country: 'South Korea' })).toBe(
			'Seoul, South Korea'
		);
	});

	it('falls back to country only', () => {
		expect(formatGeoLabel({ country: 'Philippines' })).toBe('Philippines');
	});

	it('returns null when nothing resolves', () => {
		expect(formatGeoLabel(null)).toBeNull();
		expect(formatGeoLabel({})).toBeNull();
	});
});

describe('isSecurityEvent', () => {
	it('includes the account-page event types', () => {
		for (const type of [
			'Logged In',
			'Login From New IP',
			'Changed Password',
			'Changed 2FA Device',
			'Regenerated Recovery Key',
			'Revoked Other Sessions',
			'Edited Account'
		]) {
			expect(isSecurityEvent(type)).toBe(true);
		}
	});

	it('excludes operational events', () => {
		expect(isSecurityEvent('UPLOAD_FILE')).toBe(false);
		expect(isSecurityEvent('Edited Application')).toBe(false);
	});
});

describe('computeProfileChanges', () => {
	const base = {
		first_name: 'Ada',
		middle_name: null,
		last_name: 'Lovelace',
		contact_number: '+63 912 345 6789'
	};

	it('returns null when nothing changed', () => {
		expect(computeProfileChanges(base, { ...base })).toBeNull();
	});

	it('diffs changed fields with labels, empty → null', () => {
		const changes = computeProfileChanges(base, {
			...base,
			first_name: 'Augusta',
			contact_number: null
		});
		expect(changes).toEqual({
			'First Name': { old: 'Ada', new: 'Augusta' },
			'Contact Number': { old: '+63 912 345 6789', new: null }
		});
	});

	it('treats null and empty string as equal (no phantom diffs)', () => {
		expect(computeProfileChanges(base, { ...base, middle_name: '' as never })).toBeNull();
	});
});

describe('severityBadgeClass', () => {
	it('maps known severities', () => {
		expect(severityBadgeClass('danger')).toContain('red');
		expect(severityBadgeClass('warning')).toContain('amber');
		expect(severityBadgeClass('notice')).toContain('sky');
	});

	it('falls back for neutral/unknown', () => {
		expect(severityBadgeClass('neutral')).toContain('muted');
		expect(severityBadgeClass('whatever')).toContain('muted');
	});
});
