//! In-WASM key vault.
//!
//! The decrypted X25519 private key ("master key") lives exclusively inside
//! WebAssembly linear memory behind an opaque vault. JavaScript only ever
//! receives `{ success, error_message }` status objects — raw key material
//! never crosses the WASM/JS boundary.
//!
//! - `unlock_vault()` derives the KEK (Argon2id) and decrypts the private key
//!   into the vault.
//! - `lock_vault()` zeroizes and drops the vault contents.
//! - `decrypt_file_in_vault()` / `re_encrypt_dek_in_vault()` perform their
//!   ECDH + AES-256-GCM pipeline against the vault-held key; DEKs are
//!   decrypted transiently and zeroized before the call returns.

use std::cell::RefCell;

use wasm_bindgen::prelude::*;
use aes_gcm::{
    Aes256Gcm, Nonce, aead::{Aead, KeyInit, OsRng, generic_array::GenericArray}
};
use x25519_dalek::{PublicKey, StaticSecret};
use serde::{Deserialize, Serialize};
use zeroize::{Zeroize, Zeroizing};

use crate::{bytes_to_hex, generate_nonce, get_key_encryption_key, hash_file};

// ─── Vault state ────────────────────────────────────────────────────────────

/// The unlocked vault: a single X25519 private key, zeroized on drop.
/// `Zeroizing` wipes the buffer when the value is overwritten or dropped,
/// so `lock_vault()` (and module teardown) leaves no key material behind.
struct VaultState {
    private_key: Zeroizing<[u8; 32]>,
}

thread_local! {
    static VAULT: RefCell<Option<VaultState>> = const { RefCell::new(None) };
}

#[derive(Serialize)]
pub struct VaultStatusResult {
    pub success: bool,
    pub error_message: String,
}

fn status(success: bool, error_message: String) -> JsValue {
    serde_wasm_bindgen::to_value(&VaultStatusResult { success, error_message }).unwrap()
}

/// Unlocks the vault: derives the KEK from `password` + `pk_salt` and
/// decrypts the user's X25519 private key into WASM memory.
///
/// Returns only a status object — the key itself is never exposed to JS.
#[wasm_bindgen]
pub fn unlock_vault(
    password: &str,
    pk_salt: &str,
    encrypted_private_key: &[u8],
    pk_nonce: &[u8],
) -> JsValue {
    if pk_nonce.len() != 12 {
        return status(false, format!("Nonce must be 12 bytes, got {}", pk_nonce.len()));
    }
    if encrypted_private_key.len() != 48 {
        return status(
            false,
            format!("Encrypted key must be 48 bytes, got {}", encrypted_private_key.len()),
        );
    }

    let mut kek = match get_key_encryption_key(password, pk_salt) {
        Ok(k) => k,
        Err(e) => return status(false, e),
    };

    let key = GenericArray::from_slice(&kek);
    let cipher = Aes256Gcm::new(key);
    let nonce = Nonce::from_slice(pk_nonce);

    let mut private_key = match cipher.decrypt(nonce, encrypted_private_key) {
        Ok(p) => p,
        Err(_) => {
            kek.zeroize();
            return status(false, "Decryption failed. Please check your password.".to_string());
        }
    };
    kek.zeroize();

    if private_key.len() != 32 {
        private_key.zeroize();
        return status(false, format!("Private key must be 32 bytes, got {}", private_key.len()));
    }

    let key_array: [u8; 32] = private_key.as_slice().try_into().unwrap();
    VAULT.with(|v| {
        *v.borrow_mut() = Some(VaultState {
            private_key: Zeroizing::new(key_array),
        });
    });
    private_key.zeroize();

    status(true, String::new())
}

/// Locks the vault: drops the held key (zeroized on drop).
#[wasm_bindgen]
pub fn lock_vault() {
    VAULT.with(|v| {
        *v.borrow_mut() = None;
    });
}

/// Reports whether the vault currently holds an unlocked key.
#[wasm_bindgen]
pub fn is_vault_unlocked() -> bool {
    VAULT.with(|v| v.borrow().is_some())
}

/// Runs `f` against the vault-held private key, mapping a locked vault to
/// a uniform error string.
fn with_vault_key<T>(
    f: impl FnOnce(&StaticSecret) -> Result<T, String>,
) -> Result<T, String> {
    VAULT.with(|v| {
        let guard = v.borrow();
        match guard.as_ref() {
            Some(state) => {
                let secret = StaticSecret::from(*state.private_key);
                f(&secret)
            }
            None => Err("Vault is locked. Unlock it with your password first.".to_string()),
        }
    })
}

// ─── In-vault file decryption ───────────────────────────────────────────────

#[derive(Deserialize, Zeroize)]
#[zeroize(drop)]
pub struct VaultDecryptInput {
    pub encrypted_data: Vec<u8>,
    pub ephemeral_public_key: Vec<u8>,
    pub encrypted_dek: Vec<u8>,
    pub dek_nonce: Vec<u8>,
    pub file_nonce: Vec<u8>,
}

struct PlainFile {
    data: Vec<u8>,
    hash_hex: String,
}

fn decrypt_with_key(
    private_key: &StaticSecret,
    input: &VaultDecryptInput,
) -> Result<PlainFile, String> {
    if input.file_nonce.len() != 12 {
        return Err(format!("File nonce must be 12 bytes, got {}", input.file_nonce.len()));
    }

    // ECDH(private, ephemeral public) → shared secret → unwrap DEK
    let dek = unwrap_dek(private_key, input)?;

    // Decrypt the file with the DEK
    let dek_key = GenericArray::from_slice(dek.as_slice());
    let file_cipher = Aes256Gcm::new(dek_key);
    let file_nonce = Nonce::from_slice(&input.file_nonce);

    let data = file_cipher
        .decrypt(file_nonce, input.encrypted_data.as_slice())
        .map_err(|_| "File decryption failed. Data may be corrupted.".to_string())?;

    let hash_hex = hash_file(&data);
    Ok(PlainFile { data, hash_hex })
}


/// Decrypts a file using the vault-held private key. The DEK exists only
/// transiently inside WASM and is zeroized before this call returns.
#[wasm_bindgen]
pub fn decrypt_file_in_vault(input_js: JsValue) -> crate::decrypt_file::DecryptedFileResult {
    use crate::decrypt_file::DecryptedFileResult;

    let input: VaultDecryptInput = match serde_wasm_bindgen::from_value(input_js) {
        Ok(i) => i,
        Err(e) => {
            return DecryptedFileResult::err(format!("Argument parsing failed: {}", e));
        }
    };

    match with_vault_key(|key| decrypt_with_key(key, &input)) {
        Ok(plain) => DecryptedFileResult::ok(plain.data, plain.hash_hex),
        Err(e) => DecryptedFileResult::err(e),
    }

}

// ─── In-vault file encryption (revision flow) ───────────────────────────────

#[derive(Deserialize, Zeroize)]
#[zeroize(drop)]
pub struct VaultEncryptInput {
    pub file_data: Vec<u8>,
    pub ephemeral_public_key: Vec<u8>,
    pub encrypted_dek: Vec<u8>,
    pub dek_nonce: Vec<u8>,
}

#[derive(Serialize)]
pub struct VaultEncryptResult {
    pub success: bool,
    pub encrypted_data: Vec<u8>,
    pub file_nonce_hex: String,
    pub original_hash_hex: String,
    pub error_message: String,
}

fn encrypt_result(
    success: bool,
    encrypted_data: Vec<u8>,
    file_nonce_hex: String,
    original_hash_hex: String,
    error_message: String,
) -> JsValue {
    serde_wasm_bindgen::to_value(&VaultEncryptResult {
        success,
        encrypted_data,
        file_nonce_hex,
        original_hash_hex,
        error_message,
    })
    .unwrap()
}

/// Encrypts a new file version with an EXISTING wrapped DEK (revision flow).
/// The DEK is unwrapped via the vault key, used once, and zeroized — existing
/// DEK holders can decrypt the new version without any re-wrapping.
#[wasm_bindgen]
pub fn encrypt_file_in_vault(input_js: JsValue) -> JsValue {
    let input: VaultEncryptInput = match serde_wasm_bindgen::from_value(input_js) {
        Ok(i) => i,
        Err(e) => {
            return encrypt_result(false, vec![], String::new(), String::new(), format!("Argument parsing failed: {}", e));
        }
    };

    let outcome = with_vault_key(|key| {
        let wrapped = VaultDecryptInput {
            encrypted_data: vec![],
            ephemeral_public_key: input.ephemeral_public_key.clone(),
            encrypted_dek: input.encrypted_dek.clone(),
            dek_nonce: input.dek_nonce.clone(),
            file_nonce: vec![0u8; 12], // unused for DEK-only unwrap
        };
        let dek = unwrap_dek(key, &wrapped)?;

        let original_hash = hash_file(&input.file_data);
        let file_nonce = generate_nonce();
        let file_nonce_hex = bytes_to_hex(file_nonce.as_slice());

        // `dek` is a Zeroizing<Vec<u8>> — wiped on drop at scope end.
        let dek_key = GenericArray::from_slice(dek.as_slice());
        let file_cipher = Aes256Gcm::new(dek_key);
        let file_nonce_ga = Nonce::from_slice(file_nonce.as_slice());

        let encrypted = file_cipher
            .encrypt(file_nonce_ga, input.file_data.as_slice())
            .map_err(|_| "File encryption failed.".to_string())?;

        Ok((encrypted, file_nonce_hex, original_hash))
    });

    match outcome {
        Ok((data, nonce, hash)) => encrypt_result(true, data, nonce, hash, String::new()),
        Err(e) => encrypt_result(false, vec![], String::new(), String::new(), e),
    }
}

// ─── In-vault DEK re-sharing ────────────────────────────────────────────────


#[derive(Deserialize, Zeroize)]
#[zeroize(drop)]
pub struct VaultReShareInput {
    pub encrypted_dek: Vec<u8>,
    pub dek_nonce: Vec<u8>,
    pub ephemeral_public_key: Vec<u8>,
    pub target_public_key: Vec<u8>,
}

#[derive(Serialize)]
pub struct VaultReShareResult {
    pub success: bool,
    pub encrypted_dek_hex: String,
    pub dek_nonce_hex: String,
    pub ephemeral_public_key_hex: String,
    pub error_message: String,
}

fn reshare_result(
    success: bool,
    encrypted_dek_hex: String,
    dek_nonce_hex: String,
    ephemeral_public_key_hex: String,
    error_message: String,
) -> JsValue {
    serde_wasm_bindgen::to_value(&VaultReShareResult {
        success,
        encrypted_dek_hex,
        dek_nonce_hex,
        ephemeral_public_key_hex,
        error_message,
    })
    .unwrap()
}

/// Re-wraps a file's DEK for a new recipient using the vault-held key:
/// unwrap DEK via ECDH with the original ephemeral key, then re-wrap it
/// under a fresh ephemeral keypair for `target_public_key`.
#[wasm_bindgen]
pub fn re_encrypt_dek_in_vault(input_js: JsValue) -> JsValue {
    let input: VaultReShareInput = match serde_wasm_bindgen::from_value(input_js) {
        Ok(i) => i,
        Err(e) => {
            return reshare_result(false, String::new(), String::new(), String::new(), format!("Argument parsing failed: {}", e));
        }
    };

    let outcome = with_vault_key(|key| {
        // Unwrap the DEK (same pipeline as file decryption, minus the file)
        let wrapped = VaultDecryptInput {
            encrypted_data: vec![],
            ephemeral_public_key: input.ephemeral_public_key.clone(),
            encrypted_dek: input.encrypted_dek.clone(),
            dek_nonce: input.dek_nonce.clone(),
            file_nonce: vec![0u8; 12], // unused for DEK-only unwrap
        };
        let dek = unwrap_dek(key, &wrapped)?;

        if input.target_public_key.len() != 32 {
            return Err(format!(
                "Target public key must be 32 bytes, got {}",
                input.target_public_key.len()
            ));
        }

        let target_array: [u8; 32] = input.target_public_key.as_slice().try_into().unwrap();
        let target_public = PublicKey::from(target_array);

        let new_ephemeral_secret = StaticSecret::random_from_rng(OsRng);
        let new_ephemeral_public = PublicKey::from(&new_ephemeral_secret);
        let new_shared_secret = new_ephemeral_secret.diffie_hellman(&target_public);

        let new_shared_key = GenericArray::from_slice(new_shared_secret.as_bytes());
        let new_dek_cipher = Aes256Gcm::new(new_shared_key);
        let new_dek_nonce = generate_nonce();
        let new_dek_nonce_ga = Nonce::from_slice(new_dek_nonce.as_slice());

        // `dek` is a Zeroizing<Vec<u8>> — wiped on drop at scope end.
        let ct = new_dek_cipher
            .encrypt(new_dek_nonce_ga, dek.as_ref())
            .map_err(|_| "Failed to encrypt DEK for target recipient.".to_string())?;

        Ok((
            bytes_to_hex(&ct),
            bytes_to_hex(new_dek_nonce.as_slice()),
            bytes_to_hex(new_ephemeral_public.as_bytes()),
        ))
    });

    match outcome {
        Ok((ct, nonce, eph)) => reshare_result(true, ct, nonce, eph, String::new()),
        Err(e) => reshare_result(false, String::new(), String::new(), String::new(), e),
    }
}

/// Unwraps a DEK via ECDH with the vault key. Shared by file decryption and
/// re-sharing. The returned DEK must be zeroized by the caller.
fn unwrap_dek(private_key: &StaticSecret, input: &VaultDecryptInput) -> Result<Zeroizing<Vec<u8>>, String> {
    if input.ephemeral_public_key.len() != 32 {
        return Err(format!(
            "Ephemeral public key must be 32 bytes, got {}",
            input.ephemeral_public_key.len()
        ));
    }
    if input.dek_nonce.len() != 12 {
        return Err(format!("DEK nonce must be 12 bytes, got {}", input.dek_nonce.len()));
    }

    let eph_array: [u8; 32] = input.ephemeral_public_key.as_slice().try_into().unwrap();
    let ephemeral_public = PublicKey::from(eph_array);
    let shared_secret = private_key.diffie_hellman(&ephemeral_public);

    let shared_key = GenericArray::from_slice(shared_secret.as_bytes());
    let dek_cipher = Aes256Gcm::new(shared_key);
    let dek_nonce = Nonce::from_slice(&input.dek_nonce);

    let dek = dek_cipher
        .decrypt(dek_nonce, input.encrypted_dek.as_slice())
        .map_err(|_| "DEK decryption failed. Data may be corrupted.".to_string())?;

    if dek.len() != 32 {
        return Err(format!("Decrypted DEK must be 32 bytes, got {}", dek.len()));
    }

    Ok(Zeroizing::new(dek))
}
