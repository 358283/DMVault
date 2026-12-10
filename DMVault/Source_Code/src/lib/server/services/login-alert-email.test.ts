import { describe, expect, it } from 'vitest';
import {
	buildNewIpLoginEmailHtml,
	buildNewIpLoginEmailText,
	NEW_IP_LOGIN_EMAIL_SUBJECT
} from './login-alert-email';

const BASE = {
	recipientName: 'Ada Lovelace',
	ipAddress: '203.0.113.10',
	previousIp: '198.51.100.5',
	siteUrl: 'https://dmv.example.com'
};

describe('new-IP login alert email', () => {
	it('exposes a security-alert subject', () => {
		expect(NEW_IP_LOGIN_EMAIL_SUBJECT).toContain('new IP address');
	});

	it('renders both IPs, the settings link, and an escaped recipient name', () => {
		const html = buildNewIpLoginEmailHtml({ ...BASE, recipientName: 'Ada <Admin>' });

		expect(html).toContain('203.0.113.10');
		expect(html).toContain('198.51.100.5');
		expect(html).toContain('Ada &lt;Admin&gt;');
		expect(html).not.toContain('Ada <Admin>');
		expect(html).toContain('https://dmv.example.com/account/settings');
	});

	it('labels a missing previous IP as Unknown', () => {
		const html = buildNewIpLoginEmailHtml({ ...BASE, previousIp: null });

		expect(html).toContain('Unknown');
	});

	it('renders a plain-text twin with the same details', () => {
		const text = buildNewIpLoginEmailText(BASE);

		expect(text).toContain('Current IP address: 203.0.113.10');
		expect(text).toContain('Previous IP address: 198.51.100.5');
		expect(text).toContain('https://dmv.example.com/account/settings');
	});
});
