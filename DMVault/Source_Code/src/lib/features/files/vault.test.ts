import { describe, expect, it } from 'vitest';
import type {
	ApplicationFile,
	ClientVaultApplication,
	FileLedger,
	KeyDirectoryEntry
} from './types';
import {
	activeCategoriesOf,
	applicationMatchesQuery,
	buildUploadNotificationMessage,
	buildVersionDiffRows,
	countFilesByCategory,
	extractFileExtension,
	fileNotAllowedError,
	filePassesVaultFilters,
	fileSizeLimitError,
	filterAndSortVaultFiles,
	formatVersionGap,
	hasActiveContentSignature,
	isAllowedFileMetadata,
	matchesFileMagicBytes,
	resolveTeamNotificationRecipients,
	resolveTeamRecipients,
	sortVaultFiles,
	truncateHash,
	validateVaultFileBytes
} from './vault';

// ─── Fixtures ────────────────────────────────────────────────────────────────

function makeFile(overrides: Partial<ApplicationFile> = {}): ApplicationFile {
	return {
		file_id: 'f1',
		application_id: 'a1',
		uploader_id: 'u1',
		file_name: 'specification.pdf',
		mime_type: 'application/pdf',
		size: 1024,
		storage_path: 'f1/1',
		original_hash: 'hash',
		encrypted_hash: 'ehash',
		file_nonce: 'nonce',
		current_version: 1,
		category: 'Specification',
		is_archived: false,
		archived_at: null,
		created_at: '2026-07-01T00:00:00.000Z',
		updated_at: '2026-07-01T00:00:00.000Z',
		uploader_name: 'J. Doe',
		...overrides
	};
}

function makeApp(overrides: Partial<ClientVaultApplication> = {}): ClientVaultApplication {
	return {
		application_id: 'a1',
		application_number: 'APP-2026-001',
		title_of_invention: 'Portable Water Filter',
		status: 'Drafting',
		filling_date: null,
		team_assigned: 'Patent Team',
		created_at: '2026-07-01T00:00:00.000Z',
		type_of_invention: { id: 1, name: 'Utility Model' },
		...overrides
	};
}

function makeBlock(overrides: Partial<FileLedger> = {}): FileLedger {
	return {
		block_id: 'b1',
		file_id: 'f1',
		sequence: 1,
		previous_block: '0',
		hash: 'aaa111',
		uploader_id: 'u1',
		uploader_name: null,
		timestamp_ms: 1_700_000_000_000,
		file_hash: 'fff111',
		created_at: '2026-07-01T00:00:00.000Z',
		...overrides
	};
}

function makeEntry(overrides: Partial<KeyDirectoryEntry> = {}): KeyDirectoryEntry {
	return {
		user_id: 'u1',
		public_key: 'pk',
		first_name: 'Jane',
		middle_name: null,
		last_name: 'Doe',
		role: 'Patent Team',
		...overrides
	};
}

// ─── Search / filter ─────────────────────────────────────────────────────────

describe('applicationMatchesQuery', () => {
	it('matches title and application number case-insensitively', () => {
		expect(applicationMatchesQuery(makeApp(), 'water')).toBe(true);
		expect(applicationMatchesQuery(makeApp(), 'APP-2026')).toBe(true);
		expect(applicationMatchesQuery(makeApp(), 'trademark')).toBe(false);
	});

	it('never matches an empty query', () => {
		expect(applicationMatchesQuery(makeApp(), '   ')).toBe(false);
	});
});

describe('filePassesVaultFilters', () => {
	it('passes everything when no filters are active', () => {
		expect(filePassesVaultFilters(makeFile(), '', false, new Set())).toBe(true);
	});

	it('filters by category chips', () => {
		const claims = new Set(['Claims'] as const);
		expect(filePassesVaultFilters(makeFile(), '', false, claims)).toBe(false);
		expect(filePassesVaultFilters(makeFile({ category: 'Claims' }), '', false, claims)).toBe(true);
	});

	it('matches by file name or by owning application', () => {
		expect(filePassesVaultFilters(makeFile(), 'spec', false, new Set())).toBe(true);
		expect(filePassesVaultFilters(makeFile(), 'water', true, new Set())).toBe(true);
		expect(filePassesVaultFilters(makeFile(), 'water', false, new Set())).toBe(false);
	});
});

describe('filterAndSortVaultFiles', () => {
	it('reveals all application files when the query matches the application', () => {
		const files = [
			makeFile({ file_id: 'f1', file_name: 'a.pdf' }),
			makeFile({ file_id: 'f2', file_name: 'b.pdf' })
		];
		const result = filterAndSortVaultFiles(files, makeApp(), {
			query: 'water filter',
			categories: new Set(),
			sort: { column: 'name', dir: 'asc' }
		});
		expect(result.map((f) => f.file_id)).toEqual(['f1', 'f2']);
	});
});

describe('sortVaultFiles', () => {
	it('orders by size with a name tie-break', () => {
		const files = [
			makeFile({ file_id: 'f1', file_name: 'b.pdf', size: 100 }),
			makeFile({ file_id: 'f2', file_name: 'a.pdf', size: 100 }),
			makeFile({ file_id: 'f3', file_name: 'c.pdf', size: 50 })
		];
		const asc = sortVaultFiles(files, { column: 'size', dir: 'asc' });
		expect(asc.map((f) => f.file_id)).toEqual(['f3', 'f2', 'f1']);
		const desc = sortVaultFiles(files, { column: 'size', dir: 'desc' });
		expect(desc.map((f) => f.file_id)).toEqual(['f2', 'f1', 'f3']);
	});
});

describe('category counts', () => {
	it('counts per category and orders by frequency then name', () => {
		const files = [
			makeFile({ file_id: 'f1', category: 'Claims' }),
			makeFile({ file_id: 'f2', category: 'Claims' }),
			makeFile({ file_id: 'f3', category: 'Abstract' })
		];
		expect(countFilesByCategory(files)).toEqual({ Claims: 2, Abstract: 1 });
		expect(activeCategoriesOf(files)).toEqual(['Claims', 'Abstract']);
	});
});

// ─── Lineage helpers ─────────────────────────────────────────────────────────

describe('truncateHash', () => {
	it('keeps head and tail with an ellipsis', () => {
		expect(truncateHash('0123456789abcdef', 6, 4)).toBe('012345…cdef');
	});

	it('passes short hashes through and tolerates nullish', () => {
		expect(truncateHash('abc', 6, 4)).toBe('abc');
		expect(truncateHash(null)).toBe('N/A');
	});
});

describe('formatVersionGap', () => {
	it('describes elapsed time between versions', () => {
		const hour = 3_600_000;
		expect(formatVersionGap(hour * 5, 0)).toBe('5 hours later');
		expect(formatVersionGap(hour * 49, 0)).toBe('2 days later');
		expect(formatVersionGap(0, 0)).toBe('moments later');
	});
});

describe('buildVersionDiffRows', () => {
	const older = makeBlock({ sequence: 1, hash: 'aaa111', file_hash: 'fff111' });
	const newer = makeBlock({
		block_id: 'b2',
		sequence: 2,
		previous_block: 'aaa111',
		hash: 'bbb222',
		file_hash: 'fff222',
		uploader_id: 'u2',
		timestamp_ms: 1_700_100_000_000
	});
	const names = new Map([
		['u1', 'J. Doe'],
		['u2', 'A. Smith']
	]);

	it('marks changed rows and confirms a valid chain link', () => {
		const rows = buildVersionDiffRows(older, newer, names, new Map([[2, 2048]]));
		const byLabel = new Map(rows.map((row) => [row.label, row]));
		expect(byLabel.get('Uploaded By')?.changed).toBe(true);
		expect(byLabel.get('Uploaded By')?.b).toBe('A. Smith');
		expect(byLabel.get('File Hash (SHA-256)')?.changed).toBe(true);
		expect(byLabel.get('Chain Link')?.changed).toBe(false);
		expect(byLabel.get('Chain Link')?.b).toBe('Links to v1');
		expect(byLabel.get('Blob Size')?.a).toBe('N/A');
		expect(byLabel.get('Blob Size')?.b).toBe('2.0 KB');
	});

	it('flags a forked chain when the newer block does not link back', () => {
		const forked = { ...newer, previous_block: 'zzz999' };
		const rows = buildVersionDiffRows(older, forked, names);
		const link = rows.find((row) => row.label === 'Chain Link');
		expect(link?.changed).toBe(true);
		expect(link?.b).toContain('Forked');
	});
});

// ─── Team recipients ─────────────────────────────────────────────────────────

describe('resolveTeamRecipients', () => {
	const directory = [
		makeEntry({ user_id: 'self', role: 'Patent Team' }),
		makeEntry({ user_id: 'mate', role: 'Patent Team' }),
		makeEntry({ user_id: 'admin', role: 'System Admin' }),
		makeEntry({ user_id: 'other', role: 'Trademark Team' })
	];

	it('returns uploader + assigned team + System Admins', () => {
		const recipients = resolveTeamRecipients(directory, 'Patent Team', 'self');
		expect(recipients.map((r) => r.user_id)).toEqual(['self', 'mate', 'admin']);
	});

	it('returns only the uploader when the application has no team', () => {
		const recipients = resolveTeamRecipients(directory, null, 'self');
		expect(recipients.map((r) => r.user_id)).toEqual(['self']);
	});

	it('returns the team even when the uploader holds no key', () => {
		const recipients = resolveTeamRecipients(directory, 'Trademark Team', 'ghost');
		expect(recipients.map((r) => r.user_id)).toEqual(['admin', 'other']);
	});
});

// --- Upload notifications ----------------------------------------------------

describe('resolveTeamNotificationRecipients', () => {
	const directory = [
		makeEntry({ user_id: 'self', role: 'Patent Team' }),
		makeEntry({ user_id: 'mate', role: 'Patent Team' }),
		makeEntry({ user_id: 'admin', role: 'System Admin' }),
		makeEntry({ user_id: 'other', role: 'Trademark Team' })
	];

	it('returns assigned team members minus the uploader, excluding System Admins', () => {
		const recipients = resolveTeamNotificationRecipients(directory, 'Patent Team', 'self');
		expect(recipients.map((r) => r.user_id)).toEqual(['mate']);
	});

	it('returns nobody when the application has no team assigned', () => {
		expect(resolveTeamNotificationRecipients(directory, null, 'self')).toEqual([]);
	});

	it('matches only the assigned team role', () => {
		const recipients = resolveTeamNotificationRecipients(directory, 'Trademark Team', 'self');
		expect(recipients.map((r) => r.user_id)).toEqual(['other']);
	});
});

describe('buildUploadNotificationMessage', () => {
	it('uses the singular form for a single file', () => {
		expect(buildUploadNotificationMessage('J. Doe', 'Water Filter', ['spec.pdf'])).toBe(
			'J. Doe uploaded a file to "Water Filter": spec.pdf'
		);
	});

	it('lists up to three file names for multi-file batches', () => {
		expect(
			buildUploadNotificationMessage('J. Doe', 'Water Filter', ['a.pdf', 'b.pdf', 'c.pdf'])
		).toBe('J. Doe uploaded 3 files to "Water Filter": a.pdf, b.pdf, c.pdf');
	});

	it('caps longer batches with a "+N more" suffix', () => {
		expect(
			buildUploadNotificationMessage('J. Doe', 'Water Filter', ['a', 'b', 'c', 'd', 'e'])
		).toBe('J. Doe uploaded 5 files to "Water Filter": a, b, c, +2 more');
	});
});

describe('fileSizeLimitError', () => {
	it('mentions the human-readable limit', () => {
		expect(fileSizeLimitError()).toBe('File exceeds the 50.0 MB size limit.');
	});
});

// --- File upload XSS / type validation ---------------------------------------

describe('extractFileExtension & isAllowedFileMetadata', () => {
	it('extracts lowercase extensions and rejects missing or leading-dot names', () => {
		expect(extractFileExtension('Spec.PDF')).toBe('pdf');
		expect(extractFileExtension('archive.tar.zip')).toBe('zip');
		expect(extractFileExtension('noext')).toBe('');
		expect(extractFileExtension('.gitignore')).toBe('');
		expect(extractFileExtension('trailing.')).toBe('');
	});

	it('accepts allowlisted document and raster image formats', () => {
		expect(isAllowedFileMetadata({ name: 'specification.pdf', type: 'application/pdf' })).toBe(
			true
		);
		expect(
			isAllowedFileMetadata({
				name: 'claims.docx',
				type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
			})
		).toBe(true);
		expect(isAllowedFileMetadata({ name: 'drawing.png', type: 'image/png' })).toBe(true);
		expect(isAllowedFileMetadata({ name: 'notes.txt', type: 'text/plain; charset=utf-8' })).toBe(
			true
		);
		expect(isAllowedFileMetadata({ name: 'bundle.zip', type: '' })).toBe(true);
	});

	it('rejects SVG, HTML, XML, JS, executables, and markup-tainted filenames', () => {
		expect(isAllowedFileMetadata({ name: 'xss.svg', type: 'image/svg+xml' })).toBe(false);
		expect(isAllowedFileMetadata({ name: 'xss.svg', type: 'image/png' })).toBe(false);
		expect(isAllowedFileMetadata({ name: 'payload.html', type: 'text/html' })).toBe(false);
		expect(isAllowedFileMetadata({ name: 'payload.htm', type: 'text/plain' })).toBe(false);
		expect(isAllowedFileMetadata({ name: 'payload.xhtml', type: 'application/xhtml+xml' })).toBe(
			false
		);
		expect(isAllowedFileMetadata({ name: 'payload.xml', type: 'application/xml' })).toBe(false);
		expect(isAllowedFileMetadata({ name: 'script.js', type: 'text/javascript' })).toBe(false);
		expect(isAllowedFileMetadata({ name: 'disguised.pdf', type: 'text/html' })).toBe(false);
		expect(isAllowedFileMetadata({ name: 'disguised.png', type: 'image/svg+xml' })).toBe(false);
		expect(
			isAllowedFileMetadata({ name: '<img src=x onerror=alert(1)>.pdf', type: 'application/pdf' })
		).toBe(false);
	});
});

describe('hasActiveContentSignature & validateVaultFileBytes', () => {
	const enc = new TextEncoder();

	it('detects HTML, SVG, XML, script tags, and inline event handlers in leading bytes', () => {
		expect(hasActiveContentSignature(enc.encode('<svg onload="alert(1)"></svg>'))).toBe(true);
		expect(hasActiveContentSignature(enc.encode('<!DOCTYPE html><html></html>'))).toBe(true);
		expect(hasActiveContentSignature(enc.encode('hello <script>alert(1)</script>'))).toBe(true);
		expect(hasActiveContentSignature(enc.encode('<?xml version="1.0"?><svg/>'))).toBe(true);
		expect(hasActiveContentSignature(enc.encode('click javascript:alert(1)'))).toBe(true);
		expect(hasActiveContentSignature(enc.encode('plain text patent abstract'))).toBe(false);
	});

	it('validates magic bytes for binary formats and rejects renamed XSS payloads', () => {
		const validPdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
		const validPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
		const validJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
		const validZip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
		const svgBytes = enc.encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

		expect(validateVaultFileBytes(validPdf, 'spec.pdf', 'application/pdf')).toBeNull();
		expect(validateVaultFileBytes(validPng, 'drawing.png', 'image/png')).toBeNull();
		expect(validateVaultFileBytes(validJpg, 'photo.jpg', 'image/jpeg')).toBeNull();
		expect(
			validateVaultFileBytes(
				validZip,
				'claims.docx',
				'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
			)
		).toBeNull();
		expect(
			validateVaultFileBytes(enc.encode('Clean plain text notes'), 'notes.txt', 'text/plain')
		).toBeNull();

		// SVG or HTML renamed to .png, .pdf, or .txt is rejected
		expect(validateVaultFileBytes(svgBytes, 'drawing.png', 'image/png')).toBe(
			fileNotAllowedError('drawing.png')
		);
		expect(validateVaultFileBytes(svgBytes, 'spec.pdf', 'application/pdf')).toBe(
			fileNotAllowedError('spec.pdf')
		);
		expect(validateVaultFileBytes(svgBytes, 'notes.txt', 'text/plain')).toBe(
			fileNotAllowedError('notes.txt')
		);
		expect(matchesFileMagicBytes(enc.encode('not a pdf'), 'pdf')).toBe(false);
	});
});
