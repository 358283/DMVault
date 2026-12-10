import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
import { NotificationBroadcastSchema, NotificationSchema, type Notification } from './types';

const PAGE_LIMIT = 50;

/**
 * Notification center state (Svelte 5 runes).
 *
 * Delivery: an AFTER INSERT trigger on `private.notifications` broadcasts the
 * full row to the per-user PRIVATE channel `user:<id>:notifications` via
 * `realtime.send()`. Realtime Authorization (RLS on `realtime.messages`)
 * restricts the subscription to the owner's topic — this client has no
 * publish permission by design.
 *
 * Availability: realtime is an increment channel only. The initial REST fetch
 * seeds the list, and `refresh()` re-runs it whenever the panel is reopened,
 * covering any window where the socket was disconnected.
 */
export class NotificationsState {
	#supabase: SupabaseClient;
	#userId: string;
	#channel: RealtimeChannel | null = null;

	notifications = $state<Notification[]>([]);
	loading = $state(true);
	/** Fires once per validated realtime arrival — the UI binds a toast to it. */
	onNew: ((notification: Notification) => void) | null = null;

	readonly unread = $derived(this.notifications.filter((n) => !n.is_read));
	readonly unreadCount = $derived(this.unread.length);

	constructor(userId: string) {
		this.#userId = userId;
		this.#supabase = createBrowserSupabaseClient();
	}

	/** Initial fetch + realtime subscription. Call once on mount. */
	async init(): Promise<void> {
		await this.refresh();
		this.#subscribe();
	}

	/** Full refetch from the `api.notifications` view (RLS scopes to caller). */
	async refresh(): Promise<void> {
		const { data, error } = await this.#supabase
			.schema('api')
			.from('notifications')
			.select('*')
			.order('created_at', { ascending: false })
			.limit(PAGE_LIMIT);

		if (error) {
			console.error('Failed to fetch notifications:', error);
		} else {
			this.notifications = (data ?? []).flatMap((row) => {
				const parsed = NotificationSchema.safeParse(row);
				if (parsed.success) return [parsed.data];
				console.warn('Skipping malformed notifications row:', row);
				return [];
			});
		}
		this.loading = false;
	}

	/** Optimistic mark-read; the DB update is best-effort. */
	async markAsRead(notification: Notification): Promise<void> {
		if (notification.is_read) return;
		this.#patch(notification.id, true);

		const { error } = await this.#supabase
			.schema('api')
			.from('notifications')
			.update({ is_read: true })
			.eq('id', notification.id);

		if (error) {
			console.error('Failed to mark notification as read:', error);
			this.#patch(notification.id, false);
		}
	}

	async markAllAsRead(): Promise<void> {
		const unreadIds = this.unread.map((n) => n.id);
		if (unreadIds.length === 0) return;
		for (const id of unreadIds) this.#patch(id, true);

		const { error } = await this.#supabase
			.schema('api')
			.from('notifications')
			.update({ is_read: true })
			.in('id', unreadIds);

		if (error) {
			console.error('Failed to mark all notifications as read:', error);
			await this.refresh();
		}
	}

	/** Tears down the realtime subscription. Call on component destroy. */
	destroy(): void {
		if (this.#channel) {
			void this.#supabase.removeChannel(this.#channel);
			this.#channel = null;
		}
	}

	#subscribe(): void {
		this.#channel = this.#supabase
			.channel(`user:${this.#userId}:notifications`, { config: { private: true } })
			.on('broadcast', { event: 'new_notification' }, (raw: unknown) => {
				const parsed = NotificationBroadcastSchema.safeParse(raw);
				if (!parsed.success) {
					console.warn('Ignoring malformed notification broadcast:', raw);
					return;
				}
				this.#receive(parsed.data.payload);
			})
			.subscribe((status, err) => {
				if (status === 'CHANNEL_ERROR') {
					console.error('Notification channel error:', err);
				}
			});
	}

	/** Prepends a pushed row (deduped — the row may already be fetched). */
	#receive(notification: Notification): void {
		if (this.notifications.some((n) => n.id === notification.id)) return;
		this.notifications = [notification, ...this.notifications].slice(0, PAGE_LIMIT);
		this.onNew?.(notification);
	}

	#patch(id: string, isRead: boolean): void {
		this.notifications = this.notifications.map((n) =>
			n.id === id ? { ...n, is_read: isRead } : n
		);
	}
}
