import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditLogBroadcastSchema } from '$lib/features/audit-logs/types';

const { mockClient, mockPage, mockGoto, mockInvalidate } = vi.hoisted(() => ({
	mockClient: {} as Record<string, unknown>,
	mockPage: { url: new URL('http://localhost/audit-logs') },
	mockGoto: vi.fn(),
	mockInvalidate: vi.fn().mockResolvedValue(undefined)
}));

vi.mock('$lib/services/supabase/client', () => ({
	createBrowserSupabaseClient: () => mockClient
}));
vi.mock('$app/state', () => ({ page: mockPage }));
vi.mock('$app/navigation', () => ({ goto: mockGoto, invalidate: mockInvalidate }));

import { AuditLogsPageState } from './page.svelte';

const ENVELOPE = {
	event: 'new_audit_log',
	payload: {
		log_id: '123e4567-e89b-12d3-a456-426614174000',
		event_type: 'UPLOAD_FILE',
		severity_level: 'neutral',
		details: 'J. P. Sedillo uploaded contract.pdf',
		timestamp: '2026-08-14T01:00:00.000Z'
	}
};

type BroadcastHandler = (raw: unknown) => void;
type StatusHandler = (status: string, err?: unknown) => void;

interface ChannelCapture {
	topic: string;
	config: unknown;
	event: string;
	broadcast: BroadcastHandler;
	status: StatusHandler;
}

/** Captures the channel wiring the state class builds. */
function wireClient(): ChannelCapture {
	const capture = {} as ChannelCapture;
	mockClient.channel = vi.fn().mockImplementation((topic: string, opts: unknown) => {
		capture.topic = topic;
		capture.config = opts;
		// supabase-js: .on() and .subscribe() both return the channel itself.
		const channelObj: Record<string, unknown> = {};
		channelObj.on = vi
			.fn()
			.mockImplementation((_type: string, filter: { event: string }, cb: BroadcastHandler) => {
				capture.event = filter.event;
				capture.broadcast = cb;
				return channelObj;
			});
		channelObj.subscribe = vi.fn().mockImplementation((statusCb: StatusHandler) => {
			capture.status = statusCb;
			return channelObj;
		});
		return channelObj;
	});
	mockClient.removeChannel = vi.fn().mockResolvedValue('ok');
	return capture;
}

describe('AuditLogBroadcastSchema', () => {
	it('accepts the trigger envelope', () => {
		expect(AuditLogBroadcastSchema.safeParse(ENVELOPE).success).toBe(true);
	});

	it('rejects an unknown event name', () => {
		const parsed = AuditLogBroadcastSchema.safeParse({ ...ENVELOPE, event: 'something_else' });
		expect(parsed.success).toBe(false);
	});

	it('rejects a payload missing fields', () => {
		const parsed = AuditLogBroadcastSchema.safeParse({
			event: 'new_audit_log',
			payload: { log_id: 'not-a-uuid' }
		});
		expect(parsed.success).toBe(false);
	});
});

describe('AuditLogsPageState realtime', () => {
	beforeEach(() => {
		for (const key of Object.keys(mockClient)) delete mockClient[key];
		mockPage.url = new URL('http://localhost/audit-logs');
		mockGoto.mockClear();
		mockInvalidate.mockClear();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('subscribes to the private audit-logs topic and tears down on destroy', () => {
		const capture = wireClient();
		const state = new AuditLogsPageState('');
		state.initRealtime();

		expect(mockClient.channel).toHaveBeenCalledWith('audit-logs', { config: { private: true } });
		expect(capture.event).toBe('new_audit_log');

		capture.status('SUBSCRIBED');
		expect(state.live).toBe(true);

		state.destroyRealtime();
		expect(mockClient.removeChannel).toHaveBeenCalled();
		expect(state.live).toBe(false);
	});

	it('silently reloads on the default view, debounced into one call', () => {
		vi.useFakeTimers();
		const capture = wireClient();
		const state = new AuditLogsPageState('');
		state.initRealtime();

		capture.broadcast(ENVELOPE);
		capture.broadcast(ENVELOPE);
		expect(mockInvalidate).not.toHaveBeenCalled();

		vi.advanceTimersByTime(2000);
		expect(mockInvalidate).toHaveBeenCalledTimes(1);
		expect(mockInvalidate).toHaveBeenCalledWith('db:audit-logs');
		expect(state.newEvents).toBe(0);

		state.destroyRealtime();
	});

	it('counts new events instead of reloading on a filtered view', () => {
		vi.useFakeTimers();
		mockPage.url = new URL('http://localhost/audit-logs?severity=danger');
		const capture = wireClient();
		const state = new AuditLogsPageState('');
		state.initRealtime();

		capture.broadcast(ENVELOPE);
		capture.broadcast(ENVELOPE);
		vi.advanceTimersByTime(5000);

		expect(mockInvalidate).not.toHaveBeenCalled();
		expect(state.newEvents).toBe(2);

		state.destroyRealtime();
	});

	it('counts new events instead of reloading beyond page 1', () => {
		vi.useFakeTimers();
		mockPage.url = new URL('http://localhost/audit-logs?page=3');
		const capture = wireClient();
		const state = new AuditLogsPageState('');
		state.initRealtime();

		capture.broadcast(ENVELOPE);
		vi.advanceTimersByTime(5000);

		expect(mockInvalidate).not.toHaveBeenCalled();
		expect(state.newEvents).toBe(1);

		state.destroyRealtime();
	});

	it('ignores malformed broadcasts', () => {
		vi.useFakeTimers();
		const capture = wireClient();
		const state = new AuditLogsPageState('');
		state.initRealtime();

		capture.broadcast({ event: 'nope' });
		vi.advanceTimersByTime(5000);

		expect(mockInvalidate).not.toHaveBeenCalled();
		expect(state.newEvents).toBe(0);

		state.destroyRealtime();
	});

	it('handleRefresh clears the pending count and reloads', async () => {
		mockPage.url = new URL('http://localhost/audit-logs?page=3');
		const capture = wireClient();
		const state = new AuditLogsPageState('');
		state.initRealtime();
		capture.broadcast(ENVELOPE);
		expect(state.newEvents).toBe(1);

		await state.handleRefresh();

		expect(state.newEvents).toBe(0);
		expect(mockInvalidate).toHaveBeenCalledWith('db:audit-logs');

		state.destroyRealtime();
	});

	it('updateParams clears the pending count since navigation refetches', () => {
		mockPage.url = new URL('http://localhost/audit-logs?page=3');
		const capture = wireClient();
		const state = new AuditLogsPageState('');
		state.initRealtime();
		capture.broadcast(ENVELOPE);
		expect(state.newEvents).toBe(1);

		state.updateParams({ severity: 'danger' });

		expect(state.newEvents).toBe(0);
		expect(mockGoto).toHaveBeenCalled();

		state.destroyRealtime();
	});
});

describe('AuditLogsPageState filter params', () => {
	beforeEach(() => {
		for (const key of Object.keys(mockClient)) delete mockClient[key];
		mockPage.url = new URL('http://localhost/audit-logs');
		mockGoto.mockClear();
		mockInvalidate.mockClear();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('clearFilters drops every filter param, including a custom sort', () => {
		mockPage.url = new URL(
			'http://localhost/audit-logs' +
				'?q=login&severity=danger&event_type=Logged+In&actor=system' +
				'&from=2026-09-01T00%3A00%3A00.000Z&sort=details%3Aasc'
		);
		const state = new AuditLogsPageState('login');

		state.clearFilters();

		expect(mockGoto).toHaveBeenCalledTimes(1);
		const target = mockGoto.mock.calls[0][0] as string;
		expect(target).not.toContain('severity');
		expect(target).not.toContain('event_type');
		expect(target).not.toContain('actor');
		expect(target).not.toContain('from');
		expect(target).not.toContain('sort');
		expect(target).not.toContain('q=');
		expect(state.searchDraft).toBe('');
	});

	it.each([
		['a date bound', '?from=2026-09-01T00%3A00%3A00.000Z'],
		['an actor', '?actor=system'],
		['an event category', '?event_type=Logged+In'],
		['a camelCase sort alias', '?sortBy=details%3Aasc']
	])('counts new events instead of reloading on %s view', (_label, query) => {
		vi.useFakeTimers();
		mockPage.url = new URL(`http://localhost/audit-logs${query}`);
		const capture = wireClient();
		const state = new AuditLogsPageState('');
		state.initRealtime();

		capture.broadcast(ENVELOPE);
		vi.advanceTimersByTime(5000);

		expect(mockInvalidate).not.toHaveBeenCalled();
		expect(state.newEvents).toBe(1);

		state.destroyRealtime();
	});
});
