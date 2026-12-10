import { isStaticAssetPath } from './static-path';

/**
 * Paths that must stay reachable for the blocked page to render (and for
 * infrastructure that is not a browser session).
 *
 * `/blocked` is exempt so the redirect target cannot loop; `/_app` and static
 * files supply the page's CSS/JS; cron endpoints authenticate with a secret
 * instead of a session.
 */
export function isBlockedIpExemptPath(pathname: string): boolean {
	if (pathname === '/blocked' || pathname.startsWith('/blocked/')) return true;
	if (pathname.startsWith('/_app')) return true;
	if (pathname === '/favicon.ico' || pathname === '/robots.txt') return true;
	if (pathname.startsWith('/api/cron')) return true;
	return isStaticAssetPath(pathname);
}
