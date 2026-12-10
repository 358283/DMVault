import devtoolsJson from 'vite-plugin-devtools-json';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import { sveltekit } from '@sveltejs/kit/vite';
import wasm from 'vite-plugin-wasm';

const isolationHeaders = {
	'Cross-Origin-Opener-Policy': 'same-origin',
	'Cross-Origin-Embedder-Policy': 'require-corp',
	'Cross-Origin-Resource-Policy': 'same-origin'
};

/** Ensures Vite-served static assets and worker scripts carry COOP/COEP/CORP before SvelteKit middleware runs. */
function crossOriginIsolationPlugin(): Plugin {
	const applyHeaders = (middlewares: {
		use: (
			fn: (
				req: unknown,
				res: { setHeader: (k: string, v: string) => void },
				next: () => void
			) => void
		) => void;
	}) => {
		middlewares.use((_req, res, next) => {
			for (const [key, value] of Object.entries(isolationHeaders)) {
				res.setHeader(key, value);
			}
			next();
		});
	};

	return {
		name: 'cross-origin-isolation',
		configureServer(server) {
			applyHeaders(server.middlewares);
		},
		configurePreviewServer(server) {
			applyHeaders(server.middlewares);
		}
	};
}

export default defineConfig({
	plugins: [crossOriginIsolationPlugin(), tailwindcss(), sveltekit(), devtoolsJson(), wasm()],
	server: {
		headers: isolationHeaders
	},
	preview: {
		headers: isolationHeaders
	},
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					// scripts/ holds the GitHub Actions runner utilities (integrity scan).
					include: ['src/**/*.{test,spec}.{js,ts}', 'scripts/**/*.test.mjs'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
