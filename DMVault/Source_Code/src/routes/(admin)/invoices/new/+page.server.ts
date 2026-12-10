import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	computeVatBreakdown,
	CreateInvoiceSchema,
	InvoiceApplicationOptionSchema,
	InvoiceClientOptionSchema,
	parsePickerRows,
	UpdateClientTinSchema
} from '$lib/features/invoices/create';
import { insertAuditLog } from '$lib/server/services/audit';
import {
	PERMISSIONS_UNAVAILABLE_MESSAGE,
	verifyPermission
} from '$lib/server/services/permissions';
import { formatName } from '$lib/utils/formatter';
import { firstMarkupField } from '$lib/utils/input-injection';

export const load = (async ({ locals: { supabase, safeGetSession }, depends }) => {
	depends('db:invoice-lookups');

	const { session } = await safeGetSession();
	if (!session) error(401, 'Unauthorized.');

	// Only invoices.create holders may open the form (UI hides the entry point
	// too; this is the server-side backstop).
	const verdict = await verifyPermission(supabase, 'invoices.create');
	if (verdict === 'unavailable') error(503, PERMISSIONS_UNAVAILABLE_MESSAGE);
	if (verdict === 'denied') error(403, 'You do not have permission to create invoices.');

	// Both api views already exclude archived rows.
	const [clientsResult, applicationsResult] = await Promise.all([
		supabase
			.schema('api')
			.from('client_profiles')
			.select(
				'client_id, is_individual, first_name, last_name, middle_name, company_name, tin, email'
			)
			.order('company_name', { ascending: true, nullsFirst: false })
			.order('last_name', { ascending: true }),
		supabase
			.schema('api')
			.from('ip_applications')
			.select('application_id, application_number, title_of_invention, client_id')
			.order('created_at', { ascending: false })
	]);

	if (clientsResult.error) {
		console.error('Failed to fetch clients for invoice form:', clientsResult.error);
		error(500, 'Failed to load clients. Please try again later.');
	}
	if (applicationsResult.error) {
		console.error('Failed to fetch applications for invoice form:', applicationsResult.error);
		error(500, 'Failed to load applications. Please try again later.');
	}

	return {
		userId: session.user.id,
		clients: parsePickerRows(clientsResult.data ?? [], InvoiceClientOptionSchema, 'client'),
		applications: parsePickerRows(
			applicationsResult.data ?? [],
			InvoiceApplicationOptionSchema,
			'application'
		)
	};
}) satisfies PageServerLoad;

/** Resolves the actor's display name for audit entries. */
async function getActorName(
	supabase: App.Locals['supabase'],
	fallbackEmail: string | undefined
): Promise<string> {
	const { data: profile } = await supabase.schema('api').rpc('get_my_profile');
	const actor = Array.isArray(profile) ? profile[0] : profile;
	return actor
		? formatName(actor.first_name ?? '', actor.middle_name, actor.last_name ?? '')
		: (fallbackEmail ?? 'Unknown');
}

export const actions = {
	createInvoice: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Unauthorized.' });

		const verdict = await verifyPermission(supabase, 'invoices.create');
		if (verdict === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { message: 'You do not have permission to create invoices.' });
		}

		const formData = await request.formData();
		const payloadJson = formData.get('payload');
		if (typeof payloadJson !== 'string' || !payloadJson) {
			return fail(400, { message: 'Missing payload.' });
		}

		let rawPayload: unknown;
		try {
			rawPayload = JSON.parse(payloadJson);
		} catch {
			return fail(400, { message: 'Invalid payload.' });
		}

		const parsed = CreateInvoiceSchema.safeParse(rawPayload);
		if (!parsed.success) {
			return fail(400, { message: parsed.error.issues[0]?.message ?? 'Invalid invoice data.' });
		}
		const payload = parsed.data;

		// Reject HTML/script markup before any database write. Svelte already
		// escapes output, but hostile input is blocked and audited here
		// (defense-in-depth).
		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		const actorName = await getActorName(supabase, session.user.email);

		const markupFields: Array<[string, string]> = [
			['invoice_number', payload.invoice_number],
			['notes', payload.notes]
		];
		payload.line_items.forEach((item, index) =>
			markupFields.push([`line_items[${index}].description`, item.description])
		);

		const markup = firstMarkupField(markupFields);
		if (markup) {
			await insertAuditLog(supabase, {
				actorId: session.user.id,
				details: `${actorName} attempted input injection (${markup.kind}) in "${markup.field}": "${markup.snippet}"`,
				severityLevel: 'warning',
				ipAddress,
				eventType: 'Input Injection Attempt'
			});
			return fail(400, { message: `"${markup.field}" contains disallowed HTML/script content.` });
		}

		// The application must belong to the chosen client - the combobox
		// enforces this in the UI, but the payload itself is never trusted.
		const { data: application, error: appError } = await supabase
			.schema('api')
			.from('ip_applications')
			.select('client_id')
			.eq('application_id', payload.application_id)
			.maybeSingle();

		if (appError) {
			console.error('Failed to verify application ownership:', appError);
			return fail(500, { message: 'Failed to verify the application. Please try again.' });
		}
		if (!application) {
			return fail(400, { message: 'The selected application was not found.' });
		}
		if (application.client_id !== payload.client_id) {
			return fail(400, {
				message: 'The selected application does not belong to the selected client.'
			});
		}

		// VAT is always computed server-side - never trust client arithmetic.
		const breakdown = computeVatBreakdown(payload.line_items);

		const { data: invoice, error: invoiceError } = await supabase
			.schema('api')
			.from('invoices')
			.insert({
				client_id: payload.client_id,
				application_id: payload.application_id,
				invoice_number: payload.invoice_number,
				issue_date: payload.issue_date,
				due_date: payload.due_date,
				status: 'Draft',
				notes: payload.notes || null,
				vatable_sales: breakdown.vatableSales,
				vat_amount: breakdown.vatAmount,
				vat_exempt_sales: breakdown.vatExemptSales,
				zero_rated_sales: breakdown.zeroRatedSales,
				total_amount: breakdown.totalAmount,
				created_by: session.user.id
			})
			.select('invoice_id, invoice_number')
			.single();

		if (invoiceError) {
			// invoice_number is UNIQUE: surface a friendly message on duplicate.
			if (invoiceError.code === '23505') {
				return fail(409, {
					message: 'That invoice number already exists. Please use a different number.'
				});
			}
			console.error('Failed to create invoice:', invoiceError);
			return fail(500, { message: 'Failed to create the invoice. Please try again.' });
		}
		if (!invoice) {
			return fail(500, { message: 'Failed to create the invoice. Please try again.' });
		}

		const lineItemsToInsert = payload.line_items.map((item, idx) => ({
			invoice_id: invoice.invoice_id,
			description: item.description,
			quantity: item.quantity,
			unit_cost: item.unit_cost,
			total_amount: item.quantity * item.unit_cost,
			line_type: item.line_type,
			is_vatable: item.is_vatable,
			sort_order: idx
		}));

		const { error: lineItemsError } = await supabase
			.schema('api')
			.from('invoice_line_items')
			.insert(lineItemsToInsert);

		if (lineItemsError) {
			console.error('Failed to create line items:', lineItemsError);
			return fail(500, {
				message: `Invoice ${invoice.invoice_number} was created, but its line items failed to save. Please review the draft.`
			});
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} Created Invoice ${invoice.invoice_number}`,
			severityLevel: 'notice',
			ipAddress,
			eventType: 'Created Invoice'
		});

		return {
			invoiceId: invoice.invoice_id,
			invoiceNumber: invoice.invoice_number
		};
	},

	updateClientTin: async ({ request, locals: { supabase, safeGetSession }, getClientAddress }) => {
		const { session } = await safeGetSession();
		if (!session) return fail(401, { message: 'Unauthorized.' });

		const verdict = await verifyPermission(supabase, 'clients.edit');
		if (verdict === 'unavailable') {
			return fail(503, { message: PERMISSIONS_UNAVAILABLE_MESSAGE });
		}
		if (verdict === 'denied') {
			return fail(403, { message: 'You do not have permission to edit clients.' });
		}

		const formData = await request.formData();
		const parsed = UpdateClientTinSchema.safeParse({
			client_id: formData.get('client_id'),
			tin: formData.get('tin')
		});
		if (!parsed.success) {
			return fail(400, { message: parsed.error.issues[0]?.message ?? 'Invalid TIN.' });
		}

		// Reject HTML/script markup in the TIN before any client write.
		let ipAddress = getClientAddress();
		if (ipAddress === '::1') ipAddress = '127.0.0.1';

		const actorName = await getActorName(supabase, session.user.email);

		const markupFields: Array<[string, string]> = [['tin', parsed.data.tin]];
		const markup = firstMarkupField(markupFields);
		if (markup) {
			await insertAuditLog(supabase, {
				actorId: session.user.id,
				details: `${actorName} attempted input injection (${markup.kind}) in "${markup.field}": "${markup.snippet}"`,
				severityLevel: 'warning',
				ipAddress,
				eventType: 'Input Injection Attempt'
			});
			return fail(400, { message: `"${markup.field}" contains disallowed HTML/script content.` });
		}

		// Server-computed audit diff - the client never supplies the old value.
		const { data: current, error: fetchError } = await supabase
			.schema('api')
			.from('client_profiles')
			.select('tin')
			.eq('client_id', parsed.data.client_id)
			.maybeSingle();

		if (fetchError) {
			console.error('Failed to fetch client for TIN update:', fetchError);
			return fail(500, { message: 'Failed to verify the client. Please try again.' });
		}
		if (!current) return fail(404, { message: 'Client not found.' });

		const { error: updateError } = await supabase
			.schema('api')
			.from('client_profiles')
			.update({ tin: parsed.data.tin, updated_at: new Date().toISOString() })
			.eq('client_id', parsed.data.client_id);

		if (updateError) {
			console.error('Failed to update client TIN:', updateError);
			return fail(500, { message: 'Failed to save the TIN. Please try again.' });
		}

		await insertAuditLog(supabase, {
			actorId: session.user.id,
			details: `${actorName} Edited Client (added TIN from invoice creation)`,
			changes: { tin: { old: current.tin, new: parsed.data.tin } },
			severityLevel: 'neutral',
			ipAddress,
			eventType: 'Edited Client'
		});

		return { tin: parsed.data.tin };
	}
} satisfies Actions;
