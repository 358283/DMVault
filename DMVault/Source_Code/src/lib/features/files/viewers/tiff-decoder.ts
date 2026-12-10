import type { IFD } from 'utif2/UTIF';

export const MAX_TIFF_PAGES = 100;
export const MAX_TIFF_PIXELS = 50_000_000;

export interface DecodedTiffPage {
	width: number;
	height: number;
	rgba: Uint8ClampedArray;
}

export interface TiffDocument {
	pageCount: number;
	truncatedPages: boolean;
	decodePage: (index: number) => DecodedTiffPage;
}

export async function decodeTiffDocument(blob: Blob): Promise<TiffDocument> {
	const utifModule = await import('utif2');
	const UTIF = ((utifModule as unknown as { default?: typeof import('utif2/UTIF') }).default ??
		utifModule) as typeof import('utif2/UTIF');

	const buffer = await blob.arrayBuffer();
	const allIfds: IFD[] = UTIF.decode(buffer);
	if (allIfds.length === 0) {
		throw new Error('Could not find any image frames in this TIFF file.');
	}

	const truncatedPages = allIfds.length > MAX_TIFF_PAGES;
	const ifds = truncatedPages ? allIfds.slice(0, MAX_TIFF_PAGES) : allIfds;

	return {
		pageCount: ifds.length,
		truncatedPages,
		decodePage(index: number): DecodedTiffPage {
			const ifd = ifds[index];
			if (!ifd) {
				throw new Error(`TIFF page ${index + 1} does not exist.`);
			}
			UTIF.decodeImage(buffer, ifd);
			if (!ifd.width || !ifd.height || ifd.width * ifd.height > MAX_TIFF_PIXELS) {
				throw new Error('TIFF image dimensions exceed the safe rendering limit.');
			}
			const rgba = UTIF.toRGBA8(ifd);
			const clamped = new Uint8ClampedArray(rgba.byteLength);
			clamped.set(rgba);
			return {
				width: ifd.width,
				height: ifd.height,
				rgba: clamped
			};
		}
	};
}
