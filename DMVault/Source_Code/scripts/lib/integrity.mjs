/**
 * Pure helpers for the storage integrity scanner (scripts/integrity-scan.mjs).
 * Kept free of env / supabase / resend imports so this module stays
 * unit-testable under Vitest's node project.
 *
 * The email shell below mirrors src/lib/server/services/email-layout.ts —
 * plain Node cannot import that TS module, so the markup is duplicated here
 * and must be kept visually in sync with the source of truth.
 */
import { createHash } from 'node:crypto';

/** PostgREST caps responses at 1000 rows by default — page through. */
export const SCAN_PAGE_SIZE = 1000;
/** Rows per file_integrity_scan_results insert. */
export const RESULT_BATCH_SIZE = 100;
/** Scan history older than this is pruned at the end of each run. */
export const HISTORY_RETENTION_DAYS = 90;
/** Parallel blob downloads (each blob is ≤ 50 MiB by upload policy). */
export const SCAN_CONCURRENCY = 4;
/** Supabase Storage bucket holding encrypted application file blobs. */
export const FILE_BUCKET = 'application-files';
/** Cap on findings rows rendered into the email; the rest are summarized. */
export const EMAIL_FINDINGS_LIMIT = 25;

/** SHA-256 hex digest of a Buffer/Uint8Array (matches WASM hash_file). */
export function sha256Hex(data) {
	return createHash('sha256').update(data).digest('hex');
}

/** Supabase Storage signals a missing blob as a 404 / "not found" error. */
export function isNotFoundError(error) {
	const status = error?.statusCode ?? error?.status;
	if (status === 404 || status === '404') return true;
	return /not found/i.test(error?.message ?? '');
}

/**
 * Classifies one file's scan outcome.
 *  - download failed  → 'missing' (blob gone) or 'error' (transient)
 *  - no stored hash   → 'no_baseline' (legacy row awaiting backfill)
 *  - otherwise        → hash comparison
 */
export function classifyFileStatus({ expectedHash, actualHash, downloadError }) {
	if (downloadError) return isNotFoundError(downloadError) ? 'missing' : 'error';
	if (!expectedHash) return 'no_baseline';
	return actualHash === expectedHash ? 'verified' : 'mismatch';
}

/** Zeroed counter block matching the file_integrity_scans columns. */
export function emptyScanCounts() {
	return { total: 0, verified: 0, mismatched: 0, missing: 0, errored: 0, noBaseline: 0 };
}

/** Tallies per-file results into run-level counts. */
export function summarizeResults(results) {
	const counts = emptyScanCounts();
	for (const result of results) {
		counts.total += 1;
		if (result.status === 'verified') counts.verified += 1;
		else if (result.status === 'mismatch') counts.mismatched += 1;
		else if (result.status === 'missing') counts.missing += 1;
		else if (result.status === 'no_baseline') counts.noBaseline += 1;
		else counts.errored += 1;
	}
	return counts;
}

/** Writable columns of api.file_integrity_scan_results (result_id/created_at are defaulted). */
export const SCAN_RESULT_COLUMNS = [
	'scan_id',
	'file_id',
	'file_name',
	'storage_path',
	'version',
	'expected_hash',
	'actual_hash',
	'status',
	'size_bytes',
	'error_message'
];

/**
 * Projects a per-file scan result onto the scan-results table columns.
 * Results carry extra fields (e.g. application_id for the findings queue)
 * that PostgREST would reject as unknown columns.
 */
export function toScanResultRow(result, scanId) {
	const row = {};
	for (const column of SCAN_RESULT_COLUMNS) {
		if (column === 'scan_id') row.scan_id = scanId;
		else row[column] = result[column] ?? null;
	}
	return row;
}

/** Results that represent real trouble (baseline-less files are NOT findings). */
export function findingsOf(results) {
	return results.filter(
		(r) => r.status === 'mismatch' || r.status === 'missing' || r.status === 'error'
	);
}

/** Statuses that occupy the single active finding slot for a file. */
export const ACTIVE_FINDING_STATUSES = ['open', 'quarantined', 'restoring'];

/** Statuses an automatically verified scan may close. Quarantined findings
 * stay put until an admin explicitly releases them. */
const AUTO_RESOLVABLE_STATUSES = new Set(['open', 'restoring']);

/**
 * Pure planner for the findings queue written after a scan.
 *
 * @param {object} params
 * @param {Array<object>} params.existing Active findings (open/quarantined/
 *   restoring) fetched before the scan results are applied.
 * @param {Array<object>} params.results Per-file scan results.
 * @param {string|null} params.scanId Completed scan run id.
 * @param {string} params.detectedAt ISO timestamp for last_detected_at.
 * @returns {{inserts: Array<object>, updates: Array<object>, resolutions: Array<object>}}
 */
export function planFindingMutations({ existing, results, scanId, detectedAt }) {
	const byFile = new Map();
	const byPath = new Map();
	for (const finding of existing) {
		if (finding.file_id) byFile.set(finding.file_id, finding);
		else byPath.set(finding.storage_path, finding);
	}

	const inserts = [];
	const updates = [];
	const resolutions = [];

	for (const result of results) {
		const active =
			(result.file_id && byFile.get(result.file_id)) ||
			(!result.file_id && byPath.get(result.storage_path)) ||
			null;

		if (result.status === 'verified') {
			if (active && AUTO_RESOLVABLE_STATUSES.has(active.status)) {
				resolutions.push({
					finding_id: active.finding_id,
					resolved_at: detectedAt,
					note: scanId
						? `Automatically resolved by integrity scan ${scanId}`
						: 'Automatically resolved by integrity scan'
				});
			}
			continue;
		}

		if (!['mismatch', 'missing', 'error'].includes(result.status)) continue;

		const payload = {
			file_id: result.file_id ?? null,
			application_id: result.application_id ?? null,
			file_name: result.file_name,
			storage_path: result.storage_path,
			version: result.version,
			kind: result.status,
			expected_hash: result.expected_hash ?? null,
			actual_hash: result.actual_hash ?? null,
			latest_scan_id: scanId,
			last_detected_at: detectedAt
		};

		if (active) {
			updates.push({
				finding_id: active.finding_id,
				detection_count: Math.max(1, Number(active.detection_count ?? 1)) + 1,
				...payload
			});
		} else {
			inserts.push({
				...payload,
				first_detected_at: detectedAt,
				detection_count: 1,
				status: 'open'
			});
		}
	}

	return { inserts, updates, resolutions };
}

/** Quote-free compact summary used in the auto-resolution audit entry. */
export function buildAutoResolutionDetails(count) {
	return `Automatically resolved ${count} file integrity finding${count === 1 ? '' : 's'} after a verified scan.`;
}

/** Truncated hash for logs and emails. */
export function shortHash(hash) {
	return hash ? `${hash.slice(0, 12)}…` : '—';
}

/** Escapes HTML-significant characters in interpolated email values. */
export function escapeHtml(value) {
	return String(value)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

// ── Alert email (mirrors src/lib/server/services/email-layout.ts) ────────────

const EMAIL_LOGO_URL =
	'https://fudnknuvhfdspnlyqlgs.supabase.co/storage/v1/object/public/public-data/dmv-logo.png';

/** Brand CTA button, centered through a full-width table for email-client support. */
function buildEmailButton({ href, label }) {
	return `<table width="100%" border="0" cellspacing="0" cellpadding="0">
  <tr>
    <td align="center">
      <a href="${escapeHtml(href)}" target="_blank" style="display: inline-block; padding: 14px 32px; background-color: #3e4e4f; color: #F4F5F8; text-decoration: none; border-radius: 11.2px; font-size: 16px; font-weight: 600; letter-spacing: 0.02em;">${escapeHtml(label)}</a>
    </td>
  </tr>
</table>`;
}

/** DMV IP Consulting shell — keep in sync with email-layout.ts. */
function buildEmailLayout({ heroTitle, heroSubtitle, content, footerNote, siteUrl }) {
	const siteLabel = siteUrl.replace(/^https?:\/\//, '');
	return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(heroTitle)} — DMV IP Consulting</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F4F5F8; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; color: #3e4e4f;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F4F5F8; padding: 60px 20px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; width: 100%; background-color: #F4F5F8; border: 1px solid #EBEBEB; border-radius: 11.2px; overflow: hidden; box-shadow: 0 1px 3px 0px rgba(65, 74, 87, 0.1), 0 1px 2px -1px rgba(65, 74, 87, 0.1);">
          <tr>
            <td align="center" style="padding: 32px 40px; background-color: #F4F5F8; border-bottom: 1px solid #EBEBEB;">
              <img src="${EMAIL_LOGO_URL}" alt="DMV IP CONSULTING" height="48" style="height: 48px; width: auto; display: block; border: 0;" />
            </td>
          </tr>
          <tr>
            <td style="background-color: #3e4e4f; padding: 48px 40px; text-align: center;">
              <h1 style="color: #F4F5F8; margin: 0 0 12px 0; font-size: 28px; font-weight: 700; letter-spacing: -0.02em;">${escapeHtml(heroTitle)}</h1>
              <p style="color: rgba(244, 245, 248, 0.9); margin: 0; font-size: 16px; line-height: 1.5; max-width: 480px; display: inline-block;">${heroSubtitle}</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 40px; text-align: center; background-color: #F4F5F8;">
              ${content}
            </td>
          </tr>
          <tr>
            <td style="background-color: #F4F5F8; padding: 32px 40px; text-align: center; border-top: 1px solid #EBEBEB;">
              <p style="margin: 0 0 12px 0; font-size: 14px; font-weight: 600; color: #3e4e4f;">DMV IP CONSULTING</p>
              <p style="margin: 0 0 16px 0; font-size: 13px; color: rgba(65, 74, 87, 0.71); line-height: 1.5;">${escapeHtml(footerNote)}</p>
              <p style="margin: 0; font-size: 12px; color: rgba(65, 74, 87, 0.5);">
                &copy; DMV IP Consulting. All rights reserved.<br>
                <a href="${escapeHtml(siteUrl)}" style="color: #3e4e4f; text-decoration: underline; font-weight: 600;">${escapeHtml(siteLabel)}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

const STATUS_BADGE = {
	mismatch: { label: 'Hash Mismatch', background: '#F5B8B8', color: '#7a2020' },
	missing: { label: 'Blob Missing', background: '#F8DFB4', color: '#7a5220' },
	error: { label: 'Scan Error', background: '#F8DFB4', color: '#7a5220' }
};

function buildFindingRow(result) {
	const badge = STATUS_BADGE[result.status] ?? STATUS_BADGE.error;
	const detail =
		result.status === 'mismatch'
			? `expected ${shortHash(result.expected_hash)} · stored ${shortHash(result.actual_hash)}`
			: escapeHtml(result.error_message ?? 'blob not found in storage');
	return `
        <tr>
          <td style="padding: 14px 12px; border-bottom: 1px solid #EBEBEB; color: #3e4e4f; font-weight: 600;">
            ${escapeHtml(result.file_name)}<br />
            <span style="font-size: 12px; font-weight: 400; color: rgba(65, 74, 87, 0.71);">version ${result.version}</span>
          </td>
          <td style="padding: 14px 12px; border-bottom: 1px solid #EBEBEB; white-space: nowrap;">
            <span style="display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 12px; font-weight: 600; background-color: ${badge.background}; color: ${badge.color};">${badge.label}</span>
          </td>
          <td style="padding: 14px 12px; border-bottom: 1px solid #EBEBEB; color: rgba(65, 74, 87, 0.71); font-size: 13px;">
            ${detail}
          </td>
        </tr>`;
}

/** Alert email subject line. */
export function buildScanAlertSubject(counts) {
	const issues = counts.mismatched + counts.missing + counts.errored;
	return `DMVault integrity scan alert: ${issues} file${issues === 1 ? '' : 's'} need${issues === 1 ? 's' : ''} attention`;
}

/**
 * Single alert email listing every finding, sent once to all System Admins
 * (bcc) — one Resend API call per run regardless of team size.
 */
export function buildScanAlertEmailHtml({ counts, findings, origin, startedAt }) {
	const issues = counts.mismatched + counts.missing + counts.errored;
	const shown = findings.slice(0, EMAIL_FINDINGS_LIMIT);
	const rows = shown.map(buildFindingRow).join('');
	const remainder =
		findings.length > shown.length
			? `<p style="margin: 16px 0 0 0; font-size: 13px; color: rgba(65, 74, 87, 0.71);">…and ${findings.length - shown.length} more — see Scan History for the full list.</p>`
			: '';

	return buildEmailLayout({
		heroTitle: 'Storage Integrity Alert',
		heroSubtitle: `The daily scan of <strong>${counts.total} stored file${counts.total === 1 ? '' : 's'}</strong> found <strong style="color: #F5B8B8;">${issues} issue${issues === 1 ? '' : 's'}</strong>: ${counts.mismatched} hash mismatch${counts.mismatched === 1 ? '' : 'es'}, ${counts.missing} missing blob${counts.missing === 1 ? '' : 's'}, ${counts.errored} unreadable.`,
		content: `<p style="margin: 0 0 24px 0; font-size: 14px; color: rgba(65, 74, 87, 0.71);">Scan started ${escapeHtml(startedAt)} (UTC). A mismatch means the stored ciphertext no longer matches the hash recorded at upload — the blob may have been swapped or corrupted.</p>
    <table width="100%" border="0" cellspacing="0" cellpadding="0" style="width: 100%; border-collapse: collapse; font-size: 14px; text-align: left;">
      <thead>
        <tr>
          <th style="padding: 10px 12px; border-bottom: 2px solid #EBEBEB; text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: rgba(65, 74, 87, 0.71);">File</th>
          <th style="padding: 10px 12px; border-bottom: 2px solid #EBEBEB; text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: rgba(65, 74, 87, 0.71);">Status</th>
          <th style="padding: 10px 12px; border-bottom: 2px solid #EBEBEB; text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: rgba(65, 74, 87, 0.71);">Detail</th>
        </tr>
      </thead>
      <tbody>${rows}
      </tbody>
    </table>${remainder}
    <div style="margin: 32px 0 0 0;">
      ${buildEmailButton({ href: `${origin}/system/security`, label: 'Investigate Findings' })}
    </div>`,
		footerNote:
			'You are receiving this alert because you hold the System Admin role. This is an automated security notification — please do not reply.',
		siteUrl: origin
	});
}

/** Plaintext companion — improves deliverability and covers plain-text clients. */
export function buildScanAlertEmailText({ counts, findings, origin, startedAt }) {
	const issues = counts.mismatched + counts.missing + counts.errored;
	const lines = findings.map(
		(r, index) =>
			`${index + 1}. ${r.file_name} (v${r.version}) — ${r.status}\n` +
			`   expected ${r.expected_hash ?? '—'} · stored ${r.actual_hash ?? '—'}`
	);
	return `Storage integrity alert — ${issues} of ${counts.total} file(s) failed verification.
Scan started ${startedAt} (UTC): ${counts.mismatched} mismatched, ${counts.missing} missing, ${counts.errored} errored.

${lines.join('\n\n')}

Investigate findings: ${origin}/system/security`;
}
