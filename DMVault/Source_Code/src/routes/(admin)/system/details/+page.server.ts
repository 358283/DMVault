import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { hasPermission } from '$lib/constants/permissions';
import { UpdateCompanySettingsSchema } from '$lib/features/settings/types';
import { computeSettingsChanges, extractSettingsFields } from '$lib/features/settings/helpers';
import { fetchCompanySettings, fetchCompanySettingsHistory } from '$lib/server/queries/settings';
import { insertAuditLog } from '$lib/server/services/audit';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission
} from '$lib/server/services/permissions';
import { formatName } from '$lib/utils/formatter';

export const load = (async ({ parent, locals: { supabase } }) => {
	const { permissions } = await parent();

	// Page-level gate, RLS independently enforces the same rule on every read.
	if (!hasPermission(permissions, 'system.details')) {
		error(403, 'You do not have access to company settings.');
	}

	const [settings, history] = await Promise.all([
		fetchCompanySettings(supabase),
		fetchCompanySettingsHistory(supabase)
	]);

	if (!settings) error(404, 'Company settings are not configured yet.');

	return {
		settings,
		history,
		canEdit: hasPermission(permissions, 'settings.company')
	};
}) satisfies PageServerLoad;

export const actions = {
	updateSettings: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Unauthorized' });

		// Re-check inside the action, load's gates are not enough.
		const verdict = await verifyPermission(supabase, 'settings.company');
		if (verdict === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { message: 'Only System Admins can update company settings.' });
		}

		const formData = await request.formData();
		const payload = {
			company_name: String(formData.get('company_name') ?? ''),
			registered_address: String(formData.get('registered_address') ?? ''),
			tin: String(formData.get('tin') ?? ''),
			vat_status: String(formData.get('vat_status') ?? ''),
			contact_info: String(formData.get('contact_info') ?? ''),
			printer_name: String(formData.get('printer_name') ?? '').trim() || null,
			printer_tin: String(formData.get('printer_tin') ?? '').trim() || null,
			atp_number: String(formData.get('atp_number') ?? '').trim() || null,
			atp_date_issued: String(formData.get('atp_date_issued') ?? '').trim() || null
		};

		const parsed = UpdateCompanySettingsSchema.safeParse(payload);
		if (!parsed.success) {
			return fail(400, {
				message: parsed.error.issues[0]?.message ?? 'Invalid company settings payload.'
			});
		}

		// Server-computed audit diff, the client never supplies `changes`.
		const current = await fetchCompanySettings(supabase);
		if (!current) return fail(500, { message: 'Company settings row is missing.' });

		const changes = computeSettingsChanges(extractSettingsFields(current), parsed.data);
		if (Object.keys(changes).length === 0) {
			return { success: true, unchanged: true };
		}

		// RLS-enforced write via the caller's own client (settings.company WITH CHECK).
		const { error: updateError } = await supabase
			.schema('api')
			.from('company_settings')
			.update({ ...parsed.data, updated_at: new Date().toISOString() })
			.eq('id', 1);

		if (updateError) {
			return fail(500, { message: `Failed to update: ${updateError.message}` });
		}

		const { data: actorRows } = await supabase.schema('api').rpc('get_my_profile');
		const actor = Array.isArray(actorRows) ? actorRows[0] : actorRows;
		const actorName = actor
			? formatName(actor.first_name ?? '', actor.middle_name, actor.last_name ?? '')
			: (session.user.email ?? 'Unknown');

		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} Updated Company / BIR Settings`,
			changes,
			severityLevel: 'notice',
			ipAddress,
			eventType: 'Edited Company Settings'
		});

		return { success: true };
	}
} satisfies Actions;
