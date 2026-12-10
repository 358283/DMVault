import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import { insertAuditLog } from '$lib/server/services/audit';

const AuditLogPayloadSchema = z.object({
	eventType: z.enum(['UPLOAD_FILE', 'DECRYPT_FILE', 'GENERATE_ENCRYPTION_KEYS', 'SHARE_FILE']),
	details: z.string().min(1).max(2000),
	severityLevel: z.enum(['warning', 'danger', 'neutral', 'notice']).optional(),
	changes: z
		.record(z.string(), z.object({ old: z.unknown(), new: z.unknown() }))
		.nullable()
		.optional()
});

export const POST: RequestHandler = async ({
	request,
	locals: { safeGetSession, supabase },
	getClientAddress
}) => {
	const { session } = await safeGetSession();
	if (!session) return json({ error: 'Unauthorized' }, { status: 401 });

	const body = await request.json().catch(() => null);
	const parsed = AuditLogPayloadSchema.safeParse(body);
	if (!parsed.success) {
		return json({ error: 'Invalid audit payload' }, { status: 400 });
	}

	const { eventType, details, severityLevel, changes } = parsed.data;
	const { data: currentProfile } = await supabase.schema('api').rpc('get_my_profile');
	const profile = Array.isArray(currentProfile) ? currentProfile[0] : currentProfile;
	const profileName = profile
		? [profile.first_name, profile.middle_name, profile.last_name].filter(Boolean).join(' ')
		: '';
	const actorName = profileName || session.user.email || 'Unknown';

	let ipAddress = getClientAddress();
	if (ipAddress === '::1') ipAddress = '127.0.0.1';

	await insertAuditLog(supabase, {
		actorId: session.user.id,
		details: details.startsWith(actorName) ? details : `${actorName} ${details}`,
		severityLevel: severityLevel ?? 'neutral',
		ipAddress,
		eventType,
		changes
	});

	return json({ success: true });
};
