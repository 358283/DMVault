import { describe, expect, it } from 'vitest';
import { UpdateClientSchema } from './types';

const INDIVIDUAL = {
	is_individual: true,
	first_name: 'Jane',
	last_name: 'Doe',
	middle_name: null,
	email: 'jane@example.com',
	mobile_number: '+63 917 555 0101',
	nationality: 'Filipino',
	company_name: null,
	company_address: null,
	tin: null,
	business_style: null,
	registered_address: null
};

const COMPANY = {
	is_individual: false,
	first_name: null,
	last_name: null,
	middle_name: null,
	email: 'contact@aethertech.io',
	mobile_number: '+63 2 8123 4567',
	nationality: 'Philippines',
	company_name: 'Aether Technologies Inc.',
	company_address: '100 Silicon Valley Way',
	tin: '008-123-456-000',
	business_style: 'Software & Hardware IP Solutions',
	registered_address: '100 Silicon Valley Way'
};

describe('UpdateClientSchema', () => {
	it('accepts a valid individual payload', () => {
		expect(UpdateClientSchema.safeParse(INDIVIDUAL).success).toBe(true);
	});

	it('accepts a valid company payload', () => {
		expect(UpdateClientSchema.safeParse(COMPANY).success).toBe(true);
	});

	it('rejects a first name longer than 100 characters', () => {
		const result = UpdateClientSchema.safeParse({ ...INDIVIDUAL, first_name: 'a'.repeat(101) });
		expect(result.success).toBe(false);
		expect(result.error?.issues[0]?.path).toContain('first_name');
	});

	it('rejects an invalid email format', () => {
		const result = UpdateClientSchema.safeParse({ ...INDIVIDUAL, email: 'not-an-email' });
		expect(result.success).toBe(false);
	});

	it('rejects an invalid phone number', () => {
		const result = UpdateClientSchema.safeParse({ ...INDIVIDUAL, mobile_number: 'abc123' });
		expect(result.success).toBe(false);
	});

	it('rejects an invalid TIN', () => {
		const result = UpdateClientSchema.safeParse({ ...COMPANY, tin: 'ABC-123' });
		expect(result.success).toBe(false);
	});

	it('rejects an address longer than 500 characters', () => {
		const result = UpdateClientSchema.safeParse({
			...COMPANY,
			registered_address: 'a'.repeat(501)
		});
		expect(result.success).toBe(false);
	});

	it('rejects unknown keys (mass-assignment guard)', () => {
		const result = UpdateClientSchema.safeParse({ ...INDIVIDUAL, is_archived: true });
		expect(result.success).toBe(false);
	});
});
