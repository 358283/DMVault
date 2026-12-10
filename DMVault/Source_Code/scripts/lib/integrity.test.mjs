import { describe, expect, it } from 'vitest';
import {
	classifyFileStatus,
	summarizeResults,
	findingsOf,
	isNotFoundError,
	sha256Hex,
	shortHash,
	escapeHtml,
	planFindingMutations,
	buildAutoResolutionDetails,
	buildScanAlertSubject,
	buildScanAlertEmailHtml,
	buildScanAlertEmailText,
	emptyScanCounts,
	SCAN_RESULT_COLUMNS,
	toScanResultRow
} from './integrity.mjs';

describe('sha256Hex', () => {
	it('hashes bytes to lowercase hex (SHA-256 of "abc")', () => {
		expect(sha256Hex(Buffer.from('abc'))).toBe(
			'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
		);
	});
});

describe('isNotFoundError', () => {
	it('matches numeric and string 404 statuses', () => {
		expect(isNotFoundError({ statusCode: '404', message: 'Object not found' })).toBe(true);
		expect(isNotFoundError({ status: 404, message: '' })).toBe(true);
	});

	it('matches not-found messages regardless of case', () => {
		expect(isNotFoundError({ message: 'The object was not found' })).toBe(true);
	});

	it('rejects other errors', () => {
		expect(isNotFoundError({ statusCode: '500', message: 'Internal error' })).toBe(false);
		expect(isNotFoundError(null)).toBe(false);
	});
});

describe('classifyFileStatus', () => {
	it('flags a vanished blob as missing', () => {
		expect(
			classifyFileStatus({
				expectedHash: 'a'.repeat(64),
				actualHash: null,
				downloadError: { statusCode: '404', message: 'Object not found' }
			})
		).toBe('missing');
	});

	it('flags a transient download failure as error', () => {
		expect(
			classifyFileStatus({
				expectedHash: 'a'.repeat(64),
				actualHash: null,
				downloadError: { statusCode: '500', message: 'gateway timeout' }
			})
		).toBe('error');
	});

	it('flags rows without a recorded hash as no_baseline', () => {
		expect(
			classifyFileStatus({ expectedHash: null, actualHash: 'b'.repeat(64), downloadError: null })
		).toBe('no_baseline');
	});

	it('verifies matching hashes', () => {
		expect(
			classifyFileStatus({
				expectedHash: 'a'.repeat(64),
				actualHash: 'a'.repeat(64),
				downloadError: null
			})
		).toBe('verified');
	});

	it('flags differing hashes as mismatch', () => {
		expect(
			classifyFileStatus({
				expectedHash: 'a'.repeat(64),
				actualHash: 'b'.repeat(64),
				downloadError: null
			})
		).toBe('mismatch');
	});

	it('prioritizes download errors over the baseline check', () => {
		expect(
			classifyFileStatus({
				expectedHash: null,
				actualHash: null,
				downloadError: { statusCode: '404', message: 'not found' }
			})
		).toBe('missing');
	});
});

describe('summarizeResults / findingsOf', () => {
	const results = [
		{ status: 'verified' },
		{ status: 'verified' },
		{ status: 'mismatch' },
		{ status: 'missing' },
		{ status: 'error' },
		{ status: 'no_baseline' }
	];

	it('tallies every status bucket', () => {
		expect(summarizeResults(results)).toEqual({
			total: 6,
			verified: 2,
			mismatched: 1,
			missing: 1,
			errored: 1,
			noBaseline: 1
		});
	});

	it('returns zeros for an empty scan', () => {
		expect(summarizeResults([])).toEqual(emptyScanCounts());
	});

	it('findings exclude verified and no_baseline rows', () => {
		expect(findingsOf(results).map((r) => r.status)).toEqual(['mismatch', 'missing', 'error']);
	});
});

describe('shortHash / escapeHtml', () => {
	it('truncates hashes for display', () => {
		expect(shortHash('abcdef1234567890')).toBe('abcdef123456…');
		expect(shortHash(null)).toBe('—');
	});

	it('escapes HTML-significant characters', () => {
		expect(escapeHtml('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
	});
});

describe('alert email builders', () => {
	const counts = { total: 10, verified: 8, mismatched: 1, missing: 1, errored: 0, noBaseline: 0 };
	const findings = [
		{
			file_name: '<script>alert(1)</script>.pdf',
			version: 2,
			status: 'mismatch',
			expected_hash: 'a'.repeat(64),
			actual_hash: 'b'.repeat(64),
			error_message: null
		},
		{
			file_name: 'missing.docx',
			version: 1,
			status: 'missing',
			expected_hash: 'c'.repeat(64),
			actual_hash: null,
			error_message: 'Object not found'
		}
	];

	it('subject summarizes the issue count', () => {
		expect(buildScanAlertSubject(counts)).toBe(
			'DMVault integrity scan alert: 2 files need attention'
		);
		expect(buildScanAlertSubject({ ...counts, mismatched: 0 })).toContain('1 file needs');
	});

	it('html escapes interpolated file names and links to the Security page', () => {
		const html = buildScanAlertEmailHtml({
			counts,
			findings,
			origin: 'https://dmv.example.com',
			startedAt: '2026-08-15 03:00:00'
		});
		expect(html).not.toContain('<script>alert(1)</script>');
		expect(html).toContain('&lt;script&gt;');
		expect(html).toContain('https://dmv.example.com/system/security');
		expect(html).toContain('Investigate Findings');
		expect(html).toContain('DMV IP CONSULTING');
	});

	it('html notes the remainder when findings exceed the render limit', () => {
		const many = Array.from({ length: 30 }, (_, i) => ({
			file_name: `file-${i}.pdf`,
			version: 1,
			status: 'mismatch',
			expected_hash: 'a'.repeat(64),
			actual_hash: 'b'.repeat(64),
			error_message: null
		}));
		const html = buildScanAlertEmailHtml({
			counts: { ...counts, mismatched: 30 },
			findings: many,
			origin: 'https://dmv.example.com',
			startedAt: '2026-08-15 03:00:00'
		});
		expect(html).toContain('and 5 more');
	});

	it('text companion lists every finding with both hashes', () => {
		const text = buildScanAlertEmailText({
			counts,
			findings,
			origin: 'https://dmv.example.com',
			startedAt: '2026-08-15 03:00:00'
		});
		expect(text).toContain('2 of 10 file(s) failed verification');
		expect(text).toContain('missing.docx (v1) — missing');
		expect(text).toContain('https://dmv.example.com/system/security');
	});
});

describe('planFindingMutations', () => {
	const DETECTED_AT = '2026-11-01T12:00:00.000Z';
	const SCAN_ID = '11111111-1111-4111-8111-111111111111';

	function result(overrides = {}) {
		return {
			file_id: '22222222-2222-4222-8222-222222222222',
			application_id: '33333333-3333-4333-8333-333333333333',
			file_name: 'spec.pdf',
			storage_path: '22222222-2222-4222-8222-222222222222/2',
			version: 2,
			status: 'mismatch',
			expected_hash: 'a'.repeat(64),
			actual_hash: 'b'.repeat(64),
			...overrides
		};
	}

	it('opens a new finding for an unmatched issue result', () => {
		const plan = planFindingMutations({
			existing: [],
			results: [result()],
			scanId: SCAN_ID,
			detectedAt: DETECTED_AT
		});

		expect(plan.resolutions).toEqual([]);
		expect(plan.updates).toEqual([]);
		expect(plan.inserts).toHaveLength(1);
		expect(plan.inserts[0]).toMatchObject({
			status: 'open',
			kind: 'mismatch',
			detection_count: 1,
			first_detected_at: DETECTED_AT,
			last_detected_at: DETECTED_AT,
			latest_scan_id: SCAN_ID
		});
	});

	it('increments an existing open finding instead of duplicating it', () => {
		const plan = planFindingMutations({
			existing: [
				{
					finding_id: '44444444-4444-4444-8444-444444444444',
					file_id: result().file_id,
					storage_path: result().storage_path,
					status: 'open',
					detection_count: 3
				}
			],
			results: [result()],
			scanId: SCAN_ID,
			detectedAt: DETECTED_AT
		});

		expect(plan.inserts).toEqual([]);
		expect(plan.resolutions).toEqual([]);
		expect(plan.updates).toHaveLength(1);
		expect(plan.updates[0]).toMatchObject({
			finding_id: '44444444-4444-4444-8444-444444444444',
			detection_count: 4,
			last_detected_at: DETECTED_AT
		});
	});

	it('keeps a quarantined finding quarantined while updating detection data', () => {
		const plan = planFindingMutations({
			existing: [
				{
					finding_id: '55555555-5555-4555-8555-555555555555',
					file_id: result().file_id,
					storage_path: result().storage_path,
					status: 'quarantined',
					detection_count: 1
				}
			],
			results: [result()],
			scanId: SCAN_ID,
			detectedAt: DETECTED_AT
		});

		expect(plan.updates[0].detection_count).toBe(2);
		expect(plan.updates[0]).not.toHaveProperty('status');
	});

	it('auto-resolves open findings when a later scan verifies the file', () => {
		const plan = planFindingMutations({
			existing: [
				{
					finding_id: '66666666-6666-4666-8666-666666666666',
					file_id: result().file_id,
					storage_path: result().storage_path,
					status: 'open',
					detection_count: 1
				}
			],
			results: [result({ status: 'verified', actual_hash: 'a'.repeat(64) })],
			scanId: SCAN_ID,
			detectedAt: DETECTED_AT
		});

		expect(plan.resolutions).toEqual([
			{
				finding_id: '66666666-6666-4666-8666-666666666666',
				resolved_at: DETECTED_AT,
				note: `Automatically resolved by integrity scan ${SCAN_ID}`
			}
		]);
		expect(plan.inserts).toEqual([]);
		expect(plan.updates).toEqual([]);
	});

	it('never auto-resolves a quarantined finding', () => {
		const plan = planFindingMutations({
			existing: [
				{
					finding_id: '77777777-7777-4777-8777-777777777777',
					file_id: result().file_id,
					storage_path: result().storage_path,
					status: 'quarantined',
					detection_count: 1
				}
			],
			results: [result({ status: 'verified', actual_hash: 'a'.repeat(64) })],
			scanId: SCAN_ID,
			detectedAt: DETECTED_AT
		});

		expect(plan.resolutions).toEqual([]);
	});

	it('matches purged-file findings by storage path when file_id is null', () => {
		const plan = planFindingMutations({
			existing: [
				{
					finding_id: '88888888-8888-4888-8888-888888888888',
					file_id: null,
					storage_path: result().storage_path,
					status: 'open',
					detection_count: 1
				}
			],
			results: [result({ file_id: null })],
			scanId: SCAN_ID,
			detectedAt: DETECTED_AT
		});

		expect(plan.updates).toHaveLength(1);
		expect(plan.inserts).toEqual([]);
	});

	it('ignores verified and no_baseline results when no finding exists', () => {
		const plan = planFindingMutations({
			existing: [],
			results: [
				result({ status: 'verified' }),
				result({ status: 'no_baseline', expected_hash: null, actual_hash: null })
			],
			scanId: SCAN_ID,
			detectedAt: DETECTED_AT
		});

		expect(plan).toEqual({ inserts: [], updates: [], resolutions: [] });
	});

	it('builds a readable auto-resolution audit message', () => {
		expect(buildAutoResolutionDetails(1)).toBe(
			'Automatically resolved 1 file integrity finding after a verified scan.'
		);
		expect(buildAutoResolutionDetails(3)).toContain('3 file integrity findings');
	});
});

describe('toScanResultRow', () => {
	const result = {
		file_id: '11111111-1111-4111-8111-111111111111',
		application_id: '33333333-3333-4333-8333-333333333333',
		file_name: 'deed.pdf',
		storage_path: 'app/deed.pdf.enc',
		version: 2,
		expected_hash: 'aa',
		actual_hash: 'bb',
		status: 'mismatch',
		size_bytes: 1024,
		error_message: null
	};

	it('drops fields that are not scan-result columns (e.g. application_id)', () => {
		const row = toScanResultRow(result, 'scan-1');
		expect(row).not.toHaveProperty('application_id');
		expect(Object.keys(row).sort()).toEqual([...SCAN_RESULT_COLUMNS].sort());
	});

	it('stamps the scan id and keeps result values', () => {
		expect(toScanResultRow(result, 'scan-1')).toMatchObject({
			scan_id: 'scan-1',
			file_id: result.file_id,
			version: 2,
			status: 'mismatch',
			size_bytes: 1024
		});
	});

	it('nulls missing optional fields', () => {
		const row = toScanResultRow({ file_name: 'x', storage_path: 'p', status: 'missing' }, 's');
		expect(row.actual_hash).toBeNull();
		expect(row.file_id).toBeNull();
	});
});
