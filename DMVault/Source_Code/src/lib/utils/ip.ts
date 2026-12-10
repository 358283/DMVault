/**
 * Canonicalizes an IP address for comparisons between `getClientAddress()`
 * values and `inet` values returned by Postgres (`host(ip_address)`).
 *
 * Postgres renders IPv4-mapped IPv6 as IPv4 in `host()`, and the app's login
 * and audit paths write loopback as `127.0.0.1`. Applying the same rules here
 * keeps a block match from being dodged by a formatting difference.
 *
 * Full IPv6 zero-compression is intentionally not attempted: Vercel's
 * `x-forwarded-for` values and Postgres `host()` output are already canonical.
 */
export function normalizeIp(ip: string): string {
	let value = ip.trim().toLowerCase();

	if (value.startsWith('[') && value.endsWith(']')) {
		value = value.slice(1, -1);
	}
	if (value.startsWith('::ffff:')) {
		value = value.slice(7);
	}
	if (value === '::1') {
		return '127.0.0.1';
	}

	return value;
}
