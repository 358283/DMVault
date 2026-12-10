import { describe, expect, it } from 'vitest';
import {
	CreateRoleSchema,
	DeleteRoleSchema,
	SaveOverridesSchema,
	SaveRolePresetSchema,
	UserAccessTargetSchema,
	computeGrantDiff,
	groupPermissionsByCategory,
	orderGrantDiff,
	type PermissionCatalogItem
} from './types';

const UUID_A = 'b47ac10b-58cc-4372-a567-0e02b2c3d479';
const UUID_B = 'c58bd21c-69dd-5483-b678-1f13c3e4f580';
const UUID_C = 'd69ce32d-7aee-6594-c789-2024d4f50691';

function makePerm(
	id: string,
	category: string,
	sort_order: number,
	key = `perm.${id.slice(0, 4)}`
): PermissionCatalogItem {
	return {
		permission_id: id,
		key,
		label: `Permission ${key}`,
		description: null,
		category,
		sort_order
	};
}

const catalog = [
	makePerm(UUID_A, 'Files', 300, 'files.view'),
	makePerm(UUID_B, 'Files', 301, 'files.upload'),
	makePerm(UUID_C, 'Clients', 400, 'clients.view')
];

describe('groupPermissionsByCategory', () => {
	it('groups by category preserving catalog order', () => {
		const groups = groupPermissionsByCategory(catalog);
		expect(groups).toHaveLength(2);
		expect(groups[0].category).toBe('Files');
		expect(groups[0].permissions.map((p) => p.permission_id)).toEqual([UUID_A, UUID_B]);
		expect(groups[1].category).toBe('Clients');
	});

	it('returns an empty array for an empty catalog', () => {
		expect(groupPermissionsByCategory([])).toEqual([]);
	});
});

describe('computeGrantDiff', () => {
	it('returns empty diff for identical sets', () => {
		expect(computeGrantDiff([UUID_A, UUID_B], [UUID_B, UUID_A])).toEqual({
			added: [],
			removed: []
		});
	});

	it('finds only additions', () => {
		expect(computeGrantDiff([UUID_A], [UUID_A, UUID_B])).toEqual({
			added: [UUID_B],
			removed: []
		});
	});

	it('finds only removals', () => {
		expect(computeGrantDiff([UUID_A, UUID_B], [UUID_A])).toEqual({
			added: [],
			removed: [UUID_B]
		});
	});

	it('handles a full replacement', () => {
		expect(computeGrantDiff([UUID_A], [UUID_B])).toEqual({
			added: [UUID_B],
			removed: [UUID_A]
		});
	});

	it('handles empty-to-populated and populated-to-empty', () => {
		expect(computeGrantDiff([], [UUID_A])).toEqual({ added: [UUID_A], removed: [] });
		expect(computeGrantDiff([UUID_A], [])).toEqual({ added: [], removed: [UUID_A] });
	});
});

describe('orderGrantDiff', () => {
	it('orders added/removed by catalog order', () => {
		const diff = orderGrantDiff({ added: [UUID_C, UUID_A], removed: [UUID_B] }, catalog);
		expect(diff.added).toEqual([UUID_A, UUID_C]);
		expect(diff.removed).toEqual([UUID_B]);
	});
});

describe('UserAccessTargetSchema', () => {
	it('parses a valid RPC payload', () => {
		const parsed = UserAccessTargetSchema.safeParse({
			user_id: UUID_A,
			role: 'Patent Team',
			first_name: 'Ada',
			middle_name: null,
			last_name: 'Lovelace',
			is_active: true,
			created_at: '2026-01-01T00:00:00Z',
			email: 'ada@dmv.ph',
			has_secret: true,
			override_ids: [UUID_B]
		});
		expect(parsed.success).toBe(true);
	});

	it('rejects a malformed user_id', () => {
		const parsed = UserAccessTargetSchema.safeParse({ user_id: 'not-a-uuid' });
		expect(parsed.success).toBe(false);
	});
});

describe('action payload schemas', () => {
	it('SaveOverridesSchema defaults note to empty string', () => {
		const parsed = SaveOverridesSchema.parse({ permission_ids: [UUID_A] });
		expect(parsed.note).toBe('');
	});

	it('SaveOverridesSchema rejects invalid uuids', () => {
		expect(SaveOverridesSchema.safeParse({ permission_ids: ['nope'] }).success).toBe(false);
	});

	it('SaveRolePresetSchema requires a role name', () => {
		expect(SaveRolePresetSchema.safeParse({ role: ' ', permission_ids: [] }).success).toBe(false);
		expect(SaveRolePresetSchema.safeParse({ role: 'Auditor', permission_ids: [] }).success).toBe(
			true
		);
	});

	it('CreateRoleSchema trims and bounds the name', () => {
		const parsed = CreateRoleSchema.parse({ name: '  Legal Assistant  ' });
		expect(parsed.name).toBe('Legal Assistant');
		expect(CreateRoleSchema.safeParse({ name: 'x'.repeat(51) }).success).toBe(false);
	});

	it('DeleteRoleSchema requires a role', () => {
		expect(DeleteRoleSchema.safeParse({ role: '' }).success).toBe(false);
		expect(DeleteRoleSchema.safeParse({ role: 'Temp Role' }).success).toBe(true);
	});
});
