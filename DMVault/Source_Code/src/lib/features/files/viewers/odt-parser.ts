import { sanitizeDocumentHtml } from './sanitize-html';

export interface OdtRenderResult {
	html: string;
	blobUrls: string[];
}

const MAX_XML_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024;

const RASTER_MIME_BY_EXT: Readonly<Record<string, string>> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	gif: 'image/gif',
	bmp: 'image/bmp',
	webp: 'image/webp'
};

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function getRasterImageMime(path: string): string | null {
	if (!path.startsWith('Pictures/')) return null;
	const dot = path.lastIndexOf('.');
	if (dot === -1) return null;
	const ext = path.slice(dot + 1).toLowerCase();
	return RASTER_MIME_BY_EXT[ext] ?? null;
}

function renderOdtChildren(node: Node, imageMap: ReadonlyMap<string, string>): string {
	let out = '';
	for (const child of Array.from(node.childNodes)) {
		out += renderOdtNode(child, imageMap);
	}
	return out;
}

function renderOdtNode(node: Node, imageMap: ReadonlyMap<string, string>): string {
	if (node.nodeType === 3) {
		return escapeHtml(node.nodeValue ?? '');
	}
	if (node.nodeType !== 1) return '';

	const el = node as Element;
	const name = el.localName || el.nodeName.split(':').pop() || '';

	switch (name) {
		case 'h': {
			const rawLevel = Number.parseInt(el.getAttribute('text:outline-level') ?? '1', 10);
			const level = Number.isFinite(rawLevel) ? Math.min(6, Math.max(1, rawLevel)) : 1;
			return `<h${level}>${renderOdtChildren(el, imageMap)}</h${level}>`;
		}
		case 'p': {
			const inner = renderOdtChildren(el, imageMap);
			return `<p>${inner || '<br>'}</p>`;
		}
		case 'span':
			return `<span>${renderOdtChildren(el, imageMap)}</span>`;
		case 'a': {
			const href = el.getAttribute('xlink:href') ?? el.getAttribute('href') ?? '';
			return `<a href="${escapeHtml(href)}">${renderOdtChildren(el, imageMap)}</a>`;
		}
		case 'list':
			return `<ul>${renderOdtChildren(el, imageMap)}</ul>`;
		case 'list-item':
			return `<li>${renderOdtChildren(el, imageMap)}</li>`;
		case 'line-break':
			return '<br>';
		case 'tab':
			return '&emsp;';
		case 's': {
			const count = Math.min(
				64,
				Math.max(1, Number.parseInt(el.getAttribute('text:c') ?? '1', 10) || 1)
			);
			return '&nbsp;'.repeat(count);
		}
		case 'table':
			return `<table><tbody>${renderOdtChildren(el, imageMap)}</tbody></table>`;
		case 'table-row':
			return `<tr>${renderOdtChildren(el, imageMap)}</tr>`;
		case 'table-cell': {
			const colspan = Number.parseInt(el.getAttribute('table:number-columns-spanned') ?? '1', 10);
			const rowspan = Number.parseInt(el.getAttribute('table:number-rows-spanned') ?? '1', 10);
			const attrs: string[] = [];
			if (Number.isFinite(colspan) && colspan > 1) attrs.push(`colspan="${colspan}"`);
			if (Number.isFinite(rowspan) && rowspan > 1) attrs.push(`rowspan="${rowspan}"`);
			const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
			return `<td${attrStr}>${renderOdtChildren(el, imageMap)}</td>`;
		}
		case 'frame':
			return renderOdtChildren(el, imageMap);
		case 'image': {
			const rawHref = el.getAttribute('xlink:href') ?? el.getAttribute('href') ?? '';
			const normalizedHref = rawHref.replace(/^\.\//, '');
			const src = imageMap.get(normalizedHref);
			if (!src) return '';
			return `<img src="${escapeHtml(src)}" alt="">`;
		}
		case 'section':
		case 'text':
		case 'body':
		case 'table-header-rows':
		case 'table-rows':
			return renderOdtChildren(el, imageMap);
		case 'note':
		case 'annotation':
			return '';
		default:
			return renderOdtChildren(el, imageMap);
	}
}

/**
 * Extracts `content.xml` and raster images from an ODT archive with strict
 * decompression byte caps (zip-bomb protection) and sanitizes output via DOMPurify.
 */
export async function parseOdtToSanitizedHtml(blob: Blob): Promise<OdtRenderResult> {
	const { unzipSync } = await import('fflate');
	const archiveBytes = new Uint8Array(await blob.arrayBuffer());

	let totalImageBytes = 0;
	const entries = unzipSync(archiveBytes, {
		filter(file) {
			if (file.name === 'content.xml') {
				if (file.originalSize > MAX_XML_BYTES) {
					throw new Error('ODT content.xml exceeds the 10 MB preview limit.');
				}
				return true;
			}
			const mime = getRasterImageMime(file.name);
			if (!mime) return false;
			if (totalImageBytes + file.originalSize > MAX_TOTAL_IMAGE_BYTES) return false;
			totalImageBytes += file.originalSize;
			return true;
		}
	});

	const contentBytes = entries['content.xml'];
	if (!contentBytes) {
		throw new Error('Invalid ODT document: missing content.xml.');
	}

	const xmlText = new TextDecoder('utf-8', { fatal: false }).decode(contentBytes);
	const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
	if (doc.getElementsByTagName('parsererror').length > 0) {
		throw new Error('Could not parse ODT XML content.');
	}

	const imageMap = new Map<string, string>();
	const blobUrls: string[] = [];

	for (const [path, bytes] of Object.entries(entries)) {
		const mime = getRasterImageMime(path);
		if (!mime) continue;
		const copy = new Uint8Array(bytes.byteLength);
		copy.set(bytes);
		const url = URL.createObjectURL(new Blob([copy.buffer], { type: mime }));
		imageMap.set(path, url);
		blobUrls.push(url);
	}

	const bodyTextNode =
		doc.getElementsByTagNameNS('*', 'text')[0] ??
		doc.getElementsByTagNameNS('*', 'body')[0] ??
		doc.documentElement;

	const rawHtml = bodyTextNode ? renderOdtChildren(bodyTextNode, imageMap) : '';
	const html = await sanitizeDocumentHtml(rawHtml);
	return { html, blobUrls };
}
