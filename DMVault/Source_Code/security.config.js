/**
 * Content-Security-Policy directives shared by SvelteKit and the tests.
 *
 * `script-src` is intentionally free of `unsafe-inline`: SvelteKit adds a
 * per-response nonce (and hashes for prerendered pages) to every inline script
 * it generates. `style-src` keeps `unsafe-inline` because Svelte transitions
 * create inline <style> elements and the app renders dynamic style attributes.
 *
 * @type {NonNullable<NonNullable<import('@sveltejs/kit').Config['kit']>['csp']>['directives']}
 */

/** @returns {string[]} */
function supabaseConnectSources() {
	const raw = process.env.PUBLIC_SUPABASE_URL;
	if (!raw) return ['https://*.supabase.co', 'wss://*.supabase.co'];

	try {
		const url = new URL(raw);
		const wsProtocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
		return [url.origin, `${wsProtocol}//${url.host}`];
	} catch {
		return ['https://*.supabase.co', 'wss://*.supabase.co'];
	}
}

const isDev = process.env.NODE_ENV === 'development';

export const cspDirectives = {
	'default-src': ['self'],
	'script-src': ['self', 'wasm-unsafe-eval', ...(isDev ? ['https://va.vercel-scripts.com'] : [])],
	'script-src-attr': ['none'],
	'style-src': ['self', 'unsafe-inline'],
	'img-src': ['self', 'data:', 'blob:', 'https://flagcdn.com'],
	'font-src': ['self', 'data:'],
	'worker-src': ['self', 'blob:'],
	'connect-src': [
		'self',
		'blob:',
		...supabaseConnectSources(),
		...(isDev ? ['https://va.vercel-scripts.com', 'https://vitals.vercel-insights.com'] : [])
	],
	'frame-src': ['self', 'blob:'],
	'object-src': ['none'],
	'base-uri': ['self'],
	'form-action': ['self'],
	'frame-ancestors': ['none'],
	'manifest-src': ['self'],
	'report-uri': ['/api/csp-report']
};
