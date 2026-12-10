import { describe, expect, it } from 'vitest';
import {
	AUDIT_DATE_PRESETS,
	describeLocalRange,
	endOfLocalDay,
	isEmptyRange,
	matchesDatePreset,
	parseISODate,
	resolveDatePreset,
	startOfLocalDay,
	toInstantParams,
	toLocalISODate
} from './date-range';

/** Local-day label for an instant, used to read results back timezone-independently. */
function localLabel(iso: string): string {
	return toLocalISODate(new Date(iso));
}

describe('toLocalISODate / parseISODate', () => {
	it('formats local calendar components, zero-padded', () => {
		expect(toLocalISODate(new Date(2026, 8, 17))).toBe('2026-09-17');
		expect(toLocalISODate(new Date(2026, 0, 5))).toBe('2026-01-05');
	});

	it('parses valid ISO dates and rejects malformed or impossible ones', () => {
		expect(parseISODate('2026-09-17')).toEqual({ year: 2026, month: 9, day: 17 });
		expect(parseISODate(null)).toBeNull();
		expect(parseISODate('')).toBeNull();
		expect(parseISODate('17/09/2026')).toBeNull();
		expect(parseISODate('2026-13-01')).toBeNull();
		expect(parseISODate('2026-09-32')).toBeNull();
	});
});

describe('startOfLocalDay / endOfLocalDay', () => {
	it('anchors on local midnight and the following local midnight', () => {
		const start = startOfLocalDay('2026-09-17');
		const end = endOfLocalDay('2026-09-17');
		expect(start).not.toBeNull();
		expect(end).not.toBeNull();

		// Local hour 0 identifies "start of day" without hardcoding a timezone.
		expect(new Date(start as string).getHours()).toBe(0);
		expect(localLabel(start as string)).toBe('2026-09-17');

		// The end bound is exclusive: it sits on the NEXT local day.
		expect(new Date(end as string).getHours()).toBe(0);
		expect(localLabel(end as string)).toBe('2026-09-18');
		expect(Date.parse(end as string)).toBeGreaterThan(Date.parse(start as string));
	});

	it('returns null for malformed days', () => {
		expect(startOfLocalDay(null)).toBeNull();
		expect(startOfLocalDay('nope')).toBeNull();
		expect(endOfLocalDay('')).toBeNull();
	});
});

describe('toInstantParams / isEmptyRange', () => {
	it('converts a local-day range into half-open instants', () => {
		const params = toInstantParams({ from: '2026-09-01', to: '2026-09-17' });
		expect(params.from).toBe(startOfLocalDay('2026-09-01'));
		expect(params.to).toBe(endOfLocalDay('2026-09-17'));
	});

	it('passes through unbounded sides', () => {
		expect(toInstantParams({ from: null, to: null })).toEqual({ from: null, to: null });
		expect(toInstantParams({ from: '2026-09-01', to: null }).to).toBeNull();
		expect(isEmptyRange({ from: null, to: null })).toBe(true);
		expect(isEmptyRange({ from: null, to: '2026-09-17' })).toBe(false);
	});
});

describe('resolveDatePreset / matchesDatePreset', () => {
	const now = new Date(2026, 8, 17, 14, 30);

	it('resolves each preset to a local-day range ending today', () => {
		expect(resolveDatePreset('today', now)).toEqual({ from: '2026-09-17', to: '2026-09-17' });
		expect(resolveDatePreset('7d', now)).toEqual({ from: '2026-09-11', to: '2026-09-17' });
		expect(resolveDatePreset('30d', now)).toEqual({ from: '2026-08-19', to: '2026-09-17' });
	});

	it('matches the instants a preset produces, and rejects other ranges', () => {
		const range = resolveDatePreset('7d', now);
		const instants = toInstantParams(range);

		expect(matchesDatePreset('7d', instants.from as string, instants.to as string, now)).toBe(true);
		expect(matchesDatePreset('today', instants.from as string, instants.to as string, now)).toBe(
			false
		);
	});

	it('exposes the preset labels', () => {
		expect(AUDIT_DATE_PRESETS.map((preset) => preset.label)).toEqual([
			'Today',
			'Last 7 days',
			'Last 30 days'
		]);
	});
});

describe('describeLocalRange', () => {
	it('labels the exclusive end bound as the last included local day', () => {
		const from = startOfLocalDay('2026-09-01') as string;
		const to = endOfLocalDay('2026-09-17') as string;

		expect(describeLocalRange(from, to, localLabel)).toBe('2026-09-01 – 2026-09-17');
		expect(describeLocalRange(from, '', localLabel)).toBe('from 2026-09-01');
		expect(describeLocalRange('', to, localLabel)).toBe('until 2026-09-17');
		expect(describeLocalRange('', '', localLabel)).toBe('');
	});
});
