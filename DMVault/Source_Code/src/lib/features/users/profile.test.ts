import { describe, expect, it } from 'vitest';
import {
	buildUserEditData,
	canGovernStatus,
	canGovernTarget,
	combineUserPhone,
	computeUserChanges,
	editDataToPayload,
	formatRelativeTime,
	groupUserActivity,
	isCaseBearingRole,
	isUserEditDirty,
	isValidUserPhone,
	parseUserPhone,
	roleGovernanceDenial,
	validateUserEditData,
	validateUserField
} from './profile';
import {
	effectivePermissionMap,
	groupEffectivePermissions,
	type EffectivePermission,
	type UserActivityEntry,
	type UserEditData,
	type UserProfileDetail
} from './types';

function makeDetail(overrides: Partial<UserProfileDetail> = {}): UserProfileDetail {
	return {
		user_id: 'a0786095-0098-49ec-b87e-16de9116b7b7',
		role: 'Patent Team',
		first_name: 'Maria',
		middle_name: null,
		last_name: 'Dela Cruz',
		is_active: true,
		contact_number: '+63 912 345 6789',
		address: null,
		created_at: '2026-01-15T08:00:00Z',
		email: 'maria@dmv.ph',
		has_secret: true,
		effective_permissions: [],
		...overrides
	};
}

function makeEditData(overrides: Partial<UserEditData> = {}): UserEditData {
	return {
		first_name: 'Maria',
		last_name: 'Dela Cruz',
		middle_name: '',
		role: 'Patent Team',
		contact_number: '+63 912 345 6789',
		address: '',
		is_active: true,
		...overrides
	};
}

function makeEntry(overrides: Partial<UserActivityEntry> = {}): UserActivityEntry {
	return {
		log_id: crypto.randomUUID(),
		event_type: 'Logged In',
		details: 'logged in successfully',
		severity_level: 'neutral',
		ip_address: '127.0.0.1',
		timestamp: new Date().toISOString(),
		...overrides
	};
}

describe('parseUserPhone', () => {
	it('defaults to +63 for null/empty values', () => {
		expect(parseUserPhone(null)).toEqual({ dialCode: '+63', localNumber: '' });
		expect(parseUserPhone(undefined)).toEqual({ dialCode: '+63', localNumber: '' });
		expect(parseUserPhone('')).toEqual({ dialCode: '+63', localNumber: '' });
	});

	it('splits a Philippine number', () => {
		expect(parseUserPhone('+63 912 345 6789')).toEqual({
			dialCode: '+63',
			localNumber: '912 345 6789'
		});
	});

	it('splits a US number', () => {
		expect(parseUserPhone('+1 (555) 019-2834')).toEqual({
			dialCode: '+1',
			localNumber: '(555) 019-2834'
		});
	});

	it('prefers the longest matching dial code', () => {
		// +1 must not shadow a longer +1xxx code when one exists in the data
		const parsed = parseUserPhone('+63 917 555 0101');
		expect(parsed.dialCode).toBe('+63');
	});

	it('falls back to +63 with the whole string for unknown prefixes', () => {
		expect(parseUserPhone('912 345 6789')).toEqual({
			dialCode: '+63',
			localNumber: '912 345 6789'
		});
	});
});

describe('combineUserPhone', () => {
	it('returns empty string when the local part is blank', () => {
		expect(combineUserPhone('+63', '')).toBe('');
		expect(combineUserPhone('+63', '   ')).toBe('');
	});

	it('combines dial code and local number', () => {
		expect(combineUserPhone('+63', '912 345 6789')).toBe('+63 912 345 6789');
	});
});

describe('isValidUserPhone', () => {
	it('allows empty values (field is nullable)', () => {
		expect(isValidUserPhone('+63', '')).toBe(true);
	});

	it('accepts the correct digit count for +63', () => {
		expect(isValidUserPhone('+63', '912 345 6789')).toBe(true);
	});

	it('rejects the wrong digit count', () => {
		expect(isValidUserPhone('+63', '912 345')).toBe(false);
	});

	it('rejects non-digit local numbers', () => {
		expect(isValidUserPhone('+63', 'abc def ghij')).toBe(false);
	});
});

describe('buildUserEditData', () => {
	it('maps the profile null-safely', () => {
		const data = buildUserEditData(makeDetail({ middle_name: null, address: null }));
		expect(data).toEqual({
			first_name: 'Maria',
			last_name: 'Dela Cruz',
			middle_name: '',
			role: 'Patent Team',
			contact_number: '+63 912 345 6789',
			address: '',
			is_active: true
		});
	});
});

describe('editDataToPayload', () => {
	it('converts empty strings to null for nullable fields', () => {
		const payload = editDataToPayload(makeEditData({ middle_name: '', address: ' ' }));
		expect(payload.middle_name).toBeNull();
		expect(payload.address).toBeNull();
		expect(payload.first_name).toBe('Maria');
	});

	it('throws on invalid data (server rejects anyway)', () => {
		expect(() => editDataToPayload(makeEditData({ first_name: '' }))).toThrow();
	});
});

describe('validateUserField', () => {
	it('flags a missing first name', () => {
		expect(validateUserField('first_name', makeEditData({ first_name: '' }))).toBe(
			'First name is required'
		);
	});

	it('passes valid values', () => {
		expect(validateUserField('first_name', makeEditData())).toBeNull();
	});

	it('flags a phone with the wrong country digit count', () => {
		const message = validateUserField('contact_number', makeEditData(), {
			dialCode: '+63',
			localNumber: '912'
		});
		expect(message).toBe('Phone number doesn’t match the selected country’s format');
	});
});

describe('validateUserEditData', () => {
	it('returns no errors for a valid form', () => {
		expect(validateUserEditData(makeEditData())).toEqual({});
	});

	it('collects field errors', () => {
		const errors = validateUserEditData(makeEditData({ first_name: '', last_name: '' }));
		expect(errors.first_name).toBe('First name is required');
		expect(errors.last_name).toBe('Last name is required');
	});

	it('includes the phone rule when parts are provided', () => {
		const errors = validateUserEditData(makeEditData(), {
			dialCode: '+63',
			localNumber: '1'
		});
		expect(errors.contact_number).toBeDefined();
	});
});

describe('computeUserChanges', () => {
	it('returns null when nothing changed', () => {
		expect(computeUserChanges(makeEditData(), makeEditData())).toBeNull();
	});

	it('labels changed fields with old/new values', () => {
		const changes = computeUserChanges(
			makeEditData(),
			makeEditData({ first_name: 'Ana', contact_number: '' })
		);
		expect(changes).toEqual({
			'First Name': { old: 'Maria', new: 'Ana' },
			'Contact Number': { old: '+63 912 345 6789', new: null }
		});
	});

	it('renders the status toggle as Active/Archived', () => {
		const changes = computeUserChanges(makeEditData(), makeEditData({ is_active: false }));
		expect(changes).toEqual({ 'Account Status': { old: 'Active', new: 'Archived' } });
	});
});

describe('isUserEditDirty', () => {
	it('is false for identical snapshots', () => {
		expect(isUserEditDirty(makeEditData(), makeEditData())).toBe(false);
	});

	it('is true when any field differs', () => {
		expect(isUserEditDirty(makeEditData(), makeEditData({ address: 'New address' }))).toBe(true);
	});
});

describe('canGovernTarget', () => {
	it('lets a System Admin govern a non-admin target', () => {
		expect(
			canGovernTarget(
				{ id: 'admin-1', role: 'System Admin', isRoot: false },
				{ id: 'user-2', role: 'Encoder' }
			)
		).toBe(true);
	});

	it('blocks a System Admin from governing another System Admin (D9)', () => {
		expect(
			canGovernTarget(
				{ id: 'admin-1', role: 'System Admin', isRoot: false },
				{ id: 'admin-2', role: 'System Admin' }
			)
		).toBe(false);
	});

	it('lets Root govern another System Admin', () => {
		expect(
			canGovernTarget(
				{ id: 'root-1', role: 'System Admin', isRoot: true },
				{ id: 'admin-2', role: 'System Admin' }
			)
		).toBe(true);
	});

	it('blocks self-governance even for Root', () => {
		expect(
			canGovernTarget(
				{ id: 'root-1', role: 'System Admin', isRoot: true },
				{ id: 'root-1', role: 'System Admin' }
			)
		).toBe(false);
	});

	it('blocks non-System-Admins from governing anyone', () => {
		expect(
			canGovernTarget(
				{ id: 'ua-1', role: 'User Admin', isRoot: false },
				{ id: 'user-2', role: 'Encoder' }
			)
		).toBe(false);
	});
});

describe('roleGovernanceDenial', () => {
	it('explains self-governance', () => {
		expect(
			roleGovernanceDenial(
				{ id: 'a', role: 'System Admin', isRoot: false },
				{ id: 'a', role: 'System Admin' }
			)
		).toBe('You cannot change your own role.');
	});

	it('explains System Admin immunity', () => {
		expect(
			roleGovernanceDenial(
				{ id: 'a', role: 'System Admin', isRoot: false },
				{ id: 'b', role: 'System Admin' }
			)
		).toBe("Only the Root account can change a System Admin's role.");
	});

	it('explains a non-admin denial', () => {
		expect(
			roleGovernanceDenial(
				{ id: 'a', role: 'User Admin', isRoot: false },
				{ id: 'b', role: 'Encoder' }
			)
		).toBe('Only System Admins can change user roles.');
	});
});

describe('canGovernStatus', () => {
	it('lets Root archive or delete another System Admin', () => {
		expect(
			canGovernStatus(
				{ id: 'root-1', role: 'System Admin', isRoot: true },
				{ id: 'admin-2', role: 'System Admin' }
			)
		).toBe(true);
	});

	it('blocks self-governance even for Root', () => {
		expect(
			canGovernStatus(
				{ id: 'root-1', role: 'System Admin', isRoot: true },
				{ id: 'root-1', role: 'System Admin' }
			)
		).toBe(false);
	});

	it('blocks any non-root actor from governing a System Admin', () => {
		expect(
			canGovernStatus(
				{ id: 'admin-1', role: 'System Admin', isRoot: false },
				{ id: 'admin-2', role: 'System Admin' }
			)
		).toBe(false);
	});

	it('lets any permitted actor govern a non-admin target', () => {
		// Unlike canGovernTarget, status/delete are not System-Admin-only.
		expect(
			canGovernStatus(
				{ id: 'ua-1', role: 'User Admin', isRoot: false },
				{ id: 'user-2', role: 'Encoder' }
			)
		).toBe(true);
		expect(
			canGovernStatus(
				{ id: 'admin-1', role: 'System Admin', isRoot: false },
				{ id: 'user-2', role: 'Encoder' }
			)
		).toBe(true);
	});

	it('blocks self-governance for non-admin actors too', () => {
		expect(
			canGovernStatus(
				{ id: 'ua-1', role: 'User Admin', isRoot: false },
				{ id: 'ua-1', role: 'User Admin' }
			)
		).toBe(false);
	});
});

describe('groupUserActivity', () => {
	it('buckets logins, key events, and document ops', () => {
		const login = makeEntry({ event_type: 'Logged In' });
		const keyEvent = makeEntry({ event_type: 'GENERATE_ENCRYPTION_KEYS' });
		const upload = makeEntry({ event_type: 'UPLOAD_FILE' });
		const other = makeEntry({ event_type: 'Edited Account' });
		const groups = groupUserActivity([login, keyEvent, upload, other]);

		expect(groups.lastLogin?.log_id).toBe(login.log_id);
		expect(groups.keyEvents).toHaveLength(1);
		expect(groups.documentOps).toHaveLength(1);
		expect(groups.all).toHaveLength(4);
	});

	it('returns null lastLogin when there are no logins', () => {
		expect(groupUserActivity([makeEntry({ event_type: 'Edited Account' })]).lastLogin).toBeNull();
	});
});

describe('isCaseBearingRole', () => {
	it('treats operational teams as case-bearing', () => {
		expect(isCaseBearingRole('Patent Team')).toBe(true);
		expect(isCaseBearingRole('TM Team')).toBe(true);
	});

	it('treats administrative roles as non-case-bearing', () => {
		expect(isCaseBearingRole('System Admin')).toBe(false);
		expect(isCaseBearingRole('User Admin')).toBe(false);
	});
});

describe('effective permission helpers', () => {
	const grants: EffectivePermission[] = [
		{ key: 'files.view', label: 'View Files', category: 'Files', source: 'role' },
		{ key: 'files.upload', label: 'Upload Files', category: 'Files', source: 'override' },
		{ key: 'clients.view', label: 'View Client Profiles', category: 'Clients', source: 'role' }
	];

	it('indexes by key', () => {
		const map = effectivePermissionMap(grants);
		expect(map.get('files.upload')?.source).toBe('override');
		expect(map.has('users.archive')).toBe(false);
	});

	it('groups by category preserving order', () => {
		const groups = groupEffectivePermissions(grants);
		expect(groups.map((g) => g.category)).toEqual(['Files', 'Clients']);
		expect(groups[0].permissions).toHaveLength(2);
	});
});

describe('formatRelativeTime', () => {
	it('handles recent timestamps', () => {
		expect(formatRelativeTime(new Date(Date.now() - 10_000).toISOString())).toBe('just now');
		expect(formatRelativeTime(new Date(Date.now() - 5 * 60_000).toISOString())).toBe('5m ago');
		expect(formatRelativeTime(new Date(Date.now() - 3 * 3_600_000).toISOString())).toBe('3h ago');
		expect(formatRelativeTime(new Date(Date.now() - 2 * 86_400_000).toISOString())).toBe('2d ago');
	});

	it('falls back to N/A for invalid input', () => {
		expect(formatRelativeTime('not-a-date')).toBe('N/A');
	});
});
