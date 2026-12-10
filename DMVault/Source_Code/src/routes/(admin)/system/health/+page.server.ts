import type { PageServerLoad } from './$types';
import { error } from '@sveltejs/kit';
import { fetchSystemHealth } from '$lib/server/queries/system-health';
import { fetchSpeedVitals, fetchWebAnalytics } from '$lib/server/services/vercel-analytics';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission
} from '$lib/server/services/permissions';

const ANALYTICS_WINDOW_DAYS = 7;

export const load = (async ({ depends, locals: { supabase } }) => {
	depends('app:system-health');

	const verdict = await verifyPermission(supabase, 'system.health');
	if (verdict === 'unavailable') throw error(503, PERMISSIONS_UNAVAILABLE_MESSAGE);
	if (verdict === 'denied') {
		throw error(403, 'You do not have permission to view system health.');
	}

	const [health, analytics, vitals] = await Promise.all([
		fetchSystemHealth(supabase),
		fetchWebAnalytics(ANALYTICS_WINDOW_DAYS),
		fetchSpeedVitals(ANALYTICS_WINDOW_DAYS)
	]);

	return {
		health,
		analytics: { ...analytics, vitals }
	};
}) satisfies PageServerLoad;
