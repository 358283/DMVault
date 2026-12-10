import { cspDirectives } from './security.config.js';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	kit: {
		adapter: (await import('@sveltejs/adapter-auto')).default(),
		csp: {
			mode: 'auto',
			directives: cspDirectives
		}
	}
};

export default config;
