import { describe, expect, it } from 'vitest';
import {
	ATP_WARNING_DAYS,
	ATP_VALIDITY_YEARS,
	buildSettingsTimeline,
	computeSettingsChanges,
	diffSettingsFields,
	extractSettingsFields,
	fieldsToFormValues,
	getAtpValidity,
	isSettingsDirty
} from './helpers';
import type { CompanySettings, CompanySettingsFields, CompanySettingsHistoryRow } from './types';

// ─── Fixtures ────────────────────────────────────────────────────────────────

const baseFields: CompanySettingsFields = {
	company_name: 'DMV IP Consultancy',
	registered_address: 'Manila, Philippines',
	tin: '000-000-000-000',
	vat_status: 'VAT Registered',
	contact_info: 'contact@dmvip.com',
	printer_name: 'Acme Press',
	printer_tin: '111-222-333-444',
	atp_number: 'ATP-2021-001',
	atp_date_issued: '2021-06-01'
};

const currentRow: CompanySettings = {
	id: 1,
	...baseFields,
	updated_at: '2026-01-15T08:00:00.000Z'
};

function historyRow(overrides: Partial<CompanySettingsHistoryRow>): CompanySettingsHistoryRow {
	return {
		history_id: '11111111-1111-4111-8111-111111111111',
		settings_id: 1,
		company_name: baseFields.company_name,
		registered_address: baseFields.registered_address,
		tin: baseFields.tin,
		vat_status: baseFields.vat_status,
		contact_info: baseFields.contact_info,
		printer_name: baseFields.printer_name,
		printer_tin: baseFields.printer_tin,
		atp_number: baseFields.atp_number,
		atp_date_issued: baseFields.atp_date_issued,
		changed_by: null,
		valid_from: '2021-06-01T00:00:00.000Z',
		valid_to: '2026-01-15T08:00:00.000Z',
		changed_at: '2026-01-15T08:00:00.000Z',
		user_profiles: null,
		...overrides
	};
}

// ─── getAtpValidity ──────────────────────────────────────────────────────────

describe('getAtpValidity', () => {
	const now = new Date('2026-08-03T12:00:00');

	it('returns null without an issue date', () => {
		expect(getAtpValidity(null, now)).toBeNull();
		expect(getAtpValidity('', now)).toBeNull();
	});

	it('returns null for an unparseable date', () => {
		expect(getAtpValidity('not-a-date', now)).toBeNull();
	});

	it('expires exactly 5 years after the issue date', () => {
		const validity = getAtpValidity('2021-08-03', now);
		expect(validity?.expiryDate).toBe('2026-08-03');
		expect(ATP_VALIDITY_YEARS).toBe(5);
	});

	it('is valid when well outside the warning window', () => {
		const validity = getAtpValidity('2024-01-01', now);
		expect(validity?.status).toBe('valid');
		expect(validity?.daysRemaining).toBeGreaterThan(ATP_WARNING_DAYS);
	});

	it('warns inside the 180-day window', () => {
		// Expires 2026-08-20 → 17 days out.
		const validity = getAtpValidity('2021-08-20', now);
		expect(validity?.status).toBe('expiring');
		expect(validity?.daysRemaining).toBe(17);
	});

	it('is expired past the 5-year mark', () => {
		const validity = getAtpValidity('2021-06-01', now);
		expect(validity?.status).toBe('expired');
		expect(validity?.daysRemaining).toBeLessThan(0);
	});
});

// ─── diffs ───────────────────────────────────────────────────────────────────

describe('diffSettingsFields', () => {
	it('returns nothing when snapshots match', () => {
		expect(diffSettingsFields(baseFields, { ...baseFields })).toHaveLength(0);
	});

	it('reports labeled old → new changes', () => {
		const changes = diffSettingsFields(baseFields, {
			...baseFields,
			tin: '999-888-777-666'
		});
		expect(changes).toEqual([
			{ field: 'tin', label: 'TIN', oldValue: '000-000-000-000', newValue: '999-888-777-666' }
		]);
	});

	it('treats empty string and null as the same unset value', () => {
		const before = { ...baseFields, printer_name: null };
		expect(diffSettingsFields(before, { ...baseFields, printer_name: '' })).toHaveLength(0);
	});

	it('tracks unset → set transitions', () => {
		const changes = diffSettingsFields(
			{ ...baseFields, atp_number: null },
			{ ...baseFields, atp_number: 'ATP-NEW' }
		);
		expect(changes).toEqual([
			{ field: 'atp_number', label: 'ATP Number', oldValue: null, newValue: 'ATP-NEW' }
		]);
	});
});

describe('computeSettingsChanges', () => {
	it('produces the audit-log Record shape', () => {
		const changes = computeSettingsChanges(baseFields, {
			...baseFields,
			atp_date_issued: '2026-08-01'
		});
		expect(changes).toEqual({ atp_date_issued: { old: '2021-06-01', new: '2026-08-01' } });
	});
});

describe('fieldsToFormValues / isSettingsDirty', () => {
	it('converts nulls to empty strings', () => {
		const form = fieldsToFormValues({ ...baseFields, printer_name: null });
		expect(form.printer_name).toBe('');
		expect(form.tin).toBe('000-000-000-000');
	});

	it('is clean right after seeding from the saved fields', () => {
		expect(isSettingsDirty(baseFields, fieldsToFormValues(baseFields))).toBe(false);
	});

	it('detects edits', () => {
		const form = fieldsToFormValues(baseFields);
		form.atp_number = 'ATP-2026-999';
		expect(isSettingsDirty(baseFields, form)).toBe(true);
	});
});

// ─── buildSettingsTimeline ───────────────────────────────────────────────────

describe('buildSettingsTimeline', () => {
	it('exposes the live row as current with no setter when history is empty', () => {
		const timeline = buildSettingsTimeline(currentRow, []);
		expect(timeline.current.tin).toBe('000-000-000-000');
		expect(timeline.currentSince).toBe('2026-01-15T08:00:00.000Z');
		expect(timeline.currentSetByName).toBeNull();
		expect(timeline.revisions).toHaveLength(0);
	});

	it('diffs the newest snapshot against the live row', () => {
		const history = [
			historyRow({ tin: '111-111-111-111', atp_number: 'ATP-OLD' }),
			historyRow({
				history_id: '22222222-2222-4222-8222-222222222222',
				tin: '000-000-000-000',
				atp_number: 'ATP-OLDER',
				changed_at: '2024-01-01T00:00:00.000Z',
				user_profiles: { first_name: 'Juan', middle_name: null, last_name: 'Dela Cruz' }
			})
		];
		const timeline = buildSettingsTimeline(currentRow, history);

		// Newest revision: snapshot → current row.
		expect(timeline.revisions[0].changes).toEqual([
			{ field: 'tin', label: 'TIN', oldValue: '111-111-111-111', newValue: '000-000-000-000' },
			{ field: 'atp_number', label: 'ATP Number', oldValue: 'ATP-OLD', newValue: 'ATP-2021-001' }
		]);
		// Older revision: snapshot → next-newer snapshot.
		expect(timeline.revisions[1].changes).toEqual([
			{ field: 'tin', label: 'TIN', oldValue: '000-000-000-000', newValue: '111-111-111-111' },
			{ field: 'atp_number', label: 'ATP Number', oldValue: 'ATP-OLDER', newValue: 'ATP-OLD' }
		]);
	});

	it('names the changer and derives the current setter from the newest row', () => {
		const history = [
			historyRow({
				user_profiles: { first_name: 'Maria', middle_name: 'Santos', last_name: 'Reyes' }
			})
		];
		const timeline = buildSettingsTimeline(currentRow, history);
		expect(timeline.revisions[0].changedByName).toBe('M. S. Reyes');
		expect(timeline.currentSetByName).toBe('M. S. Reyes');
	});

	it('falls back to Unknown user when the profile is gone', () => {
		const timeline = buildSettingsTimeline(currentRow, [historyRow({ user_profiles: null })]);
		expect(timeline.revisions[0].changedByName).toBe('Unknown user');
	});
});

describe('extractSettingsFields', () => {
	it('plucks exactly the nine tracked fields', () => {
		const fields = extractSettingsFields(currentRow);
		expect(Object.keys(fields)).toHaveLength(9);
		expect(fields).not.toHaveProperty('id');
		expect(fields).not.toHaveProperty('updated_at');
	});
});
