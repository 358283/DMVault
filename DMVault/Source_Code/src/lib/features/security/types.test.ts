import { describe, expect, it } from 'vitest';
import {
	BlockedIpEntrySchema,
	CheckBackupFindingSchema,
	DismissFindingSchema,
	FileIntegrityBackupCheckSchema,
	FileIntegrityFindingSchema,
	QuarantineFindingSchema,
	ReleaseFindingSchema,
	RestoreFindingSchema,
	UnblockIpSchema
} from './types';

const BLOCK_ID = '123e4567-e89b-12d3-a456-426614174000';
const USER_ID = 'a47ac10b-58cc-4372-a567-0e02b2c3d499';

describe('UnblockIpSchema', () => {
	it('accepts a UUID block id', () => {
		expect(UnblockIpSchema.parse({ block_id: BLOCK_ID })).toEqual({ block_id: BLOCK_ID });
	});

	it('rejects a malformed block id', () => {
		expect(UnblockIpSchema.safeParse({ block_id: 'not-a-uuid' }).success).toBe(false);
	});

	it('rejects extra keys', () => {
		expect(
			UnblockIpSchema.safeParse({ block_id: BLOCK_ID, ip_address: '203.0.113.9' }).success
		).toBe(false);
	});
});

describe('BlockedIpEntrySchema', () => {
	const ENTRY = {
		id: BLOCK_ID,
		ip_address: '203.0.113.9',
		reason: 'Blocked from audit log: Failed Login',
		blocked_by: USER_ID,
		blocked_by_name: 'J. D. Smith',
		source_log_id: null,
		created_at: '2026-10-31T08:00:00Z',
		expires_at: null
	};

	it('accepts a permanent block with nullable fields', () => {
		expect(BlockedIpEntrySchema.parse(ENTRY)).toEqual(ENTRY);
	});

	it('accepts a temporary block', () => {
		expect(
			BlockedIpEntrySchema.safeParse({
				...ENTRY,
				source_log_id: '987e6543-e21b-12d3-a456-426614174000',
				expires_at: '2026-11-07T08:00:00Z'
			}).success
		).toBe(true);
	});

	it('rejects a malformed row', () => {
		expect(BlockedIpEntrySchema.safeParse({ ...ENTRY, id: 'nope' }).success).toBe(false);
		expect(BlockedIpEntrySchema.safeParse({ ...ENTRY, blocked_by_name: 42 }).success).toBe(false);
	});
});

describe('file integrity finding schemas', () => {
	it('accepts a valid finding row', () => {
		const row = {
			finding_id: BLOCK_ID,
			file_id: USER_ID,
			application_id: null,
			file_name: 'spec.pdf',
			storage_path: `${USER_ID}/2`,
			version: 2,
			kind: 'mismatch',
			expected_hash: 'a'.repeat(64),
			actual_hash: 'b'.repeat(64),
			first_detected_at: '2026-11-01T08:00:00Z',
			last_detected_at: '2026-11-01T08:00:00Z',
			detection_count: 1,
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
			updated_at: '2026-11-01T08:00:00Z'
		};

		expect(FileIntegrityFindingSchema.parse(row)).toEqual(row);
	});

	it('rejects unknown statuses and malformed ids', () => {
		const base = {
			finding_id: BLOCK_ID,
			file_id: USER_ID,
			application_id: null,
			file_name: 'spec.pdf',
			storage_path: `${USER_ID}/2`,
			version: 2,
			kind: 'mismatch',
			expected_hash: null,
			actual_hash: null,
			first_detected_at: '2026-11-01T08:00:00Z',
			last_detected_at: '2026-11-01T08:00:00Z',
			detection_count: 1,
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
			updated_at: '2026-11-01T08:00:00Z'
		};

		expect(FileIntegrityFindingSchema.safeParse({ ...base, status: 'unknown' }).success).toBe(
			false
		);
		expect(FileIntegrityFindingSchema.safeParse({ ...base, finding_id: 'nope' }).success).toBe(
			false
		);
	});

	it('validates backup check rows', () => {
		const row = {
			check_id: BLOCK_ID,
			finding_id: USER_ID,
			file_id: null,
			backup_folder: '2026-11-01',
			storage_path: `${USER_ID}/2`,
			expected_hash: 'a'.repeat(64),
			actual_hash: 'a'.repeat(64),
			matches_expected: true,
			error_message: null,
			checked_at: '2026-11-01T08:00:00Z'
		};
		expect(FileIntegrityBackupCheckSchema.parse(row)).toEqual(row);
		expect(
			FileIntegrityBackupCheckSchema.safeParse({ ...row, matches_expected: 'yes' }).success
		).toBe(false);
	});
});

describe('file integrity action schemas', () => {
	const findingId = BLOCK_ID;

	it('requires a quarantine reason of 5-500 characters', () => {
		expect(
			QuarantineFindingSchema.safeParse({ finding_id: findingId, reason: 'bad' }).success
		).toBe(false);
		expect(QuarantineFindingSchema.parse({ finding_id: findingId, reason: 'tampered' })).toEqual({
			finding_id: findingId,
			reason: 'tampered'
		});
	});

	it('requires release and dismiss notes and rejects extra keys', () => {
		expect(ReleaseFindingSchema.safeParse({ finding_id: findingId, note: 'no' }).success).toBe(
			false
		);
		expect(
			ReleaseFindingSchema.safeParse({
				finding_id: findingId,
				note: 'verified against baseline'
			}).success
		).toBe(true);
		expect(
			DismissFindingSchema.safeParse({ finding_id: findingId, note: 'too short' }).success
		).toBe(false);
		expect(
			QuarantineFindingSchema.safeParse({
				finding_id: findingId,
				reason: 'tampered',
				extra: true
			}).success
		).toBe(false);
	});

	it('validates ISO snapshot folders for restore and backup checks', () => {
		expect(
			RestoreFindingSchema.safeParse({ finding_id: findingId, backup_folder: '11-01-2026' }).success
		).toBe(false);
		expect(
			RestoreFindingSchema.parse({ finding_id: findingId, backup_folder: '2026-11-01' })
		).toEqual({ finding_id: findingId, backup_folder: '2026-11-01' });
		expect(
			CheckBackupFindingSchema.parse({ finding_id: findingId, backup_folder: '2026-11-01' })
		).toEqual({ finding_id: findingId, backup_folder: '2026-11-01' });
	});
});
