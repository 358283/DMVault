import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Notification } from './types';
import { NotificationBroadcastSchema, NotificationSchema } from './types';

const { mockClient } = vi.hoisted(() => ({ mockClient: {} as Record<string, unknown> }));

vi.mock('$lib/services/supabase/client', () => ({
	createBrowserSupabaseClient: () => mockClient
}));

import { NotificationsState } from './state.svelte';

const VALID_UUID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const VALID_UUID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function makeNotification(overrides: Partial<Notification> = {}): Notification {
	return {
		id: VALID_UUID_A,
		user_id: VALID_UUID_B,
		actor_id: null,
		title: 'New Application Assigned',
		message: 'J. P. Sedillo assigned your team a new application: Solar Powered Irrigation Pump',
		link: '/application/cccccccc-cccc-4ccc-8ccc-cccccccccccc',
		is_read: false,
		created_at: '2026-08-02T01:00:00.000Z',
		...overrides
	};
}

interface Builder {
	result: { data: unknown; error: unknown };
	select: ReturnType<typeof vi.fn>;
	order: ReturnType<typeof vi.fn>;
	limit: ReturnType<typeof vi.fn>;
	update: ReturnType<typeof vi.fn>;
	eq: ReturnType<typeof vi.fn>;
	in: ReturnType<typeof vi.fn>;
}

/** Chainable stand-in for the supabase-js PostgREST query builder. */
function makeBuilder(result: { data?: unknown; error?: unknown }): Builder {
	const resolved = { data: result.data ?? null, error: result.error ?? null };
	const builder: Builder = {
		result: resolved,
		select: vi.fn(),
		order: vi.fn(),
		limit: vi.fn(),
		update: vi.fn(),
		eq: vi.fn(),
		in: vi.fn()
	};
	const chain = (): Promise<typeof resolved> => Promise.resolve(resolved);
	builder.select = vi.fn().mockReturnValue(builder);
	builder.order.mockReturnValue(builder);
	builder.limit.mockImplementation(chain);
	builder.update.mockReturnValue(builder);
	builder.eq.mockImplementation(chain);
	builder.in.mockImplementation(chain);
	return builder;
}

function wireClient(builder: Builder): void {
	mockClient.schema = vi.fn().mockReturnValue({
		from: vi.fn().mockReturnValue(builder)
	});
	mockClient.channel = vi.fn().mockReturnValue({
		on: vi.fn().mockReturnValue({ subscribe: vi.fn() })
	});
	mockClient.removeChannel = vi.fn().mockResolvedValue('ok');
}

describe('NotificationSchema', () => {
	it('accepts a valid row', () => {
		expect(NotificationSchema.safeParse(makeNotification()).success).toBe(true);
	});

	it('accepts a null link and actor', () => {
		expect(
			NotificationSchema.safeParse(makeNotification({ link: null, actor_id: null })).success
		).toBe(true);
	});

	it('rejects a non-uuid id', () => {
		expect(NotificationSchema.safeParse(makeNotification({ id: 'not-a-uuid' })).success).toBe(
			false
		);
	});

	it('rejects missing required fields', () => {
		const row = makeNotification() as Partial<Notification>;
		delete row.message;
		expect(NotificationSchema.safeParse(row).success).toBe(false);
	});
});

describe('NotificationBroadcastSchema', () => {
	it('accepts the trigger envelope', () => {
		const envelope = { event: 'new_notification', payload: makeNotification() };
		expect(NotificationBroadcastSchema.safeParse(envelope).success).toBe(true);
	});

	it('rejects an unknown event name', () => {
		const envelope = { event: 'something_else', payload: makeNotification() };
		expect(NotificationBroadcastSchema.safeParse(envelope).success).toBe(false);
	});
});

describe('NotificationsState', () => {
	beforeEach(() => {
		for (const key of Object.keys(mockClient)) delete mockClient[key];
	});

	it('refresh() parses valid rows and skips malformed ones', async () => {
		const good = makeNotification();
		const bad = { id: 'broken' };
		const builder = makeBuilder({ data: [good, bad] });
		wireClient(builder);

		const state = new NotificationsState(VALID_UUID_B);
		await state.refresh();

		expect(state.loading).toBe(false);
		expect(state.notifications).toHaveLength(1);
		expect(state.notifications[0].id).toBe(good.id);
		expect(state.unreadCount).toBe(1);
	});

	it('markAsRead() updates optimistically and persists via .eq(id)', async () => {
		const row = makeNotification();
		const builder = makeBuilder({ data: [row] });
		wireClient(builder);

		const state = new NotificationsState(VALID_UUID_B);
		await state.refresh();
		await state.markAsRead(row);

		expect(state.notifications[0].is_read).toBe(true);
		expect(state.unreadCount).toBe(0);
		expect(builder.update).toHaveBeenCalledWith({ is_read: true });
		expect(builder.eq).toHaveBeenCalledWith('id', row.id);
	});

	it('markAllAsRead() clears every unread row in one .in() call', async () => {
		const rows = [
			makeNotification(),
			makeNotification({ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' })
		];
		const builder = makeBuilder({ data: rows });
		wireClient(builder);

		const state = new NotificationsState(VALID_UUID_B);
		await state.refresh();
		expect(state.unreadCount).toBe(2);

		await state.markAllAsRead();

		expect(state.unreadCount).toBe(0);
		expect(builder.in).toHaveBeenCalledWith(
			'id',
			rows.map((r) => r.id)
		);
	});
});
