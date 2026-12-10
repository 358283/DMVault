import type { SupabaseClient } from '@supabase/supabase-js';
import {
	FileIntegrityFindingSchema,
	type FileIntegrityFinding
} from '$lib/features/security/types';

export interface FileIntegrityFindingListResult {
	findings: FileIntegrityFinding[];
	error: string | null;
}

/**
 * Active file-integrity findings for the Security page. The DEFINER RPC gates
 * on `security.view` and resolves actor names internally, so the page never
 * needs `users.view` or `files.view`.
 */
export async function fetchFileIntegrityFindings(
	supabase: SupabaseClient
): Promise<FileIntegrityFindingListResult> {
	const { data, error } = await supabase.schema('api').rpc('list_file_integrity_findings');

	if (error) {
		console.error('Failed to load file integrity findings:', error);
		return { findings: [], error: 'Failed to load file integrity findings.' };
	}

	const rows = (data ?? []) as unknown[];
	const findings = rows
		.map((row) => FileIntegrityFindingSchema.safeParse(row))
		.filter((result) => result.success)
		.map((result) => result.data);

	return { findings, error: null };
}

/**
 * File ids currently under quarantine (or mid-restore). Best-effort: the vault
 * still renders if the read fails; only the "Quarantined" badge is skipped.
 */
export async function fetchQuarantinedFileIds(supabase: SupabaseClient): Promise<Set<string>> {
	const { data, error } = await supabase.schema('api').rpc('list_quarantined_file_ids');

	if (error) {
		console.error('Failed to load quarantined file ids:', error);
		return new Set();
	}

	const rows = (data ?? []) as { file_id?: unknown }[];
	return new Set(
		rows.map((row) => row.file_id).filter((fileId): fileId is string => typeof fileId === 'string')
	);
}
