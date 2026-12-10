import { describe, expect, it } from 'vitest';
import {
	IntakeSubmissionSchema,
	buildSubmissionPayload,
	emptyApplicationForm,
	emptyClientForm,
	getStepIssues,
	type StagedFile
} from './types';

// ─── getStepIssues ───────────────────────────────────────────────────────────

describe('getStepIssues - step 0 (client)', () => {
	it('requires a client type when nothing is set', () => {
		const issues = getStepIssues(0, emptyClientForm(), emptyApplicationForm(), [], false);
		expect(issues).toHaveLength(1);
		expect(issues[0].fieldId).toBe('client-type-picker');
	});

	it('passes immediately when an existing client is selected', () => {
		const client = { ...emptyClientForm(), clientId: crypto.randomUUID() };
		expect(getStepIssues(0, client, emptyApplicationForm(), [], false)).toHaveLength(0);
	});

	it('requires individual fields for individual clients', () => {
		const client = { ...emptyClientForm(), isIndividual: true };
		const ids = getStepIssues(0, client, emptyApplicationForm(), [], false).map((i) => i.fieldId);
		expect(ids).toContain('first_name');
		expect(ids).toContain('last_name');
		expect(ids).toContain('email');
		expect(ids).toContain('mobile_number');
		expect(ids).toContain('nationality');
		expect(ids).not.toContain('company_name');
	});

	it('requires company fields for company clients', () => {
		const client = { ...emptyClientForm(), isIndividual: false };
		const ids = getStepIssues(0, client, emptyApplicationForm(), [], false).map((i) => i.fieldId);
		expect(ids).toContain('company_name');
		expect(ids).toContain('company_address');
		expect(ids).not.toContain('first_name');
	});

	it('rejects a malformed email', () => {
		const client = {
			...emptyClientForm(),
			isIndividual: true,
			firstName: 'Jane',
			lastName: 'Doe',
			email: 'not-an-email',
			mobileNumber: '+63 917 000 0000',
			nationality: 'Filipino'
		};
		const issues = getStepIssues(0, client, emptyApplicationForm(), [], false);
		expect(issues).toHaveLength(1);
		expect(issues[0].fieldId).toBe('email');
	});
});

describe('getStepIssues - steps 1-3', () => {
	const filledClient = { ...emptyClientForm(), clientId: crypto.randomUUID() };

	it('requires title and type on step 1', () => {
		const ids = getStepIssues(1, filledClient, emptyApplicationForm(), [], false).map(
			(i) => i.fieldId
		);
		expect(ids).toEqual(['title_of_invention', 'type_of_invention_id']);
	});

	it('passes step 2 when skipping, fails when empty and not skipping', () => {
		expect(getStepIssues(2, filledClient, emptyApplicationForm(), [], true)).toHaveLength(0);
		expect(getStepIssues(2, filledClient, emptyApplicationForm(), [], false)).toHaveLength(1);
	});

	it('passes step 2 with at least one staged file', () => {
		const staged: StagedFile[] = [
			{ id: 'a', file: new File(['x'], 'spec.pdf'), category: 'Specification' }
		];
		expect(getStepIssues(2, filledClient, emptyApplicationForm(), staged, false)).toHaveLength(0);
	});

	it('requires a team on step 3', () => {
		expect(getStepIssues(3, filledClient, emptyApplicationForm(), [], false)).toHaveLength(1);
		const done = { ...emptyApplicationForm(), teamAssigned: 'Patent Team' };
		expect(getStepIssues(3, filledClient, done, [], false)).toHaveLength(0);
	});
});

// ─── buildSubmissionPayload + IntakeSubmissionSchema ─────────────────────────

describe('getStepIssues - input injection', () => {
	const filledClient = { ...emptyClientForm(), clientId: crypto.randomUUID() };

	it('flags markup in client fields on step 0', () => {
		const client = {
			...emptyClientForm(),
			isIndividual: true,
			firstName: 'Jane',
			lastName: 'Doe',
			email: 'jane@example.com',
			mobileNumber: '+63 917 000 0000',
			nationality: 'Filipino',
			middleName: '<script>alert(1)</script>'
		};
		const issues = getStepIssues(0, client, emptyApplicationForm(), [], false);
		expect(issues.some((i) => i.fieldId === 'middle_name')).toBe(true);
	});

	it('flags markup in remarks on step 1', () => {
		const application = {
			...emptyApplicationForm(),
			typeOfInventionId: 1,
			titleOfInvention: 'Test',
			remarks: '<img src=x onerror=alert(1)>'
		};
		const issues = getStepIssues(1, filledClient, application, [], false);
		expect(issues.some((i) => i.fieldId === 'remarks')).toBe(true);
	});

	it('flags markup in inventor names on step 1', () => {
		const application = {
			...emptyApplicationForm(),
			typeOfInventionId: 1,
			titleOfInvention: 'Test',
			inventorNames: ['<h1>Hacker</h1>']
		};
		const issues = getStepIssues(1, filledClient, application, [], false);
		expect(issues.some((i) => i.fieldId === 'inventor_names')).toBe(true);
	});
});

describe('buildSubmissionPayload → IntakeSubmissionSchema round-trip', () => {
	it('builds a valid payload for a new individual client', () => {
		const client = {
			...emptyClientForm(),
			isIndividual: true,
			firstName: ' Jane ',
			lastName: 'Doe',
			email: 'jane@example.com',
			mobileNumber: '+63 917 000 0000',
			nationality: 'Filipino'
		};
		const application = {
			...emptyApplicationForm(),
			titleOfInvention: ' Portable Water Filter ',
			typeOfInventionId: 3,
			inventorNames: [' Jane Doe ', ''],
			contactDetails: [],
			teamAssigned: 'Patent Team'
		};

		const payload = buildSubmissionPayload(client, application);
		expect(payload.client_id).toBeNull();
		expect(payload.new_client?.first_name).toBe('Jane');
		expect(payload.application.title_of_invention).toBe('Portable Water Filter');
		// blank inventor rows are dropped
		expect(payload.application.inventor_names).toEqual(['Jane Doe']);

		const parsed = IntakeSubmissionSchema.safeParse(payload);
		expect(parsed.success).toBe(true);
	});

	it('builds a valid payload for an existing client (no new_client block)', () => {
		const client = { ...emptyClientForm(), clientId: crypto.randomUUID(), isIndividual: true };
		const application = {
			...emptyApplicationForm(),
			titleOfInvention: 'Test',
			typeOfInventionId: 1,
			teamAssigned: 'TM Team'
		};
		const payload = buildSubmissionPayload(client, application);
		expect(payload.new_client).toBeNull();
		expect(IntakeSubmissionSchema.safeParse(payload).success).toBe(true);
	});
});

describe('IntakeSubmissionSchema guards', () => {
	const valid = {
		client_id: null,
		new_client: {
			is_individual: true,
			first_name: 'Jane',
			middle_name: '',
			last_name: 'Doe',
			email: 'jane@example.com',
			mobile_number: '+63 917 000 0000',
			nationality: 'Filipino',
			company_name: '',
			company_address: ''
		},
		application: {
			title_of_invention: 'Test',
			inventor_names: [],
			contact_details: [],
			remarks: null,
			type_of_invention_id: 1,
			team_assigned: 'Patent Team'
		}
	};

	it('rejects unknown keys (mass-assignment)', () => {
		const result = IntakeSubmissionSchema.safeParse({ ...valid, is_admin: true });
		expect(result.success).toBe(false);
	});

	it('rejects a new individual without a first name', () => {
		const result = IntakeSubmissionSchema.safeParse({
			...valid,
			new_client: { ...valid.new_client, first_name: '' }
		});
		expect(result.success).toBe(false);
	});

	it('rejects a non-uuid client_id', () => {
		const result = IntakeSubmissionSchema.safeParse({ ...valid, client_id: 'not-a-uuid' });
		expect(result.success).toBe(false);
	});
});
