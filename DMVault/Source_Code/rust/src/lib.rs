use wasm_bindgen::prelude::*;
use argon2::{Argon2, Algorithm, Version, Params};
use aes_gcm::{
    Aes256Gcm, aead::{AeadCore, OsRng, generic_array::GenericArray, consts::U12}
};
use sha2::{Sha256, Digest};
use zeroize::Zeroize;

pub mod masterkey_generator;
pub mod masterkey_decryptor;
pub mod encrypt_file;
pub mod decrypt_file;
pub mod block_signature;
pub mod vault;


pub type Nonce = GenericArray<u8, U12>;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = console)]
    pub fn log(s: &str);
}

/// Derives a 32-byte Key Encryption Key (KEK) using Argon2id.
///
/// The pepper is injected at build time via the `DMVAULT_PEPPER` environment
/// variable. If the pepper is not set at build time, this function returns
/// an error instead of silently falling back to a weaker configuration.
///
/// # Errors
/// Returns `Err` if `DMVAULT_PEPPER` was not set at build time.
pub fn get_key_encryption_key(input: &str, salt: &str) -> Result<Vec<u8>, String> {
    let pepper = get_pepper()?;

    let mut input_with_pepper = input.as_bytes().to_vec();
    input_with_pepper.extend_from_slice(&pepper);

    let params = Params::new(
        65536,   // 64 MB memory cost
        3,       // 3 iterations
        1,       // 1 degree of parallelism
        Some(32) // 32 bytes output
    ).expect("Invalid Argon2 params");

    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);

    let mut derived_key = vec![0u8; 32];
    argon2
        .hash_password_into(&input_with_pepper, salt.as_bytes(), &mut derived_key)
        .expect("Failed to hash password");

    // Zeroize the peppered input — it contains sensitive key material
    input_with_pepper.zeroize();

    Ok(derived_key)
}

/// Returns the pepper bytes from the `DMVAULT_PEPPER` build-time environment
/// variable. Returns an error if the pepper was not set at build time.
///
/// # Build-time setup
/// - **Local dev**: Set `DMVAULT_PEPPER` in `.env` or your shell before running
///   `npm run build:wasm` or `npm run build:wasm-dev`
/// - **Production**: Set `DMVAULT_PEPPER` in Vercel environment variables
fn get_pepper() -> Result<Vec<u8>, String> {
    option_env!("DMVAULT_PEPPER")
        .map(|s| s.as_bytes().to_vec())
        .ok_or_else(|| {
            "DMVAULT_PEPPER is not set. \
             Set it in .env (local) or Vercel env vars (production) \
             before building the WASM module."
                .to_string()
        })
}

/// Computes SHA-256 hash of the given data, returned as hex string.
#[wasm_bindgen]
pub fn hash_file(data: &[u8]) -> String {

    let mut hasher = Sha256::new();
    hasher.update(data);
    bytes_to_hex(&hasher.finalize())
}

pub fn bytes_to_hex(data: &[u8]) -> String {
    data.iter().map(|b| format!("{:02x}", b)).collect()
}

pub fn hex_to_bytes(hex: &str) -> Result<Vec<u8>, String> {
    if hex.len() % 2 != 0 {
        return Err("Invalid hex string length".to_string());
    }

    (0..hex.len())
        .step_by(2)
        .map(|i| {
            u8::from_str_radix(&hex[i..i + 2], 16)
                .map_err(|_| format!("Invalid hex character at position {}", i))
        })
        .collect()
}

/// Generates a cryptographically secure 12-byte nonce for AES-256-GCM.
pub fn generate_nonce() -> Nonce {
    Aes256Gcm::generate_nonce(&mut OsRng)
}

#[wasm_bindgen]
pub fn master_key_bytes_to_hex(input: &str, salt: &str) -> Result<String, String> {
    let key = get_key_encryption_key(input, salt)?;
    Ok(bytes_to_hex(&key))
}

#[wasm_bindgen]
pub fn generate_nonce_hex() -> String {
    let nonce = generate_nonce();
    bytes_to_hex(nonce.as_slice())
}
