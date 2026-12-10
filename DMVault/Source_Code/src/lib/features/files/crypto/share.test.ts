import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FileDek, FileMetadata, KeyDirectoryEntry } from '../types';

const { logAudit, notifyUser, reEncryptDek } = vi.hoisted(() => ({
	logAudit: vi.fn(),
	notifyUser: vi.fn(),
	reEncryptDek: vi.fn(() => ({
		success: true,
		encrypted_dek_hex: 'rewrapped-dek',
		dek_nonce_hex: 'dek-nonce',
		ephemeral_public_key_hex: 'ephemeral-pk',
		error_message: ''
	}))
}));

vi.mock('$lib/pkg/rust', () => ({ re_encrypt_dek_in_vault: reEncryptDek }));
vi.mock('./vault', () => ({
	initWasm: vi.fn().mockResolvedValue(undefined),
	hexToBytes: vi.fn(() => new Uint8Array(0))
}));
vi.mock('$lib/services/audit-client', () => ({ logAudit }));
vi.mock('$lib/services/notification-client', () => ({ notifyUser }));

import {
	buildAccessRows,
	fetchAccessList,
	fetchAccessListResult,
	fetchFileShareAccess,
	fetchKeyDirectory,
	fetchKeyDirectoryResult,
	resolveShareActor,
	shareAllFilesWithUser,
	SHARE_ALREADY_ACCESS_ERROR,
	shareFileWithUser,
	shareFilesWithRecipients
} from './share';

const ACTOR_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TARGET_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const APP_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const FILE_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

/** Minimal supabase-js stand-in capturing file_dek inserts + profile RPC. */
function makeSupabase(
	options: {
		insertError?: { code?: string; message: string };
		insertErrorFor?: (
			payload: Record<string, unknown>
		) => { code?: string; message: string } | null;
	} = {}
) {
	const insert = vi.fn().mockImplementation((payload: Record<string, unknown>) => ({
		error: options.insertErrorFor?.(payload) ?? options.insertError ?? null
	}));
	const from = vi.fn().mockReturnValue({ insert });
	const rpc = vi.fn().mockResolvedValue({
		data: [{ user_id: ACTOR_ID, first_name: 'John', middle_name: 'Paul', last_name: 'Sedillo' }],
		error: null
	});
	const client = { schema: vi.fn().mockReturnValue({ from, rpc }) } as unknown as SupabaseClient;
	return { client, from, insert, rpc };
}

function makeFile(overrides: Partial<FileMetadata> = {}): FileMetadata {
	return {
		file_id: FILE_ID,
		application_id: APP_ID,
		uploader_id: ACTOR_ID,
		uploader_name: null,
		file_name: 'patent-spec.pdf',
		mime_type: 'application/pdf',
		size: 1024,
		storage_path: 'app/file',
		original_hash: 'hash',
		encrypted_hash: 'ehash',
		file_nonce: 'nonce',
		current_version: 1,
		category: 'Specification',
		is_archived: false,
		archived_at: null,
		created_at: '2026-08-08T00:00:00Z',
		updated_at: '2026-08-08T00:00:00Z',
		...overrides
	};
}

const myDek: FileDek = {
	dek_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
	file_id: FILE_ID,
	user_id: ACTOR_ID,
	encrypted_dek: 'aa',
	dek_nonce: 'bb',
	ephemeral_public_key: 'cc',
	created_at: '2026-08-08T00:00:00Z'
};

const target: KeyDirectoryEntry = {
	user_id: TARGET_ID,
	public_key: 'dd',
	first_name: 'Jane',
	middle_name: null,
	last_name: 'Roe',
	role: 'Patent Team'
};

beforeEach(() => {
	vi.clearAllMocks();
});

describe('shareFileWithUser', () => {
	it('inserts the re-wrapped DEK grant for the target user', async () => {
		const { client, from, insert } = makeSupabase();

		const result = await shareFileWithUser({ supabase: client, file: makeFile(), myDek, target });

		expect(result.success).toBe(true);
		expect(from).toHaveBeenCalledWith('file_dek');
		expect(insert).toHaveBeenCalledWith({
			file_id: FILE_ID,
			user_id: TARGET_ID,
			encrypted_dek: 'rewrapped-dek',
			dek_nonce: 'dek-nonce',
			ephemeral_public_key: 'ephemeral-pk'
		});
	});

	it('notifies the recipient with a link to the application vault', async () => {
		const { client } = makeSupabase();

		await shareFileWithUser({ supabase: client, file: makeFile(), myDek, target });

		expect(notifyUser).toHaveBeenCalledWith(client, TARGET_ID, {
			actorId: ACTOR_ID,
			title: 'File Shared With You',
			message: 'J. P. Sedillo shared a file with you: patent-spec.pdf',
			link: `/application/${APP_ID}`
		});
	});

	it('writes a SHARE_FILE audit entry with a structured recipient diff', async () => {
		const { client } = makeSupabase();

		await shareFileWithUser({ supabase: client, file: makeFile(), myDek, target });

		expect(logAudit).toHaveBeenCalledWith({
			eventType: 'SHARE_FILE',
			details: 'shared file "patent-spec.pdf" with Jane Roe',
			severityLevel: 'notice',
			changes: {
				file: { old: null, new: 'patent-spec.pdf' },
				shared_with: { old: null, new: 'Jane Roe' }
			}
		});
	});

	it('reuses a caller-provided actor instead of hitting the profile RPC', async () => {
		const { client, rpc } = makeSupabase();

		await shareFileWithUser({
			supabase: client,
			file: makeFile(),
			myDek,
			target,
			actor: { id: ACTOR_ID, name: 'J. P. Sedillo' }
		});

		expect(rpc).not.toHaveBeenCalled();
		expect(notifyUser).toHaveBeenCalledWith(
			client,
			TARGET_ID,
			expect.objectContaining({ actorId: ACTOR_ID })
		);
	});

	it('sends no notification or audit entry when the grant insert fails', async () => {
		const { client } = makeSupabase({ insertError: { message: 'rls violation' } });

		const result = await shareFileWithUser({ supabase: client, file: makeFile(), myDek, target });

		expect(result).toEqual({ success: false, error: 'rls violation' });
		expect(notifyUser).not.toHaveBeenCalled();
		expect(logAudit).not.toHaveBeenCalled();
	});

	it('reports existing access on a unique-grant conflict without notifying', async () => {
		const { client } = makeSupabase({ insertError: { code: '23505', message: 'duplicate' } });

		const result = await shareFileWithUser({ supabase: client, file: makeFile(), myDek, target });

		expect(result).toEqual({ success: false, error: 'This user already has access.' });
		expect(notifyUser).not.toHaveBeenCalled();
		expect(logAudit).not.toHaveBeenCalled();
	});
});

describe('shareAllFilesWithUser', () => {
	it('sends one notification and one audit entry per shared file', async () => {
		const { client, rpc } = makeSupabase();
		const fileB = makeFile({
			file_id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
			file_name: 'claims.pdf'
		});
		const deks = new Map<string, FileDek>([
			[FILE_ID, myDek],
			[fileB.file_id, { ...myDek, file_id: fileB.file_id }]
		]);

		const result = await shareAllFilesWithUser({
			supabase: client,
			files: [makeFile(), fileB],
			myDeks: deks,
			target
		});

		expect(result).toEqual({
			success: true,
			data: { shared: 2, alreadyHadAccess: 0, skipped: 0, failed: [] }
		});
		expect(notifyUser).toHaveBeenCalledTimes(2);
		expect(notifyUser).toHaveBeenCalledWith(
			client,
			TARGET_ID,
			expect.objectContaining({ message: 'J. P. Sedillo shared a file with you: patent-spec.pdf' })
		);
		expect(notifyUser).toHaveBeenCalledWith(
			client,
			TARGET_ID,
			expect.objectContaining({ message: 'J. P. Sedillo shared a file with you: claims.pdf' })
		);
		expect(logAudit).toHaveBeenCalledTimes(2);
		// The actor profile is resolved once for the whole batch.
		expect(rpc).toHaveBeenCalledTimes(1);
	});

	it('skips files the caller holds no DEK for, without notifying', async () => {
		const { client } = makeSupabase();

		const result = await shareAllFilesWithUser({
			supabase: client,
			files: [makeFile()],
			myDeks: new Map(),
			target
		});

		expect(result).toEqual({
			success: true,
			data: { shared: 0, alreadyHadAccess: 0, skipped: 1, failed: [] }
		});
		expect(notifyUser).not.toHaveBeenCalled();
		expect(logAudit).not.toHaveBeenCalled();
	});
});

describe('shareFilesWithRecipients', () => {
	const targetTwo: KeyDirectoryEntry = {
		user_id: '99999999-9999-4999-8999-999999999999',
		public_key: 'ee',
		first_name: 'John',
		middle_name: null,
		last_name: 'Doe',
		role: 'Copyright Team'
	};
	const fileB = makeFile({
		file_id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
		file_name: 'claims.pdf'
	});
	const deks = new Map<string, FileDek>([
		[FILE_ID, myDek],
		[fileB.file_id, { ...myDek, file_id: fileB.file_id }]
	]);

	it('creates one grant per recipient/file pair and reports progress', async () => {
		const { client, rpc } = makeSupabase();
		const progress: [number, number][] = [];

		const result = await shareFilesWithRecipients({
			supabase: client,
			files: [makeFile(), fileB],
			myDeks: deks,
			targets: [target, targetTwo],
			onProgress: (done, total) => progress.push([done, total])
		});

		expect(result).toEqual({
			success: true,
			data: { shared: 4, alreadyHadAccess: 0, skippedFiles: 0, failed: [], totalPlanned: 4 }
		});
		expect(rpc).toHaveBeenCalledTimes(1);
		expect(progress).toEqual([
			[1, 4],
			[2, 4],
			[3, 4],
			[4, 4]
		]);
	});

	it('counts files without an own DEK once, not once per recipient', async () => {
		const { client } = makeSupabase();
		const partialDeks = new Map<string, FileDek>([[FILE_ID, myDek]]);

		const result = await shareFilesWithRecipients({
			supabase: client,
			files: [makeFile(), fileB],
			myDeks: partialDeks,
			targets: [target, targetTwo]
		});

		expect(result).toEqual({
			success: true,
			data: { shared: 2, alreadyHadAccess: 0, skippedFiles: 1, failed: [], totalPlanned: 2 }
		});
	});

	it('separates already-granted pairs from failures', async () => {
		const { client } = makeSupabase({
			insertErrorFor: (payload) =>
				payload.user_id === TARGET_ID
					? { code: '23505', message: 'duplicate' }
					: { message: 'rls violation' }
		});

		const result = await shareFilesWithRecipients({
			supabase: client,
			files: [makeFile(), fileB],
			myDeks: deks,
			targets: [target, targetTwo]
		});

		expect(result).toEqual({
			success: true,
			data: {
				shared: 0,
				alreadyHadAccess: 2,
				skippedFiles: 0,
				failed: [
					{ fileName: 'patent-spec.pdf', recipientName: 'John Doe', error: 'rls violation' },
					{ fileName: 'claims.pdf', recipientName: 'John Doe', error: 'rls violation' }
				],
				totalPlanned: 4
			}
		});
	});

	it('does not hit the profile RPC when there is nothing to share', async () => {
		const { client, rpc } = makeSupabase();

		const result = await shareFilesWithRecipients({
			supabase: client,
			files: [makeFile()],
			myDeks: new Map(),
			targets: [target]
		});

		expect(result).toEqual({
			success: true,
			data: { shared: 0, alreadyHadAccess: 0, skippedFiles: 1, failed: [], totalPlanned: 0 }
		});
		expect(rpc).not.toHaveBeenCalled();
	});

	it('uses the shared already-access error constant', () => {
		expect(SHARE_ALREADY_ACCESS_ERROR).toBe('This user already has access.');
	});
});

describe('directory + access lookups', () => {
	function makeLookupSupabase(result: { data?: unknown; error?: { message: string } | null }) {
		const rpc = vi
			.fn()
			.mockResolvedValue({ data: result.data ?? null, error: result.error ?? null });
		const client = { schema: vi.fn().mockReturnValue({ rpc }) } as unknown as SupabaseClient;
		return { client, rpc };
	}

	function makeAccessListSupabase(result: { data?: unknown; error?: { message: string } | null }) {
		const order = vi
			.fn()
			.mockResolvedValue({ data: result.data ?? null, error: result.error ?? null });
		const eq = vi.fn().mockReturnValue({ order });
		const select = vi.fn().mockReturnValue({ eq });
		const from = vi.fn().mockReturnValue({ select });
		const client = { schema: vi.fn().mockReturnValue({ from }) } as unknown as SupabaseClient;
		return { client, from, select, eq, order };
	}

	it('distinguishes a failed key directory RPC from an empty directory', async () => {
		const { client } = makeLookupSupabase({ error: { message: 'boom' } });

		await expect(fetchKeyDirectoryResult(client)).resolves.toEqual({
			success: false,
			error: 'Could not load recipients. Try again.'
		});
		await expect(fetchKeyDirectory(client)).resolves.toEqual([]);
	});

	it('distinguishes a failed access-list query from an empty access list', async () => {
		const { client } = makeAccessListSupabase({ error: { message: 'rls' } });

		await expect(fetchAccessListResult(client, FILE_ID)).resolves.toEqual({
			success: false,
			error: 'Could not load access list. Try again.'
		});
		await expect(fetchAccessList(client, FILE_ID)).resolves.toEqual([]);
	});

	it('builds access rows with full names and unique user ids while omitting archived users', () => {
		const jaycee: KeyDirectoryEntry = {
			user_id: ACTOR_ID,
			public_key: 'pk-jaycee',
			first_name: 'Jaycee Mark',
			middle_name: null,
			last_name: 'Ong',
			role: 'System Admin'
		};
		const john: KeyDirectoryEntry = {
			user_id: TARGET_ID,
			public_key: 'pk-john',
			first_name: 'John Mark',
			middle_name: null,
			last_name: 'Ong',
			role: 'Copyright Team'
		};

		const rows = buildAccessRows(
			[
				{ user_id: ACTOR_ID, created_at: '2026-11-06T10:39:21Z' },
				{ user_id: TARGET_ID, created_at: '2026-11-06T10:39:21Z' },
				{ user_id: '99999999-9999-4999-8999-999999999999', created_at: '2026-11-06T10:39:21Z' }
			],
			[jaycee, john]
		);

		expect(rows).toEqual([
			{
				userId: ACTOR_ID,
				name: 'Jaycee Mark Ong',
				role: 'System Admin',
				grantedAt: 'Nov 6, 2026'
			},
			{
				userId: TARGET_ID,
				name: 'John Mark Ong',
				role: 'Copyright Team',
				grantedAt: 'Nov 6, 2026'
			}
		]);
	});

	it('groups existing grants by file id', async () => {
		const { client, rpc } = makeLookupSupabase({
			data: [
				{ file_id: FILE_ID, user_id: TARGET_ID },
				{ file_id: FILE_ID, user_id: ACTOR_ID },
				{ file_id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', user_id: TARGET_ID }
			]
		});

		const access = await fetchFileShareAccess(client, [FILE_ID]);

		expect(rpc).toHaveBeenCalledWith('list_file_share_access', { p_file_ids: [FILE_ID] });
		expect([...(access?.get(FILE_ID) ?? [])].sort()).toEqual([ACTOR_ID, TARGET_ID].sort());
	});

	it('returns null (unknown) when the grant lookup fails', async () => {
		const { client } = makeLookupSupabase({ error: { message: 'rls' } });

		await expect(fetchFileShareAccess(client, [FILE_ID])).resolves.toBeNull();
	});

	it('skips the RPC when the scope is empty', async () => {
		const { client, rpc } = makeLookupSupabase({ data: [] });

		await expect(fetchFileShareAccess(client, [])).resolves.toEqual(new Map());
		expect(rpc).not.toHaveBeenCalled();
	});
});

describe('resolveShareActor', () => {
	it('formats the profile name for notification messages', async () => {
		const { client } = makeSupabase();

		const actor = await resolveShareActor(client);

		expect(actor).toEqual({ id: ACTOR_ID, name: 'J. P. Sedillo' });
	});
});
