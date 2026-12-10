import type { Actions, PageServerLoad } from './$types';
import { error, fail } from '@sveltejs/kit';
import { z } from 'zod';
import {
	ClientProfileSchema,
	UpdateClientSchema,
	getClientDisplayName
} from '$lib/features/clients/types';
import {
	buildClientEditData,
	computeClientChanges,
	payloadToEditData
} from '$lib/features/clients/utils';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission
} from '$lib/server/services/permissions';
import { insertAuditLog } from '$lib/server/services/audit';
import { fetchClientApplications } from '$lib/server/queries/applications';
import { formatName } from '$lib/utils/formatter';
import { firstMarkupField } from '$lib/utils/input-injection';

export const load = (async ({ params, depends, locals: { supabase, safeGetSession } }) => {
	depends('db:client-detail');

	const { session } = await safeGetSession();
	if (!session) throw error(401, 'Unauthorized');

	const parsedId = z.uuid().safeParse(params.id);
	if (!parsedId.success) {
		throw error(404, 'Client profile not found.');
	}
	const clientId = parsedId.data;

	const [{ data, error: dbError }, applications] = await Promise.all([
		supabase
			.schema('api')
			.from('client_profiles')
			.select(
				'client_id, is_individual, first_name, last_name, middle_name, email, mobile_number, nationality, company_name, company_address, tin, business_style, registered_address, is_archived, archived_at, created_at, updated_at'
			)
			.eq('client_id', clientId)
			.single(),
		// The filings card is supplementary - degrade to an empty list instead
		// of failing the whole profile page when this query errors.
		fetchClientApplications(supabase, clientId).catch((err: unknown) => {
			console.error('Failed to load client application filings:', err);
			return [];
		})
	]);

	if (dbError || !data) {
		throw error(404, 'Client profile not found.');
	}

	const parsed = ClientProfileSchema.safeParse(data);
	if (!parsed.success) {
		console.error('Client data validation failure:', parsed.error);
		throw error(500, 'Invalid client record received.');
	}

	return {
		client: parsed.data,
		applications
	};
}) satisfies PageServerLoad;

export const actions = {
	saveClient: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { saveError: 'Unauthorized.' });

		const verdict = await verifyPermission(supabase, 'clients.edit');
		if (verdict === 'unavailable') {
			return fail(503, { saveError: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { saveError: 'You do not have permission to edit client profiles.' });
		}

		const formData = await request.formData();
		const parsedId = z.uuid().safeParse(formData.get('client_id'));
		if (!parsedId.success) {
			return fail(400, { saveError: 'A valid client ID is required.' });
		}
		const clientId = parsedId.data;

		let rawPayload: unknown;
		try {
			rawPayload = JSON.parse(String(formData.get('payload') ?? ''));
		} catch {
			return fail(400, { saveError: 'Invalid update payload format.' });
		}

		const parsedPayload = UpdateClientSchema.safeParse(rawPayload);
		if (!parsedPayload.success) {
			const issue = parsedPayload.error.issues[0];
			const field = issue?.path.join('.') || 'payload';
			return fail(400, { saveError: `Invalid ${field}: ${issue?.message ?? 'invalid value'}` });
		}
		const payload = parsedPayload.data;

		// Resolve the actor + client IP once up front so the injection guard and
		// the audit trail share the same values (and the guard runs before any
		// database write).
		const { data: currentProfile } = await supabase.schema('api').rpc('get_my_profile');
		const profile = Array.isArray(currentProfile) ? currentProfile[0] : currentProfile;
		const actorName = profile
			? formatName(profile.first_name ?? '', profile.middle_name, profile.last_name ?? '')
			: (session.user.email ?? 'Unknown');

		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		// Reject HTML/script markup before any database write (defense-in-depth on
		// top of Svelte auto-escaping); mirrors the new-filing / invoices / users
		// / applications guards.
		const markupFields: Array<[string, string]> = [
			['first_name', payload.first_name ?? ''],
			['last_name', payload.last_name ?? ''],
			['middle_name', payload.middle_name ?? ''],
			['email', payload.email ?? ''],
			['mobile_number', payload.mobile_number ?? ''],
			['nationality', payload.nationality ?? ''],
			['company_name', payload.company_name ?? ''],
			['company_address', payload.company_address ?? ''],
			['tin', payload.tin ?? ''],
			['business_style', payload.business_style ?? ''],
			['registered_address', payload.registered_address ?? '']
		];

		const markup = firstMarkupField(markupFields);
		if (markup) {
			await insertAuditLog(supabase, {
				actorId: session.user.id,
				details: `${actorName} attempted input injection (${markup.kind}) in "${markup.field}": "${markup.snippet}"`,
				severityLevel: 'warning',
				ipAddress,
				eventType: 'Input Injection Attempt'
			});
			return fail(400, { saveError: `"${markup.field}" contains disallowed HTML/script content.` });
		}

		// Fetch current client record for computing audit diff
		const { data: current, error: fetchError } = await supabase
			.schema('api')
			.from('client_profiles')
			.select(
				'client_id, is_individual, first_name, last_name, middle_name, email, mobile_number, nationality, company_name, company_address, tin, business_style, registered_address, is_archived, archived_at, created_at, updated_at'
			)
			.eq('client_id', clientId)
			.single();

		if (fetchError || !current) {
			return fail(404, { saveError: 'Client profile not found or not accessible.' });
		}

		const parsedCurrent = ClientProfileSchema.safeParse(current);
		if (!parsedCurrent.success) {
			return fail(500, { saveError: 'Failed to parse existing client record.' });
		}

		const changes = computeClientChanges(
			buildClientEditData(parsedCurrent.data),
			payloadToEditData(payload)
		);

		if (!changes) {
			return { success: true, changed: false };
		}

		const now = new Date().toISOString();
		const { data: updated, error: updateError } = await supabase
			.schema('api')
			.from('client_profiles')
			.update({
				...payload,
				updated_at: now
			})
			.eq('client_id', clientId)
			.select('client_id, is_individual, first_name, last_name, middle_name, company_name');

		if (updateError) {
			console.error('Save client error:', updateError);
			return fail(500, { saveError: 'Failed to save client changes.' });
		}
		if (!updated || updated.length === 0) {
			return fail(404, { saveError: 'Client profile not found or not accessible.' });
		}

		const updatedClientName = getClientDisplayName(updated[0]);

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} edited client ${clientId} (${updatedClientName})`,
			changes,
			severityLevel: 'notice',
			ipAddress,
			eventType: 'Edited Client'
		});

		return { success: true, changed: true };
	}
} satisfies Actions;
