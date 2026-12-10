use wasm_bindgen::prelude::*;
use aes_gcm::{
    Aes256Gcm, Nonce, aead::{Aead, KeyInit, generic_array::GenericArray}
};
use x25519_dalek::{PublicKey, StaticSecret};
use serde::Deserialize;
use zeroize::Zeroize;

pub use crate::{bytes_to_hex, log};
pub use crate::encrypt_file::hash_file;

#[derive(Deserialize, Zeroize)]
#[zeroize(drop)]
pub struct DecryptionContext {
    pub encrypted_data: Vec<u8>,
    pub password: String,
    pub pk_salt: String,
    pub encrypted_private_key: Vec<u8>,
    pub pk_nonce: Vec<u8>,
    pub ephemeral_public_key: Vec<u8>,
    pub encrypted_dek: Vec<u8>,
    pub dek_nonce: Vec<u8>,
    pub file_nonce: Vec<u8>,
}

fn validate_inputs(
    private_key: &[u8],
    ephemeral_public_key: &[u8],
    dek_nonce: &[u8],
    file_nonce: &[u8],
) -> Result<(), String> {
    check_len(32, private_key, "Private Key")?;
    check_len(32, ephemeral_public_key, "Ephemeral Public Key")?;
    check_len(12, dek_nonce, "DEK Nonce")?;
    check_len(12, file_nonce, "File Nonce")?;
    Ok(())
}

fn check_len(expected: usize, input: &[u8], name: &str) -> Result<(), String> {
    if input.len() != expected {
        Err(format!("{} must be {} bytes, got {}", name, expected, input.len()))
    } else {
        Ok(())
    }
}

/// Result of file decryption operation
#[wasm_bindgen]
pub struct DecryptedFileResult {
    success: bool,
    decrypted_data: Vec<u8>,
    file_hash_hex: String,
    error_message: String,
}

impl DecryptedFileResult {
    pub fn ok(decrypted_data: Vec<u8>, file_hash_hex: String) -> Self {
        DecryptedFileResult {
            success: true,
            decrypted_data,
            file_hash_hex,
            error_message: String::new(),
        }
    }

    pub fn err(error_message: String) -> Self {
        DecryptedFileResult {
            success: false,
            decrypted_data: vec![],
            file_hash_hex: String::new(),
            error_message,
        }
    }
}



/// Decrypts file data using hybrid decryption (X25519 + AES-256-GCM).
///
/// The decryption process:
/// 1. Decrypt the user's private key using password-derived key
/// 2. Perform ECDH with the decrypted private key and ephemeral public key
/// 3. Decrypt the DEK using the shared secret
/// 4. Decrypt the file using the DEK
///
/// Sensitive data (private key) stays entirely within WASM memory and is
/// zeroized when the context is dropped.
#[wasm_bindgen]
pub fn decrypt_file(val: JsValue) -> DecryptedFileResult {
    let context: DecryptionContext = match serde_wasm_bindgen::from_value(val) {
        Ok(c) => c,
        Err(e) => {
            return DecryptedFileResult {
                success: false,
                decrypted_data: vec![],
                file_hash_hex: String::new(),
                error_message: format!("Argument parsing failed: {}", e),
            };
        }
    };

    // Step 1: Decrypt the private key from the user's secrets
    let key_result = crate::masterkey_decryptor::decrypt_private_key(
        &context.password,
        &context.pk_salt,
        &context.encrypted_private_key,
        &context.pk_nonce,
    );

    if !key_result.success() {
        return DecryptedFileResult {
            success: false,
            decrypted_data: vec![],
            file_hash_hex: String::new(),
            error_message: format!("Private key decryption failed: {}", key_result.error_message()),
        };
    }

    let mut private_key_bytes = key_result.private_key();

    if let Err(e) = validate_inputs(
        &private_key_bytes,
        &context.ephemeral_public_key,
        &context.dek_nonce,
        &context.file_nonce,
    ) {
        private_key_bytes.zeroize();
        return DecryptedFileResult {
            success: false,
            decrypted_data: vec![],
            file_hash_hex: String::new(),
            error_message: e,
        };
    }

    // Step 2: Perform ECDH
    let private_key_array: [u8; 32] = private_key_bytes.as_slice().try_into().unwrap();
    let ephemeral_public_array: [u8; 32] = context.ephemeral_public_key.as_slice().try_into().unwrap();

    let private_key = StaticSecret::from(private_key_array);
    let ephemeral_public = PublicKey::from(ephemeral_public_array);

    let shared_secret = private_key.diffie_hellman(&ephemeral_public);

    // Zeroize private key after ECDH
    private_key_bytes.zeroize();

    // Step 3: Decrypt the DEK using the shared secret
    let shared_key = GenericArray::from_slice(shared_secret.as_bytes());
    let dek_cipher = Aes256Gcm::new(shared_key);
    let dek_nonce_ga = Nonce::from_slice(&context.dek_nonce);

    let mut dek = match dek_cipher.decrypt(dek_nonce_ga, context.encrypted_dek.as_slice()) {
        Ok(decrypted) => decrypted,
        Err(e) => {
            return DecryptedFileResult {
                success: false,
                decrypted_data: vec![],
                file_hash_hex: String::new(),
                error_message: format!("DEK decryption failed: {}", e),
            };
        }
    };

    if dek.len() != 32 {
        dek.zeroize();
        return DecryptedFileResult {
            success: false,
            decrypted_data: vec![],
            file_hash_hex: String::new(),
            error_message: format!("Decrypted DEK must be 32 bytes, got {}", dek.len()),
        };
    }

    // Step 4: Decrypt the file using the DEK
    let dek_key = GenericArray::from_slice(&dek);
    let file_cipher = Aes256Gcm::new(dek_key);
    let file_nonce_ga = Nonce::from_slice(&context.file_nonce);

    let result = match file_cipher.decrypt(file_nonce_ga, context.encrypted_data.as_slice()) {
        Ok(decrypted) => {
            let file_hash = hash_file(&decrypted);
            DecryptedFileResult {
                success: true,
                decrypted_data: decrypted,
                file_hash_hex: file_hash,
                error_message: String::new(),
            }
        }
        Err(e) => DecryptedFileResult {
            success: false,
            decrypted_data: vec![],
            file_hash_hex: String::new(),
            error_message: format!("File decryption failed: {}", e),
        },
    };

    // Zeroize DEK
    dek.zeroize();

    result
}

#[wasm_bindgen]
impl DecryptedFileResult {
    #[wasm_bindgen(getter)]
    pub fn success(&self) -> bool {
        self.success
    }

    #[wasm_bindgen(getter)]
    pub fn decrypted_data(&self) -> Vec<u8> {
        self.decrypted_data.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn file_hash_hex(&self) -> String {
        self.file_hash_hex.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn error_message(&self) -> String {
        self.error_message.clone()
    }
}
