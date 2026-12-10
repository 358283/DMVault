/**
 * Share pipeline: re-wraps a file's DEK for another user's public key
 * (X25519 ECDH, fresh ephemeral pair) entirely inside WASM, then inserts the
 * new `file_dek` grant. The file ciphertext is never touched - sharing is a
 * metadata-only operation.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import * as wasm from '$lib/pkg/rust';
import {
	FILE_AUDIT_EVENTS,
	FileShareAccessRowSchema,
	KeyDirectoryEntrySchema,
	type CryptoResult,
	type FileDek,
	type FileMetadata,
	type KeyDirectoryEntry
} from '../types';
import { hexToBytes, initWasm } from './vault';
import { logAudit } from '$lib/services/audit-client';
import { notifyUser } from '$lib/services/notification-client';
import { formatDate, formatFullName, formatName } from '$lib/utils/formatter';

/** Insert conflict returned when the target already holds a DEK grant. */
export const SHARE_ALREADY_ACCESS_ERROR = 'This user already has access.';

/**
 * Fetches the public-key directory with an explicit failure result. Prefer this
 * over {@link fetchKeyDirectory} when the UI needs to distinguish a failed RPC
 * from a genuinely empty directory (and offer a retry).
 */
export async function fetchKeyDirectoryResult(
	supabase: SupabaseClient
): Promise<CryptoResult<KeyDirectoryEntry[]>> {
	const { data, error } = await supabase.schema('api').rpc('list_key_directory');
	if (error) {
		console.error('Failed to fetch key directory:', error);
		return { success: false, error: 'Could not load recipients. Try again.' };
	}
	return {
		success: true,
		data: (data ?? [])
			.map((row: unknown) => KeyDirectoryEntrySchema.safeParse(row))
			.filter((r: { success: boolean }) => r.success)
			.map((r: { data: KeyDirectoryEntry }) => r.data)
	};
}

/** Fetches the public-key directory (users who have an encryption keypair -
 * the only valid encrypt/share recipients). Empty array on failure. */
export async function fetchKeyDirectory(supabase: SupabaseClient): Promise<KeyDirectoryEntry[]> {
	const result = await fetchKeyDirectoryResult(supabase);
	return result.success ? result.data : [];
}

/**
 * Existing grants for the given files, grouped by file id. Returns `null` when
 * the lookup fails or is not permitted - callers must treat that as "unknown"
 * (no annotation), never as "nobody has access".
 */
export async function fetchFileShareAccess(
	supabase: SupabaseClient,
	fileIds: readonly string[]
): Promise<Map<string, Set<string>> | null> {
	if (fileIds.length === 0) return new Map();
	const { data, error } = await supabase.schema('api').rpc('list_file_share_access', {
		p_file_ids: [...fileIds]
	});
	if (error) {
		console.error('Failed to fetch file share access:', error);
		return null;
	}
	const byFile = new Map<string, Set<string>>();
	for (const row of data ?? []) {
		const parsed = FileShareAccessRowSchema.safeParse(row);
		if (!parsed.success) continue;
		const granted = byFile.get(parsed.data.file_id) ?? new Set<string>();
		granted.add(parsed.data.user_id);
		byFile.set(parsed.data.file_id, granted);
	}
	return byFile;
}

interface VaultReShareResult {
	success: boolean;
	encrypted_dek_hex: string;
	dek_nonce_hex: string;
	ephemeral_public_key_hex: string;
	error_message: string;
}

/** Who is sharing - stamped onto the recipient's notification (actor_id) and
 * embedded in the notification message. */
export interface ShareActor {
	id: string;
	name: string;
}

/**
 * Resolves the caller's id + display name via the own-row profile RPC (falls
 * back to the auth email when the profile row is missing). Bulk shares call
 * this once and reuse the result for every file.
 */
export async function resolveShareActor(supabase: SupabaseClient): Promise<ShareActor> {
	const { data } = await supabase.schema('api').rpc('get_my_profile');
	const profile = Array.isArray(data) ? data[0] : data;
	if (profile?.user_id) {
		const name = formatName(
			profile.first_name ?? '',
			profile.middle_name ?? null,
			profile.last_name ?? ''
		);
		return { id: profile.user_id, name: name || 'A teammate' };
	}
	const { data: authData } = await supabase.auth.getUser();
	return { id: authData.user?.id ?? '', name: authData.user?.email ?? 'A teammate' };
}

/** Shares one file with one user. Requires an unlocked vault. On success the
 * recipient gets a notification (realtime-broadcast by the insert trigger)
 * and the SHARE_FILE audit entry records the recipient as structured data. */
export async function shareFileWithUser(params: {
	supabase: SupabaseClient;
	file: FileMetadata;
	myDek: FileDek;
	target: KeyDirectoryEntry;
	/** Resolved by the caller when sharing many files; self-resolved otherwise. */
	actor?: ShareActor;
}): Promise<CryptoResult> {
	const { supabase, file, myDek, target } = params;
	try {
		await initWasm();
		const out = wasm.re_encrypt_dek_in_vault({
			encrypted_dek: hexToBytes(myDek.encrypted_dek),
			dek_nonce: hexToBytes(myDek.dek_nonce),
			ephemeral_public_key: hexToBytes(myDek.ephemeral_public_key),
			target_public_key: hexToBytes(target.public_key)
		}) as VaultReShareResult;
		if (!out.success) return { success: false, error: out.error_message };

		const { error } = await supabase.schema('api').from('file_dek').insert({
			file_id: file.file_id,
			user_id: target.user_id,
			encrypted_dek: out.encrypted_dek_hex,
			dek_nonce: out.dek_nonce_hex,
			ephemeral_public_key: out.ephemeral_public_key_hex
		});
		if (error) {
			if (error.code === '23505') return { success: false, error: SHARE_ALREADY_ACCESS_ERROR };
			return { success: false, error: error.message };
		}

		const recipientName =
			formatFullName(target.first_name, target.middle_name, target.last_name) || 'another user';
		const shareActor = params.actor ?? (await resolveShareActor(supabase));

		await notifyUser(supabase, target.user_id, {
			actorId: shareActor.id,
			title: 'File Shared With You',
			message: `${shareActor.name} shared a file with you: ${file.file_name}`,
			// /files/[id] is the CLIENT vault (client_id), so the application detail
			// page is the correct deep link for an application-scoped file.
			link: `/application/${file.application_id}`
		});

		await logAudit({
			eventType: FILE_AUDIT_EVENTS.share,
			details: `shared file "${file.file_name}" with ${recipientName}`,
			severityLevel: 'notice',
			changes: {
				file: { old: null, new: file.file_name },
				shared_with: { old: null, new: recipientName }
			}
		});
		return { success: true };
	} catch (e) {
		return { success: false, error: e instanceof Error ? e.message : 'Sharing failed.' };
	}
}

export interface ShareAllSummary {
	shared: number;
	/** Files the target already had access to (unique-grant conflicts). */
	alreadyHadAccess: number;
	/** Files the caller cannot re-wrap (no own DEK). */
	skipped: number;
	failed: { fileName: string; error: string }[];
}

export interface ShareBatchSummary {
	/** Grants created. */
	shared: number;
	/** Recipient/file pairs that already had a grant. */
	alreadyHadAccess: number;
	/** Files skipped because the caller holds no own DEK (not multiplied by recipients). */
	skippedFiles: number;
	failed: { fileName: string; recipientName: string; error: string }[];
	/** Grant attempts that will be made = shareable files × recipients. */
	totalPlanned: number;
}

/**
 * Shares one or more files with one or more recipients. Files the caller
 * cannot re-wrap (no own DEK) are skipped once, not per recipient. The actor
 * profile is resolved once for the whole batch; each grant still writes its
 * own notification + audit entry inside {@link shareFileWithUser}.
 */
export async function shareFilesWithRecipients(params: {
	supabase: SupabaseClient;
	files: FileMetadata[];
	myDeks: Map<string, FileDek>;
	targets: KeyDirectoryEntry[];
	/** Called after each grant attempt with (completed, planned). */
	onProgress?: (done: number, total: number) => void;
}): Promise<CryptoResult<ShareBatchSummary>> {
	const { supabase, files, myDeks, targets, onProgress } = params;
	const summary: ShareBatchSummary = {
		shared: 0,
		alreadyHadAccess: 0,
		skippedFiles: 0,
		failed: [],
		totalPlanned: 0
	};
	try {
		const shareable = files.filter((file) => myDeks.has(file.file_id));
		summary.skippedFiles = files.length - shareable.length;
		summary.totalPlanned = shareable.length * targets.length;
		if (summary.totalPlanned === 0) return { success: true, data: summary };

		const actor = await resolveShareActor(supabase);
		let done = 0;
		for (const target of targets) {
			const recipientName =
				formatFullName(target.first_name, target.middle_name, target.last_name) || target.role;
			for (const file of shareable) {
				const myDek = myDeks.get(file.file_id);
				if (!myDek) {
					done++;
					onProgress?.(done, summary.totalPlanned);
					continue;
				}
				const result = await shareFileWithUser({ supabase, file, myDek, target, actor });
				if (result.success) {
					summary.shared++;
				} else if (result.error === SHARE_ALREADY_ACCESS_ERROR) {
					summary.alreadyHadAccess++;
				} else {
					summary.failed.push({ fileName: file.file_name, recipientName, error: result.error });
				}
				done++;
				onProgress?.(done, summary.totalPlanned);
			}
		}
		return { success: true, data: summary };
	} catch (e) {
		return { success: false, error: e instanceof Error ? e.message : 'Bulk sharing failed.' };
	}
}

/** Shares every file of an application with one user. Kept as a thin wrapper
 * over {@link shareFilesWithRecipients} for single-recipient callers. */
export async function shareAllFilesWithUser(params: {
	supabase: SupabaseClient;
	files: FileMetadata[];
	myDeks: Map<string, FileDek>;
	target: KeyDirectoryEntry;
}): Promise<CryptoResult<ShareAllSummary>> {
	const result = await shareFilesWithRecipients({
		supabase: params.supabase,
		files: params.files,
		myDeks: params.myDeks,
		targets: [params.target]
	});
	if (!result.success) return result;
	const { shared, alreadyHadAccess, skippedFiles, failed } = result.data;
	return {
		success: true,
		data: {
			shared,
			alreadyHadAccess,
			skipped: skippedFiles,
			failed: failed.map(({ fileName, error }) => ({ fileName, error }))
		}
	};
}

/** Access-list entry for the View Access dialog (DEK holder + grant time). */
export interface AccessEntry {
	user_id: string;
	created_at: string;
}

/** Resolved row rendered by the View Access dialog. */
export interface AccessRow {
	userId: string;
	name: string;
	role: string;
	grantedAt: string;
}

/**
 * Fetches the access list for a file with an explicit failure result (RLS:
 * uploader / System Admin only). Prefer this over {@link fetchAccessList} when
 * the UI needs to distinguish a failed query from an empty access list.
 */
export async function fetchAccessListResult(
	supabase: SupabaseClient,
	fileId: string
): Promise<CryptoResult<AccessEntry[]>> {
	const { data, error } = await supabase
		.schema('api')
		.from('file_dek')
		.select('user_id, created_at')
		.eq('file_id', fileId)
		.order('created_at', { ascending: true });
	if (error) {
		console.error('Failed to fetch access list:', error);
		return { success: false, error: 'Could not load access list. Try again.' };
	}
	return { success: true, data: data ?? [] };
}

/** Fetches the access list for a file (RLS: uploader / System Admin only). */
export async function fetchAccessList(
	supabase: SupabaseClient,
	fileId: string
): Promise<AccessEntry[]> {
	const result = await fetchAccessListResult(supabase, fileId);
	return result.success ? result.data : [];
}

/**
 * Joins raw `file_dek` grants with the active key directory. Grants belonging
 * to archived accounts (absent from `list_key_directory` and blocked by
 * `has_file_dek` RLS) are omitted so only active key holders who can decrypt
 * the file are listed.
 */
export function buildAccessRows(
	access: readonly AccessEntry[],
	directory: readonly KeyDirectoryEntry[]
): AccessRow[] {
	const byId = new Map<string, KeyDirectoryEntry>(directory.map((d) => [d.user_id, d]));
	const rows: AccessRow[] = [];
	for (const entry of access) {
		const user = byId.get(entry.user_id);
		if (!user) continue;
		rows.push({
			userId: entry.user_id,
			name: formatFullName(user.first_name, user.middle_name, user.last_name) || 'Unknown user',
			role: user.role,
			grantedAt: formatDate(entry.created_at)
		});
	}
	return rows;
}
