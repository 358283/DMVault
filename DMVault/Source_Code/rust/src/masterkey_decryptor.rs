use wasm_bindgen::prelude::*;
use aes_gcm::{
    Aes256Gcm, Nonce, aead::{Aead, KeyInit, OsRng, generic_array::GenericArray}
};
use argon2::password_hash::SaltString;
use zeroize::Zeroize;

pub use crate::{get_key_encryption_key, generate_nonce, bytes_to_hex, log};

#[wasm_bindgen]
pub struct DecryptedPrivateKey {
    success: bool,
    private_key: Vec<u8>,
    error_message: String,
}

#[wasm_bindgen]
pub struct ReEncryptedPrivateKey {
    success: bool,
    encrypted_private_key: Vec<u8>,
    salt: String,
    nonce: Vec<u8>,
    error_message: String,
}

/// Decrypts the user's private key using a password-derived KEK.
///
/// # Arguments
/// * `password` - The user's password
/// * `salt` - Salt used for key derivation
/// * `encrypted_key` - The encrypted private key bytes (48 bytes: 32 key + 16 auth tag)
/// * `nonce` - The nonce used for encryption (12 bytes)
#[wasm_bindgen]
pub fn decrypt_private_key(
    password: &str,
    salt: &str,
    encrypted_key: &[u8],
    nonce: &[u8],
) -> DecryptedPrivateKey {
    if nonce.len() != 12 {
        return DecryptedPrivateKey {
            success: false,
            private_key: vec![],
            error_message: format!("Nonce must be 12 bytes, got {}", nonce.len()),
        };
    }

    if encrypted_key.len() != 48 {
        return DecryptedPrivateKey {
            success: false,
            private_key: vec![],
            error_message: format!("Encrypted key must be 48 bytes, got {}", encrypted_key.len()),
        };
    }

    let encryption_key = match get_key_encryption_key(password, salt) {
        Ok(k) => k,
        Err(e) => {
            return DecryptedPrivateKey {
                success: false,
                private_key: vec![],
                error_message: e,
            };
        }
    };
    let key = GenericArray::from_slice(&encryption_key);
    let cipher = Aes256Gcm::new(key);
    let nonce = Nonce::from_slice(nonce);

    match cipher.decrypt(nonce, encrypted_key) {
        Ok(decrypted) => {
            // Zeroize the KEK after use
            let mut ek = encryption_key;
            ek.zeroize();

            DecryptedPrivateKey {
                success: true,
                private_key: decrypted,
                error_message: String::new(),
            }
        }
        Err(_) => {
            let mut ek = encryption_key;
            ek.zeroize();

            DecryptedPrivateKey {
                success: false,
                private_key: vec![],
                error_message: "Decryption failed. Please check your password.".to_string(),
            }
        }
    }
}

/// Re-encrypts the user's private key with a new password.
#[wasm_bindgen]
pub fn re_encrypt_private_key(
    old_password: &str,
    old_salt: &str,
    encrypted_key: &[u8],
    old_nonce: &[u8],
    new_password: &str,
) -> ReEncryptedPrivateKey {
    if old_nonce.len() != 12 {
        return ReEncryptedPrivateKey {
            success: false,
            encrypted_private_key: vec![],
            salt: String::new(),
            nonce: vec![],
            error_message: format!("Nonce must be 12 bytes, got {}", old_nonce.len()),
        };
    }

    if encrypted_key.len() != 48 {
        return ReEncryptedPrivateKey {
            success: false,
            encrypted_private_key: vec![],
            salt: String::new(),
            nonce: vec![],
            error_message: format!("Encrypted key must be 48 bytes, got {}", encrypted_key.len()),
        };
    }

    let old_encryption_key = match get_key_encryption_key(old_password, old_salt) {
        Ok(k) => k,
        Err(e) => {
            return ReEncryptedPrivateKey {
                success: false,
                encrypted_private_key: vec![],
                salt: String::new(),
                nonce: vec![],
                error_message: e,
            };
        }
    };
    let old_key = GenericArray::from_slice(&old_encryption_key);
    let old_cipher = Aes256Gcm::new(old_key);
    let old_nonce_ga = Nonce::from_slice(old_nonce);

    let mut decrypted_private_key = match old_cipher.decrypt(old_nonce_ga, encrypted_key) {
        Ok(decrypted) => decrypted,
        Err(_) => {
            let mut ek = old_encryption_key;
            ek.zeroize();
            return ReEncryptedPrivateKey {
                success: false,
                encrypted_private_key: vec![],
                salt: String::new(),
                nonce: vec![],
                error_message: "Current password is incorrect".to_string(),
            };
        }
    };

    // Zeroize old KEK
    let mut ek = old_encryption_key;
    ek.zeroize();

    let new_salt = SaltString::generate(&mut OsRng);
    let new_encryption_key = match get_key_encryption_key(new_password, new_salt.as_str()) {
        Ok(k) => k,
        Err(e) => {
            decrypted_private_key.zeroize();
            return ReEncryptedPrivateKey {
                success: false,
                encrypted_private_key: vec![],
                salt: String::new(),
                nonce: vec![],
                error_message: e,
            };
        }
    };
    let new_key = GenericArray::from_slice(&new_encryption_key);
    let new_cipher = Aes256Gcm::new(new_key);
    let new_nonce = generate_nonce();

    let encrypted_private_key = match new_cipher.encrypt(&new_nonce, decrypted_private_key.as_ref()) {
        Ok(ciphertext) => ciphertext,
        Err(_) => {
            decrypted_private_key.zeroize();
            let mut nek = new_encryption_key;
            nek.zeroize();
            return ReEncryptedPrivateKey {
                success: false,
                encrypted_private_key: vec![],
                salt: String::new(),
                nonce: vec![],
                error_message: "Failed to encrypt private key with new password.".to_string(),
            };
        }
    };

    // Zeroize key material
    decrypted_private_key.zeroize();
    let mut nek = new_encryption_key;
    nek.zeroize();

    ReEncryptedPrivateKey {
        success: true,
        encrypted_private_key,
        salt: new_salt.as_str().to_string(),
        nonce: new_nonce.to_vec(),
        error_message: String::new(),
    }
}

#[wasm_bindgen]
impl DecryptedPrivateKey {
    #[wasm_bindgen(getter)]
    pub fn success(&self) -> bool {
        self.success
    }

    #[wasm_bindgen(getter)]
    pub fn private_key(&self) -> Vec<u8> {
        self.private_key.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn private_key_hex(&self) -> String {
        if self.success {
            bytes_to_hex(&self.private_key)
        } else {
            String::new()
        }
    }

    #[wasm_bindgen(getter)]
    pub fn error_message(&self) -> String {
        self.error_message.clone()
    }
}

#[wasm_bindgen]
impl ReEncryptedPrivateKey {
    #[wasm_bindgen(getter)]
    pub fn success(&self) -> bool {
        self.success
    }

    #[wasm_bindgen(getter)]
    pub fn encrypted_private_key(&self) -> Vec<u8> {
        self.encrypted_private_key.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn encrypted_private_key_hex(&self) -> String {
        if self.success {
            bytes_to_hex(&self.encrypted_private_key)
        } else {
            String::new()
        }
    }

    #[wasm_bindgen(getter)]
    pub fn salt(&self) -> String {
        self.salt.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn nonce(&self) -> Vec<u8> {
        self.nonce.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn nonce_hex(&self) -> String {
        if self.success {
            bytes_to_hex(&self.nonce)
        } else {
            String::new()
        }
    }

    #[wasm_bindgen(getter)]
    pub fn error_message(&self) -> String {
        self.error_message.clone()
    }
}

// --- Recovery key functions ---

#[wasm_bindgen]
pub struct RecoveredPrivateKey {
    success: bool,
    encrypted_private_key: Vec<u8>,
    salt: String,
    nonce: Vec<u8>,
    new_recovery_key_hex: String,
    recovery_encrypted_private_key: Vec<u8>,
    recovery_salt: String,
    recovery_nonce: Vec<u8>,
    error_message: String,
}

/// Recovers a private key using a recovery key, then re-encrypts it with a
/// new password. Also generates a fresh recovery key.
#[wasm_bindgen]
pub fn recover_and_reencrypt_private_key(
    recovery_key: &str,
    recovery_salt_str: &str,
    recovery_encrypted_key: &[u8],
    recovery_nonce_bytes: &[u8],
    new_password: &str,
) -> RecoveredPrivateKey {
    let err = |msg: String| RecoveredPrivateKey {
        success: false,
        encrypted_private_key: vec![],
        salt: String::new(),
        nonce: vec![],
        new_recovery_key_hex: String::new(),
        recovery_encrypted_private_key: vec![],
        recovery_salt: String::new(),
        recovery_nonce: vec![],
        error_message: msg,
    };

    if recovery_nonce_bytes.len() != 12 {
        return err(format!("Recovery nonce must be 12 bytes, got {}", recovery_nonce_bytes.len()));
    }
    if recovery_encrypted_key.len() != 48 {
        return err(format!("Recovery encrypted key must be 48 bytes, got {}", recovery_encrypted_key.len()));
    }

    // Step 1: Decrypt private key using recovery key
    let recovery_encryption_key = match get_key_encryption_key(recovery_key, recovery_salt_str) {
        Ok(k) => k,
        Err(e) => return err(e),
    };
    let rk = GenericArray::from_slice(&recovery_encryption_key);
    let recovery_cipher = Aes256Gcm::new(rk);
    let rn = Nonce::from_slice(recovery_nonce_bytes);

    let mut private_key_bytes = match recovery_cipher.decrypt(rn, recovery_encrypted_key) {
        Ok(decrypted) => decrypted,
        Err(_) => {
            let mut k = recovery_encryption_key;
            k.zeroize();
            return err("Invalid recovery key.".to_string());
        }
    };

    // Zeroize recovery KEK
    let mut k = recovery_encryption_key;
    k.zeroize();

    // Step 2: Re-encrypt with new password
    let new_salt = SaltString::generate(&mut OsRng);
    let new_encryption_key = match get_key_encryption_key(new_password, new_salt.as_str()) {
        Ok(k) => k,
        Err(e) => {
            private_key_bytes.zeroize();
            return err(e);
        }
    };
    let new_key = GenericArray::from_slice(&new_encryption_key);
    let new_cipher = Aes256Gcm::new(new_key);
    let new_nonce = generate_nonce();

    let new_encrypted_pk = match new_cipher.encrypt(&new_nonce, private_key_bytes.as_ref()) {
        Ok(ct) => ct,
        Err(_) => {
            private_key_bytes.zeroize();
            let mut nek = new_encryption_key;
            nek.zeroize();
            return err("Failed to re-encrypt private key with new password.".to_string());
        }
    };

    // Zeroize new KEK
    let mut nek = new_encryption_key;
    nek.zeroize();

    // Step 3: Generate a fresh recovery key and re-encrypt
    use x25519_dalek::StaticSecret;
    let fresh_recovery_secret = StaticSecret::random_from_rng(OsRng);
    let fresh_recovery_hex = bytes_to_hex(&fresh_recovery_secret.to_bytes());

    let fresh_recovery_salt = SaltString::generate(&mut OsRng);
    let fresh_recovery_kek = match get_key_encryption_key(&fresh_recovery_hex, fresh_recovery_salt.as_str()) {
        Ok(k) => k,
        Err(e) => {
            private_key_bytes.zeroize();
            return err(e);
        }
    };
    let fresh_rk = GenericArray::from_slice(&fresh_recovery_kek);
    let fresh_cipher = Aes256Gcm::new(fresh_rk);
    let fresh_nonce = generate_nonce();

    let fresh_recovery_ct = match fresh_cipher.encrypt(&fresh_nonce, private_key_bytes.as_ref()) {
        Ok(ct) => ct,
        Err(_) => {
            private_key_bytes.zeroize();
            let mut frk = fresh_recovery_kek;
            frk.zeroize();
            return err("Failed to encrypt private key with new recovery key.".to_string());
        }
    };

    // Zeroize remaining key material
    private_key_bytes.zeroize();
    let mut frk = fresh_recovery_kek;
    frk.zeroize();

    RecoveredPrivateKey {
        success: true,
        encrypted_private_key: new_encrypted_pk,
        salt: new_salt.as_str().to_string(),
        nonce: new_nonce.to_vec(),
        new_recovery_key_hex: fresh_recovery_hex,
        recovery_encrypted_private_key: fresh_recovery_ct,
        recovery_salt: fresh_recovery_salt.as_str().to_string(),
        recovery_nonce: fresh_nonce.to_vec(),
        error_message: String::new(),
    }
}

#[wasm_bindgen]
impl RecoveredPrivateKey {
    #[wasm_bindgen(getter)]
    pub fn success(&self) -> bool { self.success }

    #[wasm_bindgen(getter)]
    pub fn encrypted_private_key_hex(&self) -> String {
        if self.success { bytes_to_hex(&self.encrypted_private_key) } else { String::new() }
    }

    #[wasm_bindgen(getter)]
    pub fn salt(&self) -> String { self.salt.clone() }

    #[wasm_bindgen(getter)]
    pub fn nonce_hex(&self) -> String {
        if self.success { bytes_to_hex(&self.nonce) } else { String::new() }
    }

    #[wasm_bindgen(getter)]
    pub fn new_recovery_key_hex(&self) -> String { self.new_recovery_key_hex.clone() }

    #[wasm_bindgen(getter)]
    pub fn recovery_encrypted_private_key_hex(&self) -> String {
        if self.success { bytes_to_hex(&self.recovery_encrypted_private_key) } else { String::new() }
    }

    #[wasm_bindgen(getter)]
    pub fn recovery_salt(&self) -> String { self.recovery_salt.clone() }

    #[wasm_bindgen(getter)]
    pub fn recovery_nonce_hex(&self) -> String {
        if self.success { bytes_to_hex(&self.recovery_nonce) } else { String::new() }
    }

    #[wasm_bindgen(getter)]
    pub fn error_message(&self) -> String { self.error_message.clone() }
}

// --- Generate recovery key for existing users ---

#[wasm_bindgen]
pub struct GeneratedRecoveryKey {
    success: bool,
    recovery_key_hex: String,
    recovery_encrypted_private_key: Vec<u8>,
    recovery_salt: String,
    recovery_nonce: Vec<u8>,
    error_message: String,
}

/// Generates a recovery key for an existing user who already has a
/// password-encrypted private key. Requires the current password.
#[wasm_bindgen]
pub fn generate_recovery_key_for_existing(
    password: &str,
    salt: &str,
    encrypted_key: &[u8],
    nonce_bytes: &[u8],
) -> GeneratedRecoveryKey {
    let err = |msg: String| GeneratedRecoveryKey {
        success: false,
        recovery_key_hex: String::new(),
        recovery_encrypted_private_key: vec![],
        recovery_salt: String::new(),
        recovery_nonce: vec![],
        error_message: msg,
    };

    if nonce_bytes.len() != 12 {
        return err(format!("Nonce must be 12 bytes, got {}", nonce_bytes.len()));
    }
    if encrypted_key.len() != 48 {
        return err(format!("Encrypted key must be 48 bytes, got {}", encrypted_key.len()));
    }

    // Decrypt with current password
    let encryption_key = match get_key_encryption_key(password, salt) {
        Ok(k) => k,
        Err(e) => return err(e),
    };
    let key = GenericArray::from_slice(&encryption_key);
    let cipher = Aes256Gcm::new(key);
    let nonce = Nonce::from_slice(nonce_bytes);

    let mut private_key_bytes = match cipher.decrypt(nonce, encrypted_key) {
        Ok(decrypted) => decrypted,
        Err(_) => {
            let mut ek = encryption_key;
            ek.zeroize();
            return err("Current password is incorrect.".to_string());
        }
    };

    // Zeroize KEK
    let mut ek = encryption_key;
    ek.zeroize();

    // Generate recovery key and encrypt
    use x25519_dalek::StaticSecret;
    let recovery_secret = StaticSecret::random_from_rng(OsRng);
    let recovery_key_hex = bytes_to_hex(&recovery_secret.to_bytes());

    let recovery_salt = SaltString::generate(&mut OsRng);
    let recovery_kek = match get_key_encryption_key(&recovery_key_hex, recovery_salt.as_str()) {
        Ok(k) => k,
        Err(e) => {
            private_key_bytes.zeroize();
            return err(e);
        }
    };
    let rk = GenericArray::from_slice(&recovery_kek);
    let recovery_cipher = Aes256Gcm::new(rk);
    let recovery_nonce = generate_nonce();

    let recovery_ct = match recovery_cipher.encrypt(&recovery_nonce, private_key_bytes.as_ref()) {
        Ok(ct) => ct,
        Err(_) => {
            private_key_bytes.zeroize();
            let mut rk2 = recovery_kek;
            rk2.zeroize();
            return err("Failed to encrypt private key with recovery key.".to_string());
        }
    };

    // Zeroize key material
    private_key_bytes.zeroize();
    let mut rk2 = recovery_kek;
    rk2.zeroize();

    GeneratedRecoveryKey {
        success: true,
        recovery_key_hex,
        recovery_encrypted_private_key: recovery_ct,
        recovery_salt: recovery_salt.as_str().to_string(),
        recovery_nonce: recovery_nonce.to_vec(),
        error_message: String::new(),
    }
}

#[wasm_bindgen]
impl GeneratedRecoveryKey {
    #[wasm_bindgen(getter)]
    pub fn success(&self) -> bool { self.success }

    #[wasm_bindgen(getter)]
    pub fn recovery_key_hex(&self) -> String { self.recovery_key_hex.clone() }

    #[wasm_bindgen(getter)]
    pub fn recovery_encrypted_private_key_hex(&self) -> String {
        if self.success { bytes_to_hex(&self.recovery_encrypted_private_key) } else { String::new() }
    }

    #[wasm_bindgen(getter)]
    pub fn recovery_salt(&self) -> String { self.recovery_salt.clone() }

    #[wasm_bindgen(getter)]
    pub fn recovery_nonce_hex(&self) -> String {
        if self.success { bytes_to_hex(&self.recovery_nonce) } else { String::new() }
    }

    #[wasm_bindgen(getter)]
    pub fn error_message(&self) -> String { self.error_message.clone() }
}
