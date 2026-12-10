import type {
	ApplicationChanges,
	ApplicationEditData,
	IpApplication,
	UpdateApplicationPayload
} from '$lib/features/applications/types';
import {
	buildEditData,
	computeApplicationChanges,
	payloadToEditData,
	splitJoined,
	type ApplicationLookups
} from '$lib/features/applications/utils';

function createEmptyEditData(): ApplicationEditData {
	return {
		application_number: '',
		title_of_invention: '',
		type_of_invention_id: null,
		pre_protection_status_id: null,
		type_of_office_action_id: null,
		team_assigned: null,
		inventor_names: '',
		contact_details: '',
		filling_date: null,
		deadline: null,
		mailing_date: null,
		publication_date: null,
		ipophil_link: '',
		fees: null,
		remarks: ''
	};
}

/**
 * Page-local UI state for the application detail page. The server load owns the
 * record itself; this class owns edit mode, the edit snapshot, the derived
 * changes diff (shared with the review dialog), and the save lifecycle gate.
 */
export class ApplicationDetailState {
	isEditing = $state(false);
	saving = $state(false);
	reviewOpen = $state(false);
	editData = $state<ApplicationEditData>(createEmptyEditData());
	originalData = $state<ApplicationEditData>(createEmptyEditData());

	/**
	 * One-shot submit gate: the save form only posts when the review dialog's
	 * Confirm button armed this flag (implicit Enter-key submits never pass).
	 * Plain boolean - not UI state.
	 */
	confirmingSave = false;

	/** Static lookup lists from the server load (reassigned in the constructor). */
	private lookups: ApplicationLookups = {
		inventionTypes: [],
		protectionStatuses: [],
		officeActions: []
	};

	constructor(app: IpApplication, lookups: ApplicationLookups, startEditing: boolean) {
		this.lookups = lookups;
		this.syncFrom(app);
		this.isEditing = startEditing;
	}

	/** Rebuilds both snapshots from the record (data refresh / entering edit). */
	syncFrom(app: IpApplication): void {
		this.editData = buildEditData(app);
		this.originalData = buildEditData(app);
	}

	startEditing(app: IpApplication): void {
		this.syncFrom(app);
		this.isEditing = true;
	}

	cancelEditing(): void {
		// Snapshots are rebuilt from the record on the next startEditing()
		this.isEditing = false;
	}

	/** Converts the raw form snapshot into the strict update payload. */
	buildPayload(): UpdateApplicationPayload {
		return {
			application_number: this.editData.application_number.trim() || null,
			title_of_invention: this.editData.title_of_invention.trim(),
			type_of_invention_id: this.editData.type_of_invention_id ?? 0,
			pre_protection_status_id: this.editData.pre_protection_status_id,
			type_of_office_action_id: this.editData.type_of_office_action_id,
			team_assigned: this.editData.team_assigned,
			inventor_names: splitJoined(this.editData.inventor_names),
			contact_details: splitJoined(this.editData.contact_details),
			filling_date: this.editData.filling_date,
			deadline: this.editData.deadline,
			mailing_date: this.editData.mailing_date,
			publication_date: this.editData.publication_date,
			ipophil_link: this.editData.ipophil_link.trim() || null,
			fees: this.editData.fees,
			remarks: this.editData.remarks.trim() || null
		};
	}

	/**
	 * Live old → new diff. The payload round-trip normalizes formatting noise
	 * ("A,B" vs "A, B"), so this matches the server-side audit diff exactly.
	 */
	readonly changes: ApplicationChanges | null = $derived(
		computeApplicationChanges(
			this.originalData,
			payloadToEditData(this.buildPayload()),
			this.lookups
		)
	);

	readonly hasChanges: boolean = $derived(this.changes !== null);
}
