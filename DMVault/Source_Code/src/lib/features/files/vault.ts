/**
 * Pure helpers for the client vault page (`/files/[id]`): keyword search,
 * category filtering, row ordering, hash display, and version-lineage diffs.
 * Everything here is side-effect free so it stays unit-testable without
 * Svelte, Supabase, or WASM.
 */
import { formatBytes } from '$lib/utils/formatter';
import { containsMarkup } from '$lib/utils/input-injection';
import {
	ALLOWED_FILE_EXTENSIONS,
	ALLOWED_FILE_MIME_TYPES,
	MAX_FILE_SIZE_BYTES
} from './types';
import type {
	ApplicationFile,
	ClientVaultApplication,
	FileCategory,
	FileLedger,
	KeyDirectoryEntry,
	VaultFileSort
} from './types';

/** Normalizes a search term: trimmed, case-folded, single-spaced. */
export function normalizeVaultQuery(query: string): string {
	return query.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** An application matches when its title or application number contains the query. */
export function applicationMatchesQuery(app: ClientVaultApplication, query: string): boolean {
	const q = normalizeVaultQuery(query);
	if (!q) return false;
	return (
		app.title_of_invention.toLowerCase().includes(q) ||
		(app.application_number ?? '').toLowerCase().includes(q)
	);
}

/**
 * A file is visible when its category passes the chip filter AND the query is
 * empty, matched by the file name, or matched by the owning application
 * (searching an application title reveals all of that application's files).
 */
export function filePassesVaultFilters(
	file: ApplicationFile,
	query: string,
	applicationMatched: boolean,
	categories: ReadonlySet<FileCategory>
): boolean {
	if (categories.size > 0 && !categories.has(file.category)) return false;
	const q = normalizeVaultQuery(query);
	if (!q) return true;
	return applicationMatched || file.file_name.toLowerCase().includes(q);
}

export interface VaultFilter {
	query: string;
	categories: ReadonlySet<FileCategory>;
	sort: VaultFileSort;
}

/** Filters one application's files and orders them per the vault sort. */
export function filterAndSortVaultFiles(
	files: ApplicationFile[],
	app: ClientVaultApplication,
	filter: VaultFilter
): ApplicationFile[] {
	const appMatched = applicationMatchesQuery(app, filter.query);
	const visible = files.filter((file) =>
		filePassesVaultFilters(file, filter.query, appMatched, filter.categories)
	);
	return sortVaultFiles(visible, filter.sort);
}

/** Orders files by the vault sort column; ties break on name then id (always
 * ascending - the direction applies to the primary key only). */
export function sortVaultFiles(files: ApplicationFile[], sort: VaultFileSort): ApplicationFile[] {
	const direction = sort.dir === 'asc' ? 1 : -1;
	return [...files].sort((a, b) => {
		let primary = 0;
		switch (sort.column) {
			case 'name':
				primary = a.file_name.localeCompare(b.file_name);
				break;
			case 'created_at':
				primary = a.created_at.localeCompare(b.created_at);
				break;
			case 'size':
				primary = a.size - b.size;
				break;
			case 'current_version':
				primary = a.current_version - b.current_version;
				break;
		}
		if (primary !== 0) return primary * direction;
		const byName = a.file_name.localeCompare(b.file_name);
		if (byName !== 0) return byName;
		return a.file_id.localeCompare(b.file_id);
	});
}

/** Counts files per category across the whole vault (drives chip counts). */
export function countFilesByCategory(
	files: ApplicationFile[]
): Partial<Record<FileCategory, number>> {
	const counts: Partial<Record<FileCategory, number>> = {};
	for (const file of files) {
		counts[file.category] = (counts[file.category] ?? 0) + 1;
	}
	return counts;
}

/** Categories present in the vault, ordered by frequency (desc) then name. */
export function activeCategoriesOf(files: ApplicationFile[]): FileCategory[] {
	const counts = countFilesByCategory(files);
	return (Object.keys(counts) as FileCategory[]).sort((a, b) => {
		const byCount = (counts[b] ?? 0) - (counts[a] ?? 0);
		return byCount !== 0 ? byCount : a.localeCompare(b);
	});
}

/** Truncates a ledger hash to `head…tail` for display; short hashes pass through. */
export function truncateHash(hash: string | null | undefined, head = 10, tail = 6): string {
	if (!hash) return 'N/A';
	if (hash.length <= head + tail + 1) return hash;
	return `${hash.slice(0, head)}…${hash.slice(-tail)}`;
}

/** Formats a ledger millisecond timestamp as "Mar 15, 2026 · 10:15 AM". */
export function formatLedgerTimestamp(timestampMs: number): string {
	const date = new Date(timestampMs);
	if (Number.isNaN(date.getTime())) return 'N/A';
	const day = date.toLocaleDateString('en-US', {
		month: 'short',
		day: 'numeric',
		year: 'numeric'
	});
	const time = date.toLocaleTimeString('en-US', {
		hour: 'numeric',
		minute: '2-digit',
		hour12: true
	});
	return `${day} · ${time}`;
}

/** Human-readable elapsed time between two versions, e.g. "3 days later". */
export function formatVersionGap(laterMs: number, earlierMs: number): string {
	const delta = Math.max(0, laterMs - earlierMs);
	const minutes = Math.floor(delta / 60_000);
	if (minutes < 1) return 'moments later';
	if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} later`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} later`;
	const days = Math.floor(hours / 24);
	return `${days} day${days === 1 ? '' : 's'} later`;
}

/**
 * Resolves dropzone upload recipients: the uploader always, plus the
 * application's assigned team and System Admins (key-directory role match).
 * Applications without a team share with the uploader only - mirroring the
 * legacy revision behavior.
 */
export function resolveTeamRecipients(
	directory: KeyDirectoryEntry[],
	teamAssigned: string | null,
	currentUserId: string
): KeyDirectoryEntry[] {
	const self = directory.find((entry) => entry.user_id === currentUserId);
	const others = teamAssigned
		? directory.filter(
				(entry) =>
					entry.user_id !== currentUserId &&
					(entry.role === teamAssigned || entry.role === 'System Admin')
			)
		: [];
	return self ? [self, ...others] : others;
}

/**
 * Resolves upload-notification recipients: the application's assigned team
 * only, minus the uploader. Unlike `resolveTeamRecipients` (encryption
 * access), System Admins are NOT notified unless they hold the team role.
 * Empty when the application has no team assigned.
 */
export function resolveTeamNotificationRecipients(
	directory: KeyDirectoryEntry[],
	teamAssigned: string | null,
	currentUserId: string
): KeyDirectoryEntry[] {
	if (!teamAssigned) return [];
	return directory.filter(
		(entry) => entry.user_id !== currentUserId && entry.role === teamAssigned
	);
}

/**
 * Builds the upload-notification message. File names are human-readable per
 * the notification convention (no UUIDs); long batches cap at three names
 * with a "+N more" suffix.
 */
export function buildUploadNotificationMessage(
	actorName: string,
	applicationTitle: string,
	fileNames: string[]
): string {
	const shown = fileNames.slice(0, 3).join(', ');
	const extra = fileNames.length - 3;
	const list = extra > 0 ? `${shown}, +${extra} more` : shown;
	return fileNames.length === 1
		? `${actorName} uploaded a file to "${applicationTitle}": ${list}`
		: `${actorName} uploaded ${fileNames.length} files to "${applicationTitle}": ${list}`;
}

/** Standard rejection message for oversize uploads (checked pre-encryption). */
export function fileSizeLimitError(): string {
	return `File exceeds the ${formatBytes(MAX_FILE_SIZE_BYTES)} size limit.`;
}

/** Standard rejection message for disallowed or XSS-bearing file uploads. */
export function fileNotAllowedError(fileName?: string): string {
	return fileName
		? `"${fileName}" is not allowed to be uploaded.`
		: 'This file type is not allowed to be uploaded.';
}

const ALLOWED_EXTENSION_SET: ReadonlySet<string> = new Set(ALLOWED_FILE_EXTENSIONS);
const ALLOWED_MIME_SET: ReadonlySet<string> = new Set(ALLOWED_FILE_MIME_TYPES);

/** Extracts the lowercase file extension (without the dot), or empty string if none. */
export function extractFileExtension(fileName: string): string {
	const trimmed = fileName.trim();
	const dot = trimmed.lastIndexOf('.');
	if (dot <= 0 || dot === trimmed.length - 1) return '';
	return trimmed.slice(dot + 1).toLowerCase();
}

/**
 * Synchronous metadata gate for vault uploads: rejects markup in filenames,
 * unapproved extensions (.svg, .html, .js, .xml, etc.), and disallowed MIME types.
 */
export function isAllowedFileMetadata(file: { name: string; type?: string }): boolean {
	if (!file.name || containsMarkup(file.name)) return false;
	const ext = extractFileExtension(file.name);
	if (!ext || !ALLOWED_EXTENSION_SET.has(ext)) return false;

	const rawMime = (file.type ?? '').split(';')[0].trim().toLowerCase();
	if (rawMime && !ALLOWED_MIME_SET.has(rawMime)) return false;

	return true;
}

const ACTIVE_CONTENT_PATTERNS: ReadonlyArray<RegExp> = [
	/<(?:!doctype\s+html|html|head|body|script|svg|iframe|frame|frameset|object|embed|applet|meta|link|style|base|form)\b/i,
	/<\?xml\b/i,
	/javascript\s*:/i,
	/vbscript\s*:/i,
	/data\s*:\s*(?:text\/html|image\/svg\+xml)/i,
	/\bon[a-z]{2,}\s*=/i
];

function startsWithBytes(bytes: Uint8Array, prefix: readonly number[], offset = 0): boolean {
	if (bytes.length < offset + prefix.length) return false;
	for (let i = 0; i < prefix.length; i++) {
		if (bytes[offset + i] !== prefix[i]) return false;
	}
	return true;
}

/**
 * Inspects the leading 8 KiB of a file for HTML, SVG, XML, `<script>`, or
 * inline event-handler payloads (catches polyglots and renamed `.svg`/`.html`).
 */
export function hasActiveContentSignature(bytes: Uint8Array): boolean {
	if (bytes.length === 0) return false;
	const sample = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 8192));
	return ACTIVE_CONTENT_PATTERNS.some((pattern) => pattern.test(sample));
}

/**
 * Verifies that binary document/image formats start with their expected magic
 * bytes so an attacker cannot rename an HTML/SVG/script file to `.pdf` or `.png`.
 */
export function matchesFileMagicBytes(bytes: Uint8Array, extension: string): boolean {
	const ext = extension.toLowerCase();
	switch (ext) {
		case 'pdf':
			return startsWithBytes(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
		case 'png':
			return startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
		case 'jpg':
		case 'jpeg':
			return startsWithBytes(bytes, [0xff, 0xd8, 0xff]);
		case 'gif':
			return (
				startsWithBytes(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || // GIF87a
				startsWithBytes(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]) // GIF89a
			);
		case 'webp':
			return (
				startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46], 0) && // RIFF
				startsWithBytes(bytes, [0x57, 0x45, 0x42, 0x50], 8) // WEBP
			);
		case 'bmp':
			return startsWithBytes(bytes, [0x42, 0x4d]); // BM
		case 'tif':
		case 'tiff':
			return (
				startsWithBytes(bytes, [0x49, 0x49, 0x2a, 0x00]) ||
				startsWithBytes(bytes, [0x4d, 0x4d, 0x00, 0x2a])
			);
		case 'zip':
		case 'docx':
		case 'xlsx':
		case 'pptx':
		case 'odt':
		case 'ods':
			return (
				startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
				startsWithBytes(bytes, [0x50, 0x4b, 0x05, 0x06]) ||
				startsWithBytes(bytes, [0x50, 0x4b, 0x07, 0x08])
			);
		case 'doc':
		case 'xls':
		case 'ppt':
			return startsWithBytes(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
		case 'rtf':
			return startsWithBytes(bytes, [0x7b, 0x5c, 0x72, 0x74, 0x66]); // {\rtf
		case 'txt':
		case 'csv': {
			const limit = Math.min(bytes.length, 8192);
			for (let i = 0; i < limit; i++) {
				if (bytes[i] === 0x00) return false;
			}
			return true;
		}
		default:
			return false;
	}
}

/**
 * Full pre-encryption validation for vault files: checks filename/extension/MIME
 * allowlists, rejects active XSS/HTML/SVG content signatures, and verifies
 * magic bytes for binary formats. Returns an error message when rejected, or
 * `null` when the file is safe to encrypt and upload.
 */
export function validateVaultFileBytes(
	bytes: Uint8Array,
	fileName: string,
	mimeType?: string
): string | null {
	if (!isAllowedFileMetadata({ name: fileName, type: mimeType })) {
		return fileNotAllowedError(fileName);
	}
	const ext = extractFileExtension(fileName);
	if (hasActiveContentSignature(bytes) || !matchesFileMagicBytes(bytes, ext)) {
		return fileNotAllowedError(fileName);
	}
	return null;
}

/** One row of the side-by-side version metadata diff. */
export interface VersionDiffRow {
	label: string;
	a: string;
	b: string;
	/** True when the two versions differ on this row. */
	changed: boolean;
}

/**
 * Builds the side-by-side diff between two ledger blocks (a = older,
 * b = newer). Metadata-only by design: the content is ciphertext, so the
 * diff surfaces provenance (who/when) and integrity (hashes, chain links).
 */
export function buildVersionDiffRows(
	older: FileLedger,
	newer: FileLedger,
	uploaderNames: ReadonlyMap<string, string>,
	sizes?: ReadonlyMap<number, number>
): VersionDiffRow[] {
	const olderName = uploaderNames.get(older.uploader_id ?? '') ?? 'Unknown';
	const newerName = uploaderNames.get(newer.uploader_id ?? '') ?? 'Unknown';
	const olderSize = sizes?.get(older.sequence);
	const newerSize = sizes?.get(newer.sequence);
	const linksToOlder = newer.previous_block === older.hash;

	return [
		{
			label: 'Version',
			a: `v${older.sequence}`,
			b: `v${newer.sequence}`,
			changed: true
		},
		{
			label: 'Uploaded',
			a: formatLedgerTimestamp(older.timestamp_ms),
			b: `${formatLedgerTimestamp(newer.timestamp_ms)} (${formatVersionGap(newer.timestamp_ms, older.timestamp_ms)})`,
			changed: older.timestamp_ms !== newer.timestamp_ms
		},
		{
			label: 'Uploaded By',
			a: olderName,
			b: newerName,
			changed: older.uploader_id !== newer.uploader_id
		},
		{
			label: 'Blob Size',
			a: olderSize === undefined ? 'N/A' : formatBytes(olderSize),
			b: newerSize === undefined ? 'N/A' : formatBytes(newerSize),
			changed: olderSize !== undefined && newerSize !== undefined && olderSize !== newerSize
		},
		{
			label: 'File Hash (SHA-256)',
			a: older.file_hash,
			b: newer.file_hash,
			changed: older.file_hash !== newer.file_hash
		},
		{
			label: 'Block Hash',
			a: older.hash,
			b: newer.hash,
			changed: older.hash !== newer.hash
		},
		{
			label: 'Chain Link',
			a: 'N/A',
			b: linksToOlder
				? `Links to v${older.sequence}`
				: `Forked (expects ${truncateHash(older.hash)})`,
			changed: !linksToOlder
		}
	];
}
