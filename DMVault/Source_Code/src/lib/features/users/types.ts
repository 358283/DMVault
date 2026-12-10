import { z } from 'zod';

/**
 * Row shape returned by the `api.list_users` RPC: the full profile plus the
 * auth email and the onboarding flag (key bootstrap completed).
 */
export const AdminUserSchema = z.object({
	user_id: z.uuid(),
	role: z.string(),
	first_name: z.string().nullable(),
	middle_name: z.string().nullable(),
	last_name: z.string().nullable(),
	is_active: z.boolean(),
	contact_number: z.string().nullable(),
	address: z.string().nullable(),
	created_at: z.string(),
	email: z.string().nullable(),
	has_secret: z.boolean()
});

export type AdminUser = z.infer<typeof AdminUserSchema>;

/** Single permission entry inside a role's preset list. */
export const RolePermissionSchema = z.object({
	key: z.string(),
	label: z.string(),
	category: z.string()
});

export type RolePermission = z.infer<typeof RolePermissionSchema>;

/** Row shape returned by the `api.list_roles_with_permissions` RPC. */
export const RoleWithPermissionsSchema = z.object({
	name: z.string(),
	description: z.string().nullable(),
	is_system: z.boolean(),
	permissions: z.array(RolePermissionSchema)
});

export type RoleWithPermissions = z.infer<typeof RoleWithPermissionsSchema>;

/** Invite form payload (superforms + server action share this schema). */
export const AddUserFormSchema = z.object({
	first_name: z.string().trim().min(1, { message: 'First name is required' }).max(100),
	middle_name: z.string().trim().max(100).optional().default(''),
	last_name: z.string().trim().min(1, { message: 'Last name is required' }).max(100),
	email: z.email({ message: 'Please enter a valid email address' }),
	contact_number: z
		.string()
		.trim()
		.max(30, 'Contact number looks too long')
		.regex(/^(\+?[0-9][0-9 ()-]*)?$/, 'Enter a valid phone number')
		.optional()
		.default(''),
	address: z.string().trim().max(500).optional().default(''),
	role: z.string().min(1, { message: 'Please select a role' })
});

export type AddUserFormData = z.infer<typeof AddUserFormSchema>;

// ─── Display helpers ──────────────────────────────────────────────────────────

export const USER_STATUS = ['active', 'invited', 'archived'] as const;
export type UserStatus = (typeof USER_STATUS)[number];

/**
 * Derives the account badge: archived wins, then a completed key bootstrap
 * means active, otherwise the invite is still pending.
 */
export function getUserStatus(user: Pick<AdminUser, 'is_active' | 'has_secret'>): UserStatus {
	if (!user.is_active) return 'archived';
	return user.has_secret ? 'active' : 'invited';
}

/** Display name for table rows and the sheet header ("First Last", N/A-safe). */
export function getUserDisplayName(user: Pick<AdminUser, 'first_name' | 'last_name'>): string {
	const parts = [user.first_name, user.last_name].filter(Boolean);
	return parts.length > 0 ? parts.join(' ') : 'N/A';
}

// ─── Sort / filter metadata ───────────────────────────────────────────────────

export const USER_SORTABLE_COLUMNS = ['name', 'email', 'role', 'created_at', 'status'] as const;
export type UserSortColumn = (typeof USER_SORTABLE_COLUMNS)[number];

export const USER_SORTABLE_COLUMN_LABELS: Record<UserSortColumn, string> = {
	name: 'Name',
	email: 'Email',
	role: 'Role',
	created_at: 'Date Created',
	status: 'Status'
};

export interface UserSort {
	column: UserSortColumn;
	dir: 'asc' | 'desc';
}

/** Default sort stack (single rule): newest accounts first. */
export const DEFAULT_USER_SORTS: UserSort[] = [{ column: 'created_at', dir: 'desc' }];

/** Serializes the sort stack to `column:dir,column:dir` (null when default/empty). */
export function serializeUserSorts(sorts: UserSort[]): string | null {
	if (sorts.length === 0) return null;
	const serialized = sorts.map((s) => `${s.column}:${s.dir}`).join(',');
	const fallback = DEFAULT_USER_SORTS.map((s) => `${s.column}:${s.dir}`).join(',');
	return serialized === fallback ? null : serialized;
}

/** Parses the `?sort=` param back into a stack; unknown columns are dropped. Pure. */
export function parseUserSorts(raw: string | null): UserSort[] {
	if (!raw) return DEFAULT_USER_SORTS;
	const result: UserSort[] = [];
	for (const part of raw.split(',')) {
		const [columnRaw, dirRaw] = part.split(':');
		if ((USER_SORTABLE_COLUMNS as readonly string[]).includes(columnRaw)) {
			if (!result.some((s) => s.column === columnRaw)) {
				result.push({
					column: columnRaw as UserSortColumn,
					dir: dirRaw === 'asc' ? 'asc' : 'desc'
				});
			}
		}
	}
	return result.length > 0 ? result : DEFAULT_USER_SORTS;
}

/**
 * Header-click sort cycling. Plain click makes the column the sole rule
 * (none → asc → desc → removed); shift-click toggles it inside the existing
 * stack (append → flip direction → remove). Pure.
 */
export function cycleUserSort(
	sorts: UserSort[],
	column: UserSortColumn,
	additive: boolean
): UserSort[] {
	const existing = sorts.find((s) => s.column === column);
	if (additive) {
		if (!existing) return [...sorts, { column, dir: 'asc' }];
		if (existing.dir === 'asc') {
			return sorts.map((s) => (s.column === column ? { ...s, dir: 'desc' } : s));
		}
		return sorts.filter((s) => s.column !== column);
	}
	if (!existing) return [{ column, dir: 'asc' }];
	if (existing.dir === 'asc') return [{ column, dir: 'desc' }];
	return sorts.filter((s) => s.column !== column);
}

// ─── Edit Access page (/users/[id]/permissions) ─────────────────────────────

/** Row shape of the `api.get_user_access` RPC jsonb payload. */
export const UserAccessTargetSchema = z.object({
	user_id: z.uuid(),
	role: z.string(),
	first_name: z.string().nullable(),
	middle_name: z.string().nullable(),
	last_name: z.string().nullable(),
	is_active: z.boolean(),
	created_at: z.string(),
	email: z.string().nullable(),
	has_secret: z.boolean(),
	override_ids: z.array(z.uuid())
});

export type UserAccessTarget = z.infer<typeof UserAccessTargetSchema>;

/** Full permission catalog row from the `api.permissions` view. */
export const PermissionCatalogItemSchema = z.object({
	permission_id: z.uuid(),
	key: z.string(),
	label: z.string(),
	description: z.string().nullable(),
	category: z.string(),
	sort_order: z.number()
});

export type PermissionCatalogItem = z.infer<typeof PermissionCatalogItemSchema>;

/** Role row from the `api.roles` view (preset editor + compare drawer). */
export const AccessRoleSchema = z.object({
	role_id: z.uuid(),
	name: z.string(),
	description: z.string().nullable(),
	is_system: z.boolean()
});

export type AccessRole = z.infer<typeof AccessRoleSchema>;

/** role → granted permission_id set, built from the `api.role_permissions` view. */
export type RolePermissionMap = Record<string, string[]>;

/** Permissions grouped by category, in catalog (sort_order) order. */
export interface PermissionGroup {
	category: string;
	permissions: PermissionCatalogItem[];
}

/** Groups the catalog by category, preserving catalog order. Pure. */
export function groupPermissionsByCategory(catalog: PermissionCatalogItem[]): PermissionGroup[] {
	const groups: PermissionGroup[] = [];
	const indexByCategory = new Map<string, number>();
	for (const perm of catalog) {
		const index = indexByCategory.get(perm.category);
		if (index === undefined) {
			indexByCategory.set(perm.category, groups.length);
			groups.push({ category: perm.category, permissions: [perm] });
		} else {
			groups[index].permissions.push(perm);
		}
	}
	return groups;
}

/** Result of diffing a user's override set (or a role's preset) before saving. */
export interface GrantDiff {
	/** In submitted but not in current → rows to insert. */
	added: string[];
	/** In current but not in submitted → rows to delete. */
	removed: string[];
}

/**
 * Diffs the current grant ids against the submitted set. Server decides what
 * to delete/insert, never a wipe-and-reinsert, so untouched rows keep their
 * granted_at/granted_by. Pure.
 */
export function computeGrantDiff(
	current: readonly string[],
	submitted: readonly string[]
): GrantDiff {
	const currentSet = new Set(current);
	const submittedSet = new Set(submitted);
	return {
		added: submitted.filter((id) => !currentSet.has(id)),
		removed: current.filter((id) => !submittedSet.has(id))
	};
}

/**
 * Display-ordered change list for the review dialog: every changed id exactly
 * once (added then removed), in catalog order within each side. Pure.
 */
export function orderGrantDiff(
	diff: GrantDiff,
	catalog: readonly PermissionCatalogItem[]
): GrantDiff {
	const rank = new Map(catalog.map((p, i) => [p.permission_id, i]));
	const byRank = (a: string, b: string) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0);
	return {
		added: [...diff.added].sort(byRank),
		removed: [...diff.removed].sort(byRank)
	};
}

/** Form action payload: per-user override save (JSON hidden field). */
export const SaveOverridesSchema = z.object({
	permission_ids: z.array(z.uuid()).max(200),
	note: z.string().trim().max(200).optional().default('')
});

export type SaveOverridesPayload = z.infer<typeof SaveOverridesSchema>;

/** Form action payload: role preset save. */
export const SaveRolePresetSchema = z.object({
	role: z.string().trim().min(1).max(50),
	permission_ids: z.array(z.uuid()).max(200),
	note: z.string().trim().max(200).optional().default('')
});

export type SaveRolePresetPayload = z.infer<typeof SaveRolePresetSchema>;

/** Form action payload: create a custom role. */
export const CreateRoleSchema = z.object({
	name: z
		.string()
		.trim()
		.min(1, { message: 'Role name is required' })
		.max(50, { message: 'Role name must be 50 characters or fewer' }),
	description: z.string().trim().max(200).optional().default('')
});

export type CreateRolePayload = z.infer<typeof CreateRoleSchema>;

/** Form action payload: delete a custom role. */
export const DeleteRoleSchema = z.object({
	role: z.string().trim().min(1).max(50)
});

export type DeleteRolePayload = z.infer<typeof DeleteRoleSchema>;

// ─── User profile detail page (/users/[id]) ─────────────────────────────────

/** Provenance of a single effective grant, computed by the RPC. */
export const EffectivePermissionSourceSchema = z.enum(['system', 'role', 'override']);
export type EffectivePermissionSource = z.infer<typeof EffectivePermissionSourceSchema>;

/** One effective permission entry inside the profile-detail RPC payload. */
export const EffectivePermissionSchema = z.object({
	key: z.string(),
	label: z.string(),
	category: z.string(),
	source: EffectivePermissionSourceSchema
});

export type EffectivePermission = z.infer<typeof EffectivePermissionSchema>;

/** Row shape of the `api.get_user_profile_detail` RPC jsonb payload. */
export const UserProfileDetailSchema = z.object({
	user_id: z.uuid(),
	role: z.string(),
	first_name: z.string().nullable(),
	middle_name: z.string().nullable(),
	last_name: z.string().nullable(),
	is_active: z.boolean(),
	contact_number: z.string().nullable(),
	address: z.string().nullable(),
	created_at: z.string(),
	email: z.string().nullable(),
	has_secret: z.boolean(),
	effective_permissions: z.array(EffectivePermissionSchema)
});

export type UserProfileDetail = z.infer<typeof UserProfileDetailSchema>;

/**
 * Editable profile fields. Role/status are editable in the UI but gated by
 * viewer capability, the server re-derives role vs. the caller's own role
 * (only System Admins may change roles, never their own).
 */
export interface UserEditData {
	first_name: string;
	last_name: string;
	middle_name: string;
	role: string;
	contact_number: string;
	address: string;
	is_active: boolean;
}

/** Strict action payload (mass-assignment guard) for the saveUser action. */
export const UpdateUserSchema = z
	.object({
		first_name: z.string().trim().min(1, 'First name is required').max(100),
		last_name: z.string().trim().min(1, 'Last name is required').max(100),
		middle_name: z.string().trim().max(100).nullable(),
		role: z.string().trim().min(1).max(50),
		contact_number: z
			.string()
			.trim()
			.max(30, 'Contact number looks too long')
			.regex(/^\+?[0-9][0-9 ()-]*$/, 'Enter a valid phone number')
			.nullable(),
		address: z.string().trim().max(500).nullable(),
		is_active: z.boolean()
	})
	.strict();

export type UpdateUserPayload = z.infer<typeof UpdateUserSchema>;

/** Compact per-user audit entry (security summary card + activity tab). */
export const UserActivityEntrySchema = z.object({
	log_id: z.uuid(),
	event_type: z.string(),
	details: z.string(),
	severity_level: z.enum(['warning', 'danger', 'neutral', 'notice']),
	ip_address: z.string().nullable(),
	timestamp: z.string()
});

export type UserActivityEntry = z.infer<typeof UserActivityEntrySchema>;

/** Grouped activity feed used by the Activity & Audit Log tab. */
export interface UserActivityGroups {
	/** Latest 'Logged In' entry (hero pill + summary card). */
	lastLogin: UserActivityEntry | null;
	/** Key bootstrap / rotation events (GENERATE_ENCRYPTION_KEYS). */
	keyEvents: UserActivityEntry[];
	/** Document operations (UPLOAD/DECRYPT/SHARE/ARCHIVE_FILE). */
	documentOps: UserActivityEntry[];
	/** Everything, newest first (activity tab feed). */
	all: UserActivityEntry[];
}

/** One row in the Assigned Client Cases tab (team-scoped applications). */
export const UserCaseSchema = z.object({
	application_id: z.uuid(),
	application_number: z.string().nullable(),
	title_of_invention: z.string(),
	status: z.string(),
	deadline: z.string().nullable(),
	created_at: z.string(),
	client_name: z.string().nullable()
});

export type UserCase = z.infer<typeof UserCaseSchema>;

// ─── Effective-permissions preview ──────────────────────────────────────────

/**
 * High-signal operational capabilities surfaced in the collapsible preview
 * card, in display order. Keys must exist in the permission catalog.
 */
export const CAPABILITY_SPOTLIGHT: readonly { key: string; label: string }[] = [
	{ key: 'files.upload', label: 'Upload client files' },
	{ key: 'files.download', label: 'Download & decrypt files' },
	{ key: 'files.share', label: 'Share files with staff' },
	{ key: 'clients.edit', label: 'Edit client profiles' },
	{ key: 'clients.archive', label: 'Archive clients' },
	{ key: 'applications.edit', label: 'Edit applications' },
	{ key: 'invoices.create', label: 'Create invoices' },
	{ key: 'reports.generate', label: 'Generate reports' },
	{ key: 'users.edit', label: 'Edit users' },
	{ key: 'users.archive', label: 'Archive users' },
	{ key: 'audit_logs.view', label: 'View audit logs' },
	{ key: 'permissions.manage', label: 'Manage permissions' }
] as const;

/** Effective set as a key→entry lookup for the preview card. Pure. */
export function effectivePermissionMap(
	permissions: EffectivePermission[]
): Map<string, EffectivePermission> {
	return new Map(permissions.map((p) => [p.key, p]));
}

/** Groups effective permissions by category, preserving RPC (sort_order) order. Pure. */
export function groupEffectivePermissions(
	permissions: EffectivePermission[]
): { category: string; permissions: EffectivePermission[] }[] {
	const groups: { category: string; permissions: EffectivePermission[] }[] = [];
	const indexByCategory = new Map<string, number>();
	for (const perm of permissions) {
		const index = indexByCategory.get(perm.category);
		if (index === undefined) {
			indexByCategory.set(perm.category, groups.length);
			groups.push({ category: perm.category, permissions: [perm] });
		} else {
			groups[index].permissions.push(perm);
		}
	}
	return groups;
}
