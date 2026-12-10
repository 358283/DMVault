import { describe, expect, it } from 'vitest';
import {
	sanitizeDocumentFragment,
	sanitizeDocumentHtml,
	sanitizeSvgFragment,
	sanitizeSvgMarkup
} from './sanitize-html';

describe('sanitizeDocumentHtml & sanitizeDocumentFragment', () => {
	it('strips active XSS payloads, unsafe URIs, and dangerous tags', async () => {
		const dirty = [
			'<h1>Patent Specification</h1>',
			'<script>window.pwned = true;</script>',
			'<style>body { display: none; }</style>',
			'<img src="x" onerror="alert(1)">',
			'<iframe srcdoc="<script>alert(1)</script>"></iframe>',
			'<svg onload="alert(1)"><circle cx="5" cy="5" r="5" /></svg>',
			'<a href="javascript:alert(1)">Bad link</a>',
			'<a href="data:text/html,<script>alert(1)</script>">HTML URI</a>',
			'<img src="data:image/svg+xml;base64,PHN2Zy8+">',
			'<p>Safe paragraph</p>',
			'<a href="https://example.com/spec">Reference</a>',
			'<img src="data:image/png;base64,iVBORw0KGgo=" alt="figure">',
			'<table><tbody><tr><td>Claim 1</td></tr></tbody></table>'
		].join('');

		const clean = await sanitizeDocumentHtml(dirty);
		expect(clean).not.toContain('<script');
		expect(clean).not.toContain('<style');
		expect(clean).not.toContain('onerror');
		expect(clean).not.toContain('<iframe');
		expect(clean).not.toContain('onload');
		expect(clean).not.toContain('javascript:');
		expect(clean).not.toContain('data:text/html');
		expect(clean).not.toContain('image/svg+xml');

		expect(clean).toContain('<h1>Patent Specification</h1>');
		expect(clean).toContain('<p>Safe paragraph</p>');
		expect(clean).toContain('<td>Claim 1</td>');
		expect(clean).toContain('data:image/png;base64,iVBORw0KGgo=');
		expect(clean).toContain('target="_blank"');
		expect(clean).toContain('rel="noopener noreferrer"');

		const frag = await sanitizeDocumentFragment(dirty);
		expect(frag.querySelector('script')).toBeNull();
		expect(frag.querySelector('h1')?.textContent).toBe('Patent Specification');
	});
});

describe('sanitizeSvgMarkup & sanitizeSvgFragment', () => {
	it('strips scripts and foreignObject while preserving safe vector elements', async () => {
		const dirtySvg =
			'<svg viewBox="0 0 100 100"><script>alert(1)</script><foreignObject><div>hi</div></foreignObject><rect x="0" y="0" width="50" height="50" onload="alert(1)" /></svg>';

		const clean = await sanitizeSvgMarkup(dirtySvg);
		expect(clean).not.toContain('<script');
		expect(clean).not.toContain('foreignObject');
		expect(clean).not.toContain('onload');
		expect(clean).toContain('<rect');

		const frag = await sanitizeSvgFragment(dirtySvg);
		expect(frag.querySelector('script')).toBeNull();
		expect(frag.querySelector('rect')).not.toBeNull();
	});
});
