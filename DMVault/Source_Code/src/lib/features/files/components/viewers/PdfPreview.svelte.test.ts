import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import { jsPDF } from 'jspdf';
import PdfPreview from './PdfPreview.svelte';

describe('PdfPreview & COEP worker isolation', () => {
	test('renders a PDF document onto canvas without getting stuck loading', async () => {
		const doc = new jsPDF();
		doc.text('DMVault PDF Preview Regression Test', 20, 20);
		const bytes = new Uint8Array(doc.output('arraybuffer'));

		const { container } = render(PdfPreview, { bytes, title: 'test.pdf' });

		await expect.element(page.getByText('Page 1 of 1')).toBeVisible();
		await expect.poll(() => container.querySelector('canvas')?.width ?? 0).toBeGreaterThan(0);
		await expect.poll(() => container.querySelector('canvas')?.height ?? 0).toBeGreaterThan(0);
	});

	test('boots LibreOffice worker cleanly under cross-origin isolation', async () => {
		expect(window.crossOriginIsolated).toBe(true);

		const worker = new Worker('/wasm/libreoffice/browser.worker.global.js');
		try {
			const loaded = await new Promise<boolean>((resolve, reject) => {
				const timer = setTimeout(() => reject(new Error('Worker load timeout')), 8_000);
				worker.onmessage = (event) => {
					if (event.data?.type === 'loaded') {
						clearTimeout(timer);
						resolve(true);
					}
				};
				worker.onerror = (err) => {
					clearTimeout(timer);
					reject(new Error(err.message || 'Worker error'));
				};
			});
			expect(loaded).toBe(true);
		} finally {
			worker.terminate();
		}
	});
});
