import { z } from 'zod';

/** Shape of `private.notifications`, as exposed by the `api.notifications` view. */
export const NotificationSchema = z.object({
	id: z.uuid(),
	user_id: z.uuid(),
	actor_id: z.uuid().nullable(),
	title: z.string(),
	message: z.string(),
	link: z.string().nullable(),
	is_read: z.boolean(),
	created_at: z.string()
});

export type Notification = z.infer<typeof NotificationSchema>;

/**
 * Realtime envelope pushed by the `private.broadcast_notification()` trigger
 * over the per-user private channel (`user:<id>:notifications`).
 */
export const NotificationBroadcastSchema = z.object({
	event: z.literal('new_notification'),
	payload: NotificationSchema
});

export type NotificationBroadcast = z.infer<typeof NotificationBroadcastSchema>;
