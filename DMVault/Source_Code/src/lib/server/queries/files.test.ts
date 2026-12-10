import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchClientFolders, fetchStorageMetrics } from './files';

function createMockSupabase(
	queryResult: { data: unknown; error: unknown },
	rpcResult: { data: unknown; error: unknown } = { data: [], error: null }
) {
	return {
		schema: vi.fn().mockReturnValue({
			from: vi.fn().mockReturnValue({
				select: vi.fn().mockReturnValue({
					eq: vi.fn().mockReturnThis(),
					or: vi.fn().mockReturnThis(),
					order: vi.fn().mockReturnThis(),
					range: vi.fn().mockResolvedValue({
						...queryResult,
						count: Array.isArray(queryResult.data) ? queryResult.data.length : 0
					})
				})
			}),
			rpc: vi.fn().mockImplementation((rpcName: string) => {
				if (rpcName === 'get_client_folder_stats') {
					return Promise.resolve(rpcResult);
				}
				return Promise.resolve(queryResult);
			})
		})
	} as unknown as SupabaseClient;
}

describe('fetchClientFolders', () => {
	it('parses valid client folders with applications and merges live stats', async () => {
		const validRow = {
			client_id: '123e4567-e89b-12d3-a456-426614174000',
			is_individual: true,
			first_name: 'Jane',
			middle_name: 'A.',
			last_name: 'Doe',
			email: 'jane@example.com',
			mobile_number: '+639170000000',
			nationality: 'Filipino',
			company_name: null,
			company_address: null,
			created_at: '2026-07-29T10:00:00Z',
			updated_at: '2026-07-29T10:00:00Z',
			ip_applications: [{ team_assigned: 'Patent Team' }, { team_assigned: 'TM Team' }]
		};
		const corruptRow = {
			client_id: 'invalid-uuid-format',
			is_individual: false
		};

		const mockSupabase = createMockSupabase(
			{
				data: [validRow, corruptRow],
				error: null
			},
			{
				data: [
					{
						client_id: '123e4567-e89b-12d3-a456-426614174000',
						applications_count: 2,
						files_count: 5,
						storage_used_bytes: 10485760
					}
				],
				error: null
			}
		);

		const result = await fetchClientFolders(mockSupabase);
		expect(result.clients).toHaveLength(1);
		expect(result.clients[0].client_id).toBe('123e4567-e89b-12d3-a456-426614174000');
		expect(result.clients[0].first_name).toBe('Jane');
		expect(result.clients[0].ip_applications).toHaveLength(2);
		expect(result.clients[0].applications_count).toBe(2);
		expect(result.clients[0].files_count).toBe(5);
		expect(result.clients[0].storage_used_bytes).toBe(10485760);
	});

	it('returns empty array on database error', async () => {
		const mockSupabase = createMockSupabase({
			data: null,
			error: { message: 'Database connection error' }
		});

		await expect(fetchClientFolders(mockSupabase)).rejects.toThrow('files.fetch_failed');
	});

	it('returns empty array when query returns no rows', async () => {
		const mockSupabase = createMockSupabase({
			data: [],
			error: null
		});

		const result = await fetchClientFolders(mockSupabase);
		expect(result.clients).toEqual([]);
	});
});

describe('fetchStorageMetrics', () => {
	it('parses valid RPC storage metrics correctly', async () => {
		const mockSupabase = createMockSupabase({
			data: {
				storage_size_bytes: 1048576,
				total_files_count: 15
			},
			error: null
		});

		const metrics = await fetchStorageMetrics(mockSupabase);
		expect(metrics).toEqual({
			storageSizeBytes: 1048576,
			totalFilesCount: 15
		});
	});

	it('parses numeric string values returned by bigint JSON aggregation', async () => {
		const mockSupabase = createMockSupabase({
			data: {
				storage_size_bytes: '5242880',
				total_files_count: '42'
			},
			error: null
		});

		const metrics = await fetchStorageMetrics(mockSupabase);
		expect(metrics).toEqual({
			storageSizeBytes: 5242880,
			totalFilesCount: 42
		});
	});

	it('returns zero values on RPC database error', async () => {
		const mockSupabase = createMockSupabase({
			data: null,
			error: { message: 'RPC function error' }
		});

		const metrics = await fetchStorageMetrics(mockSupabase);
		expect(metrics).toEqual({
			storageSizeBytes: 0,
			totalFilesCount: 0
		});
	});

	it('returns zero values on invalid RPC response payload', async () => {
		const mockSupabase = createMockSupabase({
			data: { storage_size_bytes: 'not-a-number', total_files_count: null },
			error: null
		});

		const metrics = await fetchStorageMetrics(mockSupabase);
		expect(metrics).toEqual({
			storageSizeBytes: 0,
			totalFilesCount: 0
		});
	});
});
