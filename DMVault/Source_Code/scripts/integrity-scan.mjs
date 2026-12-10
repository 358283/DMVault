/**
 * Daily storage integrity scanner — runs in GitHub Actions
 * (.github/workflows/integrity-scan.yml), or locally for the one-off baseline
 * backfill:
 *
 *   node scripts/integrity-scan.mjs            # full scan (writes history)
 *   node scripts/integrity-scan.mjs --backfill # set encrypted_hash where NULL
 *   node scripts/integrity-scan.mjs --dry-run  # report only, write nothing
 *
 * The scanner downloads every non-archived blob from the application-files
 * bucket, SHA-256 hashes the ciphertext, and compares it against
 * file_metadata.encrypted_hash recorded at upload time. Zero-knowledge is
 * preserved: only ciphertext and its hash ever touch this script.
 *
 * Required env (GH secrets / local .env):
 *   SUPABASE_URL (or PUBLIC_SUPABASE_URL), SUPABASE_SECRET_KEY
 * Alerting env: RESEND_API_KEY, RESEND_FROM_EMAIL (optional), APP_URL
 *
 * Exit codes: 1 on scan execution failure (run marked 'failed'); findings
 * (mismatch/missing/error) exit 0 with ::warning:: annotations — the database
 * record, in-app notifications, and the Resend alert email are the designed
 * alert channels.
 */
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { config } from 'dotenv';
import {
	FILE_BUCKET,
	SCAN_PAGE_SIZE,
	RESULT_BATCH_SIZE,
	HISTORY_RETENTION_DAYS,
	SCAN_CONCURRENCY,
	classifyFileStatus,
	summarizeResults,
	toScanResultRow,
	findingsOf,
	sha256Hex,
	planFindingMutations,
	buildAutoResolutionDetails,
	buildScanAlertSubject,
	buildScanAlertEmailHtml,
	buildScanAlertEmailText
} from './lib/integrity.mjs';

config();

const args = process.argv.slice(2);
const BACKFILL = args.includes('--backfill');
const DRY_RUN = args.includes('--dry-run');

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.PUBLIC_SUPABASE_URL;
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const RESEND_FROM_EMAIL =
	process.env.RESEND_FROM_EMAIL ?? 'DMV IP Consulting <onboarding@resend.dev>';
const APP_URL = (process.env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, '');
const TRIGGERED_BY = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' ? 'manual' : 'schedule';

function createServiceClient() {
	return createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
		auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
	});
}

/**
 * Pages through every non-archived file (api.file_metadata already filters
 * is_archived = false; service_role bypasses RLS so all rows are visible).
 * Backfill mode narrows to rows still missing a ciphertext baseline.
 */
async function fetchAllFiles(supabase, { onlyMissingBaseline = false } = {}) {
	const files = [];
	for (let from = 0; ; from += SCAN_PAGE_SIZE) {
		let query = supabase
			.schema('api')
			.from('file_metadata')
			.select(
				'file_id, application_id, file_name, storage_path, current_version, size, encrypted_hash'
			)
			.order('file_id', { ascending: true })
			.range(from, from + SCAN_PAGE_SIZE - 1);
		if (onlyMissingBaseline) query = query.is('encrypted_hash', null);
		const { data, error } = await query;
		if (error) throw new Error(`Failed to list files (offset ${from}): ${error.message}`);
		files.push(...data);
		if (data.length < SCAN_PAGE_SIZE) return files;
	}
}

/** Downloads one blob and hashes the ciphertext; never throws. */
async function probeBlob(supabase, storagePath) {
	const { data, error } = await supabase.storage.from(FILE_BUCKET).download(storagePath);
	if (error) {
		return {
			actualHash: null,
			sizeBytes: null,
			downloadError: { message: error.message ?? 'download failed', statusCode: error.statusCode }
		};
	}
	const buffer = Buffer.from(await data.arrayBuffer());
	return { actualHash: sha256Hex(buffer), sizeBytes: buffer.length, downloadError: null };
}

/** Pages every active finding from the API view (service role bypasses RLS). */
async function fetchActiveFindings(supabase) {
	const findings = [];
	for (let from = 0; ; from += SCAN_PAGE_SIZE) {
		const { data, error } = await supabase
			.schema('api')
			.from('file_integrity_findings')
			.select('finding_id, file_id, storage_path, status, detection_count')
			.in('status', ['open', 'quarantined', 'restoring'])
			.order('finding_id', { ascending: true })
			.range(from, from + SCAN_PAGE_SIZE - 1);
		if (error) throw new Error(`Failed to list active findings (offset ${from}): ${error.message}`);
		findings.push(...data);
		if (data.length < SCAN_PAGE_SIZE) return findings;
	}
}

/**
 * Applies the scan's per-file results to the mutable findings queue:
 * new detections open/increment findings, verified non-quarantined files
 * auto-resolve, and quarantined findings stay put until an admin releases them.
 */
async function syncFindings(supabase, scanId, results) {
	const existing = await fetchActiveFindings(supabase);
	const detectedAt = new Date().toISOString();
	const plan = planFindingMutations({ existing, results, scanId, detectedAt });

	for (let i = 0; i < plan.inserts.length; i += RESULT_BATCH_SIZE) {
		const batch = plan.inserts.slice(i, i + RESULT_BATCH_SIZE);
		const { error } = await supabase.schema('api').from('file_integrity_findings').insert(batch);
		if (error) throw new Error(`Failed to record findings: ${error.message}`);
	}

	for (const update of plan.updates) {
		const { finding_id, ...fields } = update;
		const { error } = await supabase
			.schema('api')
			.from('file_integrity_findings')
			.update(fields)
			.eq('finding_id', finding_id);
		if (error) throw new Error(`Failed to update finding ${finding_id}: ${error.message}`);
	}

	for (const resolution of plan.resolutions) {
		const { error } = await supabase
			.schema('api')
			.from('file_integrity_findings')
			.update({
				status: 'resolved',
				resolution: 'verification_passed',
				resolution_note: resolution.note,
				resolved_at: resolution.resolved_at,
				resolved_by: null
			})
			.eq('finding_id', resolution.finding_id);
		if (error)
			throw new Error(`Failed to resolve finding ${resolution.finding_id}: ${error.message}`);
	}

	if (plan.resolutions.length > 0) {
		const { error } = await supabase
			.schema('api')
			.from('audit_logs')
			.insert({
				actor_id: null,
				details: buildAutoResolutionDetails(plan.resolutions.length),
				severity_level: 'notice',
				event_type: 'File Integrity Findings Auto-Resolved'
			});
		if (error) console.error('Failed to write auto-resolution audit:', error.message);
	}

	console.log(
		`Findings synced: ${plan.inserts.length} opened, ${plan.updates.length} updated, ` +
			`${plan.resolutions.length} auto-resolved.`
	);
}

/** Runs `worker` over items with at most `limit` in flight. */
async function mapWithConcurrency(items, limit, worker) {
	const results = new Array(items.length);
	let index = 0;
	async function lane() {
		while (index < items.length) {
			const current = index++;
			results[current] = await worker(items[current], current);
		}
	}
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => lane()));
	return results;
}

/** Full daily scan: open a run row, probe every file, record results, alert. */
async function runScan(supabase) {
	const startedAt = new Date();
	let scanId = null;

	if (!DRY_RUN) {
		const { data, error } = await supabase
			.schema('api')
			.from('file_integrity_scans')
			.insert({ triggered_by: TRIGGERED_BY })
			.select('scan_id')
			.single();
		if (error) throw new Error(`Failed to open scan run: ${error.message}`);
		scanId = data.scan_id;
		console.log(`Scan run opened: ${scanId} (${TRIGGERED_BY})`);
	}

	try {
		const files = await fetchAllFiles(supabase);
		console.log(`Scanning ${files.length} non-archived file(s)…`);

		const results = await mapWithConcurrency(files, SCAN_CONCURRENCY, async (file) => {
			const probe = await probeBlob(supabase, file.storage_path);
			const status = classifyFileStatus({
				expectedHash: file.encrypted_hash,
				actualHash: probe.actualHash,
				downloadError: probe.downloadError
			});
			if (status !== 'verified') {
				console.log(`  [${status}] ${file.file_name} (${file.storage_path})`);
			}
			return {
				file_id: file.file_id,
				application_id: file.application_id,
				file_name: file.file_name,
				storage_path: file.storage_path,
				version: file.current_version,
				expected_hash: file.encrypted_hash,
				actual_hash: probe.actualHash,
				status,
				size_bytes: probe.sizeBytes ?? file.size,
				error_message: probe.downloadError ? probe.downloadError.message : null
			};
		});

		const counts = summarizeResults(results);

		if (!DRY_RUN && scanId) {
			for (let i = 0; i < results.length; i += RESULT_BATCH_SIZE) {
				const batch = results
					.slice(i, i + RESULT_BATCH_SIZE)
					.map((r) => toScanResultRow(r, scanId));
				const { error } = await supabase
					.schema('api')
					.from('file_integrity_scan_results')
					.insert(batch);
				if (error) throw new Error(`Failed to record results: ${error.message}`);
			}

			await syncFindings(supabase, scanId, results);

			const completedAt = new Date();
			const { error } = await supabase
				.schema('api')
				.from('file_integrity_scans')
				.update({
					status: 'completed',
					completed_at: completedAt.toISOString(),
					duration_seconds: Math.round((completedAt.getTime() - startedAt.getTime()) / 1000),
					files_total: counts.total,
					files_verified: counts.verified,
					files_mismatched: counts.mismatched,
					files_missing: counts.missing,
					files_errored: counts.errored,
					files_no_baseline: counts.noBaseline
				})
				.eq('scan_id', scanId);
			if (error) throw new Error(`Failed to finalize scan run: ${error.message}`);
		}

		console.log(
			`${DRY_RUN ? '[dry-run] ' : ''}Scanned ${counts.total}: ${counts.verified} verified, ` +
				`${counts.mismatched} mismatched, ${counts.missing} missing, ` +
				`${counts.errored} errored, ${counts.noBaseline} without baseline.`
		);

		const findings = findingsOf(results);
		if (findings.length > 0) {
			console.log(
				`::warning::Integrity scan found ${findings.length} issue(s): ` +
					`${counts.mismatched} mismatched, ${counts.missing} missing, ${counts.errored} errored`
			);
			if (!DRY_RUN) {
				await notifyFindings(supabase, { counts, findings, startedAt });
			}
		}

		if (!DRY_RUN) await pruneHistory(supabase);
	} catch (err) {
		if (scanId && !DRY_RUN) {
			await supabase
				.schema('api')
				.from('file_integrity_scans')
				.update({
					status: 'failed',
					completed_at: new Date().toISOString(),
					error_message: String(err?.message ?? err)
				})
				.eq('scan_id', scanId);
		}
		throw err;
	}
}

/**
 * One-off baseline backfill: records the ciphertext hash for pre-feature rows
 * (encrypted_hash IS NULL). TRUST-ON-FIRST-USE — a blob swapped before this
 * runs becomes the baseline, so run it as soon as the migration lands.
 */
async function runBackfill(supabase) {
	const files = await fetchAllFiles(supabase, { onlyMissingBaseline: true });
	console.log(`${files.length} non-archived file(s) missing a ciphertext baseline…`);
	if (files.length === 0) return;

	let updated = 0;
	let failed = 0;
	for (const file of files) {
		const probe = await probeBlob(supabase, file.storage_path);
		if (probe.downloadError) {
			failed += 1;
			console.error(
				`  [skip] ${file.file_name} (${file.storage_path}): ${probe.downloadError.message}`
			);
			continue;
		}
		if (DRY_RUN) {
			console.log(`  [dry-run] ${file.file_name} → ${probe.actualHash}`);
			updated += 1;
			continue;
		}
		const { error } = await supabase
			.schema('api')
			.from('file_metadata')
			.update({ encrypted_hash: probe.actualHash })
			.eq('file_id', file.file_id);
		if (error) {
			failed += 1;
			console.error(`  [failed] ${file.file_name}: ${error.message}`);
			continue;
		}
		updated += 1;
		console.log(`  [backfilled] ${file.file_name} → ${probe.actualHash}`);
	}

	console.log(`Backfill complete: ${updated} updated, ${failed} failed.`);
	if (failed > 0) process.exitCode = 1;
}

/** Deletes scan history older than HISTORY_RETENTION_DAYS (results cascade). */
async function pruneHistory(supabase) {
	const cutoff = new Date(Date.now() - HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
	const { error } = await supabase
		.schema('api')
		.from('file_integrity_scans')
		.delete()
		.lt('started_at', cutoff);
	if (error) console.error('History prune failed (non-fatal):', error.message);
}

/**
 * Findings fan-out: danger audit entry + in-app notification to every active
 * System Admin + ONE Resend alert email via bcc (single API call regardless
 * of team size — same usage-saving pattern as the deadline digest).
 */
async function notifyFindings(supabase, { counts, findings, startedAt }) {
	const issues = counts.mismatched + counts.missing + counts.errored;

	const { data: admins, error: adminError } = await supabase
		.schema('api')
		.from('user_profiles')
		.select('user_id')
		.eq('role', 'System Admin')
		.eq('is_active', true);
	if (adminError) {
		console.error('Failed to fetch System Admins:', adminError.message);
		return;
	}
	const adminIds = (admins ?? []).map((row) => row.user_id);

	const title = `Integrity scan: ${issues} file${issues === 1 ? '' : 's'} failed verification`;
	const message =
		`The daily storage scan of ${counts.total} file(s) found ${counts.mismatched} hash mismatch(es), ` +
		`${counts.missing} missing blob(s) and ${counts.errored} unreadable file(s). ` +
		'Open the Security page to investigate and resolve the findings.';

	const { error: auditError } = await supabase
		.schema('api')
		.from('audit_logs')
		.insert({
			actor_id: null,
			details:
				`Integrity scan completed with findings: ${counts.mismatched} mismatched, ${counts.missing} missing, ` +
				`${counts.errored} errored out of ${counts.total} files (${counts.verified} verified, ${counts.noBaseline} without baseline). ` +
				`Alerted ${adminIds.length} System Admin(s).`,
			severity_level: 'danger',
			event_type: 'Integrity Scan Alert'
		});
	if (auditError) console.error('Failed to write audit log:', auditError.message);

	if (adminIds.length === 0) return;

	const rows = adminIds.map((userId) => ({
		user_id: userId,
		actor_id: null,
		title,
		message,
		link: '/system/security'
	}));
	const { error: notifError } = await supabase.schema('api').from('notifications').insert(rows);
	if (notifError) console.error('Failed to insert notifications:', notifError.message);

	if (!RESEND_API_KEY) {
		console.error('RESEND_API_KEY is not configured — skipping the alert email.');
		return;
	}

	// Emails resolve via one listUsers call (same as the deadline digest).
	const { data: listData, error: listError } = await supabase.auth.admin.listUsers({
		page: 1,
		perPage: 1000
	});
	if (listError) {
		console.error('Failed to resolve admin emails:', listError.message);
		return;
	}
	const emailById = new Map(listData.users.map((user) => [user.id, user.email]));
	const bcc = [
		...new Set(
			adminIds
				.map((id) => emailById.get(id))
				.filter((email) => typeof email === 'string' && email.length > 0)
		)
	];
	if (bcc.length === 0) return;

	const resend = new Resend(RESEND_API_KEY);
	const startedLabel = startedAt.toISOString().replace('T', ' ').slice(0, 19);
	const { error: sendError } = await resend.emails.send({
		from: RESEND_FROM_EMAIL,
		to: RESEND_FROM_EMAIL, // self-addressed; recipients hidden in bcc
		bcc,
		subject: buildScanAlertSubject(counts),
		html: buildScanAlertEmailHtml({ counts, findings, origin: APP_URL, startedAt: startedLabel }),
		text: buildScanAlertEmailText({ counts, findings, origin: APP_URL, startedAt: startedLabel })
	});
	if (sendError) console.error('Alert email failed:', sendError.message ?? sendError);
	else console.log(`Alert email sent to ${bcc.length} System Admin(s).`);
}

async function main() {
	if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
		console.error('SUPABASE_URL (or PUBLIC_SUPABASE_URL) and SUPABASE_SECRET_KEY must be set.');
		process.exit(1);
	}
	const supabase = createServiceClient();
	if (BACKFILL) await runBackfill(supabase);
	else await runScan(supabase);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
	main().catch((err) => {
		console.error(`::error::${err?.message ?? err}`);
		process.exit(1);
	});
}
