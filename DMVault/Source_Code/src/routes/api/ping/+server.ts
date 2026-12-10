import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * Lightweight liveness probe used by the /system/health auto-poll loop to
 * measure browser → SvelteKit edge round-trip time. Public by design (same
 * as the old system) — it reveals nothing beyond "the server answered".
 */
export const GET: RequestHandler = () => {
	return json(
		{ ok: true, t: Date.now() },
		{ headers: { 'cache-control': 'no-store, no-cache, must-revalidate' } }
	);
};
