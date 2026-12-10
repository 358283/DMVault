import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { actions, load } from './+page.server';

const { fetchArchivedItemsMock, restoreArchivedItemsMock, insertAuditLogMock } = vi.hoisted(() => ({
	fetchArchivedItemsMock: vi.fn(),
	restoreArchivedItemsMock: vi.fn(),
	insertAuditLogMock: vi.fn()
}));

vi.mock('$lib/server/queries/archive', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/queries/archive')>();
	return {
		...actual,
		fetchArchivedItems: fetchArchivedItemsMock,
		restoreArchivedItems: restoreArchivedItemsMock
	};
});
vi.mock('$lib/server/services/audit', () => ({ insertAuditLog: insertAuditLogMock }));
// Never reached unless the guard passes; stubbed so the import graph stays inert.
vi.mock('$lib/server/supabase/admin', () => ({ createServiceClient: () => ({}) }));
vi.mock('$lib/server/services/archive-purge', () => ({
	permanentlyDeleteArchivedItem: vi.fn()
}));

/** The shape supabase-js produces for a failed fetch (undici timeout). */
const TRANSPORT_ERROR = {
	message: 'TypeError: fetch failed',
	details: 'ConnectTimeoutError: Connect Timeout Error',
	hint: '',
	code: ''
};

const USER_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';
const CLIENT_ID = 'b47ac10b-58cc-4372-a567-0e02b2c3d479';

function makeSupabase(permissions: string[] | null, error: unknown = null) {
	const rpc = vi.fn().mockResolvedValue({ data: permissions, error });
	return { schema: vi.fn().mockReturnValue({ rpc }) } as unknown as SupabaseClient;
}

function makeLoadEvent(supabase: unknown, path = '/archive') {
	return {
		url: new URL(path, 'http://localhost'),
		depends: vi.fn(),
		locals: { supabase }
	};
}

function makeActionEvent(supabase: unknown, formData: FormData) {
	return {
		request: { formData: async () => formData },
		locals: {
			supabase,
			safeGetSession: async () => ({ session: { user: { id: USER_ID, email: 'a@dmv.test' } } })
		},
		getClientAddress: () => '127.0.0.1'
	};
}

function restoreFormData(): FormData {
	const fd = new FormData();
	fd.set('items', JSON.stringify([{ kind: 'client', id: CLIENT_ID }]));
	return fd;
}

function purgeFormData(): FormData {
	const fd = new FormData();
	fd.set('kind', 'client');
	fd.set('id', CLIENT_ID);
	fd.set('confirmation', 'DELETE');
	return fd;
}

describe('archive load — permission verification (503 ≠ 403)', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('403 when the check verified a denial', async () => {
		await expect(load(makeLoadEvent(makeSupabase(['users.view'])) as never)).rejects.toMatchObject({
			status: 403
		});
	});

	it('503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		await expect(
			load(makeLoadEvent(makeSupabase(null, TRANSPORT_ERROR)) as never)
		).rejects.toMatchObject({ status: 503 });
		expect(errorSpy).toHaveBeenCalledWith(
			'Failed to load user permissions:',
			expect.objectContaining({ message: 'TypeError: fetch failed' })
		);
	});

	it('lists archived items when an *.archive permission is granted', async () => {
		fetchArchivedItemsMock.mockResolvedValue({ clients: [], applications: [], files: [] });

		const result = await load(makeLoadEvent(makeSupabase(['files.archive'])) as never);

		expect(result.items).toEqual([]);
		expect(result.canPurge).toBe(false);
		expect(result.loadError).toBeNull();
	});

	it('paginates the unified item list from the URL page param', async () => {
		const clients = Array.from({ length: 20 }, (_, i) => ({
			client_id: crypto.randomUUID(),
			display_name: `Client ${String(i).padStart(2, '0')}`,
			is_individual: false,
			email: null,
			archived_at: '2026-10-01T00:00:00Z',
			archived_application_ids: [],
			archived_application_count: 0,
			active_application_count: 0,
			archived_file_count: 0
		}));
		fetchArchivedItemsMock.mockResolvedValue({ clients, applications: [], files: [] });

		const result = await load(
			makeLoadEvent(makeSupabase(['clients.archive']), '/archive?page=2') as never
		);

		expect(result.items).toHaveLength(5);
		expect(result.allItems).toHaveLength(20);
		expect(result.pagination).toMatchObject({ page: 2, pageCount: 2, totalCount: 20 });
	});

	it('clamps a page beyond the result set to the last page', async () => {
		fetchArchivedItemsMock.mockResolvedValue({ clients: [], applications: [], files: [] });

		const result = await load(
			makeLoadEvent(makeSupabase(['files.archive']), '/archive?page=99') as never
		);

		expect(result.pagination).toMatchObject({ page: 1, pageCount: 1, totalCount: 0 });
		expect(result.items).toEqual([]);
	});
});

describe('archive restoreItems action — permission verification (503 ≠ 403)', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('403 when the check verified a denial', async () => {
		const result = (await actions.restoreItems(
			makeActionEvent(makeSupabase(['users.view']), restoreFormData()) as never
		)) as { status: number };

		expect(result.status).toBe(403);
		expect(restoreArchivedItemsMock).not.toHaveBeenCalled();
	});

	it('503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		const result = (await actions.restoreItems(
			makeActionEvent(makeSupabase(null, TRANSPORT_ERROR), restoreFormData()) as never
		)) as { status: number; data: { restoreError: string } };

		expect(result.status).toBe(503);
		expect(result.data.restoreError).toContain('Could not verify your permissions');
		expect(restoreArchivedItemsMock).not.toHaveBeenCalled();
		expect(errorSpy).toHaveBeenCalled();
	});
});

describe('archive deletePermanently action — permission verification (503 ≠ 403)', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('403 when the check verified a denial', async () => {
		const result = (await actions.deletePermanently(
			makeActionEvent(makeSupabase(['files.archive']), purgeFormData()) as never
		)) as { status: number };

		expect(result.status).toBe(403);
	});

	it('503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		const result = (await actions.deletePermanently(
			makeActionEvent(makeSupabase(null, TRANSPORT_ERROR), purgeFormData()) as never
		)) as { status: number; data: { purgeError: string } };

		expect(result.status).toBe(503);
		expect(result.data.purgeError).toContain('Could not verify your permissions');
		expect(errorSpy).toHaveBeenCalled();
	});
});
