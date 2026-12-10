import type { SupabaseClient } from '@supabase/supabase-js';
import {
	CompanySettingsHistorySchema,
	CompanySettingsSchema,
	type CompanySettings,
	type CompanySettingsHistoryRow
} from '$lib/features/settings/types';

/** Fetches the singleton company settings row (id = 1). */
export async function fetchCompanySettings(
	supabase: SupabaseClient
): Promise<CompanySettings | null> {
	const { data, error } = await supabase
		.schema('api')
		.from('company_settings')
		.select('*')
		.eq('id', 1)
		.maybeSingle();

	if (error) throw new Error(`Failed to load company settings: ${error.message}`);
	if (!data) return null;

	const parsed = CompanySettingsSchema.safeParse(data);
	if (!parsed.success) throw new Error('Company settings row failed validation.');
	return parsed.data;
}

/**
 * Fetches the company settings change history (newest first) with the
 * changer's profile embedded. RLS gates rows to `settings.view` holders.
 */
export async function fetchCompanySettingsHistory(
	supabase: SupabaseClient
): Promise<CompanySettingsHistoryRow[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('company_settings_history')
		.select('*, user_profiles!left (first_name, middle_name, last_name)')
		.order('changed_at', { ascending: false })
		.limit(100);

	if (error) throw new Error(`Failed to load settings history: ${error.message}`);

	// Resilient row-by-row parsing — one malformed row never blanks the feed.
	return (data ?? [])
		.map((row) => CompanySettingsHistorySchema.safeParse(row))
		.filter((result) => result.success)
		.map((result) => result.data);
}
