import { z } from 'zod';

/**
 * Change-password form. The hidden key-material fields are populated
 * client-side by the WASM key re-wrap (`re_encrypt_private_key`) before the
 * real post — the server never accepts a password change without the
 * re-wrapped master key payload.
 */
export const ChangePasswordSchema = z.object({
	current_password: z
		.string()
		.min(7, { message: 'Current password must be at least 7 characters long' })
		.max(128, { message: 'Current password is too long' }),
	new_password: z
		.string()
		.min(7, { message: 'New password must be at least 7 characters long' })
		.max(128, { message: 'New password is too long' }),
	encrypted_private_key: z
		.string()
		.min(1, { message: 'Missing re-wrapped private key' })
		.max(256, { message: 'Invalid re-wrapped private key' }),
	pk_salt: z
		.string()
		.min(1, { message: 'Missing key salt' })
		.max(512, { message: 'Invalid key salt' }),
	pk_nonce: z
		.string()
		.min(1, { message: 'Missing key nonce' })
		.max(128, { message: 'Invalid key nonce' })
});

export type ChangePasswordData = z.infer<typeof ChangePasswordSchema>;

/**
 * Self-service profile edit. Strict allowlist — `role`, `is_active` and any
 * other privileged column are absent by design (mass-assignment guard), so a
 * crafted payload can never escalate the caller's own account.
 */
export const UpdateProfileSchema = z
	.object({
		first_name: z
			.string()
			.trim()
			.min(1, { message: 'First name is required' })
			.max(100, { message: 'First name is too long' }),
		middle_name: z.string().trim().max(100, { message: 'Middle name is too long' }).nullable(),
		last_name: z
			.string()
			.trim()
			.min(1, { message: 'Last name is required' })
			.max(100, { message: 'Last name is too long' }),
		contact_number: z
			.string()
			.trim()
			.max(30, { message: 'Contact number is too long' })
			.regex(/^\+?[0-9][0-9 ()-]*$/, 'Enter a valid phone number')
			.nullable()
	})
	.strict();

export type UpdateProfilePayload = z.infer<typeof UpdateProfileSchema>;

/** Recovery-key regeneration payload (hidden fields populated via WASM). */
export const RegenerateRecoveryKeySchema = z
	.object({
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
	.strict();

export type RegenerateRecoveryKeyData = z.infer<typeof RegenerateRecoveryKeySchema>;

/** One active session row from the `api.list_my_sessions` RPC. */
export const SessionInfoSchema = z.object({
	session_id: z.uuid(),
	created_at: z.string(),
	last_active_at: z.string(),
	user_agent: z.string().nullable(),
	ip: z.string().nullable(),
	aal: z.string().nullable()
});

export type SessionInfo = z.infer<typeof SessionInfoSchema>;

/** A session enriched server-side with GeoIP + this-device flag for the UI. */
export interface EnrichedSession extends SessionInfo {
	is_current: boolean;
	/** "City, Country" label, "Private network", or null when unresolved. */
	location: string | null;
}

/** ipwho.is response subset (external API — parsed defensively). */
export const GeoIpResponseSchema = z.object({
	success: z.boolean().optional(),
	city: z.string().optional(),
	region: z.string().optional(),
	country: z.string().optional()
});

export type GeoIpResponse = z.infer<typeof GeoIpResponseSchema>;
