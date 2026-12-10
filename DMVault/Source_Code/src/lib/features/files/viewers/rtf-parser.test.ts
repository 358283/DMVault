import { describe, expect, it } from 'vitest';
import { parseRtf } from './rtf-parser';

describe('parseRtf', () => {
	it('parses paragraphs, inline styles, and escaped symbols', () => {
		const rtf = String.raw`{\rtf1\ansi{\fonttbl{\f0 Arial;}}{\colortbl;\red0\green0\blue0;}\b Claim 1\b0 : A \i method\i0  for \ul secure\ulnone  storage.\par Line two with \{braces\} & \\slash.}`;
		const doc = parseRtf(rtf);

		expect(doc.hasEmbeddedObjects).toBe(false);
		expect(doc.paragraphs).toHaveLength(2);

		const firstText = doc.paragraphs[0].runs.map((r) => r.text).join('');
		expect(firstText).toBe('Claim 1: A method for secure storage.');
		expect(doc.paragraphs[0].runs.find((r) => r.text === 'Claim 1')?.bold).toBe(true);
		expect(doc.paragraphs[0].runs.find((r) => r.text === 'method')?.italic).toBe(true);
		expect(doc.paragraphs[0].runs.find((r) => r.text === 'secure')?.underline).toBe(true);

		const secondText = doc.paragraphs[1].runs.map((r) => r.text).join('');
		expect(secondText).toBe('Line two with {braces} & \\slash.');
	});

	it('decodes Unicode escapes with fallback skipping and Windows-1252 hex escapes', () => {
		const rtf = String.raw`{\rtf1\ansi\uc1 Cafe\u233? and \'93quoted\'94\par}`;
		const doc = parseRtf(rtf);
		const text = doc.paragraphs[0].runs.map((r) => r.text).join('');
		expect(text).toBe('Cafeé and “quoted”');
	});

	it('strips metadata destinations and flags embedded pict/object payloads', () => {
		const rtf = String.raw`{\rtf1{\*\generator Test}{\info{\author Secret}}{\pict\pngblip 89504e47}Visible body text}`;
		const doc = parseRtf(rtf);
		expect(doc.hasEmbeddedObjects).toBe(true);
		expect(doc.paragraphs).toHaveLength(1);
		expect(doc.paragraphs[0].runs.map((r) => r.text).join('')).toBe('Visible body text');
	});
});
