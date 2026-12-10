/**
 * Tiny dependency-free fuzzy matcher for combobox filtering.
 *
 * Scoring model (higher = better, -1 = no match):
 *   - the query is split into whitespace tokens; EVERY token must match
 *   - each token scores by match quality: prefix > word-boundary substring >
 *     interior substring > subsequence (e.g. "dmv" matches "DMV IP")
 *   - field-level: the best-scoring field wins (name vs TIN vs email …)
 *
 * Designed for a few hundred in-memory options — no index, no allocations
 * beyond the token split.
 */

/** Quality tiers for a single token match. */
const PREFIX_SCORE = 100;
const WORD_BOUNDARY_SCORE = 80;
const SUBSTRING_SCORE = 60;
const SUBSEQUENCE_SCORE = 20;

/** Characters that count as a word boundary when they precede a match. */
function isBoundary(char: string | undefined): boolean {
	return char === undefined || /[\s\-_/.()]/.test(char);
}

/** Scores one lowercase token against one lowercase candidate. -1 = no match. */
function scoreToken(token: string, candidate: string): number {
	const idx = candidate.indexOf(token);
	if (idx === 0) return PREFIX_SCORE;
	if (idx > 0) return isBoundary(candidate[idx - 1]) ? WORD_BOUNDARY_SCORE : SUBSTRING_SCORE;

	// Subsequence fallback: every token char must appear in order.
	let i = 0;
	for (const ch of candidate) {
		if (ch === token[i]) i++;
		if (i === token.length) return SUBSEQUENCE_SCORE;
	}
	return -1;
}

/**
 * Scores `candidate` against `query` (0 = matches trivially on empty query,
 * -1 = no match). Longer candidates are nudged down so exact-ish short names
 * outrank padded ones.
 */
export function fuzzyScore(query: string, candidate: string): number {
	const q = query.trim().toLowerCase();
	if (!q) return 0;
	const c = candidate.toLowerCase();
	let total = 0;
	for (const token of q.split(/\s+/)) {
		const score = scoreToken(token, c);
		if (score < 0) return -1;
		total += score;
	}
	// Slight preference for shorter candidates on ties.
	return total - Math.min(c.length, 50) / 100;
}

/**
 * Filters and ranks `items` against `query` across the given string fields.
 * Returns matching items sorted best-first (stable for equal scores).
 */
export function fuzzyFilter<T>(
	items: readonly T[],
	query: string,
	fields: (item: T) => (string | null | undefined)[]
): T[] {
	const q = query.trim();
	if (!q) return [...items];

	const scored: { item: T; score: number; index: number }[] = [];
	items.forEach((item, index) => {
		let best = -1;
		for (const field of fields(item)) {
			if (!field) continue;
			best = Math.max(best, fuzzyScore(q, field));
		}
		if (best >= 0) scored.push({ item, score: best, index });
	});

	scored.sort((a, b) => b.score - a.score || a.index - b.index);
	return scored.map((s) => s.item);
}
