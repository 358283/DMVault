import { describe, expect, it } from 'vitest';
import { UpdateApplicationSchema, type ApplicationEditData } from './types';
import {
	buildEditData,
	computeApplicationChanges,
	payloadToEditData,
	splitJoined,
	type ApplicationLookups
} from './utils';
import type { IpApplication } from './types';

const LOOKUPS: ApplicationLookups = {
	inventionTypes: [
		{ id: 1, name: 'Patent' },
		{ id: 4, name: 'Trademark' }
	],
	protectionStatuses: [
		{ id: 2, name: 'Awaiting full disclosure' },
		{ id: 5, name: 'Filed to IPOPHIL' }
	],
	officeActions: [
		{ id: 3, name: 'Formality Examination Report' },
		{ id: 6, name: 'Substantive Examination Report' }
	]
};

const BASE_APP: IpApplication = {
	application_id: 'b0000000-0000-4000-8000-000000000001',
	application_number: '1-2026-000101',
	client_id: 'a0000000-0000-4000-8000-000000000001',
	title_of_invention: 'Portable Water Purification Device',
	type_of_invention_id: 1,
	pre_protection_status_id: 5,
	type_of_office_action_id: 3,
	status: 'Filing',
	filling_date: '2026-03-02',
	ipophil_link: 'https://ipophil.gov.ph/example',
	fees: 18500,
	deadline: '2026-09-15',
	mailing_date: null,
	publication_date: null,
	inventor_names: ['Juan M. Dela Cruz', 'Elena Villanueva'],
	contact_details: ['juan.delacruz@example.com'],
	link_to_folder: null,
	remarks: 'Awaiting formality examination report.',
	team_assigned: 'Patent Team',
	is_archived: false,
	archived_at: null,
	created_at: '2026-02-18 09:24:00+00',
	updated_at: '2026-02-18 09:24:00+00',
	type_of_invention: { id: 1, name: 'Patent' },
	pre_protection_status: { id: 5, name: 'Filed to IPOPHIL' },
	type_of_office_action: { id: 3, name: 'Formality Examination Report' },
	client_profiles: {
		first_name: 'Juan',
		last_name: 'Dela Cruz',
		email: 'juan.delacruz@example.com'
	}
};

const VALID_PAYLOAD = {
	application_number: '1-2026-000101',
	title_of_invention: 'Portable Water Purification Device',
	type_of_invention_id: 1,
	pre_protection_status_id: 5,
	type_of_office_action_id: 3,
	team_assigned: 'Patent Team',
	inventor_names: ['Juan M. Dela Cruz'],
	contact_details: ['juan.delacruz@example.com'],
	filling_date: '2026-03-02',
	deadline: null,
	mailing_date: null,
	publication_date: null,
	ipophil_link: null,
	fees: 18500,
	remarks: null
};

describe('UpdateApplicationSchema', () => {
	it('accepts a fully valid payload', () => {
		const parsed = UpdateApplicationSchema.safeParse(VALID_PAYLOAD);
		expect(parsed.success).toBe(true);
	});

	it('rejects unknown keys (mass-assignment guard)', () => {
		const parsed = UpdateApplicationSchema.safeParse({
			...VALID_PAYLOAD,
			status: 'Grant',
			is_archived: true
		});
		expect(parsed.success).toBe(false);
	});

	it('rejects malformed dates and negative fees', () => {
		expect(
			UpdateApplicationSchema.safeParse({ ...VALID_PAYLOAD, filling_date: '03/02/2026' }).success
		).toBe(false);
		expect(UpdateApplicationSchema.safeParse({ ...VALID_PAYLOAD, fees: -1 }).success).toBe(false);
	});

	it('requires a non-empty title and a valid invention type', () => {
		expect(
			UpdateApplicationSchema.safeParse({ ...VALID_PAYLOAD, title_of_invention: '  ' }).success
		).toBe(false);
		expect(
			UpdateApplicationSchema.safeParse({ ...VALID_PAYLOAD, type_of_invention_id: null }).success
		).toBe(false);
	});

	it('rejects empty strings inside array fields', () => {
		const parsed = UpdateApplicationSchema.safeParse({
			...VALID_PAYLOAD,
			inventor_names: ['Juan', ' ']
		});
		expect(parsed.success).toBe(false);
	});

	it('rejects array items longer than 200 characters', () => {
		const long = 'a'.repeat(201);
		expect(
			UpdateApplicationSchema.safeParse({ ...VALID_PAYLOAD, inventor_names: [long] }).success
		).toBe(false);
		expect(
			UpdateApplicationSchema.safeParse({ ...VALID_PAYLOAD, contact_details: [long] }).success
		).toBe(false);
	});

	it('rejects non-http(s) ipophil_link schemes', () => {
		expect(
			UpdateApplicationSchema.safeParse({ ...VALID_PAYLOAD, ipophil_link: 'javascript:alert(1)' })
				.success
		).toBe(false);
		expect(
			UpdateApplicationSchema.safeParse({
				...VALID_PAYLOAD,
				ipophil_link: 'data:text/html,<script>'
			}).success
		).toBe(false);
		expect(
			UpdateApplicationSchema.safeParse({
				...VALID_PAYLOAD,
				ipophil_link: 'https://ipophil.gov.ph/example'
			}).success
		).toBe(true);
	});

	it('trims remarks', () => {
		const parsed = UpdateApplicationSchema.parse({
			...VALID_PAYLOAD,
			remarks: '  padded remarks  '
		});
		expect(parsed.remarks).toBe('padded remarks');
	});
});

describe('splitJoined', () => {
	it('splits, trims, and drops empty entries', () => {
		expect(splitJoined('  Alice , Bob ,,  Charlie  ')).toEqual(['Alice', 'Bob', 'Charlie']);
		expect(splitJoined('')).toEqual([]);
	});
});

describe('buildEditData / payloadToEditData', () => {
	it('round-trips an application through the edit-data shape', () => {
		const editData = buildEditData(BASE_APP);
		expect(editData.inventor_names).toBe('Juan M. Dela Cruz, Elena Villanueva');
		expect(editData.application_number).toBe('1-2026-000101');
		expect(editData.remarks).toBe('Awaiting formality examination report.');

		const payload = UpdateApplicationSchema.parse({
			...VALID_PAYLOAD,
			inventor_names: splitJoined(editData.inventor_names),
			contact_details: splitJoined(editData.contact_details),
			deadline: editData.deadline,
			ipophil_link: editData.ipophil_link || null,
			remarks: editData.remarks || null
		});
		expect(payloadToEditData(payload)).toEqual(editData);
	});
});

describe('computeApplicationChanges', () => {
	const original = buildEditData(BASE_APP);

	it('returns null when nothing changed', () => {
		expect(computeApplicationChanges(original, { ...original }, LOOKUPS)).toBeNull();
	});

	it('treats null and empty string as equivalent for simple fields', () => {
		const edited: ApplicationEditData = { ...original, mailing_date: null };
		expect(computeApplicationChanges(original, edited, LOOKUPS)).toBeNull();
	});

	it('diffs simple fields with old/new values', () => {
		const edited: ApplicationEditData = {
			...original,
			title_of_invention: 'Improved Water Purification Device',
			fees: 20000
		};
		expect(computeApplicationChanges(original, edited, LOOKUPS)).toEqual({
			title_of_invention: {
				old: 'Portable Water Purification Device',
				new: 'Improved Water Purification Device'
			},
			fees: { old: 18500, new: 20000 }
		});
	});

	it('resolves lookup ids to names', () => {
		const edited: ApplicationEditData = {
			...original,
			type_of_invention_id: 4,
			pre_protection_status_id: 2,
			type_of_office_action_id: null
		};
		expect(computeApplicationChanges(original, edited, LOOKUPS)).toEqual({
			type_of_invention: { old: 'Patent', new: 'Trademark' },
			pre_protection_status: { old: 'Filed to IPOPHIL', new: 'Awaiting full disclosure' },
			type_of_office_action: { old: 'Formality Examination Report', new: null }
		});
	});

	it('diffs team assignment', () => {
		const edited: ApplicationEditData = { ...original, team_assigned: 'TM Team' };
		expect(computeApplicationChanges(original, edited, LOOKUPS)).toEqual({
			team_assigned: { old: 'Patent Team', new: 'TM Team' }
		});
	});
});
