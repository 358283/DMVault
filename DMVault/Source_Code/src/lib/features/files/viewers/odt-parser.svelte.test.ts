import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { parseOdtToSanitizedHtml } from './odt-parser';

describe('parseOdtToSanitizedHtml', () => {
	it('renders headings, tables, and raster images while stripping XSS and SVG images', async () => {
		const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content
	xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
	xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
	xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
	xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"
	xmlns:xlink="http://www.w3.org/1999/xlink">
	<office:body>
		<office:text>
			<text:h text:outline-level="1">Application Summary</text:h>
			<text:p>Includes <text:a xlink:href="javascript:alert(1)">bad link</text:a> and <text:a xlink:href="https://example.com">good link</text:a>.</text:p>
			<table:table>
				<table:table-row>
					<table:table-cell><text:p>Item</text:p></table:table-cell>
					<table:table-cell><text:p>Value</text:p></table:table-cell>
				</table:table-row>
			</table:table>
			<draw:frame><draw:image xlink:href="./Pictures/sample.png" /></draw:frame>
			<draw:frame><draw:image xlink:href="Pictures/evil.svg" /></draw:frame>
		</office:text>
	</office:body>
</office:document-content>`;

		const tinyPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
		const odtBytes = zipSync({
			'content.xml': strToU8(contentXml),
			'Pictures/sample.png': tinyPng,
			'Pictures/evil.svg': strToU8('<svg onload="alert(1)"></svg>')
		});

		const result = await parseOdtToSanitizedHtml(
			new Blob([odtBytes], { type: 'application/vnd.oasis.opendocument.text' })
		);

		try {
			expect(result.html).toContain('<h1>Application Summary</h1>');
			expect(result.html).toContain('<table>');
			expect(result.html).toContain('<td><p>Item</p></td>');
			expect(result.html).not.toContain('javascript:');
			expect(result.html).toContain('href="https://example.com"');
			expect(result.blobUrls).toHaveLength(1);
			expect(result.html).toContain(result.blobUrls[0]);
		} finally {
			for (const url of result.blobUrls) {
				URL.revokeObjectURL(url);
			}
		}
	});
});
