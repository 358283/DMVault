/**
 * Supabase transport-failure helpers.
 *
 * supabase-js surfaces a failed undici `fetch` as the bare
 * `TypeError: fetch failed` and buries the real reason in `details` / `cause`
 * (`ConnectTimeoutError`, `ECONNRESET`, a DNS miss…). Two problems follow:
 *
 *   1. The raw message hides the cause from whoever is on call, because
 *      `details` carries the whole multi-line undici dump ("Caused by:", the
 *      message again, then stack frames).
 *   2. A blip on one request fails an otherwise healthy page — e.g. the
 *      `/audit-logs` filter vocabularies. A transport error means the request
 *      never landed, so nothing was applied server-side and a bounded retry is
 *      safe (the same reasoning as the Root bootstrap runbook,
 *      `scripts/lib/root-bootstrap.mjs`, which this module mirrors).
 *
 * Retries are limited to transport errors on purpose: a PostgREST verdict
 * (PGRST202, a 403, a constraint violation) will not be fixed by re-running.
 *
 * SERVER-ONLY: lives under `$lib/server`.
 */

/** Attempts before giving up (1 try + 2 retries). */
export const TRANSPORT_RETRY_ATTEMPTS = 3;
/** First backoff step; each further attempt waits one step longer. */
export const TRANSPORT_RETRY_DELAY_MS = 2000;

/** Real-time backoff; injectable so tests never wait on timers. */
export function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

const TRANSPORT_ERROR_PATTERN =
	/fetch failed|connect ?timeout|econnreset|econnrefused|epipe|enotfound|eai_again|etimedout|socket hang up|other side closed|terminated|network error|und_err/i;

/**
 * True when the supabase-js error is a transport failure rather than a
 * PostgREST verdict. `{ message: 'TypeError: fetch failed', details:
 * 'ConnectTimeoutError: Connect Timeout Error' }` is the live shape.
 */
export function isTransportError(error: unknown): boolean {
	if (!error || typeof error !== 'object') return false;
	const e = error as {
		message?: unknown;
		details?: unknown;
		hint?: unknown;
		code?: unknown;
		cause?: { message?: unknown; code?: unknown };
	};
	return [e.message, e.details, e.hint, e.code, e.cause?.message, e.cause?.code].some(
		(part) => typeof part === 'string' && TRANSPORT_ERROR_PATTERN.test(part)
	);
}

/** Condenses an undici error dump into one clause. */
function condenseDetail(detail: string): string {
	const causedBy = detail.split('\n').find((line) => line.trim().startsWith('Caused by:'));
	return (causedBy ?? detail)
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line && !/^at\s/.test(line))
		.join(' ')
		.replace(/^Caused by:\s*/, '');
}

/**
 * Renders an error with its hidden cause attached. Reading only
 * `error.message` prints "TypeError: fetch failed", which hides the actual
 * reason from whoever is on call.
 */
export function formatSupabaseError(error: unknown): string {
	if (!error || typeof error !== 'object') return String(error ?? 'unknown error');
	const e = error as { message?: unknown; details?: unknown };
	const message = typeof e.message === 'string' ? e.message : String(error);
	const detail = e.details;
	if (typeof detail !== 'string' || detail.trim() === '') return message;
	const condensed = condenseDetail(detail);
	if (!condensed || condensed === message) return message;
	return `${message} (${condensed})`;
}

/**
 * Runs `attempt`, retrying only transport failures with linear backoff.
 * Returns the last result either way — callers keep their existing
 * error-handling path, so this changes latency, never semantics.
 */
export async function withTransportRetry<T extends { error: unknown }>(
	attempt: () => PromiseLike<T>,
	options: {
		attempts?: number;
		delayMs?: number;
		wait?: (ms: number) => Promise<void>;
	} = {}
): Promise<T> {
	const attempts = options.attempts ?? TRANSPORT_RETRY_ATTEMPTS;
	const delayMs = options.delayMs ?? TRANSPORT_RETRY_DELAY_MS;
	const wait = options.wait ?? sleep;

	let result = await attempt();
	for (let i = 1; i < attempts && isTransportError(result.error); i++) {
		await wait(delayMs * i);
		result = await attempt();
	}
	return result;
}
