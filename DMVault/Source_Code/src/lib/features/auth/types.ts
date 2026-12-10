import { z } from 'zod';

/** Shared password contract: 7 chars minimum, 128 maximum (mirrors ChangePasswordSchema). */
export const PASSWORD_MIN_LENGTH = 7;
export const PASSWORD_MAX_LENGTH = 128;

/** RFC 5321/5322 maximum email length; aligns with the DB truncation in process_failed_login. */
export const EMAIL_MAX_LENGTH = 254;

export const loginSchema = z
	.object({
		email: z
			.email({ message: 'Please enter a valid email address' })
			.max(EMAIL_MAX_LENGTH, { message: 'Email is too long' }),
		password: z
			.string()
			.min(PASSWORD_MIN_LENGTH, { message: 'Password must be at least 7 characters long' })
			.max(PASSWORD_MAX_LENGTH, { message: 'Password is too long' })
	})
	.strict();

export type LoginFormData = z.infer<typeof loginSchema>;

/**
 * First-time account setup (invite flow). The chosen password is BOTH the
 * login password and the key-derivation password: the client generates the
 * X25519 master keypair via WASM before submitting, so the server receives
 * only encrypted key material and requires the full payload.
 */
export const setupAccountSchema = z
	.object({
		password: z
			.string()
			.min(PASSWORD_MIN_LENGTH, { message: 'Password must be at least 7 characters long' })
			.max(PASSWORD_MAX_LENGTH, { message: 'Password is too long' }),
		confirmPassword: z.string().max(PASSWORD_MAX_LENGTH, { message: 'Password is too long' }),
		encrypted_private_key: z
			.string()
			.min(1, { message: 'Missing encrypted private key' })
			.max(256, { message: 'Invalid encrypted private key' }),
		public_key: z
			.string()
			.min(1, { message: 'Missing public key' })
			.max(256, { message: 'Invalid public key' }),
		pk_salt: z
			.string()
			.min(1, { message: 'Missing key salt' })
			.max(512, { message: 'Invalid key salt' }),
		pk_nonce: z
			.string()
			.min(1, { message: 'Missing key nonce' })
			.max(128, { message: 'Invalid key nonce' }),
		recovery_encrypted_private_key: z
			.string()
			.min(1, { message: 'Missing recovery encrypted private key' })
			.max(256, { message: 'Invalid recovery encrypted private key' }),
		recovery_salt: z
			.string()
			.min(1, { message: 'Missing recovery salt' })
			.max(512, { message: 'Invalid recovery salt' }),
		recovery_nonce: z
			.string()
			.min(1, { message: 'Missing recovery nonce' })
			.max(128, { message: 'Invalid recovery nonce' })
	})
	.strict()
	.refine((data) => data.password === data.confirmPassword, {
		message: 'Passwords do not match',
		path: ['confirmPassword']
	});

export type SetupAccountFormData = z.infer<typeof setupAccountSchema>;

/**
 * Forgot-password request. The action always reports success - even for
 * unknown emails or provider errors - to prevent account enumeration.
 */
export const forgotPasswordSchema = z
	.object({
		email: z
			.email({ message: 'Please enter a valid email address' })
			.max(EMAIL_MAX_LENGTH, { message: 'Email is too long' })
	})
	.strict();

export type ForgotPasswordFormData = z.infer<typeof forgotPasswordSchema>;

/**
 * Password reset via emailed recovery link. One form, two modes:
 *
 * - `recovery` - the client re-wraps the EXISTING master key under the new
 *   password (WASM `recover_and_reencrypt_private_key`), preserving all file
 *   access. `public_key` stays empty because the keypair is unchanged.
 * - `fresh` - the client generates a NEW keypair (WASM via
 *   `generateUserSecret`); previously shared files stay locked until a
 *   teammate re-shares them.
 *
 * The hidden key-material fields are populated client-side before the real
 * post. The recovery key itself is never submitted (zero-knowledge).
 */
export const resetPasswordSchema = z
	.object({
		mode: z.enum(['fresh', 'recovery']),
		password: z
			.string()
			.min(PASSWORD_MIN_LENGTH, { message: 'Password must be at least 7 characters long' })
			.max(PASSWORD_MAX_LENGTH, { message: 'Password is too long' }),
		confirmPassword: z.string().max(PASSWORD_MAX_LENGTH, { message: 'Password is too long' }),
		encrypted_private_key: z
			.string()
			.min(1, { message: 'Missing encrypted private key' })
			.max(256, { message: 'Invalid encrypted private key' }),
		public_key: z.string().max(256, { message: 'Invalid public key' }),
		pk_salt: z
			.string()
			.min(1, { message: 'Missing key salt' })
			.max(512, { message: 'Invalid key salt' }),
		pk_nonce: z
			.string()
			.min(1, { message: 'Missing key nonce' })
			.max(128, { message: 'Invalid key nonce' }),
		recovery_encrypted_private_key: z
			.string()
			.min(1, { message: 'Missing recovery encrypted private key' })
			.max(256, { message: 'Invalid recovery encrypted private key' }),
		recovery_salt: z
			.string()
			.min(1, { message: 'Missing recovery salt' })
			.max(512, { message: 'Invalid recovery salt' }),
		recovery_nonce: z
			.string()
			.min(1, { message: 'Missing recovery nonce' })
			.max(128, { message: 'Invalid recovery nonce' })
	})
	.strict()
	.refine((data) => data.password === data.confirmPassword, {
		message: 'Passwords do not match',
		path: ['confirmPassword']
	})
	.refine((data) => data.mode !== 'fresh' || data.public_key.length > 0, {
		message: 'Missing public key',
		path: ['public_key']
	});

export type ResetPasswordFormData = z.infer<typeof resetPasswordSchema>;

/** Shape of `private.user_profiles`, as returned by the `api.get_my_profile` RPC. */
export interface UserProfile {
	user_id: string;
	role: string;
	first_name: string | null;
	middle_name: string | null;
	last_name: string | null;
	is_active: boolean;
	contact_number: string | null;
	address: string | null;
	created_at: string;
	updated_at: string;
}

/** Label shown when a signed-in account carries the Root marker (D8). */
export const ROOT_ACCOUNT_LABEL = 'Root Account';

/**
 * Display label for a signed-in account's role. Root is a `private.root_accounts`
 * marker on an ordinary System Admin login (D3) — not a stored role — so every
 * place that renders the viewer's own role must relabel it here rather than
 * reading `profile.role` directly. Pure.
 */
export function roleDisplayLabel(role: string | null | undefined, isRoot = false): string {
	return isRoot ? ROOT_ACCOUNT_LABEL : role || 'User';
}
