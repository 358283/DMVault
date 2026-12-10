import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { parseZipDirectory } from './zip-directory';

describe('parseZipDirectory', () => {
	it('parses directory and file entries with UTF-8 names and accurate totals', () => {
		const archive = zipSync({
			'docs/': new Uint8Array(0),
			'docs/specification.txt': strToU8('Patent claim 1: a secure vault.'),
			'docs/résumé-日本語.csv': strToU8('id,name\n1,Alice\n2,Bob\n')
		});

		const listing = parseZipDirectory(archive);
		expect(listing.truncated).toBe(false);
		expect(listing.totalCount).toBe(3);
		expect(listing.entries).toHaveLength(3);

		const dir = listing.entries.find((e) => e.path === 'docs/');
		expect(dir?.isDirectory).toBe(true);
		expect(dir?.uncompressedSize).toBe(0);

		const spec = listing.entries.find((e) => e.path === 'docs/specification.txt');
		expect(spec?.isDirectory).toBe(false);
		expect(spec?.uncompressedSize).toBe(strToU8('Patent claim 1: a secure vault.').byteLength);

		const utf8Entry = listing.entries.find((e) => e.path === 'docs/résumé-日本語.csv');
		expect(utf8Entry).toBeDefined();
		expect(listing.totalUncompressedBytes).toBe(
			strToU8('Patent claim 1: a secure vault.').byteLength +
				strToU8('id,name\n1,Alice\n2,Bob\n').byteLength
		);
	});

	it('rejects buffers that are too short or missing EOCD signature', () => {
		expect(() => parseZipDirectory(new Uint8Array([1, 2, 3]))).toThrow(/too small/i);
		expect(() => parseZipDirectory(new Uint8Array(64))).toThrow(/End-of-Central-Directory/i);
	});
});
