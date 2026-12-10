import type { SupabaseClient } from '@supabase/supabase-js';

export interface BrowserNotificationInput {
	/** Must be the caller's own user id - the notifications_insert RLS policy requires it. */
	actorId: string;
	title: string;
	message: string;
	link?: string | null;
}

/**
 * Browser-side counterpart of the server `insertNotificationBatch()`: notifies
 * one recipient by inserting into the `api.notifications` view. The AFTER
 * INSERT trigger broadcasts the row to the recipient's private realtime
 * channel (`user:<id>:notifications`). Best-effort: a failed insert never
 * blocks the parent workflow (same contract as `logAudit`).
 *
 * `message` must use human-readable identifiers only - UUIDs belong in `link`.
 */
export async function notifyUser(
	supabase: SupabaseClient,
	recipientId: string,
	notification: BrowserNotificationInput
): Promise<void> {
	try {
		const { error } = await supabase
			.schema('api')
			.from('notifications')
			.insert({
				user_id: recipientId,
				actor_id: notification.actorId,
				title: notification.title,
				message: notification.message,
				link: notification.link ?? null
			});
		if (error) console.error('Failed to insert notification:', error);
	} catch (error) {
		console.error('Failed to insert notification:', error);
	}
}
