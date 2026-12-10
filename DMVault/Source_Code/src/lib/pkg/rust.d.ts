/* tslint:disable */
/* eslint-disable */

export class BlockSignatureResult {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly error_message: string;
    readonly signature_hex: string;
    readonly success: boolean;
}

/**
 * Result of file decryption operation
 */
export class DecryptedFileResult {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly decrypted_data: Uint8Array;
    readonly error_message: string;
    readonly file_hash_hex: string;
    readonly success: boolean;
}

export class DecryptedPrivateKey {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly error_message: string;
    readonly private_key: Uint8Array;
    readonly private_key_hex: string;
    readonly success: boolean;
}

export class EncryptedFileResult {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly dek_nonce_hex: string;
    readonly encrypted_data: Uint8Array;
    readonly encrypted_dek: Uint8Array;
    readonly encrypted_dek_hex: string;
    readonly ephemeral_public_key: Uint8Array;
    readonly ephemeral_public_key_hex: string;
    readonly error_message: string;
    readonly file_nonce_hex: string;
    readonly original_hash_hex: string;
    readonly success: boolean;
}

/**
 * Encrypts a master key using AES-256-GCM with a password-derived KEK.
 */
export class EncryptedMasterKey {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly encrypted_private_key: Uint8Array;
    readonly encrypted_private_key_hex: string;
    readonly nonce: Uint8Array;
    readonly nonce_hex: string;
    readonly public_key: Uint8Array;
    readonly public_key_hex: string;
    readonly salt: string;
}

export class EncryptedMasterKeyWithRecovery {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly encrypted_private_key: Uint8Array;
    readonly encrypted_private_key_hex: string;
    readonly nonce: Uint8Array;
    readonly nonce_hex: string;
    readonly public_key: Uint8Array;
    readonly public_key_hex: string;
    readonly recovery_encrypted_private_key_hex: string;
    readonly recovery_key_hex: string;
    readonly recovery_nonce_hex: string;
    readonly recovery_salt: string;
    readonly salt: string;
}

export class GeneratedRecoveryKey {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly error_message: string;
    readonly recovery_encrypted_private_key_hex: string;
    readonly recovery_key_hex: string;
    readonly recovery_nonce_hex: string;
    readonly recovery_salt: string;
    readonly success: boolean;
}

export class ReEncryptedPrivateKey {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly encrypted_private_key: Uint8Array;
    readonly encrypted_private_key_hex: string;
    readonly error_message: string;
    readonly nonce: Uint8Array;
    readonly nonce_hex: string;
    readonly salt: string;
    readonly success: boolean;
}

export class RecoveredPrivateKey {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly encrypted_private_key_hex: string;
    readonly error_message: string;
    readonly new_recovery_key_hex: string;
    readonly nonce_hex: string;
    readonly recovery_encrypted_private_key_hex: string;
    readonly recovery_nonce_hex: string;
    readonly recovery_salt: string;
    readonly salt: string;
    readonly success: boolean;
}

/**
 * Decrypts file data using hybrid decryption (X25519 + AES-256-GCM).
 *
 * The decryption process:
 * 1. Decrypt the user's private key using password-derived key
 * 2. Perform ECDH with the decrypted private key and ephemeral public key
 * 3. Decrypt the DEK using the shared secret
 * 4. Decrypt the file using the DEK
 *
 * Sensitive data (private key) stays entirely within WASM memory and is
 * zeroized when the context is dropped.
 */
export function decrypt_file(val: any): DecryptedFileResult;

/**
 * Decrypts a file using the vault-held private key. The DEK exists only
 * transiently inside WASM and is zeroized before this call returns.
 */
export function decrypt_file_in_vault(input_js: any): DecryptedFileResult;

/**
 * Decrypts the user's private key using a password-derived KEK.
 *
 * # Arguments
 * * `password` - The user's password
 * * `salt` - Salt used for key derivation
 * * `encrypted_key` - The encrypted private key bytes (48 bytes: 32 key + 16 auth tag)
 * * `nonce` - The nonce used for encryption (12 bytes)
 */
export function decrypt_private_key(password: string, salt: string, encrypted_key: Uint8Array, nonce: Uint8Array): DecryptedPrivateKey;

/**
 * Encrypts file data using hybrid encryption (X25519 + AES-256-GCM)
 * for a single recipient.
 */
export function encrypt_file(file_data: Uint8Array, recipient_public_key: Uint8Array): EncryptedFileResult;

/**
 * Encrypts a new file version with an EXISTING wrapped DEK (revision flow).
 * The DEK is unwrapped via the vault key, used once, and zeroized — existing
 * DEK holders can decrypt the new version without any re-wrapping.
 */
export function encrypt_file_in_vault(input_js: any): any;

/**
 * Encrypts file data using hybrid encryption for multiple recipients.
 */
export function encrypt_file_multi(file_data: Uint8Array, recipients_js: any): any;

export function encrypt_master_key(input: string): EncryptedMasterKey;

/**
 * Encrypts a master key with both a password-derived KEK and a randomly
 * generated recovery key. The recovery key is returned once and must be
 * saved by the user offline.
 */
export function encrypt_master_key_with_recovery(input: string): EncryptedMasterKeyWithRecovery;

/**
 * Generates a SHA-256 block signature for a file ledger entry.
 *
 * # Arguments
 * * `uploader_id` - The UUID of the uploader
 * * `timestamp_ms` - Unix timestamp in milliseconds (from Date.now())
 * * `file_hash` - The SHA-256 hash hex of the original file
 * * `previous_block_hash` - The signature of the previous block, or "0" for genesis
 */
export function generate_block_signature(uploader_id: string, timestamp_ms: number, file_hash: string, previous_block_hash: string): BlockSignatureResult;

export function generate_nonce_hex(): string;

/**
 * Generates a recovery key for an existing user who already has a
 * password-encrypted private key. Requires the current password.
 */
export function generate_recovery_key_for_existing(password: string, salt: string, encrypted_key: Uint8Array, nonce_bytes: Uint8Array): GeneratedRecoveryKey;

/**
 * Computes SHA-256 hash of the given data, returned as hex string.
 */
export function hash_file(data: Uint8Array): string;

/**
 * Reports whether the vault currently holds an unlocked key.
 */
export function is_vault_unlocked(): boolean;

/**
 * Locks the vault: drops the held key (zeroized on drop).
 */
export function lock_vault(): void;

export function master_key_bytes_to_hex(input: string, salt: string): string;

/**
 * Re-encrypts a file's DEK for a new recipient.
 *
 * Flow:
 * 1. Decrypt the sharer's private key using their password
 * 2. ECDH(sharer_private_key, file_ephemeral_public_key) → shared secret
 * 3. Decrypt the DEK using the shared secret
 * 4. Generate a new ephemeral key pair
 * 5. ECDH(new_ephemeral_private, target_public_key) → new shared secret
 * 6. Encrypt the DEK with the new shared secret
 */
export function re_encrypt_dek_for_recipient(input_js: any): any;

/**
 * Re-wraps a file's DEK for a new recipient using the vault-held key:
 * unwrap DEK via ECDH with the original ephemeral key, then re-wrap it
 * under a fresh ephemeral keypair for `target_public_key`.
 */
export function re_encrypt_dek_in_vault(input_js: any): any;

/**
 * Re-encrypts the user's private key with a new password.
 */
export function re_encrypt_private_key(old_password: string, old_salt: string, encrypted_key: Uint8Array, old_nonce: Uint8Array, new_password: string): ReEncryptedPrivateKey;

/**
 * Recovers a private key using a recovery key, then re-encrypts it with a
 * new password. Also generates a fresh recovery key.
 */
export function recover_and_reencrypt_private_key(recovery_key: string, recovery_salt_str: string, recovery_encrypted_key: Uint8Array, recovery_nonce_bytes: Uint8Array, new_password: string): RecoveredPrivateKey;

/**
 * Unlocks the vault: derives the KEK from `password` + `pk_salt` and
 * decrypts the user's X25519 private key into WASM memory.
 *
 * Returns only a status object — the key itself is never exposed to JS.
 */
export function unlock_vault(password: string, pk_salt: string, encrypted_private_key: Uint8Array, pk_nonce: Uint8Array): any;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_decryptedprivatekey_free: (a: number, b: number) => void;
    readonly __wbg_generatedrecoverykey_free: (a: number, b: number) => void;
    readonly __wbg_recoveredprivatekey_free: (a: number, b: number) => void;
    readonly __wbg_reencryptedprivatekey_free: (a: number, b: number) => void;
    readonly decrypt_private_key: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => number;
    readonly decryptedprivatekey_error_message: (a: number) => [number, number];
    readonly decryptedprivatekey_private_key: (a: number) => [number, number];
    readonly decryptedprivatekey_private_key_hex: (a: number) => [number, number];
    readonly decryptedprivatekey_success: (a: number) => number;
    readonly generate_recovery_key_for_existing: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => number;
    readonly generatedrecoverykey_error_message: (a: number) => [number, number];
    readonly generatedrecoverykey_recovery_encrypted_private_key_hex: (a: number) => [number, number];
    readonly generatedrecoverykey_recovery_key_hex: (a: number) => [number, number];
    readonly generatedrecoverykey_recovery_nonce_hex: (a: number) => [number, number];
    readonly generatedrecoverykey_recovery_salt: (a: number) => [number, number];
    readonly generatedrecoverykey_success: (a: number) => number;
    readonly re_encrypt_private_key: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => number;
    readonly recover_and_reencrypt_private_key: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => number;
    readonly recoveredprivatekey_encrypted_private_key_hex: (a: number) => [number, number];
    readonly recoveredprivatekey_error_message: (a: number) => [number, number];
    readonly recoveredprivatekey_new_recovery_key_hex: (a: number) => [number, number];
    readonly recoveredprivatekey_nonce_hex: (a: number) => [number, number];
    readonly recoveredprivatekey_recovery_encrypted_private_key_hex: (a: number) => [number, number];
    readonly recoveredprivatekey_recovery_nonce_hex: (a: number) => [number, number];
    readonly recoveredprivatekey_recovery_salt: (a: number) => [number, number];
    readonly recoveredprivatekey_salt: (a: number) => [number, number];
    readonly recoveredprivatekey_success: (a: number) => number;
    readonly reencryptedprivatekey_encrypted_private_key: (a: number) => [number, number];
    readonly reencryptedprivatekey_encrypted_private_key_hex: (a: number) => [number, number];
    readonly reencryptedprivatekey_error_message: (a: number) => [number, number];
    readonly reencryptedprivatekey_nonce: (a: number) => [number, number];
    readonly reencryptedprivatekey_nonce_hex: (a: number) => [number, number];
    readonly reencryptedprivatekey_salt: (a: number) => [number, number];
    readonly reencryptedprivatekey_success: (a: number) => number;
    readonly __wbg_encryptedfileresult_free: (a: number, b: number) => void;
    readonly encrypt_file: (a: number, b: number, c: number, d: number) => number;
    readonly encrypt_file_multi: (a: number, b: number, c: any) => any;
    readonly encryptedfileresult_dek_nonce_hex: (a: number) => [number, number];
    readonly encryptedfileresult_encrypted_data: (a: number) => [number, number];
    readonly encryptedfileresult_encrypted_dek: (a: number) => [number, number];
    readonly encryptedfileresult_encrypted_dek_hex: (a: number) => [number, number];
    readonly encryptedfileresult_ephemeral_public_key: (a: number) => [number, number];
    readonly encryptedfileresult_ephemeral_public_key_hex: (a: number) => [number, number];
    readonly encryptedfileresult_error_message: (a: number) => [number, number];
    readonly encryptedfileresult_file_nonce_hex: (a: number) => [number, number];
    readonly encryptedfileresult_original_hash_hex: (a: number) => [number, number];
    readonly encryptedfileresult_success: (a: number) => number;
    readonly re_encrypt_dek_for_recipient: (a: any) => any;
    readonly __wbg_encryptedmasterkey_free: (a: number, b: number) => void;
    readonly __wbg_encryptedmasterkeywithrecovery_free: (a: number, b: number) => void;
    readonly encrypt_master_key: (a: number, b: number) => [number, number, number];
    readonly encrypt_master_key_with_recovery: (a: number, b: number) => [number, number, number];
    readonly encryptedmasterkey_encrypted_private_key: (a: number) => [number, number];
    readonly encryptedmasterkey_encrypted_private_key_hex: (a: number) => [number, number];
    readonly encryptedmasterkey_nonce: (a: number) => [number, number];
    readonly encryptedmasterkey_nonce_hex: (a: number) => [number, number];
    readonly encryptedmasterkey_public_key: (a: number) => [number, number];
    readonly encryptedmasterkey_public_key_hex: (a: number) => [number, number];
    readonly encryptedmasterkey_salt: (a: number) => [number, number];
    readonly encryptedmasterkeywithrecovery_encrypted_private_key: (a: number) => [number, number];
    readonly encryptedmasterkeywithrecovery_encrypted_private_key_hex: (a: number) => [number, number];
    readonly encryptedmasterkeywithrecovery_nonce: (a: number) => [number, number];
    readonly encryptedmasterkeywithrecovery_nonce_hex: (a: number) => [number, number];
    readonly encryptedmasterkeywithrecovery_public_key: (a: number) => [number, number];
    readonly encryptedmasterkeywithrecovery_public_key_hex: (a: number) => [number, number];
    readonly encryptedmasterkeywithrecovery_recovery_encrypted_private_key_hex: (a: number) => [number, number];
    readonly encryptedmasterkeywithrecovery_recovery_key_hex: (a: number) => [number, number];
    readonly encryptedmasterkeywithrecovery_recovery_nonce_hex: (a: number) => [number, number];
    readonly encryptedmasterkeywithrecovery_recovery_salt: (a: number) => [number, number];
    readonly encryptedmasterkeywithrecovery_salt: (a: number) => [number, number];
    readonly generate_nonce_hex: () => [number, number];
    readonly hash_file: (a: number, b: number) => [number, number];
    readonly master_key_bytes_to_hex: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly __wbg_blocksignatureresult_free: (a: number, b: number) => void;
    readonly blocksignatureresult_error_message: (a: number) => [number, number];
    readonly blocksignatureresult_signature_hex: (a: number) => [number, number];
    readonly blocksignatureresult_success: (a: number) => number;
    readonly generate_block_signature: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => number;
    readonly decrypt_file_in_vault: (a: any) => number;
    readonly encrypt_file_in_vault: (a: any) => any;
    readonly is_vault_unlocked: () => number;
    readonly re_encrypt_dek_in_vault: (a: any) => any;
    readonly unlock_vault: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => any;
    readonly lock_vault: () => void;
    readonly __wbg_decryptedfileresult_free: (a: number, b: number) => void;
    readonly decrypt_file: (a: any) => number;
    readonly decryptedfileresult_decrypted_data: (a: number) => [number, number];
    readonly decryptedfileresult_error_message: (a: number) => [number, number];
    readonly decryptedfileresult_file_hash_hex: (a: number) => [number, number];
    readonly decryptedfileresult_success: (a: number) => number;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
