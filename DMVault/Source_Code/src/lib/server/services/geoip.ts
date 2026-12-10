import { GeoIpResponseSchema, type GeoIpResponse } from '$lib/features/account/types';
import { formatGeoLabel, isPrivateIp } from '$lib/features/account/helpers';

/**
 * GeoIP lookups via ipwho.is. Best-effort by design: private/loopback IPs
 * resolve locally to 'Private network', unresolved public IPs return null,
 * and every request carries a hard timeout so GeoIP never blocks page load.
 */

/** One ipwho.is lookup with a hard timeout. */
async function lookupIp(ip: string, timeoutMs: number): Promise<GeoIpResponse | null> {
	try {
		const res = await fetch(
			`https://ipwho.is/${encodeURIComponent(ip)}?fields=success,city,region,country`,
			{ signal: AbortSignal.timeout(timeoutMs) }
		);
		if (!res.ok) return null;
		const parsed = GeoIpResponseSchema.safeParse(await res.json());
		if (!parsed.success || parsed.data.success === false) return null;
		return parsed.data;
	} catch {
		return null;
	}
}

/** Resolves a single IP to a "City, Country" style label. */
export async function resolveIpLocation(
	ip: string | null | undefined,
	timeoutMs = 2000
): Promise<string | null> {
	if (!ip) return null;
	if (isPrivateIp(ip)) return 'Private network';
	return formatGeoLabel(await lookupIp(ip, timeoutMs));
}

/**
 * Batch variant: resolves each unique public IP at most once, in parallel,
 * returning an ip → label lookup (private IPs included as 'Private network').
 */
export async function resolveIpLocations(
	ips: readonly (string | null | undefined)[],
	timeoutMs = 2000
): Promise<Map<string, string | null>> {
	const unique = [...new Set(ips.filter((ip): ip is string => !!ip))];
	const locations = new Map<string, string | null>();
	await Promise.all(
		unique.map(async (ip) => {
			locations.set(ip, await resolveIpLocation(ip, timeoutMs));
		})
	);
	return locations;
}

export interface BoundedGeoIpOptions {
	/** Max simultaneous lookups (default 10). */
	concurrency?: number;
	/** Max unique IPs enriched; the remainder are omitted (default 200). */
	maxUnique?: number;
	/** Per-lookup hard timeout in ms (default 2000). */
	timeoutMs?: number;
}

/**
 * Export-scale variant: resolves each unique public IP at most once through a
 * fixed-size worker pool, capped at `maxUnique`. Keeps a 10k-row export from
 * fanning out thousands of simultaneous ipwho.is requests (and from running
 * unbounded when every row carries a distinct IP). Missing keys read as null.
 */
export async function resolveIpLocationsBounded(
	ips: readonly (string | null | undefined)[],
	{ concurrency = 10, maxUnique = 200, timeoutMs = 2000 }: BoundedGeoIpOptions = {}
): Promise<Map<string, string | null>> {
	const unique = [...new Set(ips.filter((ip): ip is string => !!ip))].slice(0, maxUnique);
	const locations = new Map<string, string | null>();
	let cursor = 0;

	const poolSize = Math.max(1, Math.min(concurrency, unique.length));
	const workers = Array.from({ length: poolSize }, async () => {
		while (cursor < unique.length) {
			const ip = unique[cursor++];
			locations.set(ip, await resolveIpLocation(ip, timeoutMs));
		}
	});
	await Promise.all(workers);

	return locations;
}
