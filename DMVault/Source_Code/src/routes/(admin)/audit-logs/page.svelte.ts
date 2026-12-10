import { goto } from '$app/navigation';
import { invalidate } from '$app/navigation';
import { page } from '$app/state';
import { SvelteURLSearchParams } from 'svelte/reactivity';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
import { AuditLogBroadcastSchema, type AuditLog } from '$lib/features/audit-logs/types';

const REALTIME_TOPIC = 'audit-logs';
/** Batches bursts of audit events into a single reload. */
const REFRESH_DEBOUNCE_MS = 2000;

export class AuditLogsPageState {
	searchDraft = $state('');
	selectedLog: AuditLog | null = $state(null);
	sheetOpen = $state(false);
	refreshing = $state(false);
	/** True while the realtime channel is subscribed; drives the "Live" badge. */
	live = $state(false);
	/**
	 * Events that arrived while viewing a filtered or paginated view, shown
	 * as a refresh pill instead of yanking the rows out from under the reader.
	 */
	newEvents = $state(0);

	private searchTimer: ReturnType<typeof setTimeout> | undefined;
	private refreshTimer: ReturnType<typeof setTimeout> | undefined;
	private supabase: SupabaseClient;
	private channel: RealtimeChannel | null = null;

	constructor(initialSearch: string) {
		this.searchDraft = initialSearch;
		this.supabase = createBrowserSupabaseClient();
	}

	updateParams(updates: Record<string, string | null>): void {
		// The navigation refetches, so any pending "new events" count is stale.
		this.newEvents = 0;
		const params = new SvelteURLSearchParams(page.url.searchParams);
		for (const [key, value] of Object.entries(updates)) {
			if (value === null || value === '') params.delete(key);
			else params.set(key, value);
		}
		if (!('page' in updates)) params.delete('page');
		goto(`/audit-logs?${params.toString()}`, { keepFocus: true, noScroll: true });
	}

	queueSearch(value: string): void {
		this.searchDraft = value;
		clearTimeout(this.searchTimer);
		this.searchTimer = setTimeout(() => {
			this.updateParams({ q: this.searchDraft.trim() || null });
		}, 300);
	}

	clearFilters(): void {
		this.updateParams({
			severity: null,
			event_type: null,
			actor: null,
			from: null,
			to: null,
			q: null,
			sort: null
		});
		this.searchDraft = '';
	}

	openDetails(log: AuditLog): void {
		this.selectedLog = log;
		this.sheetOpen = true;
	}

	closeDetails(): void {
		this.sheetOpen = false;
		this.selectedLog = null;
	}

	async handleRefresh(): Promise<void> {
		this.refreshing = true;
		this.newEvents = 0;
		await invalidate('db:audit-logs');
		this.refreshing = false;
	}

	/**
	 * Subscribes to the shared private `audit-logs` channel. Delivery: an
	 * AFTER INSERT trigger on `private.audit_logs` broadcasts a slim payload
	 * via `realtime.send()`; RLS on `realtime.messages` restricts the topic
	 * to holders of the `audit_logs.view` permission. Call once on mount.
	 */
	initRealtime(): void {
		if (this.channel) return;
		this.channel = this.supabase
			.channel(REALTIME_TOPIC, { config: { private: true } })
			.on('broadcast', { event: 'new_audit_log' }, (raw: unknown) => {
				const parsed = AuditLogBroadcastSchema.safeParse(raw);
				if (!parsed.success) {
					console.warn('Ignoring malformed audit log broadcast:', raw);
					return;
				}
				this.handleNewLog();
			})
			.subscribe((status, err) => {
				if (status === 'SUBSCRIBED') this.live = true;
				if (status === 'CHANNEL_ERROR') {
					this.live = false;
					console.error('Audit log channel error:', err);
				}
				if (status === 'CLOSED') this.live = false;
			});
	}

	/** Tears down the realtime subscription. Call on component destroy. */
	destroyRealtime(): void {
		if (this.channel) {
			void this.supabase.removeChannel(this.channel);
			this.channel = null;
		}
		clearTimeout(this.refreshTimer);
		this.live = false;
	}

	/**
	 * The broadcast is a ping, not a row (no `changes` diff, no actor join):
	 * on the default view (page 1, no filters) we silently reload so the
	 * newest entries appear at the top; anywhere else we count the event for
	 * the refresh pill and let the user pull it in.
	 */
	private handleNewLog(): void {
		if (this.isDefaultView()) this.queueRefresh();
		else this.newEvents += 1;
	}

	private isDefaultView(): boolean {
		const params = page.url.searchParams;
		const pageParam = params.get('page');
		// `page_size` is deliberately excluded: it changes how many rows are
		// shown, not which rows are newest, so the top view stays reloadable.
		return (
			!params.get('q') &&
			!params.get('search') &&
			!params.get('severity') &&
			!params.get('event_type') &&
			!params.get('eventType') &&
			!params.get('actor') &&
			!params.get('actor_id') &&
			!params.get('from') &&
			!params.get('to') &&
			!params.get('date_from') &&
			!params.get('date_to') &&
			!params.get('sort') &&
			!params.get('sort_by') &&
			!params.get('sortBy') &&
			(!pageParam || pageParam === '1')
		);
	}

	private queueRefresh(): void {
		clearTimeout(this.refreshTimer);
		this.refreshTimer = setTimeout(() => {
			this.newEvents = 0;
			void invalidate('db:audit-logs');
		}, REFRESH_DEBOUNCE_MS);
	}
}
