import {
	EMAIL_MAX_LENGTH,
	PASSWORD_MAX_LENGTH,
	ROOT_ACCOUNT_LABEL,
	forgotPasswordSchema,
	loginSchema,
	resetPasswordSchema,
	roleDisplayLabel,
	setupAccountSchema
} from './types';
import { describe, expect, it } from 'vitest';

/** Valid key-material fixture (well under every cap). */
const KEY_MATERIAL = {
	encrypted_private_key: 'a'.repeat(96),
	public_key: 'b'.repeat(64),
	pk_salt: 'c'.repeat(32),
	pk_nonce: 'd'.repeat(24),
	recovery_encrypted_private_key: 'e'.repeat(96),
	recovery_salt: 'f'.repeat(32),
	recovery_nonce: '0'.repeat(24)
};

const VALID_PASSWORD = 'correct horse battery staple';

/** Email of exactly `length` characters that passes z.email() format validation. */
const emailOfLength = (length: number) =>
	`${'a'.repeat(length - '@example.com'.length)}@example.com`;

describe('loginSchema', () => {
	it('accepts a valid email and password', () => {
		const result = loginSchema.safeParse({ email: 'user@example.com', password: VALID_PASSWORD });
		expect(result.success).toBe(true);
	});

	it('rejects an email longer than the RFC maximum', () => {
		const ok = loginSchema.safeParse({
			email: emailOfLength(EMAIL_MAX_LENGTH),
			password: VALID_PASSWORD
		});
		const tooLong = loginSchema.safeParse({
			email: emailOfLength(EMAIL_MAX_LENGTH + 1),
			password: VALID_PASSWORD
		});
		expect(ok.success).toBe(true);
		expect(tooLong.success).toBe(false);
	});

	it('rejects a password longer than the shared cap', () => {
		const result = loginSchema.safeParse({
			email: 'user@example.com',
			password: 'x'.repeat(PASSWORD_MAX_LENGTH + 1)
		});
		expect(result.success).toBe(false);
	});

	it('rejects markup in the email (format validation is the first guard)', () => {
		expect(
			loginSchema.safeParse({ email: '<script>@x.com', password: VALID_PASSWORD }).success
		).toBe(false);
	});

	it('rejects unknown fields (mass-assignment guard)', () => {
		const result = loginSchema.safeParse({
			email: 'user@example.com',
			password: VALID_PASSWORD,
			role: 'System Admin'
		});
		expect(result.success).toBe(false);
	});
});

describe('forgotPasswordSchema', () => {
	it('rejects an email longer than the RFC maximum', () => {
		const result = forgotPasswordSchema.safeParse({
			email: emailOfLength(EMAIL_MAX_LENGTH + 1)
		});
		expect(result.success).toBe(false);
	});
});

describe('setupAccountSchema', () => {
	it('accepts a complete setup payload', () => {
		const result = setupAccountSchema.safeParse({
			password: VALID_PASSWORD,
			confirmPassword: VALID_PASSWORD,
			...KEY_MATERIAL
		});
		expect(result.success).toBe(true);
	});

	it('rejects a password longer than the shared cap', () => {
		const result = setupAccountSchema.safeParse({
			password: 'x'.repeat(PASSWORD_MAX_LENGTH + 1),
			confirmPassword: 'x'.repeat(PASSWORD_MAX_LENGTH + 1),
			...KEY_MATERIAL
		});
		expect(result.success).toBe(false);
	});

	it('caps oversized key material', () => {
		const result = setupAccountSchema.safeParse({
			password: VALID_PASSWORD,
			confirmPassword: VALID_PASSWORD,
			...KEY_MATERIAL,
			pk_salt: 'c'.repeat(513)
		});
		expect(result.success).toBe(false);
	});

	it('rejects unknown fields (mass-assignment guard)', () => {
		const result = setupAccountSchema.safeParse({
			password: VALID_PASSWORD,
			confirmPassword: VALID_PASSWORD,
			...KEY_MATERIAL,
			user_id: 'attacker-controlled'
		});
		expect(result.success).toBe(false);
	});
});

describe('resetPasswordSchema', () => {
	it('accepts a complete fresh-reset payload', () => {
		const result = resetPasswordSchema.safeParse({
			mode: 'fresh',
			password: VALID_PASSWORD,
			confirmPassword: VALID_PASSWORD,
			...KEY_MATERIAL
		});
		expect(result.success).toBe(true);
	});

	it('rejects a password longer than the shared cap', () => {
		const result = resetPasswordSchema.safeParse({
			mode: 'fresh',
			password: 'x'.repeat(PASSWORD_MAX_LENGTH + 1),
			confirmPassword: 'x'.repeat(PASSWORD_MAX_LENGTH + 1),
			...KEY_MATERIAL
		});
		expect(result.success).toBe(false);
	});

	it('caps an oversized public key', () => {
		const result = resetPasswordSchema.safeParse({
			mode: 'fresh',
			password: VALID_PASSWORD,
			confirmPassword: VALID_PASSWORD,
			...KEY_MATERIAL,
			public_key: 'b'.repeat(257)
		});
		expect(result.success).toBe(false);
	});

	it('rejects unknown fields (mass-assignment guard)', () => {
		const result = resetPasswordSchema.safeParse({
			mode: 'fresh',
			password: VALID_PASSWORD,
			confirmPassword: VALID_PASSWORD,
			...KEY_MATERIAL,
			is_active: true
		});
		expect(result.success).toBe(false);
	});
});

describe('roleDisplayLabel', () => {
	it('labels the Root marker as "Root Account", not the stored role', () => {
		expect(roleDisplayLabel('System Admin', true)).toBe(ROOT_ACCOUNT_LABEL);
		expect(ROOT_ACCOUNT_LABEL).toBe('Root Account');
	});

	it('falls back to the stored role for a non-Root account', () => {
		expect(roleDisplayLabel('System Admin', false)).toBe('System Admin');
		expect(roleDisplayLabel('Copyright Team')).toBe('Copyright Team');
	});

	it('falls back to "User" for a missing or empty role', () => {
		expect(roleDisplayLabel(null)).toBe('User');
		expect(roleDisplayLabel(undefined)).toBe('User');
		expect(roleDisplayLabel('')).toBe('User');
	});
});
