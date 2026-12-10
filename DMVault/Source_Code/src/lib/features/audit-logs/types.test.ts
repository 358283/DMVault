import { describe, expect, it } from 'vitest';
import {
	AUDIT_ACTOR_SYSTEM,
	BlockIpSchema,
	parseMulti,
	serializeMulti,
	AuditLogFilterSchema
} from './types';

describe('parseMulti / serializeMulti', () => {
	it('splits, trims, drops empties, and de-duplicates while preserving order', () => {
		expect(parseMulti('danger, warning ,danger,,notice')).toEqual(['danger', 'warning', 'notice']);
	});

	it('returns an empty list for absent or blank input', () => {
		expect(parseMulti(null)).toEqual([]);
		expect(parseMulti(undefined)).toEqual([]);
		expect(parseMulti('')).toEqual([]);
		expect(parseMulti(' , , ')).toEqual([]);
	});

	it('joins a selection back into one param, or null when empty', () => {
		expect(serializeMulti([])).toBeNull();
		expect(serializeMulti(['danger'])).toBe('danger');
		expect(serializeMulti(['danger', 'warning'])).toBe('danger,warning');
	});

	it('round-trips an event-category selection containing spaces', () => {
		const values = ['Logged In', 'Failed Login'];
		expect(parseMulti(serializeMulti(values))).toEqual(values);
	});
});

describe('AuditLogFilterSchema defaults', () => {
	it('defaults to an unfiltered, unsorted-by-nothing page', () => {
		const parsed = AuditLogFilterSchema.parse({});
		expect(parsed.severities).toEqual([]);
		expect(parsed.eventTypes).toEqual([]);
		expect(parsed.actors).toEqual([]);
		expect(parsed.from).toBe('');
		expect(parsed.to).toBe('');
		expect(parsed.page).toBe(1);
		expect(parsed.sorts).toEqual([{ column: 'timestamp', dir: 'desc' }]);
	});

	it('rejects an unknown severity value', () => {
		expect(AuditLogFilterSchema.safeParse({ severities: ['super_danger'] }).success).toBe(false);
	});

	it('exposes the system actor sentinel', () => {
		expect(AUDIT_ACTOR_SYSTEM).toBe('system');
	});
});

describe('BlockIpSchema', () => {
	const LOG_ID = '123e4567-e89b-12d3-a456-426614174000';

	it('defaults to an empty reason and a 7-day expiry', () => {
		const parsed = BlockIpSchema.parse({ log_id: LOG_ID });
		expect(parsed.reason).toBe('');
		expect(parsed.expires_in).toBe('7d');
	});

	it('accepts every supported expiry', () => {
		for (const expires_in of ['24h', '7d', '30d', 'permanent'] as const) {
			expect(BlockIpSchema.safeParse({ log_id: LOG_ID, expires_in }).success).toBe(true);
		}
	});

	it('rejects an invalid UUID', () => {
		expect(BlockIpSchema.safeParse({ log_id: 'not-a-uuid' }).success).toBe(false);
	});

	it('rejects a reason longer than 500 characters', () => {
		expect(BlockIpSchema.safeParse({ log_id: LOG_ID, reason: 'x'.repeat(501) }).success).toBe(
			false
		);
	});

	it('rejects an unknown expiry and extra keys', () => {
		expect(BlockIpSchema.safeParse({ log_id: LOG_ID, expires_in: '1y' }).success).toBe(false);
		expect(BlockIpSchema.safeParse({ log_id: LOG_ID, ip_address: '203.0.113.9' }).success).toBe(
			false
		);
	});
});
