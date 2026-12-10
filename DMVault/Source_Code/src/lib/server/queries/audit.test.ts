import { describe, expect, it, vi, afterEach } from 'vitest';
import {
	fetchAuditLogActors,
	fetchAuditLogEventTypes,
	fetchAuditLogs,
	fetchAuditLogsForExport,
	parseAuditLogQuery,
	sanitizeSearchTerm
} from './audit';

function createMockSupabase(
	response: { data: unknown[] | null; error: unknown; count?: number },
	rpcResponse: { data: unknown; error: unknown } = { data: null, error: null }
) {
	const mockChain: Record<string, ReturnType<typeof vi.fn>> = {};

	for (const method of ['select', 'or', 'eq', 'in', 'is', 'gte', 'lt', 'order']) {
		mockChain[method] = vi.fn().mockImplementation(() => mockChain);
	}
	mockChain.range = vi.fn().mockImplementation(() => mockChain);
	mockChain.then = vi.fn().mockImplementation((resolve) =>
		Promise.resolve(
			resolve({
				data: response.data,
				error: response.error,
				count: response.count ?? (response.data ? response.data.length : 0)
			})
		)
	);

	const rpc = vi.fn().mockResolvedValue(rpcResponse);
	const client = {
		schema: vi.fn().mockReturnValue({
			from: vi.fn().mockReturnValue(mockChain),
			rpc
		})
	};

	return { client: client as never, mockChain, rpc };
}

describe('sanitizeSearchTerm', () => {
	it('strips SQL special characters and normalizes whitespace', () => {
		expect(sanitizeSearchTerm('test%_\'()"\\ query  ')).toBe('test query');
		expect(sanitizeSearchTerm('   user.update   ')).toBe('user update');
	});
});

describe('parseAuditLogQuery', () => {
	it('returns defaults for an empty query string', () => {
		const params = parseAuditLogQuery(new URLSearchParams());
		expect(params).toEqual({
			search: '',
			severities: [],
			eventTypes: [],
			actors: [],
			from: '',
			to: '',
			page: 1,
			pageSize: 10,
			sorts: [{ column: 'timestamp', dir: 'desc' }]
		});
	});

	it('parses explicit query parameters correctly', () => {
		const params = new URLSearchParams({
			q: 'application',
			severity: 'danger',
			event_type: 'Added Application',
			page: '3',
			page_size: '20',
			sort: 'event_type:asc,timestamp:desc'
		});

		const parsed = parseAuditLogQuery(params);
		expect(parsed.search).toBe('application');
		expect(parsed.severities).toEqual(['danger']);
		expect(parsed.eventTypes).toEqual(['Added Application']);
		expect(parsed.page).toBe(3);
		expect(parsed.pageSize).toBe(20);
		expect(parsed.sorts).toEqual([
			{ column: 'event_type', dir: 'asc' },
			{ column: 'timestamp', dir: 'desc' }
		]);
	});

	it('parses comma-separated multi-value filters and de-duplicates them', () => {
		const params = new URLSearchParams({
			severity: 'danger,warning,danger',
			event_type: 'Logged In,Failed Login',
			actor: 'system'
		});

		const parsed = parseAuditLogQuery(params);
		expect(parsed.severities).toEqual(['danger', 'warning']);
		expect(parsed.eventTypes).toEqual(['Logged In', 'Failed Login']);
		expect(parsed.actors).toEqual(['system']);
	});

	it('keeps actor UUIDs and drops malformed actor values', () => {
		const uuid = '123e4567-e89b-12d3-a456-426614174000';
		const params = new URLSearchParams({ actor: `${uuid},not-a-uuid,system` });

		const parsed = parseAuditLogQuery(params);
		expect(parsed.actors).toEqual([uuid, 'system']);
	});

	it('normalizes date bounds to ISO instants and ignores unparseable ones', () => {
		const params = new URLSearchParams({
			from: '2026-09-01T00:00:00.000Z',
			to: '2026-09-18T00:00:00.000Z'
		});

		const parsed = parseAuditLogQuery(params);
		expect(parsed.from).toBe('2026-09-01T00:00:00.000Z');
		expect(parsed.to).toBe('2026-09-18T00:00:00.000Z');

		const bad = parseAuditLogQuery(new URLSearchParams({ from: 'not-a-date' }));
		expect(bad.from).toBe('');
	});

	it('handles camelCase query parameter aliases', () => {
		const params = new URLSearchParams({
			search: 'login',
			eventType: 'auth.logout',
			pageSize: '15',
			sort_by: 'details',
			sort_order: 'desc'
		});

		const parsed = parseAuditLogQuery(params);
		expect(parsed.search).toBe('login');
		expect(parsed.eventTypes).toEqual(['auth.logout']);
		expect(parsed.pageSize).toBe(15);
		expect(parsed.sorts).toEqual([{ column: 'details', dir: 'desc' }]);
	});

	it('falls back to default values for invalid numeric or enum inputs', () => {
		const params = new URLSearchParams({
			page: '-5',
			page_size: 'invalid',
			severity: 'super_danger',
			sort_by: 'unsupported_col'
		});

		const parsed = parseAuditLogQuery(params);
		expect(parsed.page).toBe(1);
		expect(parsed.pageSize).toBe(10);
		expect(parsed.severities).toEqual([]);
		expect(parsed.sorts).toEqual([{ column: 'timestamp', dir: 'desc' }]);
	});

	it('drops a legacy severity=all value (treated as no filter)', () => {
		const parsed = parseAuditLogQuery(new URLSearchParams({ severity: 'all' }));
		expect(parsed.severities).toEqual([]);
	});
});

describe('fetchAuditLogs', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('fetches and parses valid audit log rows with user profiles', async () => {
		const validRow = {
			log_id: '123e4567-e89b-12d3-a456-426614174000',
			actor_id: '987e6543-e21b-12d3-a456-426614174000',
			details: 'User logged in successfully',
			severity_level: 'notice',
			ip_address: '192.168.1.1',
			event_type: 'user.login',
			changes: null,
			timestamp: '2026-07-31T08:00:00Z',
			user_profiles: {
				first_name: 'John',
				last_name: 'Doe',
				role: 'admin'
			}
		};

		const { client, mockChain } = createMockSupabase({
			data: [validRow],
			error: null,
			count: 1
		});

		const result = await fetchAuditLogs(client, { page: 1, pageSize: 10 });
		expect(result.error).toBeNull();
		expect(result.totalCount).toBe(1);
		expect(result.logs).toHaveLength(1);
		expect(result.logs[0]).toEqual(validRow);
		expect(mockChain.range).toHaveBeenCalledWith(0, 9);
	});

	it('skips corrupted rows row-by-row and logs warnings', async () => {
		const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

		const validRow = {
			log_id: '123e4567-e89b-12d3-a456-426614174000',
			actor_id: null,
			details: 'System backup complete',
			severity_level: 'neutral',
			ip_address: null,
			event_type: 'system.backup',
			changes: null,
			timestamp: '2026-07-31T08:00:00Z'
		};

		const corruptRow = {
			log_id: 'not-a-valid-uuid',
			details: 'Corrupted record',
			severity_level: 'unknown_severity',
			event_type: 'test'
		};

		const { client } = createMockSupabase({
			data: [validRow, corruptRow],
			error: null,
			count: 2
		});

		const result = await fetchAuditLogs(client);
		expect(result.logs).toHaveLength(1);
		expect(result.logs[0].log_id).toBe('123e4567-e89b-12d3-a456-426614174000');
		expect(warnSpy).toHaveBeenCalledWith('Corrupted audit log record skipped:', expect.anything());
	});

	it('applies search and multi-value filters correctly', async () => {
		const { client, mockChain } = createMockSupabase({
			data: [],
			error: null,
			count: 0
		});

		await fetchAuditLogs(client, {
			search: 'login',
			severities: ['warning', 'danger'],
			eventTypes: ['auth.login', 'Logged In'],
			page: 2,
			pageSize: 5
		});

		expect(mockChain.or).toHaveBeenCalledWith('details.ilike.%login%,event_type.ilike.%login%');
		expect(mockChain.in).toHaveBeenCalledWith('severity_level', ['warning', 'danger']);
		expect(mockChain.in).toHaveBeenCalledWith('event_type', ['auth.login', 'Logged In']);
		expect(mockChain.range).toHaveBeenCalledWith(5, 9);
	});

	it('filters by named actors, the system sentinel, and half-open date bounds', async () => {
		const uuid = '123e4567-e89b-12d3-a456-426614174000';
		const { client, mockChain } = createMockSupabase({ data: [], error: null, count: 0 });

		await fetchAuditLogs(client, {
			actors: [uuid],
			from: '2026-09-01T00:00:00.000Z',
			to: '2026-09-18T00:00:00.000Z'
		});

		expect(mockChain.in).toHaveBeenCalledWith('actor_id', [uuid]);
		expect(mockChain.gte).toHaveBeenCalledWith('timestamp', '2026-09-01T00:00:00.000Z');
		expect(mockChain.lt).toHaveBeenCalledWith('timestamp', '2026-09-18T00:00:00.000Z');
	});

	it('matches NULL-actor rows for the system sentinel, alone or mixed', async () => {
		const uuid = '123e4567-e89b-12d3-a456-426614174000';

		const systemOnly = createMockSupabase({ data: [], error: null, count: 0 });
		await fetchAuditLogs(systemOnly.client, { actors: ['system'] });
		expect(systemOnly.mockChain.is).toHaveBeenCalledWith('actor_id', null);

		const mixed = createMockSupabase({ data: [], error: null, count: 0 });
		await fetchAuditLogs(mixed.client, { actors: [uuid, 'system'] });
		expect(mixed.mockChain.or).toHaveBeenCalledWith(`actor_id.eq.${uuid},actor_id.is.null`);
	});

	it('includes UUID filters in search when search term is a valid UUID', async () => {
		const uuidTerm = '123e4567-e89b-12d3-a456-426614174000';
		const { client, mockChain } = createMockSupabase({
			data: [],
			error: null,
			count: 0
		});

		await fetchAuditLogs(client, { search: uuidTerm });

		expect(mockChain.or).toHaveBeenCalledWith(
			`details.ilike.%${uuidTerm}%,event_type.ilike.%${uuidTerm}%,log_id.eq.${uuidTerm},actor_id.eq.${uuidTerm}`
		);
	});

	it('handles database errors gracefully', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { client } = createMockSupabase({
			data: null,
			error: { message: 'Database connection error' }
		});

		const result = await fetchAuditLogs(client);
		expect(result.logs).toEqual([]);
		expect(result.totalCount).toBe(0);
		expect(result.error).toBe('Database connection error');
		expect(errorSpy).toHaveBeenCalledWith(
			'Failed to fetch audit logs:',
			expect.objectContaining({ message: 'Database connection error' })
		);
	});
});

describe('fetchAuditLogsForExport', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	/** Valid UUID (version 4, variant 8) carrying a numeric suffix. */
	function uuid(n: number): string {
		return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0').slice(-12)}`;
	}

	function logRow(n: number) {
		return {
			log_id: uuid(n),
			actor_id: null,
			details: `Export event ${n}`,
			severity_level: 'notice',
			ip_address: null,
			event_type: 'Logged In',
			changes: null,
			timestamp: '2026-09-17T06:05:03.000Z'
		};
	}

	/** Chain mock that answers each `.range(from, to)` from a handler. */
	function createPagingMock(
		handler: (from: number, to: number) => { data: unknown[] | null; count: number; error: unknown }
	) {
		const ranges: [number, number][] = [];
		const chain: Record<string, ReturnType<typeof vi.fn>> = {};
		for (const method of ['select', 'or', 'eq', 'in', 'is', 'gte', 'lt', 'order']) {
			chain[method] = vi.fn().mockImplementation(() => chain);
		}
		chain.range = vi.fn().mockImplementation((from: number, to: number) => {
			ranges.push([from, to]);
			return Promise.resolve(handler(from, to));
		});
		const client = {
			schema: vi.fn().mockReturnValue({ from: vi.fn().mockReturnValue(chain) })
		};
		return { client: client as never, ranges, chain };
	}

	it('pages through 1,000-row chunks until the results run out', async () => {
		const { client, ranges } = createPagingMock((from) =>
			from === 0
				? {
						data: Array.from({ length: 1000 }, (_, i) => logRow(i)),
						count: 1250,
						error: null
					}
				: {
						data: Array.from({ length: 250 }, (_, i) => logRow(1000 + i)),
						count: 1250,
						error: null
					}
		);

		const result = await fetchAuditLogsForExport(client);

		expect(ranges).toEqual([
			[0, 999],
			[1000, 1999]
		]);
		expect(result.logs).toHaveLength(1250);
		expect(result.totalCount).toBe(1250);
		expect(result.truncated).toBe(false);
		expect(result.error).toBeNull();
	});

	it('stops at the row cap and reports truncation', async () => {
		const { client, ranges } = createPagingMock((from) => ({
			data: Array.from({ length: 1000 }, (_, i) => logRow(from + i)),
			count: 5000,
			error: null
		}));

		const result = await fetchAuditLogsForExport(client, {}, 1500);

		expect(ranges).toEqual([
			[0, 999],
			[1000, 1499]
		]);
		expect(result.logs).toHaveLength(1500);
		expect(result.totalCount).toBe(5000);
		expect(result.truncated).toBe(true);
	});

	it('applies the same filters and sort as the paginated view', async () => {
		const { client, chain } = createPagingMock(() => ({ data: [], count: 0, error: null }));

		await fetchAuditLogsForExport(client, {
			search: 'login',
			severities: ['warning'],
			eventTypes: ['auth.login']
		});

		expect(chain.or).toHaveBeenCalledWith('details.ilike.%login%,event_type.ilike.%login%');
		expect(chain.in).toHaveBeenCalledWith('severity_level', ['warning']);
		expect(chain.in).toHaveBeenCalledWith('event_type', ['auth.login']);
		expect(chain.order).toHaveBeenCalledWith('timestamp', { ascending: false });
		expect(chain.range).toHaveBeenCalledWith(0, 999);
	});

	it('skips corrupted rows and surfaces database errors', async () => {
		const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		const mixed = createPagingMock(() => ({
			data: [logRow(1), { log_id: 'not-a-uuid' }],
			count: 2,
			error: null
		}));
		const parsed = await fetchAuditLogsForExport(mixed.client);
		expect(parsed.logs).toHaveLength(1);
		expect(warnSpy).toHaveBeenCalled();

		const failing = createPagingMock(() => ({
			data: null,
			count: 0,
			error: { message: 'Database connection error' }
		}));
		const failed = await fetchAuditLogsForExport(failing.client);
		expect(failed.logs).toEqual([]);
		expect(failed.truncated).toBe(false);
		expect(failed.error).toBe('Database connection error');
		expect(errorSpy).toHaveBeenCalledWith(
			'Failed to fetch audit logs for export:',
			expect.objectContaining({ message: 'Database connection error' })
		);
	});
});
describe('audit filter option sources', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('fetches event-category options from the trail RPC', async () => {
		const rows = [{ event_type: 'Logged In', event_count: 42 }];
		const { client, rpc } = createMockSupabase(
			{ data: [], error: null },
			{ data: rows, error: null }
		);

		const result = await fetchAuditLogEventTypes(client);

		expect(rpc).toHaveBeenCalledWith('list_audit_event_types');
		expect(result).toEqual(rows);
	});

	it('fetches actor options from the trail RPC', async () => {
		const rows = [{ actor_id: '123e4567-e89b-12d3-a456-426614174000', full_name: 'A. B. Cruz' }];
		const { client, rpc } = createMockSupabase(
			{ data: [], error: null },
			{ data: rows, error: null }
		);

		const result = await fetchAuditLogActors(client);

		expect(rpc).toHaveBeenCalledWith('list_audit_actors');
		expect(result).toEqual(rows);
	});

	it('degrades to an empty list when the RPC fails', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { client } = createMockSupabase(
			{ data: [], error: null },
			{ data: null, error: { message: 'permission denied' } }
		);

		expect(await fetchAuditLogEventTypes(client)).toEqual([]);
		expect(await fetchAuditLogActors(client)).toEqual([]);
		expect(errorSpy).toHaveBeenCalled();
	});
});
