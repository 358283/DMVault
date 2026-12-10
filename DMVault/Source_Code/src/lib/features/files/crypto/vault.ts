/**
 * Vault session module: owns WASM initialization and the unlock/lock boundary.
 *
 * The decrypted X25519 private key lives only inside WebAssembly linear
 * memory (rust/src/vault.rs). JavaScript never sees raw key material - this
 * module shuttles encrypted blobs in and status objects out.
 */
import { browser } from '$app/environment';
import type { SupabaseClient } from '@supabase/supabase-js';
import init, * as wasm from '$lib/pkg/rust';
import { createBrowserSupabaseClient } from '$lib/services/supabase/client';
import { logAudit } from '$lib/services/audit-client';
import { UserSecretSchema, type UserSecret } from '../types';
import { vaultSession } from './vault-session.svelte';

let initPromise: Promise<void> | null = null;
let isWasmInitialized = false;

function getErrorMessage(error: unknown, fallback: string): string {
	if (error instanceof Error) return error.message;
	if (typeof error === 'string' && error.trim()) return error;
	if (
		typeof error === 'object' &&
		error !== null &&
		'message' in error &&
		typeof error.message === 'string' &&
		error.message.trim()
	) {
		return error.message;
	}
	return fallback;
}

export interface KeyBootstrapDraft {
	encryptedPrivateKey: string;
	publicKey: string;
	pkSalt: string;
	pkNonce: string;
	recoveryEncryptedPrivateKey: string;
	recoverySalt: string;
	recoveryNonce: string;
}

/** Initializes the WASM module exactly once (browser only). */
export function initWasm(): Promise<void> {
	if (!browser) return Promise.reject(new Error('WASM is only available in the browser.'));
	initPromise ??= init().then(() => {
		isWasmInitialized = true;
	});
	return initPromise;
}

export function isVaultUnlocked(): boolean {
	if (!browser || !isWasmInitialized) return false;
	try {
		return wasm.is_vault_unlocked();
	} catch {
		return false;
	}
}
/** Zeroizes and drops the vault-held key. Safe to call when never unlocked. */
export function lockVault(): void {
	if (browser && isWasmInitialized) {
		try {
			wasm.lock_vault();
		} catch {
			// WASM module not instantiated or disposed
		}
	}
	if (browser) {
		void import('../viewers/libreoffice-wasm')
			.then(({ disposeLibreOfficeConverter }) => disposeLibreOfficeConverter())
			.catch(() => {});
	}
	vaultSession.unlocked = false;
}

export function hexToBytes(hex: string): Uint8Array {
	if (hex.length % 2 !== 0) throw new Error('Invalid hex string.');
	const bytes = new Uint8Array(hex.length / 2);
	for (let i = 0; i < bytes.length; i++) {
		bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
	}
	return bytes;
}

/** Fetches the caller's own user_secret row (own-row RLS). */
export async function fetchMySecret(supabase: SupabaseClient): Promise<UserSecret | null> {
	const { data, error } = await supabase
		.schema('api')
		.from('user_secret')
		.select('*')
		.maybeSingle();
	if (error || !data) return null;
	const parsed = UserSecretSchema.safeParse(data);
	return parsed.success ? parsed.data : null;
}

/**
 * Unlocks the vault with the user's password. The password is used only to
 * derive the KEK inside WASM; it is never stored or transmitted.
 */
export async function unlockVaultWithPassword(
	password: string
): Promise<{ success: boolean; error?: string }> {
	await initWasm();
	const supabase = createBrowserSupabaseClient();
	const secret = await fetchMySecret(supabase);
	if (!secret) {
		return {
			success: false,
			error: 'No encryption keys found for your account. Ask an administrator to set them up.'
		};
	}
	const result = wasm.unlock_vault(
		password,
		secret.pk_salt,
		hexToBytes(secret.encrypted_private_key),
		hexToBytes(secret.pk_nonce)
	) as { success: boolean; error_message: string };
	if (result.success) vaultSession.unlocked = true;
	return result.success ? { success: true } : { success: false, error: result.error_message };
}

/**
 * Generates an X25519 keypair encrypted with both the vault password and a
 * recovery key. The encrypted payload remains in memory until the user has
 * confirmed that the one-time recovery key is safely stored.
 */
export async function generateUserSecret(
	password: string
): Promise<{ success: boolean; draft?: KeyBootstrapDraft; recoveryKey?: string; error?: string }> {
	try {
		await initWasm();

		const keyData = wasm.encrypt_master_key_with_recovery(password);
		return {
			success: true,
			draft: {
				encryptedPrivateKey: keyData.encrypted_private_key_hex,
				publicKey: keyData.public_key_hex,
				pkSalt: keyData.salt,
				pkNonce: keyData.nonce_hex,
				recoveryEncryptedPrivateKey: keyData.recovery_encrypted_private_key_hex,
				recoverySalt: keyData.recovery_salt,
				recoveryNonce: keyData.recovery_nonce_hex
			},
			recoveryKey: keyData.recovery_key_hex
		};
	} catch (error: unknown) {
		return {
			success: false,
			error: getErrorMessage(error, 'Failed to generate encryption keys.')
		};
	}
}
/**
 * Commits a complete key bootstrap only after the recovery-key acknowledgement.
 * The row's completion marker keeps an interrupted or legacy setup from
 * suppressing the mandatory recovery workflow on later sessions.
 */
export async function completeKeyBootstrap(
	draft: KeyBootstrapDraft,
	password: string,
	options: { autoUnlock?: boolean } = {}
): Promise<{ success: boolean; error?: string }> {
	try {
		const supabase = createBrowserSupabaseClient();
		const {
			data: { user },
			error: authError
		} = await supabase.auth.getUser();

		if (authError || !user) {
			return { success: false, error: 'User is not authenticated.' };
		}

		const { error: upsertError } = await supabase.schema('api').from('user_secret').upsert(
			{
				user_id: user.id,
				encrypted_private_key: draft.encryptedPrivateKey,
				public_key: draft.publicKey,
				pk_salt: draft.pkSalt,
				pk_nonce: draft.pkNonce,
				recovery_encrypted_private_key: draft.recoveryEncryptedPrivateKey,
				recovery_salt: draft.recoverySalt,
				recovery_nonce: draft.recoveryNonce,
				recovery_confirmed_at: new Date().toISOString()
			},
			{ onConflict: 'user_id' }
		);

		if (upsertError) return { success: false, error: upsertError.message };

		if (options.autoUnlock) {
			const result = wasm.unlock_vault(
				password,
				draft.pkSalt,
				hexToBytes(draft.encryptedPrivateKey),
				hexToBytes(draft.pkNonce)
			) as { success: boolean; error_message: string };
			if (!result.success) return { success: false, error: result.error_message };
			vaultSession.unlocked = true;
		}

		await logAudit({
			eventType: 'GENERATE_ENCRYPTION_KEYS',
			details: 'completed zero-knowledge encryption key bootstrap with recovery key',
			severityLevel: 'notice'
		});

		return { success: true };
	} catch (error: unknown) {
		return {
			success: false,
			error: getErrorMessage(error, 'Failed to save encryption keys.')
		};
	}
}
