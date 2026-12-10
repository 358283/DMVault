import { sanitizeDocumentHtml } from './sanitize-html';

export interface DocxRenderResult {
	html: string;
	warnings: string[];
}

export async function renderDocxToSanitizedHtml(blob: Blob): Promise<DocxRenderResult> {
	const mammoth = await import('mammoth');
	const converter = mammoth.default ?? mammoth;
	const arrayBuffer = await blob.arrayBuffer();
	const result = await converter.convertToHtml({ arrayBuffer });
	const html = await sanitizeDocumentHtml(result.value ?? '');
	const warnings = (result.messages ?? [])
		.filter((m) => m.type === 'warning')
		.map((m) => m.message);
	return { html, warnings };
}
