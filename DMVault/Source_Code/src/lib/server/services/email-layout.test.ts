import { describe, expect, it } from 'vitest';
import { buildEmailButton, buildEmailLayout, EMAIL_LOGO_URL, escapeHtml } from './email-layout';

describe('escapeHtml', () => {
	it('escapes HTML-significant characters', () => {
		expect(escapeHtml('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
	});
});

describe('buildEmailButton', () => {
	it('renders the brand CTA and escapes the href and label', () => {
		const html = buildEmailButton({ href: 'https://dmv.example.com/?a="b"', label: 'Open <Now>' });
		expect(html).toContain('background-color: #3e4e4f');
		expect(html).toContain('href="https://dmv.example.com/?a=&quot;b&quot;"');
		expect(html).toContain('Open &lt;Now&gt;');
	});
});

describe('buildEmailLayout', () => {
	it('renders the logo, hero, content slot, and footer note', () => {
		const html = buildEmailLayout({
			heroTitle: 'Weekly Deadline Digest',
			heroSubtitle: 'A <strong>summary</strong>',
			content: '<p>Body slot</p>',
			footerNote: 'Automated message — do not reply.',
			siteUrl: 'https://dmv.example.com'
		});
		expect(html).toContain(EMAIL_LOGO_URL);
		expect(html).toContain('Weekly Deadline Digest');
		expect(html).toContain('A <strong>summary</strong>');
		expect(html).toContain('<p>Body slot</p>');
		expect(html).toContain('Automated message — do not reply.');
		expect(html).toContain('DMV IP CONSULTING');
	});

	it('strips the protocol for the footer site label and escapes plain-text params', () => {
		const html = buildEmailLayout({
			heroTitle: 'Reset <b>Password</b>',
			heroSubtitle: '',
			content: '',
			footerNote: '',
			siteUrl: 'https://dmv.example.com'
		});
		expect(html).toContain('href="https://dmv.example.com"');
		expect(html).toContain('>dmv.example.com</a>');
		expect(html).toContain('Reset &lt;b&gt;Password&lt;/b&gt;');
		expect(html).not.toContain('Reset <b>Password</b>');
	});
});
