/**
 * Lightweight HTML/script input-injection detector, shared by the client-side
 * wizard validation and the server-side intake action.
 *
 * Svelte already auto-escapes interpolated text (so stored markup can never
 * execute), but we reject it outright so hostile markup never reaches the
 * database in the first place.
 *
 * Detection is intentionally conservative: any string that contains an HTML
 * tag, an HTML comment/CDATA section, a `javascript:` URI, or an inline event
 * handler attribute is flagged.
 */

export type MarkupKind = 'html-tag' | 'html-comment' | 'javascript-uri' | 'event-handler';

// Order matters: the most specific/dangerous patterns are checked first so the
// reported kind is the most useful signal.
const DETECTORS: ReadonlyArray<readonly [MarkupKind, RegExp]> = [
	['javascript-uri', /javascript\s*:/i],
	['event-handler', /\son[a-z]+\s*=/i],
	['html-comment', /<!--|-->|<!\[CDATA\[/i],
	['html-tag', /<\/?[a-z][a-z0-9]*(\s[^<>]*?)?\s*\/?>/i]
];

/** Returns the kind of markup found in `value`, or null when it is clean. */
export function markupKind(value: string): MarkupKind | null {
	if (!value) return null;
	for (const [kind, pattern] of DETECTORS) {
		if (pattern.test(value)) return kind;
	}
	return null;
}

/** True when `value` contains HTML/script-like markup. */
export function containsMarkup(value: string): boolean {
	return markupKind(value) !== null;
}

export interface MarkupFinding {
	field: string;
	kind: MarkupKind;
	/** Truncated offending value, for audit forensics. */
	snippet: string;
}

/** First tainted entry among `[field, value]` pairs, or null if all are clean. */
export function firstMarkupField(
	entries: Iterable<readonly [string, string]>
): MarkupFinding | null {
	for (const [field, value] of entries) {
		const kind = markupKind(value);
		if (kind) {
			const compact = value.replace(/\s+/g, ' ').trim();
			const snippet = compact.length > 80 ? `${compact.slice(0, 80)}…` : compact;
			return { field, kind, snippet };
		}
	}
	return null;
}
