import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cspDirectives } from '../../../security.config.js';

interface VercelHeader {
	key: string;
	value: string;
}

interface VercelConfig {
	headers?: Array<{ source: string; headers: VercelHeader[] }>;
}

const vercelConfig = JSON.parse(
	readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8')
) as VercelConfig;

const rootRule = (vercelConfig.headers ?? []).find((rule) => rule.source === '/(.*)');
const wasmRule = (vercelConfig.headers ?? []).find((rule) => rule.source === '/wasm/(.*)');

const vercelHeaders = new Map(
	(rootRule?.headers ?? []).map((header) => [header.key, header.value])
);
const wasmHeaders = new Map((wasmRule?.headers ?? []).map((header) => [header.key, header.value]));

describe('vercel security headers', () => {
	it('sets baseline security headers on every route', () => {
		expect(vercelHeaders.get('X-Content-Type-Options')).toBe('nosniff');
		expect(vercelHeaders.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
		expect(vercelHeaders.get('X-Frame-Options')).toBe('DENY');
		expect(vercelHeaders.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
		expect(vercelHeaders.get('Cross-Origin-Embedder-Policy')).toBe('require-corp');
		expect(vercelHeaders.get('Permissions-Policy')).toContain('camera=()');
		expect(vercelHeaders.get('Permissions-Policy')).toContain('geolocation=()');
		expect(vercelHeaders.get('Permissions-Policy')).toContain('microphone=()');
	});

	it('serves LibreOffice WASM assets with same-origin CORP and immutable caching', () => {
		expect(wasmHeaders.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
		expect(wasmHeaders.get('Cache-Control')).toContain('immutable');
	});

	it('leaves CSP to SvelteKit and HSTS to Vercel', () => {
		expect(vercelHeaders.has('Content-Security-Policy')).toBe(false);
		expect(vercelHeaders.has('Strict-Transport-Security')).toBe(false);
	});
});

describe('csp directives', () => {
	it('allows SvelteKit nonces and WebAssembly without allowing inline scripts', () => {
		const scriptSrc = cspDirectives['script-src'] ?? [];

		expect(scriptSrc).toContain('self');
		expect(scriptSrc).toContain('wasm-unsafe-eval');
		expect(scriptSrc).not.toContain('unsafe-inline');
		expect(cspDirectives['script-src-attr']).toEqual(['none']);
	});

	it('allows the inline styles Svelte transitions require', () => {
		expect(cspDirectives['style-src']).toContain('self');
		expect(cspDirectives['style-src']).toContain('unsafe-inline');
	});

	it('allows external flag images, QR data URLs, workers, and decrypted blobs', () => {
		expect(cspDirectives['img-src']).toContain('https://flagcdn.com');
		expect(cspDirectives['img-src']).toContain('data:');
		expect(cspDirectives['img-src']).toContain('blob:');
		expect(cspDirectives['frame-src']).toContain('blob:');
		expect(cspDirectives['worker-src']).toContain('self');
		expect(cspDirectives['worker-src']).toContain('blob:');
		expect(cspDirectives['connect-src']).toContain('blob:');
	});

	it('allows Supabase over HTTPS and WebSocket', () => {
		const connectSrc = cspDirectives['connect-src'] ?? [];
		const rawSupabaseUrl = process.env.PUBLIC_SUPABASE_URL;

		expect(connectSrc).toContain('self');

		if (rawSupabaseUrl) {
			const url = new URL(rawSupabaseUrl);
			const wsProtocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

			expect(connectSrc).toContain(url.origin);
			expect(connectSrc).toContain(`${wsProtocol}//${url.host}`);
			return;
		}

		expect(connectSrc).toContain('https://*.supabase.co');
		expect(connectSrc).toContain('wss://*.supabase.co');
	});

	it('locks down frames, objects, base URLs, and forms', () => {
		expect(cspDirectives['frame-ancestors']).toEqual(['none']);
		expect(cspDirectives['object-src']).toEqual(['none']);
		expect(cspDirectives['base-uri']).toEqual(['self']);
		expect(cspDirectives['form-action']).toEqual(['self']);
	});

	it('sends violation reports to the local collector', () => {
		expect(cspDirectives['report-uri']).toEqual(['/api/csp-report']);
	});
});
