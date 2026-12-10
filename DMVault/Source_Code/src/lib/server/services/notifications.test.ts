import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchUserIdsByRoles, insertNotificationBatch } from './notifications';

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ACTOR = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

/** Minimal supabase-js stand-in capturing schema/rpc calls. */
function makeRpcClient(result: { data?: unknown; error?: unknown }) {
	const resolved = { data: result.data ?? null, error: result.error ?? null };
	const rpc = vi.fn().mockResolvedValue(resolved);
	const client = { schema: vi.fn().mockReturnValue({ rpc }) } as unknown as SupabaseClient;
	return { client, rpc };
}

function makeInsertClient(result: { error?: unknown }) {
	const resolved = { data: null, error: result.error ?? null };
	const insert = vi.fn().mockResolvedValue(resolved);
	const from = vi.fn().mockReturnValue({ insert });
	const client = { schema: vi.fn().mockReturnValue({ from }) } as unknown as SupabaseClient;
	return { client, from, insert };
}

describe('fetchUserIdsByRoles', () => {
	it('resolves recipients through the get_user_ids_by_roles RPC (not the RLS-gated view)', async () => {
		const { client, rpc } = makeRpcClient({ data: [USER_A, USER_B] });

		const ids = await fetchUserIdsByRoles(client, ['TM Team', 'System Admin'], ACTOR);

		expect(rpc).toHaveBeenCalledWith('get_user_ids_by_roles', {
			p_roles: ['TM Team', 'System Admin'],
			p_exclude: ACTOR
		});
		expect(ids).toEqual([USER_A, USER_B]);
	});

	it('passes a null exclusion when no actor is given', async () => {
		const { client, rpc } = makeRpcClient({ data: [USER_A] });

		await fetchUserIdsByRoles(client, ['Patent Team']);

		expect(rpc).toHaveBeenCalledWith('get_user_ids_by_roles', {
			p_roles: ['Patent Team'],
			p_exclude: null
		});
	});

	it('short-circuits on an empty role list without calling the RPC', async () => {
		const { client, rpc } = makeRpcClient({ data: [USER_A] });

		expect(await fetchUserIdsByRoles(client, [])).toEqual([]);
		expect(rpc).not.toHaveBeenCalled();
	});

	it('returns an empty list on RPC error instead of throwing', async () => {
		const { client } = makeRpcClient({ error: { message: 'permission denied' } });

		expect(await fetchUserIdsByRoles(client, ['TM Team'])).toEqual([]);
	});

	it('filters non-string entries from a malformed RPC payload', async () => {
		const { client } = makeRpcClient({ data: [USER_A, 42, null] });

		expect(await fetchUserIdsByRoles(client, ['TM Team'])).toEqual([USER_A]);
	});
});

describe('insertNotificationBatch', () => {
	it('inserts one row per recipient with the actor and link', async () => {
		const { client, from, insert } = makeInsertClient({});

		await insertNotificationBatch(client, [USER_A, USER_B], {
			actorId: ACTOR,
			title: 'New Application Assigned',
			message: 'J. P. Sedillo assigned your team a new application: Solar Pump',
			link: '/application/dddddddd-dddd-4ddd-8ddd-dddddddddddd'
		});

		expect(from).toHaveBeenCalledWith('notifications');
		expect(insert).toHaveBeenCalledWith([
			{
				user_id: USER_A,
				actor_id: ACTOR,
				title: 'New Application Assigned',
				message: 'J. P. Sedillo assigned your team a new application: Solar Pump',
				link: '/application/dddddddd-dddd-4ddd-8ddd-dddddddddddd'
			},
			{
				user_id: USER_B,
				actor_id: ACTOR,
				title: 'New Application Assigned',
				message: 'J. P. Sedillo assigned your team a new application: Solar Pump',
				link: '/application/dddddddd-dddd-4ddd-8ddd-dddddddddddd'
			}
		]);
	});

	it('does not issue an insert when there are no recipients', async () => {
		const { client, insert } = makeInsertClient({});

		await insertNotificationBatch(client, [], {
			actorId: ACTOR,
			title: 'Unused',
			message: 'Unused'
		});

		expect(insert).not.toHaveBeenCalled();
	});

	it('swallows insert errors (best-effort delivery)', async () => {
		const { client } = makeInsertClient({ error: { message: 'rls violation' } });

		await expect(
			insertNotificationBatch(client, [USER_A], {
				actorId: ACTOR,
				title: 'T',
				message: 'M'
			})
		).resolves.toBeUndefined();
	});
});
