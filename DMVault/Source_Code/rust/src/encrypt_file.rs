/// File encryption using hybrid encryption (X25519 ECDH + AES-256-GCM).
///
/// The encryption process:
/// 1. Generate a random DEK (Data Encryption Key)
/// 2. Encrypt the file using the DEK with AES-256-GCM
/// 3. For each recipient:
///    a. Generate an ephemeral X25519 key pair
///    b. Perform ECDH with recipient's public key to derive a shared secret
///    c. Encrypt the DEK using the shared secret with AES-256-GCM

use wasm_bindgen::prelude::*;
use aes_gcm::{
    Aes256Gcm, Nonce, aead::{Aead, KeyInit, OsRng, generic_array::GenericArray}
};
use x25519_dalek::{PublicKey, StaticSecret};
use serde::{Serialize, Deserialize};
use zeroize::Zeroize;

pub use crate::{generate_nonce, bytes_to_hex, hash_file, log};

#[wasm_bindgen]
pub struct EncryptedFileResult {
    success: bool,
    encrypted_data: Vec<u8>,
    file_nonce_hex: String,
    encrypted_dek: Vec<u8>,
    dek_nonce_hex: String,
    ephemeral_public_key: Vec<u8>,
    original_hash_hex: String,
    error_message: String,
}

/// Encrypts file data using hybrid encryption (X25519 + AES-256-GCM)
/// for a single recipient.
#[wasm_bindgen]
pub fn encrypt_file(
    file_data: &[u8],
    recipient_public_key: &[u8],
) -> EncryptedFileResult {
    if recipient_public_key.len() != 32 {
        return EncryptedFileResult {
            success: false,
            encrypted_data: vec![],
            file_nonce_hex: String::new(),
            encrypted_dek: vec![],
            dek_nonce_hex: String::new(),
            ephemeral_public_key: vec![],
            original_hash_hex: String::new(),
            error_message: format!("Public key must be 32 bytes, got {}", recipient_public_key.len()),
        };
    }

    let recipient_public_key_array: [u8; 32] = recipient_public_key.try_into().unwrap();
    let recipient_public = PublicKey::from(recipient_public_key_array);

    // Generate a random DEK
    let dek_secret = StaticSecret::random_from_rng(OsRng);
    let mut dek: [u8; 32] = dek_secret.to_bytes();

    let original_hash = hash_file(file_data);

    // Encrypt the file using the DEK
    let file_nonce = generate_nonce();
    let file_nonce_hex = bytes_to_hex(file_nonce.as_slice());

    let dek_key = GenericArray::from_slice(&dek);
    let file_cipher = Aes256Gcm::new(dek_key);
    let file_nonce_ga = Nonce::from_slice(file_nonce.as_slice());

    let encrypted_file_data = match file_cipher.encrypt(file_nonce_ga, file_data) {
        Ok(encrypted) => encrypted,
        Err(e) => {
            dek.zeroize();
            return EncryptedFileResult {
                success: false,
                encrypted_data: vec![],
                file_nonce_hex: String::new(),
                encrypted_dek: vec![],
                dek_nonce_hex: String::new(),
                ephemeral_public_key: vec![],
                original_hash_hex: String::new(),
                error_message: format!("File encryption failed: {}", e),
            };
        }
    };

    // Generate ephemeral key pair and perform ECDH
    let ephemeral_secret = StaticSecret::random_from_rng(OsRng);
    let ephemeral_public = PublicKey::from(&ephemeral_secret);

    // Derive shared secret using ECDH
    let shared_secret = ephemeral_secret.diffie_hellman(&recipient_public);

    // Encrypt the DEK using the shared secret
    let dek_nonce = generate_nonce();
    let dek_nonce_hex = bytes_to_hex(dek_nonce.as_slice());

    let shared_key = GenericArray::from_slice(shared_secret.as_bytes());
    let dek_cipher = Aes256Gcm::new(shared_key);
    let dek_nonce_ga = Nonce::from_slice(dek_nonce.as_slice());

    let encrypted_dek = match dek_cipher.encrypt(dek_nonce_ga, dek.as_ref()) {
        Ok(encrypted) => encrypted,
        Err(e) => {
            dek.zeroize();
            return EncryptedFileResult {
                success: false,
                encrypted_data: vec![],
                file_nonce_hex: String::new(),
                encrypted_dek: vec![],
                dek_nonce_hex: String::new(),
                ephemeral_public_key: vec![],
                original_hash_hex: String::new(),
                error_message: format!("DEK encryption failed: {}", e),
            };
        }
    };

    // Zeroize DEK after encryption
    dek.zeroize();

    EncryptedFileResult {
        success: true,
        encrypted_data: encrypted_file_data,
        file_nonce_hex,
        encrypted_dek,
        dek_nonce_hex,
        ephemeral_public_key: ephemeral_public.as_bytes().to_vec(),
        original_hash_hex: original_hash,
        error_message: String::new(),
    }
}

#[wasm_bindgen]
impl EncryptedFileResult {
    #[wasm_bindgen(getter)]
    pub fn success(&self) -> bool {
        self.success
    }

    #[wasm_bindgen(getter)]
    pub fn encrypted_data(&self) -> Vec<u8> {
        self.encrypted_data.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn file_nonce_hex(&self) -> String {
        self.file_nonce_hex.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn encrypted_dek(&self) -> Vec<u8> {
        self.encrypted_dek.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn encrypted_dek_hex(&self) -> String {
        bytes_to_hex(&self.encrypted_dek)
    }

    #[wasm_bindgen(getter)]
    pub fn dek_nonce_hex(&self) -> String {
        self.dek_nonce_hex.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn ephemeral_public_key(&self) -> Vec<u8> {
        self.ephemeral_public_key.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn ephemeral_public_key_hex(&self) -> String {
        bytes_to_hex(&self.ephemeral_public_key)
    }

    #[wasm_bindgen(getter)]
    pub fn original_hash_hex(&self) -> String {
        self.original_hash_hex.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn error_message(&self) -> String {
        self.error_message.clone()
    }
}

// --- Multi-key encryption ---

#[derive(Deserialize)]
pub struct RecipientInput {
    pub user_id: String,
    pub public_key: Vec<u8>,
}

#[derive(Serialize)]
pub struct EncryptedDekEntry {
    pub user_id: String,
    pub encrypted_dek_hex: String,
    pub dek_nonce_hex: String,
    pub ephemeral_public_key_hex: String,
}

#[derive(Serialize)]
pub struct MultiKeyEncryptResultData {
    pub success: bool,
    pub encrypted_data: Vec<u8>,
    pub file_nonce_hex: String,
    pub original_hash_hex: String,
    pub dek_entries: Vec<EncryptedDekEntry>,
    pub error_message: String,
}

/// Encrypts file data using hybrid encryption for multiple recipients.
#[wasm_bindgen]
pub fn encrypt_file_multi(
    file_data: &[u8],
    recipients_js: JsValue,
) -> JsValue {
    let recipients: Vec<RecipientInput> = match serde_wasm_bindgen::from_value(recipients_js) {
        Ok(r) => r,
        Err(e) => {
            let result = MultiKeyEncryptResultData {
                success: false,
                encrypted_data: vec![],
                file_nonce_hex: String::new(),
                original_hash_hex: String::new(),
                dek_entries: vec![],
                error_message: format!("Failed to parse recipients: {}", e),
            };
            return serde_wasm_bindgen::to_value(&result).unwrap();
        }
    };

    if recipients.is_empty() {
        let result = MultiKeyEncryptResultData {
            success: false,
            encrypted_data: vec![],
            file_nonce_hex: String::new(),
            original_hash_hex: String::new(),
            dek_entries: vec![],
            error_message: "At least one recipient is required".to_string(),
        };
        return serde_wasm_bindgen::to_value(&result).unwrap();
    }

    // Validate all public keys
    for recipient in &recipients {
        if recipient.public_key.len() != 32 {
            let result = MultiKeyEncryptResultData {
                success: false,
                encrypted_data: vec![],
                file_nonce_hex: String::new(),
                original_hash_hex: String::new(),
                dek_entries: vec![],
                error_message: format!(
                    "Public key for user {} must be 32 bytes, got {}",
                    recipient.user_id, recipient.public_key.len()
                ),
            };
            return serde_wasm_bindgen::to_value(&result).unwrap();
        }
    }

    // Generate a random DEK
    let dek_secret = StaticSecret::random_from_rng(OsRng);
    let mut dek: [u8; 32] = dek_secret.to_bytes();

    let original_hash = hash_file(file_data);

    // Encrypt the file using the DEK
    let file_nonce = generate_nonce();
    let file_nonce_hex = bytes_to_hex(file_nonce.as_slice());

    let dek_key = GenericArray::from_slice(&dek);
    let file_cipher = Aes256Gcm::new(dek_key);
    let file_nonce_ga = Nonce::from_slice(file_nonce.as_slice());

    let encrypted_file_data = match file_cipher.encrypt(file_nonce_ga, file_data) {
        Ok(encrypted) => encrypted,
        Err(e) => {
            dek.zeroize();
            let result = MultiKeyEncryptResultData {
                success: false,
                encrypted_data: vec![],
                file_nonce_hex: String::new(),
                original_hash_hex: String::new(),
                dek_entries: vec![],
                error_message: format!("File encryption failed: {}", e),
            };
            return serde_wasm_bindgen::to_value(&result).unwrap();
        }
    };

    // Encrypt the DEK for each recipient
    let mut dek_entries: Vec<EncryptedDekEntry> = Vec::with_capacity(recipients.len());

    for recipient in &recipients {
        let pk_array: [u8; 32] = recipient.public_key.as_slice().try_into().unwrap();
        let recipient_public = PublicKey::from(pk_array);

        let ephemeral_secret = StaticSecret::random_from_rng(OsRng);
        let ephemeral_public = PublicKey::from(&ephemeral_secret);

        let shared_secret = ephemeral_secret.diffie_hellman(&recipient_public);

        let dek_nonce = generate_nonce();
        let dek_nonce_hex = bytes_to_hex(dek_nonce.as_slice());

        let shared_key = GenericArray::from_slice(shared_secret.as_bytes());
        let dek_cipher = Aes256Gcm::new(shared_key);
        let dek_nonce_ga = Nonce::from_slice(dek_nonce.as_slice());

        let encrypted_dek = match dek_cipher.encrypt(dek_nonce_ga, dek.as_ref()) {
            Ok(encrypted) => encrypted,
            Err(e) => {
                dek.zeroize();
                let result = MultiKeyEncryptResultData {
                    success: false,
                    encrypted_data: vec![],
                    file_nonce_hex: String::new(),
                    original_hash_hex: String::new(),
                    dek_entries: vec![],
                    error_message: format!(
                        "DEK encryption failed for user {}: {}",
                        recipient.user_id, e
                    ),
                };
                return serde_wasm_bindgen::to_value(&result).unwrap();
            }
        };

        dek_entries.push(EncryptedDekEntry {
            user_id: recipient.user_id.clone(),
            encrypted_dek_hex: bytes_to_hex(&encrypted_dek),
            dek_nonce_hex,
            ephemeral_public_key_hex: bytes_to_hex(ephemeral_public.as_bytes()),
        });
    }

    // Zeroize DEK after all encryptions
    dek.zeroize();

    let result = MultiKeyEncryptResultData {
        success: true,
        encrypted_data: encrypted_file_data,
        file_nonce_hex,
        original_hash_hex: original_hash,
        dek_entries,
        error_message: String::new(),
    };

    serde_wasm_bindgen::to_value(&result).unwrap()
}

// --- DEK re-encryption for file re-sharing ---

#[derive(Deserialize, Zeroize)]
#[zeroize(drop)]
pub struct ReShareDekInput {
    pub password: String,
    pub pk_salt: String,
    pub encrypted_private_key: Vec<u8>,
    pub pk_nonce: Vec<u8>,
    pub encrypted_dek: Vec<u8>,
    pub dek_nonce: Vec<u8>,
    pub ephemeral_public_key: Vec<u8>,
    pub target_public_key: Vec<u8>,
}

#[derive(Serialize)]
pub struct ReShareDekResult {
    pub success: bool,
    pub encrypted_dek_hex: String,
    pub dek_nonce_hex: String,
    pub ephemeral_public_key_hex: String,
    pub error_message: String,
}

/// Re-encrypts a file's DEK for a new recipient.
///
/// Flow:
/// 1. Decrypt the sharer's private key using their password
/// 2. ECDH(sharer_private_key, file_ephemeral_public_key) → shared secret
/// 3. Decrypt the DEK using the shared secret
/// 4. Generate a new ephemeral key pair
/// 5. ECDH(new_ephemeral_private, target_public_key) → new shared secret
/// 6. Encrypt the DEK with the new shared secret
#[wasm_bindgen]
pub fn re_encrypt_dek_for_recipient(input_js: JsValue) -> JsValue {
    let input: ReShareDekInput = match serde_wasm_bindgen::from_value(input_js) {
        Ok(i) => i,
        Err(e) => {
            let result = ReShareDekResult {
                success: false,
                encrypted_dek_hex: String::new(),
                dek_nonce_hex: String::new(),
                ephemeral_public_key_hex: String::new(),
                error_message: format!("Failed to parse input: {}", e),
            };
            return serde_wasm_bindgen::to_value(&result).unwrap();
        }
    };

    let err_result = |msg: String| -> JsValue {
        let result = ReShareDekResult {
            success: false,
            encrypted_dek_hex: String::new(),
            dek_nonce_hex: String::new(),
            ephemeral_public_key_hex: String::new(),
            error_message: msg,
        };
        serde_wasm_bindgen::to_value(&result).unwrap()
    };

    // Step 1: Decrypt sharer's private key
    let key_result = crate::masterkey_decryptor::decrypt_private_key(
        &input.password,
        &input.pk_salt,
        &input.encrypted_private_key,
        &input.pk_nonce,
    );

    if !key_result.success() {
        return err_result(format!("Failed to decrypt private key: {}", key_result.error_message()));
    }

    let mut private_key_bytes = key_result.private_key();
    if private_key_bytes.len() != 32 {
        private_key_bytes.zeroize();
        return err_result(format!("Invalid private key length: {}", private_key_bytes.len()));
    }

    // Step 2: ECDH to derive the shared secret used to encrypt this DEK
    if input.ephemeral_public_key.len() != 32 {
        private_key_bytes.zeroize();
        return err_result(format!("Invalid ephemeral public key length: {}", input.ephemeral_public_key.len()));
    }

    let pk_array: [u8; 32] = private_key_bytes.as_slice().try_into().unwrap();
    let eph_array: [u8; 32] = input.ephemeral_public_key.as_slice().try_into().unwrap();

    let sharer_private = StaticSecret::from(pk_array);
    let file_ephemeral_public = PublicKey::from(eph_array);
    let shared_secret = sharer_private.diffie_hellman(&file_ephemeral_public);

    // Step 3: Decrypt the DEK
    if input.dek_nonce.len() != 12 {
        private_key_bytes.zeroize();
        return err_result(format!("Invalid DEK nonce length: {}", input.dek_nonce.len()));
    }

    let shared_key = GenericArray::from_slice(shared_secret.as_bytes());
    let dek_cipher = Aes256Gcm::new(shared_key);
    let dek_nonce_ga = Nonce::from_slice(&input.dek_nonce);

    let mut dek = match dek_cipher.decrypt(dek_nonce_ga, input.encrypted_dek.as_slice()) {
        Ok(d) => d,
        Err(_) => {
            private_key_bytes.zeroize();
            return err_result("Failed to decrypt DEK. Data may be corrupted.".to_string());
        }
    };

    // Step 4: Generate new ephemeral key pair for the target recipient
    if input.target_public_key.len() != 32 {
        private_key_bytes.zeroize();
        dek.zeroize();
        return err_result(format!("Invalid target public key length: {}", input.target_public_key.len()));
    }

    let target_pk_array: [u8; 32] = input.target_public_key.as_slice().try_into().unwrap();
    let target_public = PublicKey::from(target_pk_array);

    let new_ephemeral_secret = StaticSecret::random_from_rng(OsRng);
    let new_ephemeral_public = PublicKey::from(&new_ephemeral_secret);

    // Step 5: ECDH with target's public key
    let new_shared_secret = new_ephemeral_secret.diffie_hellman(&target_public);

    // Step 6: Encrypt the DEK for the target recipient
    let new_shared_key = GenericArray::from_slice(new_shared_secret.as_bytes());
    let new_dek_cipher = Aes256Gcm::new(new_shared_key);
    let new_dek_nonce = generate_nonce();
    let new_dek_nonce_ga = Nonce::from_slice(new_dek_nonce.as_slice());

    let new_encrypted_dek = match new_dek_cipher.encrypt(new_dek_nonce_ga, dek.as_ref()) {
        Ok(ct) => ct,
        Err(_) => {
            private_key_bytes.zeroize();
            dek.zeroize();
            return err_result("Failed to encrypt DEK for target recipient.".to_string());
        }
    };

    // Zeroize all sensitive material
    private_key_bytes.zeroize();
    dek.zeroize();

    let result = ReShareDekResult {
        success: true,
        encrypted_dek_hex: bytes_to_hex(&new_encrypted_dek),
        dek_nonce_hex: bytes_to_hex(new_dek_nonce.as_slice()),
        ephemeral_public_key_hex: bytes_to_hex(new_ephemeral_public.as_bytes()),
        error_message: String::new(),
    };

    serde_wasm_bindgen::to_value(&result).unwrap()
}
