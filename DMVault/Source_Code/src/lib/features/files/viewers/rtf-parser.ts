export interface RtfRun {
	text: string;
	bold: boolean;
	italic: boolean;
	underline: boolean;
}

export interface RtfParagraph {
	runs: RtfRun[];
}

export interface RtfDocument {
	paragraphs: RtfParagraph[];
	hasEmbeddedObjects: boolean;
}

interface RtfGroupState {
	bold: boolean;
	italic: boolean;
	underline: boolean;
	uc: number;
	skip: boolean;
}

const IGNORABLE_DESTINATIONS: ReadonlySet<string> = new Set([
	'fonttbl',
	'colortbl',
	'stylesheet',
	'info',
	'header',
	'footer',
	'headerl',
	'headerr',
	'headerf',
	'footerl',
	'footerr',
	'footerf',
	'pict',
	'object',
	'listtable',
	'listoverridetable',
	'revtbl',
	'rsidtbl',
	'mmathPr',
	'generator',
	'themedata',
	'colorschememapping',
	'datastore',
	'latentstyles',
	'fldinst',
	'xmlopen',
	'bkmkstart',
	'bkmkend'
]);

// Explicit Windows-1252 0x80..0x9F table so decoding is identical across Node ICU builds and browsers.
const WIN1252_HIGH_CONTROLS: Readonly<Record<number, string>> = {
	0x80: '\u20ac',
	0x82: '\u201a',
	0x83: '\u0192',
	0x84: '\u201e',
	0x85: '\u2026',
	0x86: '\u2020',
	0x87: '\u2021',
	0x88: '\u02c6',
	0x89: '\u2030',
	0x8a: '\u0160',
	0x8b: '\u2039',
	0x8c: '\u0152',
	0x8e: '\u017d',
	0x91: '\u2018',
	0x92: '\u2019',
	0x93: '\u201c',
	0x94: '\u201d',
	0x95: '\u2022',
	0x96: '\u2013',
	0x97: '\u2014',
	0x98: '\u02dc',
	0x99: '\u2122',
	0x9a: '\u0161',
	0x9b: '\u203a',
	0x9c: '\u0153',
	0x9e: '\u017e',
	0x9f: '\u0178'
};

function decodeWindows1252Byte(byte: number): string {
	return WIN1252_HIGH_CONTROLS[byte] ?? String.fromCharCode(byte);
}

/**
 * Parses RTF markup into structured paragraphs and styled runs so Svelte can
 * render text cleanly via auto-escaped expressions without `{@html}`.
 */
export function parseRtf(input: string): RtfDocument {
	const stack: RtfGroupState[] = [
		{ bold: false, italic: false, underline: false, uc: 1, skip: false }
	];
	const paragraphs: RtfParagraph[] = [{ runs: [] }];
	let hasEmbeddedObjects = false;
	let skipFallbackChars = 0;

	const current = () => stack[stack.length - 1];

	const appendText = (text: string) => {
		if (!text || current().skip) return;
		const para = paragraphs[paragraphs.length - 1];
		const state = current();
		const prev = para.runs[para.runs.length - 1];
		if (
			prev &&
			prev.bold === state.bold &&
			prev.italic === state.italic &&
			prev.underline === state.underline
		) {
			prev.text += text;
			return;
		}
		para.runs.push({
			text,
			bold: state.bold,
			italic: state.italic,
			underline: state.underline
		});
	};

	const pushParagraph = () => {
		if (current().skip) return;
		paragraphs.push({ runs: [] });
	};

	let i = 0;
	const len = input.length;

	while (i < len) {
		const ch = input[i];

		if (ch === '{') {
			skipFallbackChars = 0;
			stack.push({ ...current() });
			i++;
			continue;
		}

		if (ch === '}') {
			skipFallbackChars = 0;
			if (stack.length > 1) stack.pop();
			i++;
			continue;
		}

		if (ch === '\r' || ch === '\n') {
			i++;
			continue;
		}

		if (ch === '\\') {
			i++;
			if (i >= len) break;
			const next = input[i];

			if (next === '\\' || next === '{' || next === '}') {
				if (skipFallbackChars > 0) {
					skipFallbackChars--;
				} else {
					appendText(next);
				}
				i++;
				continue;
			}

			if (next === '*') {
				current().skip = true;
				i++;
				continue;
			}

			if (next === '~') {
				skipFallbackChars = 0;
				appendText('\u00a0');
				i++;
				continue;
			}

			if (next === '-') {
				i++;
				continue;
			}

			if (next === '_') {
				skipFallbackChars = 0;
				appendText('-');
				i++;
				continue;
			}

			if (next === '\r' || next === '\n') {
				pushParagraph();
				i++;
				continue;
			}

			if (next === "'") {
				const hex = input.slice(i + 1, i + 3);
				if (/^[0-9a-fA-F]{2}$/.test(hex)) {
					if (skipFallbackChars > 0) {
						skipFallbackChars--;
					} else {
						appendText(decodeWindows1252Byte(Number.parseInt(hex, 16)));
					}
					i += 3;
					continue;
				}
				i++;
				continue;
			}

			let word = '';
			while (i < len && /[a-zA-Z]/.test(input[i])) {
				word += input[i];
				i++;
			}

			let paramStr = '';
			if (i < len && (input[i] === '-' || /\d/.test(input[i]))) {
				if (input[i] === '-') {
					paramStr += '-';
					i++;
				}
				while (i < len && /\d/.test(input[i])) {
					paramStr += input[i];
					i++;
				}
			}

			if (i < len && input[i] === ' ') {
				i++;
			}

			if (!word) {
				i++;
				continue;
			}

			const param = paramStr ? Number.parseInt(paramStr, 10) : null;

			if (word === 'pict' || word === 'object') {
				hasEmbeddedObjects = true;
			}

			if (IGNORABLE_DESTINATIONS.has(word)) {
				current().skip = true;
				continue;
			}

			if (current().skip) continue;

			switch (word) {
				case 'par':
				case 'line':
					skipFallbackChars = 0;
					pushParagraph();
					break;
				case 'tab':
					skipFallbackChars = 0;
					appendText('\t');
					break;
				case 'emdash':
					appendText('\u2014');
					break;
				case 'endash':
					appendText('\u2013');
					break;
				case 'lquote':
					appendText('\u2018');
					break;
				case 'rquote':
					appendText('\u2019');
					break;
				case 'ldblquote':
					appendText('\u201c');
					break;
				case 'rdblquote':
					appendText('\u201d');
					break;
				case 'bullet':
					appendText('\u2022');
					break;
				case 'b':
					current().bold = param !== 0;
					break;
				case 'i':
					current().italic = param !== 0;
					break;
				case 'ul':
					current().underline = param !== 0;
					break;
				case 'ulnone':
					current().underline = false;
					break;
				case 'plain':
					current().bold = false;
					current().italic = false;
					current().underline = false;
					break;
				case 'uc':
					if (param !== null && param >= 0) current().uc = param;
					break;
				case 'u':
					if (param !== null) {
						const codeUnit = param < 0 ? param + 65536 : param;
						appendText(String.fromCharCode(codeUnit));
						skipFallbackChars = current().uc;
					}
					break;
			}
			continue;
		}

		if (skipFallbackChars > 0) {
			skipFallbackChars--;
			i++;
			continue;
		}

		appendText(ch);
		i++;
	}

	while (
		paragraphs.length > 1 &&
		paragraphs[paragraphs.length - 1].runs.every((r) => r.text.trim() === '')
	) {
		paragraphs.pop();
	}

	return { paragraphs, hasEmbeddedObjects };
}
