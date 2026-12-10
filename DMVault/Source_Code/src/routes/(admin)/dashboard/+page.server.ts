import type { PageServerLoad } from './$types';
import {
	fetchDashboardApplicationStats,
	fetchDashboardRevenueStats
} from '$lib/server/queries/dashboard';

export const load: PageServerLoad = async ({ depends, locals: { supabase } }) => {
	depends('db:dashboard');

	const [applicationStats, revenueStats] = await Promise.all([
		fetchDashboardApplicationStats(supabase),
		fetchDashboardRevenueStats(supabase)
	]);

	return {
		applicationStats,
		revenueStats
	};
};
