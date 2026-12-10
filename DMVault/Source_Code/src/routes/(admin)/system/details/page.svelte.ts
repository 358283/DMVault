import {
	extractSettingsFields,
	fieldsToFormValues,
	isSettingsDirty
} from '$lib/features/settings/helpers';
import type {
	CompanySettings,
	CompanySettingsFields,
	SettingsFormValues
} from '$lib/features/settings/types';
import { isValidTin } from '$lib/utils/tin';

/**
 * Companion state for /system/details, edit-in-place flow with dirty tracking,
 * inline TIN validation, and a live preview feed. The saved snapshot is
 * re-synced from the accepted form after every successful save.
 */
export class SettingsPageState {
	/** Last-saved tracked fields (dirty-tracking baseline; re-seeded by the constructor). */
	private savedFields: CompanySettingsFields = {
		company_name: '',
		registered_address: '',
		tin: '',
		vat_status: '',
		contact_info: '',
		printer_name: null,
		printer_tin: null,
		atp_number: null,
		atp_date_issued: null
	};

	form = $state<SettingsFormValues>({
		company_name: '',
		registered_address: '',
		tin: '',
		vat_status: '',
		contact_info: '',
		printer_name: '',
		printer_tin: '',
		atp_number: '',
		atp_date_issued: ''
	});
	editing = $state(false);
	saving = $state(false);
	discardOpen = $state(false);
	tab = $state<'details' | 'history'>('details');

	constructor(settings: CompanySettings) {
		this.savedFields = extractSettingsFields(settings);
		this.form = fieldsToFormValues(this.savedFields);
	}

	dirty = $derived(isSettingsDirty(this.savedFields, this.form));

	private requiredMissing = $derived(
		this.form.company_name.trim().length === 0 ||
			this.form.registered_address.trim().length === 0 ||
			this.form.contact_info.trim().length === 0 ||
			this.form.vat_status.trim().length === 0
	);
	private tinInvalid = $derived(!isValidTin(this.form.tin));
	private printerTinInvalid = $derived(
		this.form.printer_tin.trim().length > 0 && !isValidTin(this.form.printer_tin)
	);

	canSave = $derived(
		this.dirty && !this.requiredMissing && !this.tinInvalid && !this.printerTinInvalid
	);

	startEdit(): void {
		this.editing = true;
	}

	/** Restores the saved snapshot and exits edit mode. */
	cancelEdit(): void {
		this.form = fieldsToFormValues(this.savedFields);
		this.editing = false;
	}

	/** Re-baselines the saved snapshot after the server accepts the form. */
	markSaved(): void {
		this.savedFields = {
			company_name: this.form.company_name,
			registered_address: this.form.registered_address,
			tin: this.form.tin,
			vat_status: this.form.vat_status,
			contact_info: this.form.contact_info,
			printer_name: this.form.printer_name || null,
			printer_tin: this.form.printer_tin || null,
			atp_number: this.form.atp_number || null,
			atp_date_issued: this.form.atp_date_issued || null
		};
		this.editing = false;
	}
}
