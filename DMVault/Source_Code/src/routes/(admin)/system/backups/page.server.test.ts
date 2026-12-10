import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BackupSchedule } from '$lib/features/backups/types';
import { fetchBackupSchedule } from '$lib/server/queries/backups';
import { actions } from './+page.server';

const { dispatchWorkflowMock, insertAuditLogMock } = vi.hoisted(() => ({
	dispatchWorkflowMock: vi.fn(),
	insertAuditLogMock: vi.fn()
}));

vi.mock('$lib/server/services/github-actions', () => ({
	dispatchWorkflow: dispatchWorkflowMock
}));
vi.mock('$lib/server/services/audit', () => ({ insertAuditLog: insertAuditLogMock }));
vi.mock('$lib/server/queries/backups', () => ({
	fetchBackupLogs: vi.fn(),
	fetchBackupSchedule: vi.fn()
}));

/** The shape supabase-js produces for a failed fetch (undici timeout). */
const TRANSPORT_ERROR = {
	message: 'TypeError: fetch failed',
	details: 'ConnectTimeoutError: Connect Timeout Error',
	hint: '',
	code: ''
};

const USER_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';
const FOLDER = 'dmvault-backup-2026-09-17T00-00-00Z';

interface ScheduleUpdateResult {
	data: { id: number }[] | null;
	error: unknown;
}

function makeSupabase(
	permissions: string[] | null,
	error: unknown = null,
	scheduleUpdate: ScheduleUpdateResult = { data: [{ id: 1 }], error: null }
) {
	const rpc = vi.fn((fn: string) => {
		if (fn === 'get_my_profile') {
			return Promise.resolve({
				data: [{ first_name: 'Test', middle_name: null, last_name: 'User' }],
				error: null
			});
		}
		return Promise.resolve({ data: permissions, error });
	});
	const select = vi.fn().mockResolvedValue(scheduleUpdate);
	const from = vi.fn(() => ({
		update: vi.fn(() => ({ eq: vi.fn(() => ({ select })) }))
	}));
	return { schema: vi.fn().mockReturnValue({ rpc, from }) } as unknown as SupabaseClient;
}

function makeEvent(supabase: unknown, formData = new FormData()) {
	return {
		request: { formData: async () => formData },
		locals: {
			supabase,
			safeGetSession: async () => ({ session: { user: { id: USER_ID, email: 'a@dmv.test' } } })
		},
		getClientAddress: () => '127.0.0.1'
	};
}

function recoveryFormData(): FormData {
	const fd = new FormData();
	fd.set('backupFolder', FOLDER);
	fd.set('includeStorage', 'false');
	return fd;
}

function scheduleFormData(): FormData {
	const fd = new FormData();
	fd.set('frequency', 'daily');
	fd.set('day_of_week', '');
	fd.set('day_of_month', '');
	fd.set('enabled', 'true');
	return fd;
}

/** Pause submission: differs from the seeded row on `enabled`, so a write occurs. */
function pauseScheduleFormData(): FormData {
	const fd = new FormData();
	fd.set('frequency', 'daily');
	fd.set('day_of_week', '1');
	fd.set('day_of_month', '1');
	fd.set('enabled', 'false');
	return fd;
}

// A transport failure while resolving `api.get_my_permissions()` must never be
// reported as 403 — that reads as an authorization verdict and hides the real
// cause. 503 is honest and retryable.
describe('system/backups actions — permission verification (503 ≠ 403)', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('triggerBackup: 403 when the check verified a denial', async () => {
		const result = (await actions.triggerBackup(
			makeEvent(makeSupabase(['system.backups'])) as never
		)) as { status: number };

		expect(result.status).toBe(403);
		expect(dispatchWorkflowMock).not.toHaveBeenCalled();
	});

	it('triggerBackup: 503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		const result = (await actions.triggerBackup(
			makeEvent(makeSupabase(null, TRANSPORT_ERROR)) as never
		)) as { status: number; data: { message: string } };

		expect(result.status).toBe(503);
		expect(result.data.message).toContain('Could not verify your permissions');
		expect(dispatchWorkflowMock).not.toHaveBeenCalled();
		expect(errorSpy).toHaveBeenCalled();
	});

	it('triggerRecovery: 503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		const result = (await actions.triggerRecovery(
			makeEvent(makeSupabase(null, TRANSPORT_ERROR), recoveryFormData()) as never
		)) as { status: number };

		expect(result.status).toBe(503);
		expect(dispatchWorkflowMock).not.toHaveBeenCalled();
		expect(errorSpy).toHaveBeenCalled();
	});

	it('updateSchedule: 503 when the permission check cannot be reached', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		const result = (await actions.updateSchedule(
			makeEvent(makeSupabase(null, TRANSPORT_ERROR), scheduleFormData()) as never
		)) as { status: number };

		expect(result.status).toBe(503);
		expect(errorSpy).toHaveBeenCalled();
	});

	it('updateSchedule: 403 when the check verified a denial', async () => {
		const result = (await actions.updateSchedule(
			makeEvent(makeSupabase(['system.backups']), scheduleFormData()) as never
		)) as { status: number };

		expect(result.status).toBe(403);
	});
});

// PostgREST reports an RLS-filtered write as 0 rows with no error; a naive
// `.update()` chain would resolve it as success and log a phantom audit entry.
const SCHEDULE_ROW: BackupSchedule = {
	id: 1,
	frequency: 'daily',
	day_of_week: 1,
	day_of_month: 1,
	enabled: true,
	updated_by: null,
	updated_at: '2026-10-01T00:00:00Z'
};

describe('system/backups updateSchedule — zero-row writes are failures', () => {
	afterEach(() => {
		vi.clearAllMocks();
	});

	it('fails instead of reporting success when no rows were updated', async () => {
		vi.mocked(fetchBackupSchedule).mockResolvedValue(SCHEDULE_ROW);

		const result = (await actions.updateSchedule(
			makeEvent(
				makeSupabase(['settings.company'], null, { data: [], error: null }),
				pauseScheduleFormData()
			) as never
		)) as { status: number; data: { message: string } };

		expect(result.status).toBe(500);
		expect(result.data.message).toContain('rejected');
		expect(insertAuditLogMock).not.toHaveBeenCalled();
	});

	it('reports success and audits the change when the row was updated', async () => {
		vi.mocked(fetchBackupSchedule).mockResolvedValue(SCHEDULE_ROW);

		const result = (await actions.updateSchedule(
			makeEvent(makeSupabase(['settings.company']), pauseScheduleFormData()) as never
		)) as { success: boolean };

		expect(result.success).toBe(true);
		expect(insertAuditLogMock).toHaveBeenCalledTimes(1);
	});
});
