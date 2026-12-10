import { describe, expect, it } from 'vitest';
import { parsePhone } from './utils';

describe('parsePhone', () => {
	it('parses null, undefined, or empty phone numbers to default dialCode +63', () => {
		expect(parsePhone(null)).toEqual({ dialCode: '+63', localNumber: '' });
		expect(parsePhone(undefined)).toEqual({ dialCode: '+63', localNumber: '' });
		expect(parsePhone('')).toEqual({ dialCode: '+63', localNumber: '' });
	});

	it('parses Philippine phone numbers (+63)', () => {
		expect(parsePhone('+63 917 555 0101')).toEqual({
			dialCode: '+63',
			localNumber: '917 555 0101'
		});
	});

	it('parses US phone numbers (+1)', () => {
		expect(parsePhone('+1 (555) 019-2834')).toEqual({
			dialCode: '+1',
			localNumber: '(555) 019-2834'
		});
	});

	it('parses UK phone numbers (+44)', () => {
		expect(parsePhone('+44 7911 123456')).toEqual({
			dialCode: '+44',
			localNumber: '7911 123456'
		});
	});

	it('defaults dialCode to +63 if no known country prefix matches', () => {
		expect(parsePhone('917 555 0101')).toEqual({
			dialCode: '+63',
			localNumber: '917 555 0101'
		});
	});
});
