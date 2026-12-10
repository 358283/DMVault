import { afterEach, describe, expect, it, vi } from 'vitest';
import { BACKUP_LOG_PAGE_SIZE } from '$lib/features/backups/types';
import { fetchBackupLogPage, parseBackupLogQuery } from './backups';

const VALID_ROW = {
	id: '123e4567-e89b-12d3-a456-426614174000',
	created_at: '2026-10-01T00:00:00Z',
	backup_type: 'scheduled',
	status: 'completed',
	db_file_name: '2026-10-01/db_backup.dump',
	db_file_size: 1024,
	storage_size: 2048,
	duration_seconds: 45,
	error_message: null,
	triggered_by: null,
	completed_at: '2026-10-01T00:01:00Z'
};

function createMockSupabase(response: { data: unknown[] | null; error: unknown; count?: number }) {
	const mockChain: Record<string, ReturnType<typeof vi.fn>> = {};

	for (const method of ['select', 'order', 'range']) {
		mockChain[method] = vi.fn().mockImplementation(() => mockChain);
	}
	mockChain.then = vi.fn().mockImplementation((resolve) =>
		Promise.resolve(
			resolve({
				data: response.data,
				error: response.error,
				count: response.count ?? (response.data ? response.data.length : 0)
			})
		)
	);

	const client = {
		schema: vi.fn().mockReturnValue({ from: vi.fn().mockReturnValue(mockChain) })
	};

	return { client: client as never, mockChain };
}

describe('parseBackupLogQuery', () => {
	it('defaults to page 1 with the fixed page size', () => {
		expect(parseBackupLogQuery(new URLSearchParams())).toEqual({
			page: 1,
			pageSize: BACKUP_LOG_PAGE_SIZE
		});
	});

	it('parses a valid page number', () => {
		expect(parseBackupLogQuery(new URLSearchParams({ page: '3' })).page).toBe(3);
	});

	it('falls back to page 1 for invalid values', () => {
		expect(parseBackupLogQuery(new URLSearchParams({ page: '0' })).page).toBe(1);
		expect(parseBackupLogQuery(new URLSearchParams({ page: '-2' })).page).toBe(1);
		expect(parseBackupLogQuery(new URLSearchParams({ page: 'abc' })).page).toBe(1);
	});
});

describe('fetchBackupLogPage', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('requests the correct range and reports the total count', async () => {
		const { client, mockChain } = createMockSupabase({
			data: [VALID_ROW],
			error: null,
			count: 35
		});

		const result = await fetchBackupLogPage(client, { page: 3, pageSize: 10 });

		expect(mockChain.range).toHaveBeenCalledWith(20, 29);
		expect(result.logs).toHaveLength(1);
		expect(result.totalCount).toBe(35);
		expect(result.pageCount).toBe(4);
	});

	it('skips malformed rows instead of blanking the page', async () => {
		const corrupt = { ...VALID_ROW, id: 'not-a-uuid' };
		const { client } = createMockSupabase({ data: [VALID_ROW, corrupt], error: null, count: 2 });

		const result = await fetchBackupLogPage(client, { page: 1, pageSize: 10 });

		expect(result.logs).toHaveLength(1);
		expect(result.logs[0].id).toBe(VALID_ROW.id);
	});

	it('throws when the query fails', async () => {
		const { client } = createMockSupabase({ data: null, error: { message: 'boom' }, count: 0 });

		await expect(fetchBackupLogPage(client, { page: 1, pageSize: 10 })).rejects.toThrow(
			'Failed to load backup logs'
		);
	});
});
