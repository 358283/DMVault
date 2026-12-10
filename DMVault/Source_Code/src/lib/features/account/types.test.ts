import { describe, expect, it } from 'vitest';
import { ChangePasswordSchema, RegenerateRecoveryKeySchema, UpdateProfileSchema } from './types';

const PROFILE = {
	first_name: 'Jane',
	middle_name: null,
	last_name: 'Doe',
	contact_number: '+63 917 555 0101'
};

describe('UpdateProfileSchema', () => {
	it('accepts valid profile data', () => {
		expect(UpdateProfileSchema.safeParse(PROFILE).success).toBe(true);
	});

	it('rejects a non-phone contact_number', () => {
		const result = UpdateProfileSchema.safeParse({
			...PROFILE,
			contact_number: '<img src=x onerror=alert(1)>'
		});
		expect(result.success).toBe(false);
	});

	it('rejects an over-long contact_number', () => {
		const result = UpdateProfileSchema.safeParse({
			...PROFILE,
			contact_number: `+63 ${'9'.repeat(40)}`
		});
		expect(result.success).toBe(false);
	});

	it('rejects unknown keys (mass-assignment guard)', () => {
		const result = UpdateProfileSchema.safeParse({ ...PROFILE, role: 'System Admin' });
		expect(result.success).toBe(false);
	});
});

const CHANGE = {
	current_password: 'oldpass1',
	new_password: 'newpass1',
	encrypted_private_key: 'a'.repeat(96),
	pk_salt: 'a'.repeat(100),
	pk_nonce: 'a'.repeat(24)
};

describe('ChangePasswordSchema', () => {
	it('accepts a valid payload', () => {
		expect(ChangePasswordSchema.safeParse(CHANGE).success).toBe(true);
	});

	it('rejects an over-long password', () => {
		expect(
			ChangePasswordSchema.safeParse({ ...CHANGE, new_password: 'x'.repeat(129) }).success
		).toBe(false);
	});

	it('rejects an oversized encrypted_private_key', () => {
		expect(
			ChangePasswordSchema.safeParse({ ...CHANGE, encrypted_private_key: 'a'.repeat(257) }).success
		).toBe(false);
	});
});

const RECOVERY = {
	recovery_encrypted_private_key: 'a'.repeat(96),
	recovery_salt: 'a'.repeat(100),
	recovery_nonce: 'a'.repeat(24)
};

describe('RegenerateRecoveryKeySchema', () => {
	it('accepts a valid payload', () => {
		expect(RegenerateRecoveryKeySchema.safeParse(RECOVERY).success).toBe(true);
	});

	it('rejects an oversized recovery_salt', () => {
		expect(
			RegenerateRecoveryKeySchema.safeParse({ ...RECOVERY, recovery_salt: 'a'.repeat(513) }).success
		).toBe(false);
	});

	it('rejects unknown keys (mass-assignment guard)', () => {
		expect(RegenerateRecoveryKeySchema.safeParse({ ...RECOVERY, extra: 'x' }).success).toBe(false);
	});
});
