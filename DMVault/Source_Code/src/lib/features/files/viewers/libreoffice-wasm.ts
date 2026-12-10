import type { WorkerBrowserConverter } from '@matbee/libreoffice-converter/browser';

export interface LibreOfficeProgress {
	stage: 'downloading' | 'initializing' | 'converting';
	percent: number;
	message: string;
}

const CACHE_NAME = 'dmvault-libreoffice-wasm-v1';
const WASM_BASE = '/wasm/libreoffice/';
const CONVERSION_TIMEOUT_MS = 90_000;
const IDLE_DISPOSE_MS = 5 * 60_000;

let converterInstance: WorkerBrowserConverter | null = null;
let initPromise: Promise<WorkerBrowserConverter> | null = null;
let assetBlobUrls: string[] = [];
let conversionQueue: Promise<unknown> = Promise.resolve();
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function resetIdleTimer(): void {
	if (idleTimer) clearTimeout(idleTimer);
	idleTimer = setTimeout(() => {
		disposeLibreOfficeConverter();
	}, IDLE_DISPOSE_MS);
}

/**
 * Terminates the LibreOffice Web Worker, wipes its in-memory Emscripten FS,
 * and revokes decompressed WASM Blob URLs.
 */
export function disposeLibreOfficeConverter(): void {
	if (idleTimer) {
		clearTimeout(idleTimer);
		idleTimer = undefined;
	}
	if (converterInstance) {
		void converterInstance.destroy().catch(() => {});
		converterInstance = null;
	}
	initPromise = null;
	for (const url of assetBlobUrls) {
		URL.revokeObjectURL(url);
	}
	assetBlobUrls = [];
}

async function fetchWithCacheAndProgress(
	url: string,
	onChunk: (loaded: number, total: number) => void
): Promise<Uint8Array> {
	let response: Response | undefined;
	const hasCache = typeof caches !== 'undefined';

	if (hasCache) {
		try {
			const cache = await caches.open(CACHE_NAME);
			response = (await cache.match(url)) ?? undefined;
			if (!response) {
				const networkResponse = await fetch(url);
				if (!networkResponse.ok) {
					throw new Error(`Failed to fetch ${url} (${networkResponse.status})`);
				}
				try {
					await cache.put(url, networkResponse.clone());
				} catch {
					// Private mode / quota exceeded: still use the fetched response without re-downloading.
				}
				response = networkResponse;
			}
		} catch {
			response = undefined;
		}
	}

	if (!response) {
		const networkResponse = await fetch(url);
		if (!networkResponse.ok) {
			throw new Error(`Failed to fetch ${url} (${networkResponse.status})`);
		}
		response = networkResponse;
	}

	const total = Number.parseInt(response.headers.get('Content-Length') ?? '0', 10) || 0;
	if (!response.body) {
		const buf = new Uint8Array(await response.arrayBuffer());
		onChunk(buf.byteLength, buf.byteLength);
		return buf;
	}

	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let loaded = 0;

	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
		loaded += value.byteLength;
		onChunk(loaded, total);
	}

	const merged = new Uint8Array(loaded);
	let offset = 0;
	for (const chunk of chunks) {
		merged.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return merged;
}

async function gunzipIfNeeded(bytes: Uint8Array, mimeType: string): Promise<string> {
	const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
	if (!isGzip) {
		const copy = new Uint8Array(bytes.byteLength);
		copy.set(bytes);
		const url = URL.createObjectURL(new Blob([copy.buffer], { type: mimeType }));
		assetBlobUrls.push(url);
		return url;
	}

	if (typeof DecompressionStream === 'undefined') {
		throw new Error('This browser does not support DecompressionStream for compressed WASM.');
	}

	const copy = new Uint8Array(bytes.byteLength);
	copy.set(bytes);
	const stream = new Blob([copy.buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
	const decompressedBlob = await new Response(stream).blob();
	const typedBlob = new Blob([decompressedBlob], { type: mimeType });
	const url = URL.createObjectURL(typedBlob);
	assetBlobUrls.push(url);
	return url;
}

async function getConverter(
	onProgress?: (progress: LibreOfficeProgress) => void
): Promise<WorkerBrowserConverter> {
	if (typeof window === 'undefined') {
		throw new Error('Office engine is only available in the browser.');
	}
	if (!window.isSecureContext) {
		throw new Error(
			'High-fidelity Office rendering requires HTTPS or http://localhost (browsers disable SharedArrayBuffer on insecure network IPs).'
		);
	}
	if (!window.crossOriginIsolated) {
		throw new Error(
			'Cross-origin isolation (COOP/COEP) is not active on this page. Refresh the page and try again.'
		);
	}

	if (converterInstance?.isReady()) {
		return converterInstance;
	}
	if (initPromise) {
		return initPromise;
	}

	initPromise = (async () => {
		try {
			const origin = window.location.origin;
			onProgress?.({
				stage: 'downloading',
				percent: 5,
				message: 'Downloading LibreOffice WASM engine (cached locally)…'
			});

			let wasmLoaded = 0;
			let wasmTotal = 49_800_000;
			let dataLoaded = 0;
			let dataTotal = 28_900_000;

			const emitDownload = () => {
				const total = wasmTotal + dataTotal;
				const loaded = wasmLoaded + dataLoaded;
				const ratio = total > 0 ? Math.min(1, loaded / total) : 0;
				onProgress?.({
					stage: 'downloading',
					percent: 5 + Math.round(ratio * 45),
					message: 'Downloading LibreOffice WASM engine (cached locally)…'
				});
			};

			const [wasmGz, dataGz] = await Promise.all([
				fetchWithCacheAndProgress(`${WASM_BASE}soffice.wasm.gz`, (loaded, total) => {
					wasmLoaded = loaded;
					if (total > 0) wasmTotal = total;
					emitDownload();
				}),
				fetchWithCacheAndProgress(`${WASM_BASE}soffice.data.gz`, (loaded, total) => {
					dataLoaded = loaded;
					if (total > 0) dataTotal = total;
					emitDownload();
				})
			]);

			onProgress?.({
				stage: 'initializing',
				percent: 55,
				message: 'Decompressing and initializing Office runtime…'
			});

			const [sofficeWasmUrl, sofficeDataUrl] = await Promise.all([
				gunzipIfNeeded(wasmGz, 'application/wasm'),
				gunzipIfNeeded(dataGz, 'application/octet-stream')
			]);

			const { WorkerBrowserConverter: Converter } =
				await import('@matbee/libreoffice-converter/browser');

			const instance = new Converter({
				browserWorkerJs: `${origin}${WASM_BASE}browser.worker.global.js`,
				sofficeJs: `${origin}${WASM_BASE}soffice.js`,
				sofficeWorkerJs: `${origin}${WASM_BASE}soffice.worker.js`,
				sofficeWasm: sofficeWasmUrl,
				sofficeData: sofficeDataUrl,
				onProgress: (info) => {
					onProgress?.({
						stage: 'initializing',
						percent: 60 + Math.round((info.percent / 100) * 25),
						message: info.message || 'Initializing LibreOffice…'
					});
				}
			});

			await instance.initialize();
			converterInstance = instance;
			return instance;
		} catch (err) {
			disposeLibreOfficeConverter();
			throw err;
		}
	})();

	return initPromise;
}

export async function convertOfficeToPdf(
	bytes: Uint8Array,
	fileName: string,
	onProgress?: (progress: LibreOfficeProgress) => void
): Promise<Uint8Array> {
	const run = conversionQueue.then(async () => {
		const converter = await getConverter(onProgress);
		onProgress?.({
			stage: 'converting',
			percent: 88,
			message: 'Rendering document to PDF…'
		});

		let timeoutId: ReturnType<typeof setTimeout> | undefined;
		const timeoutPromise = new Promise<never>((_, reject) => {
			timeoutId = setTimeout(() => {
				disposeLibreOfficeConverter();
				reject(new Error('Document conversion timed out after 90 seconds.'));
			}, CONVERSION_TIMEOUT_MS);
		});

		try {
			const result = await Promise.race([
				converter.convert(bytes, { outputFormat: 'pdf' }, fileName),
				timeoutPromise
			]);

			resetIdleTimer();
			onProgress?.({
				stage: 'converting',
				percent: 100,
				message: 'Done'
			});
			return result.data;
		} finally {
			if (timeoutId) clearTimeout(timeoutId);
		}
	});

	conversionQueue = run.catch(() => {});
	return run;
}
