import { z } from 'zod';

/** Palette of colors for dynamic invention types */
export const INVENTION_TYPE_COLORS = [
	'oklch(0.55 0.22 260)', // Blue/Indigo
	'oklch(0.65 0.20 180)', // Emerald/Teal
	'oklch(0.70 0.18 80)', // Amber/Gold
	'oklch(0.60 0.22 330)', // Rose/Pink
	'oklch(0.50 0.15 220)', // Purple/Violet
	'oklch(0.60 0.20 140)', // Green
	'oklch(0.65 0.22 30)', // Orange
	'oklch(0.55 0.18 200)' // Cyan
] as const;

export function getInventionTypeColor(index: number): string {
	return INVENTION_TYPE_COLORS[index % INVENTION_TYPE_COLORS.length];
}

/** Formats a date string (YYYY-MM-DD) for display */
export function formatDueDate(dateStr: string | null | undefined): string {
	if (!dateStr) return 'N/A';
	const parts = dateStr.split('-');
	if (parts.length === 3) {
		const year = parseInt(parts[0], 10);
		const month = parseInt(parts[1], 10) - 1;
		const day = parseInt(parts[2], 10);
		const date = new Date(year, month, day);
		if (!isNaN(date.getTime())) {
			return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
		}
	}
	const date = new Date(dateStr);
	if (isNaN(date.getTime())) return dateStr;
	return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// Zod Schemas for Dashboard RPC Outputs

export const InventionTypeCountSchema = z.object({
	type_name: z.string(),
	count: z.number().int().nonnegative()
});

export type InventionTypeCount = z.infer<typeof InventionTypeCountSchema>;

export const WeeklyDeadlineDaySchema = z.object({
	deadline_date: z.string(),
	day_abbr: z.string(),
	full_day: z.string(),
	count: z.number().int().nonnegative(),
	is_today: z.boolean()
});

export type WeeklyDeadlineDay = z.infer<typeof WeeklyDeadlineDaySchema>;

export const DashboardCaseSchema = z.object({
	application_id: z.string().uuid(),
	application_number: z.string().nullable(),
	title: z.string(),
	client_id: z.string().uuid(),
	client_name: z.string(),
	type_name: z.string(),
	status: z.string(),
	deadline: z.string().nullable(),
	filing_date: z.string().nullable(),
	team_assigned: z.string(),
	remarks: z.string().nullable(),
	is_overdue: z.boolean()
});

export type DashboardCase = z.infer<typeof DashboardCaseSchema>;

export const DashboardApplicationStatsSchema = z.object({
	new_this_month: z.array(InventionTypeCountSchema),
	active_portfolio: z.array(InventionTypeCountSchema),
	weekly_deadlines: z.array(WeeklyDeadlineDaySchema),
	cases: z.array(DashboardCaseSchema)
});

export type DashboardApplicationStats = z.infer<typeof DashboardApplicationStatsSchema>;

export const DailyEarningItemSchema = z.object({
	date: z.string(),
	total: z.union([z.number(), z.string().transform((v) => Number(v))])
});

export type DailyEarningItem = z.infer<typeof DailyEarningItemSchema>;

export const PeakDaySchema = z.object({
	date: z.string().nullable(),
	total: z.union([z.number(), z.string().transform((v) => Number(v))])
});

export type PeakDay = z.infer<typeof PeakDaySchema>;

export const DashboardRevenueStatsSchema = z.object({
	monthly_total: z.union([z.number(), z.string().transform((v) => Number(v))]),
	prev_month_total: z.union([z.number(), z.string().transform((v) => Number(v))]),
	daily_earnings: z.array(DailyEarningItemSchema),
	peak_day: PeakDaySchema
});

export type DashboardRevenueStats = z.infer<typeof DashboardRevenueStatsSchema>;
