import type { SupabaseClient } from '@supabase/supabase-js';
import {
	DashboardApplicationStatsSchema,
	DashboardRevenueStatsSchema,
	type DashboardApplicationStats,
	type DashboardRevenueStats
} from '$lib/features/dashboard/types';

const DEFAULT_APPLICATION_STATS: DashboardApplicationStats = {
	new_this_month: [],
	active_portfolio: [],
	weekly_deadlines: [],
	cases: []
};

const DEFAULT_REVENUE_STATS: DashboardRevenueStats = {
	monthly_total: 0,
	prev_month_total: 0,
	daily_earnings: [],
	peak_day: { date: null, total: 0 }
};

/**
 * Fetches dashboard application statistics via the api.get_dashboard_application_stats RPC.
 * Performs strict Zod parsing on the returned payload.
 */
export async function fetchDashboardApplicationStats(
	supabase: SupabaseClient
): Promise<DashboardApplicationStats> {
	try {
		const { data, error } = await supabase.schema('api').rpc('get_dashboard_application_stats');

		if (error) {
			console.error('Failed to fetch dashboard application stats:', error);
			return DEFAULT_APPLICATION_STATS;
		}

		const parsed = DashboardApplicationStatsSchema.safeParse(data);
		if (!parsed.success) {
			console.error(
				'Invalid dashboard application stats payload:',
				JSON.stringify(parsed.error.issues[0] ?? {})
			);
			return DEFAULT_APPLICATION_STATS;
		}

		return parsed.data;
	} catch (err) {
		console.error('Unhandled exception in fetchDashboardApplicationStats:', err);
		return DEFAULT_APPLICATION_STATS;
	}
}

/**
 * Fetches dashboard revenue statistics via the api.get_dashboard_revenue_stats RPC.
 * Performs strict Zod parsing on the returned payload.
 */
export async function fetchDashboardRevenueStats(
	supabase: SupabaseClient
): Promise<DashboardRevenueStats> {
	try {
		const { data, error } = await supabase.schema('api').rpc('get_dashboard_revenue_stats');

		if (error) {
			console.error('Failed to fetch dashboard revenue stats:', error);
			return DEFAULT_REVENUE_STATS;
		}

		const parsed = DashboardRevenueStatsSchema.safeParse(data);
		if (!parsed.success) {
			console.error(
				'Invalid dashboard revenue stats payload:',
				JSON.stringify(parsed.error.issues[0] ?? {})
			);
			return DEFAULT_REVENUE_STATS;
		}

		return parsed.data;
	} catch (err) {
		console.error('Unhandled exception in fetchDashboardRevenueStats:', err);
		return DEFAULT_REVENUE_STATS;
	}
}
