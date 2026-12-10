export interface ZipEntry {
	path: string;
	isDirectory: boolean;
	uncompressedSize: number;
	compressedSize: number;
	modifiedAt: Date | null;
}

export interface ZipDirectoryListing {
	entries: ZipEntry[];
	totalCount: number;
	totalUncompressedBytes: number;
	totalCompressedBytes: number;
	truncated: boolean;
}

export const MAX_ZIP_ENTRIES = 5_000;

const EOCD_SIG = 0x06054b50;
const ZIP64_EOCD_LOCATOR_SIG = 0x07064b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const CD_HEADER_SIG = 0x02014b50;
const EOCD_MIN_LEN = 22;
const MAX_EOCD_SCAN = 65_557;
const UTF8_FLAG = 0x0800;

const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
const latin1Decoder = new TextDecoder('windows-1252', { fatal: false });

function readUint64(view: DataView, offset: number): number {
	const lo = view.getUint32(offset, true);
	const hi = view.getUint32(offset + 4, true);
	return hi * 0x1_0000_0000 + lo;
}

function decodeDosDateTime(dosTime: number, dosDate: number): Date | null {
	if (dosDate === 0 && dosTime === 0) return null;
	const second = (dosTime & 0x1f) * 2;
	const minute = (dosTime >> 5) & 0x3f;
	const hour = (dosTime >> 11) & 0x1f;
	const day = dosDate & 0x1f;
	const month = (dosDate >> 5) & 0x0f;
	const year = ((dosDate >> 9) & 0x7f) + 1980;
	if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
		return null;
	}
	return new Date(year, month - 1, day, hour, minute, second);
}

function parseZip64Extra(
	bytes: Uint8Array,
	extraOffset: number,
	extraLen: number,
	needUncompressed: boolean,
	needCompressed: boolean
): { uncompressed?: number; compressed?: number } {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let pos = extraOffset;
	const end = Math.min(bytes.length, extraOffset + extraLen);

	while (pos + 4 <= end) {
		const headerId = view.getUint16(pos, true);
		const dataSize = view.getUint16(pos + 2, true);
		const dataStart = pos + 4;
		if (dataStart + dataSize > end) break;

		if (headerId === 0x0001) {
			let cursor = dataStart;
			const result: { uncompressed?: number; compressed?: number } = {};
			if (needUncompressed && cursor + 8 <= dataStart + dataSize) {
				result.uncompressed = readUint64(view, cursor);
				cursor += 8;
			}
			if (needCompressed && cursor + 8 <= dataStart + dataSize) {
				result.compressed = readUint64(view, cursor);
			}
			return result;
		}
		pos = dataStart + dataSize;
	}
	return {};
}

/**
 * Reads only the ZIP Central Directory headers without decompressing any payload,
 * making directory inspection immune to zip-bomb decompression attacks.
 */
export function parseZipDirectory(bytes: Uint8Array): ZipDirectoryListing {
	if (bytes.length < EOCD_MIN_LEN) {
		throw new Error('Archive is too small to be a valid ZIP file.');
	}

	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const minOffset = Math.max(0, bytes.length - MAX_EOCD_SCAN);
	let eocdOffset = -1;

	for (let i = bytes.length - EOCD_MIN_LEN; i >= minOffset; i--) {
		if (view.getUint32(i, true) === EOCD_SIG) {
			const commentLen = view.getUint16(i + 20, true);
			if (i + EOCD_MIN_LEN + commentLen === bytes.length) {
				eocdOffset = i;
				break;
			}
		}
	}

	if (eocdOffset === -1) {
		throw new Error('Could not find ZIP End-of-Central-Directory record.');
	}

	let totalEntries = view.getUint16(eocdOffset + 10, true);
	let cdSize = view.getUint32(eocdOffset + 12, true);
	let cdOffset = view.getUint32(eocdOffset + 16, true);

	if (
		(totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) &&
		eocdOffset >= 20
	) {
		const locatorOffset = eocdOffset - 20;
		if (view.getUint32(locatorOffset, true) === ZIP64_EOCD_LOCATOR_SIG) {
			const zip64EocdOffset = readUint64(view, locatorOffset + 8);
			if (
				zip64EocdOffset + 56 <= bytes.length &&
				view.getUint32(zip64EocdOffset, true) === ZIP64_EOCD_SIG
			) {
				totalEntries = readUint64(view, zip64EocdOffset + 32);
				cdSize = readUint64(view, zip64EocdOffset + 40);
				cdOffset = readUint64(view, zip64EocdOffset + 48);
			}
		}
	}

	if (cdOffset + cdSize > bytes.length) {
		throw new Error('ZIP Central Directory extends past end of file.');
	}

	const entries: ZipEntry[] = [];
	let cursor = cdOffset;
	const cdEnd = cdOffset + cdSize;
	let parsedCount = 0;
	let totalUncompressedBytes = 0;
	let totalCompressedBytes = 0;
	let truncated = false;

	while (cursor + 46 <= cdEnd) {
		if (view.getUint32(cursor, true) !== CD_HEADER_SIG) {
			throw new Error('Invalid ZIP Central Directory entry signature.');
		}

		const flags = view.getUint16(cursor + 8, true);
		const modTime = view.getUint16(cursor + 12, true);
		const modDate = view.getUint16(cursor + 14, true);
		let compressedSize = view.getUint32(cursor + 20, true);
		let uncompressedSize = view.getUint32(cursor + 24, true);
		const nameLen = view.getUint16(cursor + 28, true);
		const extraLen = view.getUint16(cursor + 30, true);
		const commentLen = view.getUint16(cursor + 32, true);

		const nameStart = cursor + 46;
		const extraStart = nameStart + nameLen;
		const nextCursor = extraStart + extraLen + commentLen;
		if (nextCursor > cdEnd) {
			throw new Error('ZIP Central Directory entry is truncated.');
		}

		if (uncompressedSize === 0xffffffff || compressedSize === 0xffffffff) {
			const z64 = parseZip64Extra(
				bytes,
				extraStart,
				extraLen,
				uncompressedSize === 0xffffffff,
				compressedSize === 0xffffffff
			);
			if (z64.uncompressed !== undefined) uncompressedSize = z64.uncompressed;
			if (z64.compressed !== undefined) compressedSize = z64.compressed;
		}

		parsedCount++;
		totalUncompressedBytes += uncompressedSize;
		totalCompressedBytes += compressedSize;

		if (entries.length < MAX_ZIP_ENTRIES) {
			const nameBytes = bytes.subarray(nameStart, extraStart);
			const path = (flags & UTF8_FLAG ? utf8Decoder : latin1Decoder).decode(nameBytes);
			entries.push({
				path,
				isDirectory: path.endsWith('/'),
				uncompressedSize,
				compressedSize,
				modifiedAt: decodeDosDateTime(modTime, modDate)
			});
		} else {
			truncated = true;
		}

		cursor = nextCursor;
	}

	return {
		entries,
		totalCount: Math.max(parsedCount, totalEntries),
		totalUncompressedBytes,
		totalCompressedBytes,
		truncated
	};
}
