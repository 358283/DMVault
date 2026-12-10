import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchFileShareAccess, fetchKeyDirectoryResult } from './crypto/share';
import type { KeyDirectoryEntry } from './types';

export type ShareRecipientStatus = 'idle' | 'loading' | 'error' | 'ready';

/**
 * Owns the recipient directory + existing-grant lookup for one share dialog
 * session. Every open calls {@link load} and every close calls {@link reset},
 * so a late response can never leak a stale key directory into the next open.
 */
export class ShareRecipientDirectory {
	entries = $state<KeyDirectoryEntry[]>([]);
	/** Grants per file, or null when the lookup failed / was not permitted. */
	accessByFile = $state<Map<string, Set<string>> | null>(null);
	status = $state<ShareRecipientStatus>('idle');
	error = $state<string | null>(null);

	#supabase: SupabaseClient;
	#request = 0;

	constructor(supabase: SupabaseClient) {
		this.#supabase = supabase;
	}

	async load(fileIds: readonly string[]): Promise<void> {
		const request = ++this.#request;
		this.status = 'loading';
		this.error = null;

		const [directory, access] = await Promise.all([
			fetchKeyDirectoryResult(this.#supabase),
			fetchFileShareAccess(this.#supabase, fileIds)
		]);
		if (request !== this.#request) return;

		if (!directory.success) {
			this.entries = [];
			this.accessByFile = null;
			this.status = 'error';
			this.error = directory.error;
			return;
		}

		this.entries = directory.data;
		this.accessByFile = access;
		this.status = 'ready';
	}

	reset(): void {
		this.#request++;
		this.entries = [];
		this.accessByFile = null;
		this.status = 'idle';
		this.error = null;
	}
}
