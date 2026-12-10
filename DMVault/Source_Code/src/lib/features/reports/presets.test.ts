import { describe, expect, it } from 'vitest';
import {
	comparisonLabel,
	formatPeriodLabel,
	formatTrendMonth,
	getPresetRange,
	isCalendarMonthRange,
	listRecentMonthKeys,
	toIsoDate
} from './presets';

// Fixed reference: Friday, 2026-08-14 12:00 UTC (Q3, mid-month)
const TODAY = new Date(Date.UTC(2026, 7, 14, 12, 0, 0));

describe('toIsoDate', () => {
	it('formats as YYYY-MM-DD in UTC', () => {
		expect(toIsoDate(TODAY)).toBe('2026-08-14');
	});
});

describe('getPresetRange', () => {
	it('this-month spans the full calendar month', () => {
		expect(getPresetRange('this-month', TODAY)).toEqual({ from: '2026-08-01', to: '2026-08-31' });
	});

	it('last-month spans the previous calendar month', () => {
		expect(getPresetRange('last-month', TODAY)).toEqual({ from: '2026-07-01', to: '2026-07-31' });
	});

	it('last-month crosses the year boundary in January', () => {
		const jan = new Date(Date.UTC(2026, 0, 20));
		expect(getPresetRange('last-month', jan)).toEqual({ from: '2025-12-01', to: '2025-12-31' });
	});

	it('this-quarter spans Q3 (Jul–Sep)', () => {
		expect(getPresetRange('this-quarter', TODAY)).toEqual({ from: '2026-07-01', to: '2026-09-30' });
	});

	it('this-quarter spans Q1 (Jan–Mar)', () => {
		const feb = new Date(Date.UTC(2026, 1, 10));
		expect(getPresetRange('this-quarter', feb)).toEqual({ from: '2026-01-01', to: '2026-03-31' });
	});

	it('ytd spans Jan 1 through today', () => {
		expect(getPresetRange('ytd', TODAY)).toEqual({ from: '2026-01-01', to: '2026-08-14' });
	});

	it('last-30 spans 30 inclusive days ending today', () => {
		expect(getPresetRange('last-30', TODAY)).toEqual({ from: '2026-07-16', to: '2026-08-14' });
	});

	it('last-90 spans 90 inclusive days ending today', () => {
		expect(getPresetRange('last-90', TODAY)).toEqual({ from: '2026-05-17', to: '2026-08-14' });
	});

	it('specific-month resolves a valid month key', () => {
		expect(getPresetRange('specific-month', TODAY, { monthKey: '2026-02' })).toEqual({
			from: '2026-02-01',
			to: '2026-02-28'
		});
	});

	it('specific-month returns null for a missing/invalid key', () => {
		expect(getPresetRange('specific-month', TODAY)).toBeNull();
		expect(getPresetRange('specific-month', TODAY, { monthKey: '2026-13' })).toBeNull();
		expect(getPresetRange('specific-month', TODAY, { monthKey: 'garbage' })).toBeNull();
	});

	it('custom returns ordered bounds and swaps inverted input', () => {
		expect(getPresetRange('custom', TODAY, { from: '2026-08-01', to: '2026-08-10' })).toEqual({
			from: '2026-08-01',
			to: '2026-08-10'
		});
		expect(getPresetRange('custom', TODAY, { from: '2026-08-10', to: '2026-08-01' })).toEqual({
			from: '2026-08-01',
			to: '2026-08-10'
		});
	});

	it('custom returns null when a bound is missing', () => {
		expect(getPresetRange('custom', TODAY, { from: '2026-08-01' })).toBeNull();
	});
});

describe('isCalendarMonthRange / comparisonLabel', () => {
	it('detects a full calendar month', () => {
		expect(isCalendarMonthRange({ from: '2026-08-01', to: '2026-08-31' })).toBe(true);
		expect(comparisonLabel({ from: '2026-08-01', to: '2026-08-31' })).toBe('vs previous month');
	});

	it('rejects partial or multi-month ranges', () => {
		expect(isCalendarMonthRange({ from: '2026-08-01', to: '2026-08-14' })).toBe(false);
		expect(isCalendarMonthRange({ from: '2026-07-01', to: '2026-09-30' })).toBe(false);
		expect(comparisonLabel({ from: '2026-07-16', to: '2026-08-14' })).toBe('vs previous period');
	});

	it('handles February in leap years', () => {
		expect(isCalendarMonthRange({ from: '2028-02-01', to: '2028-02-29' })).toBe(true);
		expect(isCalendarMonthRange({ from: '2026-02-01', to: '2026-02-28' })).toBe(true);
	});
});

describe('formatPeriodLabel', () => {
	it('uses "Month Year" for month presets', () => {
		expect(formatPeriodLabel({ from: '2026-08-01', to: '2026-08-31' }, 'this-month')).toBe(
			'August 2026'
		);
		expect(formatPeriodLabel({ from: '2026-02-01', to: '2026-02-28' }, 'specific-month')).toBe(
			'February 2026'
		);
	});

	it('uses a date span for non-month presets', () => {
		expect(formatPeriodLabel({ from: '2026-07-16', to: '2026-08-14' }, 'last-30')).toBe(
			'Jul 16, 2026 – Aug 14, 2026'
		);
	});
});

describe('formatTrendMonth', () => {
	it('formats a bucket key as "Aug 2026"', () => {
		expect(formatTrendMonth('2026-08-01')).toBe('Aug 2026');
	});
});

describe('listRecentMonthKeys', () => {
	it('lists newest-first month keys with labels', () => {
		const options = listRecentMonthKeys(TODAY, 3);
		expect(options).toEqual([
			{ value: '2026-08', label: 'August 2026' },
			{ value: '2026-07', label: 'July 2026' },
			{ value: '2026-06', label: 'June 2026' }
		]);
	});

	it('crosses the year boundary', () => {
		const jan = new Date(Date.UTC(2026, 0, 5));
		const options = listRecentMonthKeys(jan, 2);
		expect(options[0].value).toBe('2026-01');
		expect(options[1].value).toBe('2025-12');
	});
});
