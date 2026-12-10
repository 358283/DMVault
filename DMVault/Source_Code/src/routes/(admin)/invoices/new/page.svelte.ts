import { getClientDisplayName } from '$lib/features/clients/types';
import {
	computeVatBreakdown,
	CreateInvoiceSchema,
	createLineItem,
	type InvoiceApplicationOption,
	type InvoiceClientOption,
	type LineItemDraft
} from '$lib/features/invoices/create';
import {
	buildInvoiceDraft,
	clearInvoiceDraft,
	isInvoiceDraftMeaningful,
	loadInvoiceDraft,
	saveInvoiceDraft,
	type InvoiceDraft
} from '$lib/features/invoices/drafts';

const SAVE_DEBOUNCE_MS = 800;

/** Today's date as YYYY-MM-DD (default issue date). */
function todayIso(): string {
	return new Date().toISOString().split('T')[0];
}

/**
 * Central state for the New Invoice page: form fields, picker lookups,
 * background draft auto-save (localStorage, per user), the inline TIN
 * dialog, and submit validation. Line-item editing lives in
 * `LineItemsTable` (bound directly to `lineItems`).
 */
export class NewInvoicePageState {
	readonly userId: string;
	clients = $state<InvoiceClientOption[]>([]);
	applications = $state<InvoiceApplicationOption[]>([]);

	// ── Form fields ────────────────────────────────────────────────────────
	clientId = $state('');
	applicationId = $state('');
	/** The real invoice number issued to the client (required). */
	invoiceNumber = $state('');
	issueDate = $state(todayIso());
	dueDate = $state('');
	notes = $state('');
	lineItems = $state<LineItemDraft[]>([createLineItem()]);

	// ── Draft persistence ──────────────────────────────────────────────────
	lastSavedAt = $state<string | null>(null);
	pendingDraft = $state<InvoiceDraft | null>(null);
	resumeDialogOpen = $state(false);
	/** Auto-save stays inert until the mount-time draft check has run. */
	private draftReady = false;
	private saveTimer: ReturnType<typeof setTimeout> | null = null;

	// ── Overlays + submission ──────────────────────────────────────────────
	tinDialogOpen = $state(false);
	submitting = $state(false);
	/** Gates inline invalid hints - set on the first submit attempt. */
	attemptedSubmit = $state(false);

	constructor(
		userId: string,
		clients: InvoiceClientOption[],
		applications: InvoiceApplicationOption[]
	) {
		this.userId = userId;
		this.clients = clients;
		this.applications = applications;
	}

	// ── Derived lookups ────────────────────────────────────────────────────

	selectedClient = $derived(this.clients.find((c) => c.client_id === this.clientId) ?? null);
	clientApplications = $derived(
		this.clientId ? this.applications.filter((a) => a.client_id === this.clientId) : []
	);
	showTinWarning = $derived(this.selectedClient !== null && !this.selectedClient.tin);
	vatBreakdown = $derived(computeVatBreakdown(this.lineItems));

	/** Display name of the pending draft's client (for the resume dialog). */
	draftClientName = $derived.by(() => {
		if (!this.pendingDraft?.clientId) return null;
		const client = this.clients.find((c) => c.client_id === this.pendingDraft?.clientId);
		return client ? getClientDisplayName(client) : null;
	});

	/** The exact payload posted to the server (numbers sanitized for zod). */
	payload = $derived({
		client_id: this.clientId,
		application_id: this.applicationId,
		invoice_number: this.invoiceNumber,
		issue_date: this.issueDate,
		due_date: this.dueDate,
		notes: this.notes,
		line_items: this.lineItems.map((item) => ({
			description: item.description,
			// Cleared number inputs are undefined at runtime; coerce so zod
			// reports the friendly min() messages instead of a NaN type error.
			quantity: Number.isFinite(item.quantity) ? item.quantity : 0,
			unit_cost: Number.isFinite(item.unit_cost) ? item.unit_cost : 0,
			line_type: item.line_type,
			is_vatable: item.is_vatable
		}))
	});
	payloadJson = $derived(JSON.stringify(this.payload));

	/** First validation issue, or null when the form is submittable. */
	validationMessage = $derived.by(() => {
		const result = CreateInvoiceSchema.safeParse(this.payload);
		return result.success ? null : (result.error.issues[0]?.message ?? 'Invalid invoice data.');
	});

	// ── Picker handlers ────────────────────────────────────────────────────

	selectClient(client: InvoiceClientOption | null): void {
		this.clientId = client?.client_id ?? '';
		// The application picker is scoped to the client - reset it on change.
		if (
			this.applicationId &&
			!this.clientApplications.some((a) => a.application_id === this.applicationId)
		) {
			this.applicationId = '';
		}
	}

	selectApplication(application: InvoiceApplicationOption | null): void {
		this.applicationId = application?.application_id ?? '';
	}

	// ── Inline TIN dialog ──────────────────────────────────────────────────

	openTinDialog(): void {
		this.tinDialogOpen = true;
	}

	/** Applies a freshly saved TIN to the local client copy (no reload). */
	applySavedTin(clientId: string, tin: string): void {
		const client = this.clients.find((c) => c.client_id === clientId);
		if (client) client.tin = tin;
	}

	// ── Draft lifecycle ────────────────────────────────────────────────────

	/** Mount-time check: surface a Resume prompt when a meaningful draft exists. */
	initDraft(): void {
		const draft = loadInvoiceDraft(this.userId);
		if (isInvoiceDraftMeaningful(draft)) {
			this.pendingDraft = draft;
			this.resumeDialogOpen = true;
		}
		this.draftReady = true;
	}

	resumeDraft(): void {
		const draft = this.pendingDraft;
		if (!draft) return;
		this.clientId = draft.clientId;
		this.applicationId = draft.applicationId;
		this.invoiceNumber = draft.invoiceNumber;
		this.issueDate = draft.issueDate || this.issueDate;
		this.dueDate = draft.dueDate;
		this.notes = draft.notes;
		this.lineItems =
			draft.lineItems.length > 0
				? draft.lineItems.map((item) => ({ ...item }))
				: [createLineItem()];
		this.lastSavedAt = draft.savedAt;
		this.pendingDraft = null;
		this.resumeDialogOpen = false;
	}

	discardDraft(): void {
		clearInvoiceDraft(this.userId);
		this.lastSavedAt = null;
		this.pendingDraft = null;
		this.resumeDialogOpen = false;
	}

	/** Closing the prompt without choosing keeps the draft but stops nagging. */
	dismissDraftPrompt(): void {
		this.pendingDraft = null;
		this.resumeDialogOpen = false;
	}

	/** Debounced auto-save entry point (called from the page's $effect). */
	scheduleSave(): void {
		if (!this.draftReady || this.submitting) return;
		if (this.saveTimer) clearTimeout(this.saveTimer);
		this.saveTimer = setTimeout(() => this.persistDraft(), SAVE_DEBOUNCE_MS);
	}

	private persistDraft(): void {
		const draft = buildInvoiceDraft({
			clientId: this.clientId,
			applicationId: this.applicationId,
			invoiceNumber: this.invoiceNumber,
			issueDate: this.issueDate,
			dueDate: this.dueDate,
			notes: this.notes,
			lineItems: this.lineItems
		});
		saveInvoiceDraft(this.userId, draft);
		this.lastSavedAt = draft.savedAt;
	}

	/** Clears the stored draft after a successful create. */
	clearDraft(): void {
		if (this.saveTimer) clearTimeout(this.saveTimer);
		clearInvoiceDraft(this.userId);
		this.lastSavedAt = null;
	}
}
