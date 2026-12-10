import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const {
	fetchBlockedIpEntriesMock,
	invalidateBlockedIpCacheMock,
	fetchFileIntegrityFindingsMock,
	fetchBackupLogsMock,
	dispatchWorkflowMock,
	triggerIntegrityScanMock
} = vi.hoisted(() => ({
	fetchBlockedIpEntriesMock: vi.fn(),
	invalidateBlockedIpCacheMock: vi.fn(),
	fetchFileIntegrityFindingsMock: vi.fn(),
	fetchBackupLogsMock: vi.fn(),
	dispatchWorkflowMock: vi.fn(),
	triggerIntegrityScanMock: vi.fn()
}));

vi.mock('$lib/server/queries/blocked-ips', () => ({
	fetchBlockedIpEntries: fetchBlockedIpEntriesMock
}));

vi.mock('$lib/server/services/blocked-ip', () => ({
	invalidateBlockedIpCache: invalidateBlockedIpCacheMock
}));

vi.mock('$lib/server/queries/file-integrity', () => ({
	fetchFileIntegrityFindings: fetchFileIntegrityFindingsMock
}));

vi.mock('$lib/server/queries/backups', () => ({
	fetchBackupLogs: fetchBackupLogsMock
}));

vi.mock('$lib/server/services/github-actions', () => ({
	dispatchWorkflow: dispatchWorkflowMock
}));

vi.mock('$lib/server/services/integrity-scan', () => ({
	triggerIntegrityScan: triggerIntegrityScanMock
}));

import { actions, load } from './+page.server';

const BLOCK_ID = '123e4567-e89b-12d3-a456-426614174000';
const FINDING_ID = '987e6543-e21b-12d3-a456-426614174000';
const USER_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';
const APPLICATION_ID = '5f0c1f8e-6f3b-4f2a-9f7e-1d2c3b4a5e6f';
const SNAPSHOT = '2026-11-01';
const EXPECTED_HASH = 'a'.repeat(64);

/** The shape supabase-js produces for a failed fetch (undici timeout). */
const TRANSPORT_ERROR = {
	message: 'TypeError: fetch failed',
	details: 'ConnectTimeoutError: Connect Timeout Error',
	hint: '',
	code: ''
};

const ENTRY = {
	id: BLOCK_ID,
	ip_address: '203.0.113.9',
	reason: 'Blocked from audit log: Failed Login',
	blocked_by: null,
	blocked_by_name: 'System',
	source_log_id: null,
	created_at: '2026-10-31T08:00:00Z',
	expires_at: null
};

const FINDING = {
	finding_id: FINDING_ID,
	file_id: USER_ID,
	application_id: APPLICATION_ID,
	file_name: 'spec.pdf',
	storage_path: `${USER_ID}/2`,
	version: 2,
	kind: 'mismatch',
	expected_hash: EXPECTED_HASH,
	actual_hash: 'b'.repeat(64),
	first_detected_at: '2026-11-01T08:00:00Z',
	last_detected_at: '2026-11-01T09:00:00Z',
	detection_count: 2,
	status: 'open',
	resolution: null,
	resolution_note: null,
	restore_backup_folder: null,
	resolved_by: null,
	resolved_by_name: null,
	resolved_at: null,
	quarantined_at: null,
	quarantined_by: null,
	quarantined_by_name: null,
	quarantine_reason: null,
	created_at: '2026-11-01T08:00:00Z',
	updated_at: '2026-11-01T09:00:00Z'
};

const BACKUP_LOG = {
	id: BLOCK_ID,
	created_at: '2026-11-01T08:00:00Z',
	backup_type: 'scheduled',
	status: 'completed',
	db_file_name: `${SNAPSHOT}/db_backup.dump`,
	db_file_size: 1234,
	storage_size: 5678,
	duration_seconds: 60,
	error_message: null,
	triggered_by: null,
	completed_at: '2026-11-01T08:01:00Z'
};

interface ActionFailure {
	status: number;
	data: { message: string };
}

interface ActionSuccess {
	success: boolean;
	message: string;
}

interface MockOptions {
	permissions?: string[] | null;
	permissionError?: unknown;
	rpcResults?: Record<string, { data: unknown; error: unknown }>;
	fromResults?: Record<string, { data: unknown; error: unknown }>;
}

function makeSupabase({
	permissions = ['security.view'],
	permissionError = null,
	rpcResults = {},
	fromResults = {}
}: MockOptions = {}) {
	const rpc = vi.fn((fn: string) => {
		if (fn === 'get_my_permissions') {
			return Promise.resolve({ data: permissions, error: permissionError });
		}
		return Promise.resolve(rpcResults[fn] ?? { data: { status: 'ok' }, error: null });
	});

	const from = vi.fn((table: string) => {
		const result = fromResults[table] ?? { data: null, error: null };
		const chain = {
			select: vi.fn(() => chain),
			eq: vi.fn(() => chain),
			in: vi.fn(() => chain),
			order: vi.fn(() => chain),
			limit: vi.fn(() => chain),
			gt: vi.fn(() => chain),
			maybeSingle: vi.fn(() => Promise.resolve(result)),
			single: vi.fn(() => Promise.resolve(result))
		};
		return chain;
	});

	return {
		supabase: { schema: vi.fn().mockReturnValue({ rpc, from }) } as unknown as SupabaseClient,
		rpc,
		from
	};
}

function makeLoadEvent(supabase: SupabaseClient) {
	return { depends: vi.fn(), locals: { supabase } };
}

function makeActionEvent(
	supabase: SupabaseClient,
	options: {
		fields?: Record<string, string>;
		address?: string;
		addressFails?: boolean;
		session?: unknown;
	} = {}
) {
	// `block_id` identifies the legacy IP action, whose strict schema accepts
	// only that field; the finding actions always submit `finding_id`.
	const fields = options.fields ?? {};
	const body = new URLSearchParams({
		...(fields.block_id ? {} : { finding_id: FINDING_ID }),
		...fields
	});
	const request = new Request('http://localhost/system/security', {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body
	});
	const safeGetSession = vi.fn().mockResolvedValue({
		session:
			options.session === undefined
				? { user: { id: USER_ID, email: 'admin@example.com' } }
				: (options.session as { user: { id: string; email: string } } | null)
	});
	const getClientAddress = vi.fn(() => {
		if (options.addressFails) throw new Error('no address');
		return options.address ?? '::1';
	});

	return {
		request,
		locals: { supabase, safeGetSession },
		getClientAddress
	} as never;
}

beforeEach(() => {
	fetchBlockedIpEntriesMock.mockReset();
	invalidateBlockedIpCacheMock.mockReset();
	fetchFileIntegrityFindingsMock.mockReset();
	fetchBackupLogsMock.mockReset();
	dispatchWorkflowMock.mockReset();
	triggerIntegrityScanMock.mockReset();

	fetchBlockedIpEntriesMock.mockResolvedValue({ entries: [], error: null });
	fetchFileIntegrityFindingsMock.mockResolvedValue({ findings: [], error: null });
	fetchBackupLogsMock.mockResolvedValue([]);
	dispatchWorkflowMock.mockResolvedValue(undefined);
	triggerIntegrityScanMock.mockResolvedValue({ status: 'dispatched' });
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('system/security load', () => {
	it('403 when the permission check verified a denial', async () => {
		const { supabase } = makeSupabase({ permissions: ['security.ip_unban'] });

		await expect(load(makeLoadEvent(supabase) as never)).rejects.toMatchObject({ status: 403 });
		expect(fetchBlockedIpEntriesMock).not.toHaveBeenCalled();
	});

	it('503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { supabase } = makeSupabase({
			permissions: null,
			permissionError: TRANSPORT_ERROR
		});

		await expect(load(makeLoadEvent(supabase) as never)).rejects.toMatchObject({ status: 503 });
		expect(errorSpy).toHaveBeenCalledWith(
			'Failed to load user permissions:',
			expect.objectContaining({ message: 'TypeError: fetch failed' })
		);
	});

	it('loads blocked IPs, findings, and permission flags', async () => {
		fetchBlockedIpEntriesMock.mockResolvedValue({ entries: [ENTRY], error: null });
		fetchFileIntegrityFindingsMock.mockResolvedValue({ findings: [FINDING], error: null });
		const { supabase } = makeSupabase({
			permissions: [
				'security.view',
				'security.ip_unban',
				'security.file_quarantine',
				'security.file_restore',
				'security.file_resolve',
				'system.backups',
				'files.view',
				'files.download'
			]
		});
		fetchBackupLogsMock.mockResolvedValue([BACKUP_LOG]);
		const event = makeLoadEvent(supabase);

		const result = await load(event as never);

		expect(event.depends).toHaveBeenCalledWith('app:security');
		expect(result).toMatchObject({
			entries: [ENTRY],
			loadError: null,
			findings: [FINDING],
			findingsError: null,
			canUnban: true,
			canQuarantine: true,
			canRestore: true,
			canResolve: true,
			canRunScan: true,
			canLiveCheck: true
		});
		expect(result.backupSnapshots).toEqual([expect.objectContaining({ folder: SNAPSHOT })]);
	});

	it('keeps the findings read-only with only security.view', async () => {
		fetchFileIntegrityFindingsMock.mockResolvedValue({ findings: [FINDING], error: null });
		const { supabase } = makeSupabase({ permissions: ['security.view'] });

		const result = await load(makeLoadEvent(supabase) as never);

		expect(result).toMatchObject({
			canQuarantine: false,
			canRestore: false,
			canResolve: false,
			canRunScan: false,
			canLiveCheck: false,
			backupSnapshots: []
		});
		expect(fetchBackupLogsMock).not.toHaveBeenCalled();
	});

	it('surfaces a findings query failure without hiding it as an empty list', async () => {
		fetchFileIntegrityFindingsMock.mockResolvedValue({
			findings: [],
			error: 'Failed to load file integrity findings.'
		});
		const { supabase } = makeSupabase({ permissions: ['security.view'] });

		const result = await load(makeLoadEvent(supabase) as never);

		expect(result).toMatchObject({
			findings: [],
			findingsError: 'Failed to load file integrity findings.'
		});
	});
});

describe('system/security unblockIp action', () => {
	it('unblocks the selected block and invalidates the pre-auth cache', async () => {
		const { supabase, rpc } = makeSupabase({
			permissions: ['security.ip_unban'],
			rpcResults: {
				unblock_ip: { data: { status: 'unblocked', ip_address: '203.0.113.9' }, error: null }
			}
		});

		const result = (await actions.unblockIp(
			makeActionEvent(supabase, { fields: { block_id: BLOCK_ID } })
		)) as unknown as ActionSuccess;

		expect(result).toEqual({ success: true, message: 'IP address unblocked.' });
		expect(rpc).toHaveBeenCalledWith('unblock_ip', {
			p_block_id: BLOCK_ID,
			p_actor_ip: '127.0.0.1'
		});
		expect(invalidateBlockedIpCacheMock).toHaveBeenCalledTimes(1);
	});

	it('denies callers without security.ip_unban', async () => {
		const { supabase, rpc } = makeSupabase({ permissions: ['security.view'] });

		const result = (await actions.unblockIp(makeActionEvent(supabase))) as unknown as ActionFailure;

		expect(result.status).toBe(403);
		expect(rpc).not.toHaveBeenCalledWith('unblock_ip', expect.anything());
	});

	it('rejects an invalid block id before the RPC', async () => {
		const { supabase, rpc } = makeSupabase({ permissions: ['security.ip_unban'] });

		const result = (await actions.unblockIp(
			makeActionEvent(supabase, { fields: { block_id: 'not-a-uuid' } })
		)) as unknown as ActionFailure;

		expect(result.status).toBe(400);
		expect(rpc).not.toHaveBeenCalledWith('unblock_ip', expect.anything());
	});

	it('rejects an unverifiable client address', async () => {
		const { supabase } = makeSupabase({ permissions: ['security.ip_unban'] });

		const result = (await actions.unblockIp(
			makeActionEvent(supabase, { fields: { block_id: BLOCK_ID }, addressFails: true })
		)) as unknown as ActionFailure;

		expect(result.status).toBe(400);
	});

	it('reports a block that no longer exists', async () => {
		const { supabase } = makeSupabase({
			permissions: ['security.ip_unban'],
			rpcResults: { unblock_ip: { data: { status: 'not_found' }, error: null } }
		});

		const result = (await actions.unblockIp(
			makeActionEvent(supabase, { fields: { block_id: BLOCK_ID } })
		)) as unknown as ActionFailure;

		expect(result).toMatchObject({
			status: 404,
			data: { message: 'This blocked IP no longer exists.' }
		});
	});
});

describe('system/security file integrity actions', () => {
	it('quarantines a finding', async () => {
		const { supabase, rpc } = makeSupabase({
			permissions: ['security.file_quarantine'],
			rpcResults: {
				quarantine_file_finding: {
					data: { status: 'ok', finding_status: 'quarantined' },
					error: null
				}
			}
		});

		const result = (await actions.quarantineFinding(
			makeActionEvent(supabase, { fields: { reason: 'Tampered ciphertext' } })
		)) as unknown as ActionSuccess;

		expect(result.success).toBe(true);
		expect(rpc).toHaveBeenCalledWith('quarantine_file_finding', {
			p_finding_id: FINDING_ID,
			p_reason: 'Tampered ciphertext',
			p_actor_ip: '127.0.0.1'
		});
	});

	it('rejects a quarantine reason that is too short', async () => {
		const { supabase, rpc } = makeSupabase({
			permissions: ['security.file_quarantine']
		});

		const result = (await actions.quarantineFinding(
			makeActionEvent(supabase, { fields: { reason: 'no' } })
		)) as unknown as ActionFailure;

		expect(result.status).toBe(400);
		expect(rpc).not.toHaveBeenCalledWith('quarantine_file_finding', expect.anything());
	});

	it('maps an invalid quarantine state to 409', async () => {
		const { supabase } = makeSupabase({
			permissions: ['security.file_quarantine'],
			rpcResults: {
				quarantine_file_finding: {
					data: { status: 'invalid_state', current_status: 'quarantined' },
					error: null
				}
			}
		});

		const result = (await actions.quarantineFinding(
			makeActionEvent(supabase, { fields: { reason: 'Tampered ciphertext' } })
		)) as unknown as ActionFailure;

		expect(result.status).toBe(409);
	});

	it('releases a quarantine', async () => {
		const { supabase, rpc } = makeSupabase({
			permissions: ['security.file_quarantine'],
			rpcResults: {
				release_file_quarantine: {
					data: { status: 'ok', finding_status: 'open' },
					error: null
				}
			}
		});

		const result = (await actions.releaseFinding(
			makeActionEvent(supabase, {
				fields: { note: 'Investigated the finding and confirmed the result' }
			})
		)) as unknown as ActionSuccess;

		expect(result.success).toBe(true);
		expect(rpc).toHaveBeenCalledWith('release_file_quarantine', {
			p_finding_id: FINDING_ID,
			p_note: 'Investigated the finding and confirmed the result',
			p_actor_ip: '127.0.0.1'
		});
	});

	it('dismisses a finding with a note', async () => {
		const { supabase } = makeSupabase({
			permissions: ['security.file_resolve'],
			rpcResults: {
				dismiss_file_finding: {
					data: { status: 'ok', finding_status: 'dismissed' },
					error: null
				}
			}
		});

		const result = (await actions.dismissFinding(
			makeActionEvent(supabase, {
				fields: { note: 'Investigated the finding and confirmed the result' }
			})
		)) as unknown as ActionSuccess;

		expect(result.success).toBe(true);
	});

	it('requires both restore and backup permissions', async () => {
		const { supabase } = makeSupabase({
			permissions: ['security.file_restore']
		});

		const result = (await actions.restoreFinding(
			makeActionEvent(supabase, { fields: { backup_folder: SNAPSHOT } })
		)) as unknown as ActionFailure;

		expect(result.status).toBe(403);
		expect(dispatchWorkflowMock).not.toHaveBeenCalled();
	});

	it('refuses to restore without a passing backup check', async () => {
		const { supabase } = makeSupabase({
			permissions: ['security.file_restore', 'system.backups'],
			fromResults: {
				file_integrity_backup_checks: {
					data: { check_id: BLOCK_ID, matches_expected: false },
					error: null
				}
			}
		});
		fetchBackupLogsMock.mockResolvedValue([BACKUP_LOG]);

		const result = (await actions.restoreFinding(
			makeActionEvent(supabase, { fields: { backup_folder: SNAPSHOT } })
		)) as unknown as ActionFailure;

		expect(result.status).toBe(400);
		expect(dispatchWorkflowMock).not.toHaveBeenCalled();
	});

	it('marks the finding restoring and dispatches the restore workflow', async () => {
		const { supabase, rpc } = makeSupabase({
			permissions: ['security.file_restore', 'system.backups'],
			rpcResults: {
				mark_finding_restoring: {
					data: {
						status: 'ok',
						file_id: USER_ID,
						file_name: 'spec.pdf',
						version: 2,
						storage_path: `${USER_ID}/2`,
						expected_hash: EXPECTED_HASH
					},
					error: null
				}
			},
			fromResults: {
				file_integrity_backup_checks: {
					data: { check_id: BLOCK_ID, matches_expected: true },
					error: null
				}
			}
		});
		fetchBackupLogsMock.mockResolvedValue([BACKUP_LOG]);

		const result = (await actions.restoreFinding(
			makeActionEvent(supabase, { fields: { backup_folder: SNAPSHOT } })
		)) as unknown as ActionSuccess;

		expect(result.success).toBe(true);
		expect(rpc).toHaveBeenCalledWith('mark_finding_restoring', {
			p_finding_id: FINDING_ID,
			p_backup_folder: SNAPSHOT,
			p_actor_ip: '127.0.0.1'
		});
		expect(dispatchWorkflowMock).toHaveBeenCalledWith(
			'restore-file.yml',
			expect.objectContaining({
				mode: 'restore',
				backup_folder: SNAPSHOT,
				file_id: USER_ID,
				storage_path: `${USER_ID}/2`,
				expected_hash: EXPECTED_HASH,
				finding_id: FINDING_ID,
				actor_id: USER_ID,
				actor_ip: '127.0.0.1'
			})
		);
	});

	it('reverts the restoring state when workflow dispatch fails', async () => {
		const { supabase, rpc } = makeSupabase({
			permissions: ['security.file_restore', 'system.backups'],
			rpcResults: {
				mark_finding_restoring: {
					data: {
						status: 'ok',
						file_id: USER_ID,
						file_name: 'spec.pdf',
						version: 2,
						storage_path: `${USER_ID}/2`,
						expected_hash: EXPECTED_HASH
					},
					error: null
				}
			},
			fromResults: {
				file_integrity_backup_checks: {
					data: { check_id: BLOCK_ID, matches_expected: true },
					error: null
				}
			}
		});
		fetchBackupLogsMock.mockResolvedValue([BACKUP_LOG]);
		dispatchWorkflowMock.mockRejectedValue(new Error('GitHub unavailable'));

		const result = (await actions.restoreFinding(
			makeActionEvent(supabase, { fields: { backup_folder: SNAPSHOT } })
		)) as unknown as ActionFailure;

		expect(result.status).toBe(500);
		expect(rpc).toHaveBeenCalledWith('revert_finding_restore', {
			p_finding_id: FINDING_ID,
			p_error: 'GitHub unavailable',
			p_actor_ip: '127.0.0.1'
		});
	});

	it('dispatches a backup check with finding-derived fields', async () => {
		const { supabase } = makeSupabase({
			permissions: ['security.file_restore', 'system.backups'],
			fromResults: {
				file_integrity_findings: {
					data: {
						finding_id: FINDING_ID,
						file_id: USER_ID,
						file_name: 'spec.pdf',
						version: 2,
						storage_path: `${USER_ID}/2`,
						expected_hash: EXPECTED_HASH
					},
					error: null
				}
			}
		});
		fetchBackupLogsMock.mockResolvedValue([BACKUP_LOG]);

		const result = (await actions.checkBackup(
			makeActionEvent(supabase, { fields: { backup_folder: SNAPSHOT } })
		)) as unknown as ActionSuccess;

		expect(result.success).toBe(true);
		expect(dispatchWorkflowMock).toHaveBeenCalledWith(
			'restore-file.yml',
			expect.objectContaining({
				mode: 'check',
				backup_folder: SNAPSHOT,
				file_id: USER_ID,
				storage_path: `${USER_ID}/2`,
				expected_hash: EXPECTED_HASH
			})
		);
	});

	it('rejects an unknown backup snapshot', async () => {
		const { supabase } = makeSupabase({
			permissions: ['security.file_restore', 'system.backups']
		});
		fetchBackupLogsMock.mockResolvedValue([
			{ ...BACKUP_LOG, db_file_name: '2026-10-01/db_backup.dump' }
		]);

		const result = (await actions.checkBackup(
			makeActionEvent(supabase, { fields: { backup_folder: SNAPSHOT } })
		)) as unknown as ActionFailure;

		expect(result.status).toBe(400);
		expect(dispatchWorkflowMock).not.toHaveBeenCalled();
	});

	it('triggers an integrity scan', async () => {
		const { supabase } = makeSupabase({ permissions: ['security.file_resolve'] });

		const result = (await actions.runScanNow(
			makeActionEvent(supabase)
		)) as unknown as ActionSuccess;

		expect(result.success).toBe(true);
		expect(triggerIntegrityScanMock).toHaveBeenCalledWith(
			supabase,
			expect.objectContaining({ actorId: USER_ID, ipAddress: '127.0.0.1' })
		);
	});

	it('maps an already-running scan to 429', async () => {
		const { supabase } = makeSupabase({ permissions: ['security.file_resolve'] });
		triggerIntegrityScanMock.mockResolvedValue({ status: 'already_running' });

		const result = (await actions.runScanNow(
			makeActionEvent(supabase)
		)) as unknown as ActionFailure;

		expect(result.status).toBe(429);
	});

	it('denies scan triggers without security.file_resolve', async () => {
		const { supabase } = makeSupabase({ permissions: ['security.view'] });

		const result = (await actions.runScanNow(
			makeActionEvent(supabase)
		)) as unknown as ActionFailure;

		expect(result.status).toBe(403);
		expect(triggerIntegrityScanMock).not.toHaveBeenCalled();
	});
});
