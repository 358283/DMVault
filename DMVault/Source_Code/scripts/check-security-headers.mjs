#!/usr/bin/env node

const target = process.argv[2];

if (!target) {
	console.error('Usage: node scripts/check-security-headers.mjs <base-url>');
	process.exit(1);
}

const base = target.replace(/\/$/, '');
const failures = [];
const ATTEMPTS = 3;
const TIMEOUT_MS = 20_000;

const REQUIRED_HEADERS = {
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'strict-origin-when-cross-origin',
	'x-frame-options': 'DENY',
	'cross-origin-opener-policy': 'same-origin',
	'cross-origin-embedder-policy': 'require-corp'
};

function directive(csp, name) {
	return (
		csp
			.split(';')
			.map((part) => part.trim())
			.find((part) => part.startsWith(`${name} `)) ?? ''
	);
}

function checkHeaders(response, label) {
	for (const [name, expected] of Object.entries(REQUIRED_HEADERS)) {
		const actual = response.headers.get(name);
		if (actual !== expected) {
			failures.push(`${label}: expected ${name}: ${expected}, received ${actual ?? '<missing>'}`);
		}
	}

	const permissions = response.headers.get('permissions-policy') ?? '';
	for (const feature of ['camera=()', 'geolocation=()', 'microphone=()']) {
		if (!permissions.includes(feature)) {
			failures.push(`${label}: permissions-policy is missing ${feature}`);
		}
	}
}

function checkCsp(response, label, html) {
	const csp = response.headers.get('content-security-policy') ?? '';

	if (!csp) {
		failures.push(`${label}: Content-Security-Policy is missing`);
		return;
	}

	const scriptSrc = directive(csp, 'script-src');
	const nonce = scriptSrc.match(/'nonce-([^']+)'/)?.[1];

	if (!nonce) failures.push(`${label}: script-src has no nonce`);
	if (scriptSrc.includes("'unsafe-inline'")) {
		failures.push(`${label}: script-src must not contain unsafe-inline`);
	}
	if (!scriptSrc.includes("'wasm-unsafe-eval'")) {
		failures.push(`${label}: script-src must allow wasm-unsafe-eval`);
	}
	if (html && nonce && !html.includes(`nonce="${nonce}"`)) {
		failures.push(`${label}: inline scripts do not carry the response nonce`);
	}
	if (directive(csp, 'script-src-attr') !== "script-src-attr 'none'") {
		failures.push(`${label}: script-src-attr must be 'none'`);
	}
	if (!directive(csp, 'frame-ancestors').endsWith("'none'")) {
		failures.push(`${label}: frame-ancestors must be 'none'`);
	}
	if (!directive(csp, 'object-src').endsWith("'none'")) {
		failures.push(`${label}: object-src must be 'none'`);
	}
	if (!directive(csp, 'report-uri').endsWith('/api/csp-report')) {
		failures.push(`${label}: report-uri must point at /api/csp-report`);
	}
}

/** Retries transient connect/DNS failures with a bounded per-attempt timeout. */
async function request(path, options = {}) {
	let lastError;

	for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
		try {
			return await fetch(`${base}${path}`, {
				...options,
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
		} catch (error) {
			lastError = error;
			if (attempt < ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, attempt * 500));
		}
	}

	throw lastError;
}

async function get(path) {
	const response = await request(path, { redirect: 'manual' });
	const contentType = response.headers.get('content-type') ?? '';
	const html = contentType.includes('text/html') ? await response.text() : '';
	return { response, html };
}

async function main() {
	const home = await get('/');
	checkHeaders(home.response, '/');
	checkCsp(home.response, '/', home.html);

	const login = await get('/login');
	checkHeaders(login.response, '/login');
	checkCsp(login.response, '/login', login.html);

	const redirect = await request('/dashboard', { redirect: 'manual' });
	checkHeaders(redirect, '/dashboard redirect');
	if (redirect.status !== 303) {
		failures.push(`/dashboard redirect: expected 303, received ${redirect.status}`);
	}

	const notFound = await get('/__security-header-check__');
	checkHeaders(notFound.response, '/404');
	checkCsp(notFound.response, '/404', notFound.html);

	const staticAsset = await request('/robots.txt', { redirect: 'manual' });
	checkHeaders(staticAsset, '/robots.txt');
	if (staticAsset.status !== 200) {
		failures.push(`/robots.txt: expected 200, received ${staticAsset.status}`);
	}

	if (failures.length > 0) {
		console.error(failures.join('\n'));
		process.exit(1);
	}

	console.log(`Security headers look correct for ${base}`);
}

main().catch((error) => {
	const cause = error?.cause?.code ? ` (${error.cause.code})` : '';
	const message = error instanceof Error ? error.message : String(error);
	console.error(`Header check failed for ${base}: ${message}${cause}`);
	process.exit(1);
});
