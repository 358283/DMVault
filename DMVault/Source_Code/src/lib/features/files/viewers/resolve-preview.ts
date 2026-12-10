import { extractFileExtension } from '../vault';

export type PreviewKind =
	| 'pdf'
	| 'image'
	| 'tiff'
	| 'text'
	| 'spreadsheet'
	| 'docx'
	| 'odt'
	| 'rtf'
	| 'pptx'
	| 'libreoffice'
	| 'zip'
	| 'other';

const EXTENSION_KIND_MAP: Readonly<Record<string, PreviewKind>> = {
	pdf: 'pdf',
	png: 'image',
	jpg: 'image',
	jpeg: 'image',
	gif: 'image',
	bmp: 'image',
	webp: 'image',
	tif: 'tiff',
	tiff: 'tiff',
	txt: 'text',
	csv: 'spreadsheet',
	xlsx: 'spreadsheet',
	xls: 'spreadsheet',
	ods: 'spreadsheet',
	docx: 'docx',
	odt: 'odt',
	rtf: 'rtf',
	pptx: 'pptx',
	doc: 'libreoffice',
	ppt: 'libreoffice',
	zip: 'zip'
};

const MIME_KIND_MAP: Readonly<Record<string, PreviewKind>> = {
	'application/pdf': 'pdf',
	'image/tiff': 'tiff',
	'text/csv': 'spreadsheet',
	'application/csv': 'spreadsheet',
	'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'spreadsheet',
	'application/vnd.ms-excel': 'spreadsheet',
	'application/vnd.oasis.opendocument.spreadsheet': 'spreadsheet',
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
	'application/vnd.oasis.opendocument.text': 'odt',
	'application/rtf': 'rtf',
	'text/rtf': 'rtf',
	'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
	'application/msword': 'libreoffice',
	'application/vnd.ms-powerpoint': 'libreoffice',
	'application/zip': 'zip',
	'application/x-zip-compressed': 'zip',
	'application/json': 'text'
};

const CANONICAL_MIME_BY_EXT: Readonly<Record<string, string>> = {
	pdf: 'application/pdf',
	doc: 'application/msword',
	docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	xls: 'application/vnd.ms-excel',
	xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	ppt: 'application/vnd.ms-powerpoint',
	pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
	txt: 'text/plain',
	rtf: 'application/rtf',
	csv: 'text/csv',
	odt: 'application/vnd.oasis.opendocument.text',
	ods: 'application/vnd.oasis.opendocument.spreadsheet',
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	gif: 'image/gif',
	tif: 'image/tiff',
	tiff: 'image/tiff',
	bmp: 'image/bmp',
	webp: 'image/webp',
	zip: 'application/zip'
};

const HIGH_FIDELITY_KINDS: ReadonlySet<PreviewKind> = new Set([
	'docx',
	'odt',
	'rtf',
	'pptx',
	'spreadsheet'
]);

/** Resolves the viewer kind from the file extension first, falling back to MIME
 * so files stored as `application/octet-stream` or empty MIME still preview. */
export function resolvePreviewKind(fileName: string, mimeType: string): PreviewKind {
	const ext = extractFileExtension(fileName);
	if (ext && Object.prototype.hasOwnProperty.call(EXTENSION_KIND_MAP, ext)) {
		return EXTENSION_KIND_MAP[ext];
	}

	const normalizedMime = mimeType.split(';')[0].trim().toLowerCase();
	if (Object.prototype.hasOwnProperty.call(MIME_KIND_MAP, normalizedMime)) {
		return MIME_KIND_MAP[normalizedMime];
	}
	if (normalizedMime.startsWith('image/')) return 'image';
	if (normalizedMime.startsWith('text/')) return 'text';
	return 'other';
}

export function canUpgradeToHighFidelity(fileName: string, kind: PreviewKind): boolean {
	if (!HIGH_FIDELITY_KINDS.has(kind)) return false;
	if (kind === 'spreadsheet' && extractFileExtension(fileName) === 'csv') return false;
	return true;
}

export function canonicalMimeForExtension(ext: string, fallback: string): string {
	const normalized = ext.trim().toLowerCase();
	if (Object.prototype.hasOwnProperty.call(CANONICAL_MIME_BY_EXT, normalized)) {
		return CANONICAL_MIME_BY_EXT[normalized];
	}
	return fallback.trim() || 'application/octet-stream';
}
