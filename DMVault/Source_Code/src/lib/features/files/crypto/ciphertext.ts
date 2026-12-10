const AES_GCM_TAG_BYTES = 16;
const LEGACY_CIPHERTEXT_PATTERN = /^(?:0|[1-9]\d{0,2})(?:,(?:0|[1-9]\d{0,2}))*$/;

export function toBinaryCiphertext(data: Uint8Array | number[]): Uint8Array {
	return Uint8Array.from(data);
}

/**
 * Older clients passed serde-wasm-bindgen's number array straight to fetch,
 * which serialized it as comma-separated decimal text. Decode only that exact
 * representation so legacy blobs remain readable without accepting arbitrary
 * text as ciphertext.
 */
export function normalizeDownloadedCiphertext(
	downloaded: Uint8Array,
	plaintextSize: number
): Uint8Array {
	const expectedLength = plaintextSize + AES_GCM_TAG_BYTES;
	if (downloaded.byteLength === expectedLength) return downloaded;

	const serialized = new TextDecoder().decode(downloaded);
	if (!LEGACY_CIPHERTEXT_PATTERN.test(serialized)) {
		throw new Error(
			`Downloaded ciphertext has an invalid length (${downloaded.byteLength}; expected ${expectedLength}).`
		);
	}

	const values = serialized.split(',').map(Number);
	if (values.length !== expectedLength || values.some((value) => value > 255)) {
		throw new Error(
			`Downloaded ciphertext has an invalid length (${downloaded.byteLength}; expected ${expectedLength}).`
		);
	}

	return Uint8Array.from(values);
}
