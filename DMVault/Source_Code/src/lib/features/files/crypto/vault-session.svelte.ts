/**
 * Global reactive vault session status.
 *
 * The authoritative unlock flag lives inside WASM linear memory
 * (rust/src/vault.rs) - JS never sees the key, only this boolean mirror.
 * `./vault` writes through at every session boundary (password unlock,
 * auto-unlock after key bootstrap, lock on logout), so any component -
 * e.g. the sidebar encryption card - can react to transitions from
 * anywhere in the app.
 *
 * SSR-safe: `unlock_vault` only runs in the browser, so the flag can never
 * become `true` on the server (no cross-request state leakage).
 */
class VaultSessionState {
	/** Whether the vault currently holds the decrypted private key. */
	unlocked = $state(false);
}

export const vaultSession = new VaultSessionState();
