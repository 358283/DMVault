import { describe, expect, it } from 'vitest';
import { ALLOWED_FILE_EXTENSIONS } from '../types';
import {
	canonicalMimeForExtension,
	canUpgradeToHighFidelity,
	resolvePreviewKind
} from './resolve-preview';

describe('resolvePreviewKind', () => {
	it('maps every allowed vault extension to a non-other preview kind', () => {
		for (const ext of ALLOWED_FILE_EXTENSIONS) {
			const kind = resolvePreviewKind(`sample.${ext}`, 'application/octet-stream');
			expect(kind, `expected preview kind for .${ext}`).not.toBe('other');
		}
	});

	it('prioritizes extension over generic octet-stream or empty MIME types', () => {
		expect(resolvePreviewKind('spec.docx', 'application/octet-stream')).toBe('docx');
		expect(resolvePreviewKind('claims.DOC', '')).toBe('libreoffice');
		expect(resolvePreviewKind('deck.ppt', 'application/octet-stream')).toBe('libreoffice');
		expect(resolvePreviewKind('deck.pptx', '')).toBe('pptx');
		expect(resolvePreviewKind('sheet.xlsx', 'application/octet-stream')).toBe('spreadsheet');
		expect(resolvePreviewKind('sheet.xls', '')).toBe('spreadsheet');
		expect(resolvePreviewKind('sheet.ods', 'application/octet-stream')).toBe('spreadsheet');
		expect(resolvePreviewKind('data.csv', 'application/csv')).toBe('spreadsheet');
		expect(resolvePreviewKind('scan.tif', 'application/octet-stream')).toBe('tiff');
		expect(resolvePreviewKind('scan.tiff', '')).toBe('tiff');
		expect(resolvePreviewKind('memo.rtf', 'application/rtf')).toBe('rtf');
		expect(resolvePreviewKind('memo.odt', '')).toBe('odt');
		expect(resolvePreviewKind('bundle.zip', 'application/octet-stream')).toBe('zip');
	});

	it('falls back to MIME type when the filename has no extension', () => {
		expect(resolvePreviewKind('document', 'application/pdf')).toBe('pdf');
		expect(resolvePreviewKind('scan', 'image/tiff')).toBe('tiff');
		expect(resolvePreviewKind('photo', 'image/webp')).toBe('image');
		expect(resolvePreviewKind('notes', 'text/plain; charset=utf-8')).toBe('text');
		expect(resolvePreviewKind('payload', 'application/json')).toBe('text');
		expect(resolvePreviewKind('unknown', 'application/octet-stream')).toBe('other');
	});
});

describe('canUpgradeToHighFidelity', () => {
	it('allows high-fidelity upgrade for Office/OpenDoc formats except CSV', () => {
		expect(canUpgradeToHighFidelity('spec.docx', 'docx')).toBe(true);
		expect(canUpgradeToHighFidelity('spec.odt', 'odt')).toBe(true);
		expect(canUpgradeToHighFidelity('spec.rtf', 'rtf')).toBe(true);
		expect(canUpgradeToHighFidelity('deck.pptx', 'pptx')).toBe(true);
		expect(canUpgradeToHighFidelity('fees.xlsx', 'spreadsheet')).toBe(true);
		expect(canUpgradeToHighFidelity('fees.xls', 'spreadsheet')).toBe(true);
		expect(canUpgradeToHighFidelity('fees.ods', 'spreadsheet')).toBe(true);
	});

	it('returns false for CSV, PDF, images, text, ZIP, and native LibreOffice formats', () => {
		expect(canUpgradeToHighFidelity('data.csv', 'spreadsheet')).toBe(false);
		expect(canUpgradeToHighFidelity('patent.pdf', 'pdf')).toBe(false);
		expect(canUpgradeToHighFidelity('legacy.doc', 'libreoffice')).toBe(false);
		expect(canUpgradeToHighFidelity('legacy.ppt', 'libreoffice')).toBe(false);
		expect(canUpgradeToHighFidelity('bundle.zip', 'zip')).toBe(false);
		expect(canUpgradeToHighFidelity('notes.txt', 'text')).toBe(false);
	});
});

describe('canonicalMimeForExtension', () => {
	it('returns canonical MIME types and falls back cleanly', () => {
		expect(canonicalMimeForExtension('pdf', '')).toBe('application/pdf');
		expect(canonicalMimeForExtension('TIFF', '')).toBe('image/tiff');
		expect(canonicalMimeForExtension('docx', 'application/octet-stream')).toBe(
			'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
		);
		expect(canonicalMimeForExtension('unknown', 'text/plain')).toBe('text/plain');
		expect(canonicalMimeForExtension('', '')).toBe('application/octet-stream');
	});
});
