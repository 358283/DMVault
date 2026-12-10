import {
	createReadStream,
	createWriteStream,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
	copyFileSync
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const pkgDir = join(rootDir, 'node_modules', '@matbee', 'libreoffice-converter');
const wasmSrcDir = join(pkgDir, 'wasm');
const distSrcDir = join(pkgDir, 'dist');
const outDir = join(rootDir, 'static', 'wasm', 'libreoffice');
const sentinelPath = join(outDir, '.version');

const EXPECTED_FILES = [
	'browser.worker.global.js',
	'soffice.js',
	'soffice.worker.js',
	'soffice.wasm.gz',
	'soffice.data.gz'
];

async function gzipFile(src, dest) {
	await pipeline(createReadStream(src), createGzip({ level: 6 }), createWriteStream(dest));
}

async function main() {
	const pkgJsonPath = join(pkgDir, 'package.json');
	if (!existsSync(pkgJsonPath)) {
		console.warn(
			'[prepare-libreoffice-wasm] @matbee/libreoffice-converter not installed; skipping.'
		);
		return;
	}

	const { version } = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
	if (
		existsSync(sentinelPath) &&
		readFileSync(sentinelPath, 'utf8').trim() === version &&
		EXPECTED_FILES.every((name) => existsSync(join(outDir, name)))
	) {
		return;
	}

	mkdirSync(outDir, { recursive: true });

	copyFileSync(
		join(distSrcDir, 'browser.worker.global.js'),
		join(outDir, 'browser.worker.global.js')
	);
	copyFileSync(join(wasmSrcDir, 'soffice.js'), join(outDir, 'soffice.js'));
	copyFileSync(join(wasmSrcDir, 'soffice.worker.js'), join(outDir, 'soffice.worker.js'));

	for (const base of ['soffice.wasm', 'soffice.data']) {
		const gzSrc = join(wasmSrcDir, `${base}.gz`);
		const rawSrc = join(wasmSrcDir, base);
		const gzDest = join(outDir, `${base}.gz`);
		if (existsSync(gzSrc)) {
			copyFileSync(gzSrc, gzDest);
		} else if (existsSync(rawSrc)) {
			await gzipFile(rawSrc, gzDest);
		} else {
			throw new Error(`Missing LibreOffice WASM asset: ${rawSrc}`);
		}
	}

	writeFileSync(sentinelPath, `${version}\n`, 'utf8');
	console.log(
		`[prepare-libreoffice-wasm] Prepared LibreOffice WASM v${version} in static/wasm/libreoffice/`
	);
}

main().catch((err) => {
	console.error('[prepare-libreoffice-wasm] Failed:', err);
	process.exit(1);
});
