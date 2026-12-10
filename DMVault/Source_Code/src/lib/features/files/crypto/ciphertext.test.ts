import { describe, expect, it } from 'vitest';
import { normalizeDownloadedCiphertext, toBinaryCiphertext } from './ciphertext';

describe('ciphertext handling', () => {
	it('converts WASM number arrays to binary bytes before upload', () => {
		const ciphertext = toBinaryCiphertext([0, 10, 255]);

		expect(ciphertext).toEqual(new Uint8Array([0, 10, 255]));
		expect(ciphertext).toBeInstanceOf(Uint8Array);
	});

	it('recovers legacy comma-delimited ciphertext', () => {
		const source = Uint8Array.from({ length: 16 }, (_, index) => index);
		const legacy = new TextEncoder().encode(source.join(','));

		expect(normalizeDownloadedCiphertext(legacy, 0)).toEqual(source);
	});

	it('rejects a malformed ciphertext payload', () => {
		const malformed = new TextEncoder().encode('{"message":"Object not found"}');

		expect(() => normalizeDownloadedCiphertext(malformed, 4)).toThrow('invalid length');
	});
});
