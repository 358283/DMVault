import {
	StatusComponentSchema,
	StatusIncidentSchema,
	type PlatformStatus,
	type StatusComponent,
	type StatusIncident
} from '$lib/features/system/types';

/**
 * Atlassian Statuspage v2 client — a public standard used by both Vercel and
 * Supabase. Fetches the live summary (status + components) and the last 5
 * resolved/active incidents per platform. All fetches are best-effort with a
 * hard timeout: a status-page outage must never break /system/health.
 *
 * ponytail: If either provider changes their status page URL, only the
 * STATUSPAGES map needs updating.
 */

const STATUSPAGES = {
	vercel: 'https://www.vercel-status.com/api/v2',
	supabase: 'https://status.supabase.com/api/v2'
} as const;

/** Core components shown on the page (mirrors the old system's shortlist). */
const CORE_COMPONENT_IDS: Record<PlatformStatus['platform'], string[]> = {
	vercel: [
		'fk66q26xp7hh',
		'7ckq6xr6nsbv',
		'rxynwj392p81',
		'kgcsn9c73xzf',
		'zr2j7y9kv5hd',
		'3fm17p8bsb40'
	],
	supabase: [
		'yz6pcnlscwpb',
		'fznyj00kpng2',
		'f867wqkvs7ct',
		'mvs609wqrsf7',
		'l3gnd4rfxc2y',
		'43453sylqk7v',
		'022jctfqtj3y'
	]
};

const MAX_INCIDENTS = 5;
const TIMEOUT_MS = 4000;

async function fetchJson(url: string): Promise<unknown | null> {
	const controller = new AbortController();
	const id = setTimeout(() => controller.abort(), TIMEOUT_MS);
	try {
		const res = await fetch(url, { signal: controller.signal });
		if (!res.ok) return null;
		return await res.json();
	} catch {
		return null;
	} finally {
		clearTimeout(id);
	}
}

function parseComponents(raw: unknown, coreIds: string[]): StatusComponent[] {
	if (!Array.isArray(raw)) return [];
	const parsed: StatusComponent[] = [];
	for (const row of raw) {
		const result = StatusComponentSchema.safeParse(row);
		if (result.success && coreIds.includes(result.data.id)) parsed.push(result.data);
	}
	return parsed;
}

function parseIncidents(raw: unknown): StatusIncident[] {
	if (!Array.isArray(raw)) return [];
	const parsed: StatusIncident[] = [];
	for (const row of raw) {
		if (!row || typeof row !== 'object') continue;
		const candidate = {
			id: (row as Record<string, unknown>).id,
			name: (row as Record<string, unknown>).name,
			status: (row as Record<string, unknown>).status,
			impact: (row as Record<string, unknown>).impact,
			created_at: (row as Record<string, unknown>).created_at,
			resolved_at: (row as Record<string, unknown>).resolved_at ?? null
		};
		const result = StatusIncidentSchema.safeParse(candidate);
		if (result.success) parsed.push(result.data);
	}
	// Newest first, capped — enough for "did that upload error coincide with an outage?"
	return parsed
		.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
		.slice(0, MAX_INCIDENTS);
}

export interface PlatformStatusResult {
	status: string;
	indicator: string;
	components: StatusComponent[];
	incidents: StatusIncident[];
	reachable: boolean;
}

export async function fetchPlatformStatus(
	platform: PlatformStatus['platform']
): Promise<PlatformStatusResult> {
	const base = STATUSPAGES[platform];
	const [summary, incidentsRaw] = await Promise.all([
		fetchJson(`${base}/summary.json`),
		fetchJson(`${base}/incidents.json`)
	]);

	if (!summary || typeof summary !== 'object') {
		return {
			status: 'Unable to reach status provider',
			indicator: 'unknown',
			components: [],
			incidents: [],
			reachable: false
		};
	}

	const statusObj = (summary as Record<string, unknown>).status as
		Record<string, unknown> | undefined;

	return {
		status: typeof statusObj?.description === 'string' ? statusObj.description : 'Unknown',
		indicator: typeof statusObj?.indicator === 'string' ? statusObj.indicator : 'unknown',
		components: parseComponents(
			(summary as Record<string, unknown>).components,
			CORE_COMPONENT_IDS[platform]
		),
		incidents: parseIncidents(incidentsRaw),
		reachable: true
	};
}
