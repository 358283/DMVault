import type { SupabaseClient } from '@supabase/supabase-js';
import {
	AccessRoleSchema,
	AdminUserSchema,
	PermissionCatalogItemSchema,
	RoleWithPermissionsSchema,
	UserAccessTargetSchema,
	UserActivityEntrySchema,
	UserCaseSchema,
	UserProfileDetailSchema,
	DEFAULT_USER_SORTS,
	parseUserSorts,
	USER_STATUS,
	getUserDisplayName,
	getUserStatus,
	type AccessRole,
	type AdminUser,
	type PermissionCatalogItem,
	type RolePermissionMap,
	type RoleWithPermissions,
	type UserAccessTarget,
	type UserActivityEntry,
	type UserCase,
	type UserProfileDetail,
	type UserSort,
	type UserStatus
} from '$lib/features/users/types';

export const PAGE_SIZE = 10;

export interface UserQueryParams {
	page: number;
	search: string;
	role: string | 'all';
	status: UserStatus | 'all';
	/** Multi-column sort stack; array order = priority (index 0 sorts first). */
	sorts: UserSort[];
}

export interface UserPage {
	users: AdminUser[];
	totalCount: number;
	pageCount: number;
}

const DEFAULT_PARAMS: UserQueryParams = {
	page: 1,
	search: '',
	role: 'all',
	status: 'all',
	sorts: DEFAULT_USER_SORTS
};

/** Parses & validates the users list URL search params. Pure. */
export function parseUserQuery(searchParams: URLSearchParams): UserQueryParams {
	const rawPage = Number.parseInt(searchParams.get('page') ?? '', 10);
	const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : DEFAULT_PARAMS.page;

	const search = (searchParams.get('search') ?? '').slice(0, 100).trim();

	const rawRole = (searchParams.get('role') ?? '').slice(0, 50).trim();
	const role = rawRole === '' ? DEFAULT_PARAMS.role : rawRole;

	const rawStatus = searchParams.get('status') ?? '';
	const status = (USER_STATUS as readonly string[]).includes(rawStatus)
		? (rawStatus as UserStatus)
		: DEFAULT_PARAMS.status;

	const sorts = parseUserSorts(searchParams.get('sort'));

	return { page, search, role, status, sorts };
}

/**
 * Parses raw RPC rows one-by-one. Malformed rows are logged and skipped
 * instead of failing the whole page (resilient parsing rule).
 */
export function parseUserRows(rows: unknown[]): AdminUser[] {
	const users: AdminUser[] = [];
	for (const row of rows) {
		const parsed = AdminUserSchema.safeParse(row);
		if (parsed.success) {
			users.push(parsed.data);
		} else {
			console.warn(
				'Skipping malformed list_users row:',
				JSON.stringify(parsed.error.issues[0] ?? {})
			);
		}
	}
	return users;
}

/** Status sort order: active accounts first, then pending invites, then archived. */
const STATUS_RANK: Record<UserStatus, number> = { active: 0, invited: 1, archived: 2 };

function compareUsers(a: AdminUser, b: AdminUser, sort: UserSort): number {
	let result = 0;
	switch (sort.column) {
		case 'name':
			result = getUserDisplayName(a).localeCompare(getUserDisplayName(b));
			break;
		case 'email':
			result = (a.email ?? '').localeCompare(b.email ?? '');
			break;
		case 'role':
			result = a.role.localeCompare(b.role);
			break;
		case 'created_at':
			result = a.created_at.localeCompare(b.created_at);
			break;
		case 'status':
			result = STATUS_RANK[getUserStatus(a)] - STATUS_RANK[getUserStatus(b)];
			break;
	}
	return sort.dir === 'asc' ? result : -result;
}

/**
 * Applies search/role/status filters, sorting, and pagination in memory.
 * The staff directory is small (employee-only platform), so a single RPC
 * fetch filtered in JS beats maintaining a parameterized SQL variant.
 */
export function applyUserQuery(users: AdminUser[], params: UserQueryParams): UserPage {
	const term = params.search.toLowerCase();

	const filtered = users.filter((user) => {
		if (params.role !== 'all' && user.role !== params.role) return false;
		// Default (no explicit status filter) hides archived accounts; they only
		// surface when the viewer explicitly selects the "Archived" filter.
		if (params.status === 'archived') {
			if (user.is_active) return false;
		} else {
			if (!user.is_active) return false;
			if (params.status !== 'all' && getUserStatus(user) !== params.status) return false;
		}
		if (term) {
			const haystack =
				`${getUserDisplayName(user)} ${user.middle_name ?? ''} ${user.email ?? ''}`.toLowerCase();
			if (!haystack.includes(term)) return false;
		}
		return true;
	});

	const activeSorts = params.sorts.length > 0 ? params.sorts : DEFAULT_USER_SORTS;
	const sorted = [...filtered].sort((a, b) => {
		for (const rule of activeSorts) {
			const result = compareUsers(a, b, rule);
			if (result !== 0) return result;
		}
		return 0;
	});

	const totalCount = sorted.length;
	const pageCount = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
	const page = Math.min(params.page, pageCount);
	const from = (page - 1) * PAGE_SIZE;

	return { users: sorted.slice(from, from + PAGE_SIZE), totalCount, pageCount };
}

/**
 * Fetches the staff directory via the guarded `api.list_users` RPC. Root is
 * excluded by the RPC itself (RC-2/D7), so it never reaches the /users table.
 */
export async function fetchUsers(supabase: SupabaseClient): Promise<AdminUser[]> {
	const { data, error } = await supabase.schema('api').rpc('list_users');

	if (error) {
		console.error('Failed to fetch users:', error);
		throw new Error('users.fetch_failed', { cause: error });
	}

	return parseUserRows(data ?? []);
}

/**
 * Resolves whether the signed-in caller is the Root account via the
 * `api.is_root()` oracle (RLS self-only SELECT on `private.root_accounts`).
 * Fail-closed: any query error resolves to false so a transient failure can
 * never grant governance powers.
 */
export async function isRootUser(supabase: SupabaseClient): Promise<boolean> {
	const { data, error } = await supabase.schema('api').rpc('is_root');
	if (error) {
		console.error('Failed to resolve root status:', error);
		return false;
	}
	return data === true;
}

/** Fetches roles with their preset permissions for the invite form's role cards. */
export async function fetchRolesWithPermissions(
	supabase: SupabaseClient
): Promise<RoleWithPermissions[]> {
	const { data, error } = await supabase.schema('api').rpc('list_roles_with_permissions');

	if (error) {
		console.error('Failed to fetch roles with permissions:', error);
		throw new Error('roles.fetch_failed', { cause: error });
	}

	const roles: RoleWithPermissions[] = [];
	for (const row of data ?? []) {
		const parsed = RoleWithPermissionsSchema.safeParse(row);
		if (parsed.success) {
			roles.push(parsed.data);
		} else {
			console.warn(
				'Skipping malformed list_roles_with_permissions row:',
				JSON.stringify(parsed.error.issues[0] ?? {})
			);
		}
	}
	return roles;
}

// ─── Edit Access page (/users/[id]/permissions) ─────────────────────────────

/**
 * Fetches the Edit Access target via the guarded `api.get_user_access` RPC.
 * Returns null when the target does not exist OR the caller lacks
 * permissions.manage (the RPC returns no row either way — no existence leak).
 */
export async function fetchUserAccess(
	supabase: SupabaseClient,
	userId: string
): Promise<UserAccessTarget | null> {
	const { data, error } = await supabase.schema('api').rpc('get_user_access', {
		p_user_id: userId
	});

	if (error) {
		console.error('Failed to fetch user access:', error);
		throw new Error('user_access.fetch_failed', { cause: error });
	}
	if (data === null || data === undefined) return null;

	const parsed = UserAccessTargetSchema.safeParse(data);
	if (!parsed.success) {
		console.error(
			'Malformed get_user_access payload:',
			JSON.stringify(parsed.error.issues[0] ?? {})
		);
		throw new Error('user_access.malformed');
	}
	return parsed.data;
}

/** Fetches the full permission catalog (RLS: permissions.manage). */
export async function fetchPermissionCatalog(
	supabase: SupabaseClient
): Promise<PermissionCatalogItem[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('permissions')
		.select('permission_id, key, label, description, category, sort_order')
		.order('sort_order');

	if (error) {
		console.error('Failed to fetch permission catalog:', error);
		throw new Error('permissions.fetch_failed', { cause: error });
	}

	const catalog: PermissionCatalogItem[] = [];
	for (const row of data ?? []) {
		const parsed = PermissionCatalogItemSchema.safeParse(row);
		if (parsed.success) {
			catalog.push(parsed.data);
		} else {
			console.warn(
				'Skipping malformed permissions row:',
				JSON.stringify(parsed.error.issues[0] ?? {})
			);
		}
	}
	return catalog;
}

/**
 * Fetches every role plus the role → permission_id preset map, assembled from
 * the `api.roles` + `api.role_permissions` views (both RLS-gated by
 * permissions.manage — the same gate as the page). System roles sort first,
 * then alphabetically (matches the legacy preset sidebar).
 */
export async function fetchAccessRoles(
	supabase: SupabaseClient
): Promise<{ roles: AccessRole[]; rolePermissionMap: RolePermissionMap }> {
	const [rolesResult, rolePermsResult] = await Promise.all([
		supabase
			.schema('api')
			.from('roles')
			.select('role_id, name, description, is_system')
			.order('is_system', { ascending: false })
			.order('name'),
		supabase.schema('api').from('role_permissions').select('role, permission_id')
	]);

	if (rolesResult.error) {
		console.error('Failed to fetch roles:', rolesResult.error);
		throw new Error('roles.fetch_failed', { cause: rolesResult.error });
	}
	if (rolePermsResult.error) {
		console.error('Failed to fetch role permissions:', rolePermsResult.error);
		throw new Error('role_permissions.fetch_failed', { cause: rolePermsResult.error });
	}

	const roles: AccessRole[] = [];
	for (const row of rolesResult.data ?? []) {
		const parsed = AccessRoleSchema.safeParse(row);
		if (parsed.success) {
			roles.push(parsed.data);
		} else {
			console.warn('Skipping malformed roles row:', JSON.stringify(parsed.error.issues[0] ?? {}));
		}
	}

	const rolePermissionMap: RolePermissionMap = {};
	for (const row of rolePermsResult.data ?? []) {
		const typed = row as { role: string; permission_id: string };
		(rolePermissionMap[typed.role] ??= []).push(typed.permission_id);
	}

	return { roles, rolePermissionMap };
}

// ─── User profile detail page (/users/[id]) ─────────────────────────────────

/**
 * Fetches the profile-page target via the guarded `api.get_user_profile_detail`
 * RPC (users.view). Returns null when the target does not exist, the caller
 * lacks the gate, or the target is Root and the caller is not Root (the RPC
 * returns NULL either way — no existence leak, RC-2/D7).
 */
export async function fetchUserProfileDetail(
	supabase: SupabaseClient,
	userId: string
): Promise<UserProfileDetail | null> {
	const { data, error } = await supabase.schema('api').rpc('get_user_profile_detail', {
		p_user_id: userId
	});

	if (error) {
		console.error('Failed to fetch user profile detail:', error);
		throw new Error('user_profile_detail.fetch_failed', { cause: error });
	}
	if (data === null || data === undefined) return null;

	const parsed = UserProfileDetailSchema.safeParse(data);
	if (!parsed.success) {
		console.error(
			'Malformed get_user_profile_detail payload:',
			JSON.stringify(parsed.error.issues[0] ?? {})
		);
		throw new Error('user_profile_detail.malformed');
	}
	return parsed.data;
}

/**
 * Fetches the target's own audit trail (their actions as ACTOR) via the
 * security_invoker `api.audit_logs` view — RLS silently returns zero rows
 * when the caller lacks audit_logs.view, so callers must check the viewer's
 * permissions first and skip the query (drives the locked-state UI).
 */
export async function fetchUserActivity(
	supabase: SupabaseClient,
	userId: string,
	limit = 50
): Promise<UserActivityEntry[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('audit_logs')
		.select('log_id, event_type, details, severity_level, ip_address, "timestamp"')
		.eq('actor_id', userId)
		.order('timestamp', { ascending: false })
		.limit(limit);

	if (error) {
		console.error('Failed to fetch user activity:', error);
		throw new Error('user_activity.fetch_failed', { cause: error });
	}

	const entries: UserActivityEntry[] = [];
	for (const row of data ?? []) {
		const parsed = UserActivityEntrySchema.safeParse(row);
		if (parsed.success) {
			entries.push(parsed.data);
		} else {
			console.warn(
				'Skipping malformed audit_logs row:',
				JSON.stringify(parsed.error.issues[0] ?? {})
			);
		}
	}
	return entries;
}

/**
 * Fetches applications assigned to the target user's role (their "team's
 * client cases"). Queries the RLS-enforced views directly — the caller's own
 * applications.view + team scoping applies, so the result is naturally
 * limited to what the viewer may see.
 */
export async function fetchUserTeamCases(
	supabase: SupabaseClient,
	role: string
): Promise<UserCase[]> {
	const { data, error } = await supabase
		.schema('api')
		.from('ip_applications')
		.select(
			'application_id, application_number, title_of_invention, status, deadline, created_at, client_profiles(first_name, last_name, company_name, is_individual)'
		)
		.eq('team_assigned', role)
		.eq('is_archived', false)
		.order('created_at', { ascending: false })
		.limit(50);

	if (error) {
		console.error('Failed to fetch user team cases:', error);
		throw new Error('user_cases.fetch_failed', { cause: error });
	}

	const cases: UserCase[] = [];
	for (const row of data ?? []) {
		// PostgREST embeds the FK join as an array (or object, version-dependent).
		const typed = row as {
			client_profiles?:
				| {
						first_name: string | null;
						last_name: string | null;
						company_name: string | null;
						is_individual: boolean;
				  }[]
				| {
						first_name: string | null;
						last_name: string | null;
						company_name: string | null;
						is_individual: boolean;
				  }
				| null;
		};
		const embedded = typed.client_profiles ?? null;
		const client = Array.isArray(embedded) ? (embedded[0] ?? null) : embedded;
		const clientName = client
			? client.is_individual
				? [client.first_name, client.last_name].filter(Boolean).join(' ') || null
				: client.company_name
			: null;

		const parsed = UserCaseSchema.safeParse({ ...row, client_name: clientName });
		if (parsed.success) {
			cases.push(parsed.data);
		} else {
			console.warn(
				'Skipping malformed ip_applications row:',
				JSON.stringify(parsed.error.issues[0] ?? {})
			);
		}
	}
	return cases;
}
