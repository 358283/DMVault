/**
 * Static-file extensions that never resolve to an application route.
 *
 * Deliberately excludes `.json`: SvelteKit client navigations use
 * `/…/__data.json`, which must still be treated as an application request
 * (rate limit / IP gate).
 */
const STATIC_EXTENSION =
	/\.(?:css|js|mjs|map|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf|eot|wasm|pdf|zip|mp4|webm|txt|xml)$/i;

/** True when the pathname points at a static asset rather than an app route. */
export function isStaticAssetPath(pathname: string): boolean {
	return STATIC_EXTENSION.test(pathname);
}
