import type { RequestHandler } from './$types';

const MAX_BODY_BYTES = 8 * 1024;
const MAX_REPORTS_LOGGED = 5;
const MAX_FIELD_LENGTH = 200;

const ALLOWED_CONTENT_TYPES = new Set(['application/csp-report', 'application/reports+json']);

/** Reads at most `MAX_BODY_BYTES`; returns `null` when the body exceeds the cap. */
async function readLimitedBody(request: Request): Promise<string | null> {
	const declaredLength = Number(request.headers.get('content-length'));
	if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) return null;
	if (!request.body) return '';

	const reader = request.body.getReader();
	const decoder = new TextDecoder();
	let bytes = 0;
	let body = '';

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			bytes += value.byteLength;
			if (bytes > MAX_BODY_BYTES) {
				await reader.cancel();
				return null;
			}
			body += decoder.decode(value, { stream: true });
		}
		return body + decoder.decode();
	} catch {
		return null;
	}
}

/** Removes query strings and fragments so auth codes never reach logs. */
function sanitizeUrl(value: unknown): string | undefined {
	if (typeof value !== 'string' || value.length === 0) return undefined;
	if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) return value.slice(0, MAX_FIELD_LENGTH);

	try {
		const url = new URL(value);
		if (url.protocol === 'data:' || url.protocol === 'blob:') return url.protocol;
		return `${url.origin}${url.pathname}`.slice(0, MAX_FIELD_LENGTH);
	} catch {
		return value.slice(0, MAX_FIELD_LENGTH);
	}
}

function asRecord(value: unknown): Record<string, unknown> | null {
	return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function reportBodies(report: unknown): Record<string, unknown>[] {
	const entries = Array.isArray(report) ? report : [report];

	return entries.slice(0, MAX_REPORTS_LOGGED).flatMap((entry) => {
		const record = asRecord(entry);
		if (!record) return [];

		const legacy = asRecord(record['csp-report']);
		if (legacy) return [legacy];

		const reportingApi = asRecord(record.body);
		return reportingApi ? [reportingApi] : [record];
	});
}

function summarize(body: Record<string, unknown>): Record<string, unknown> {
	return {
		documentUri: sanitizeUrl(body['document-uri'] ?? body.documentURL),
		blockedUri: sanitizeUrl(body['blocked-uri'] ?? body.blockedURL),
		directive:
			body['effective-directive'] ??
			body.effectiveDirective ??
			body['violated-directive'] ??
			body.violatedDirective,
		sourceFile: sanitizeUrl(body['source-file'] ?? body.sourceFile),
		line: body['line-number'] ?? body.lineNumber,
		disposition: body.disposition
	};
}

export const POST: RequestHandler = async ({ request }) => {
	const contentType = (request.headers.get('content-type') ?? '')
		.split(';', 1)[0]
		.trim()
		.toLowerCase();

	if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
		return new Response(null, { status: 415 });
	}

	const body = await readLimitedBody(request);
	if (body === null) return new Response(null, { status: 413 });

	let report: unknown;
	try {
		report = JSON.parse(body);
	} catch {
		return new Response(null, { status: 400 });
	}

	console.warn('[csp-report]', JSON.stringify({ reports: reportBodies(report).map(summarize) }));
	return new Response(null, { status: 204 });
};
