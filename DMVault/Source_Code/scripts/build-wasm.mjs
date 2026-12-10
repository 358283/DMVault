import { execFileSync } from 'node:child_process';
import { rmSync, existsSync } from 'node:fs';
import { config } from 'dotenv';

config();

if (!process.env.DMVAULT_PEPPER) {
	console.error('DMVAULT_PEPPER must be set before building the WASM module.');
	process.exit(1);
}

const args = [
	'build',
	'--target',
	'web',
	...(process.argv.includes('--dev') ? ['--dev'] : []),
	'--out-dir',
	'../src/lib/pkg',
	'--out-name',
	'rust'
];

execFileSync('wasm-pack', args, { cwd: 'rust', env: process.env, stdio: 'inherit' });

// Remove the default .gitignore created by wasm-pack so git can track the compiled WASM
const wasmGitignore = 'src/lib/pkg/.gitignore';
if (existsSync(wasmGitignore)) {
	rmSync(wasmGitignore);
}
