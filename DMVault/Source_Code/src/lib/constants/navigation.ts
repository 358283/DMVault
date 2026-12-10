import {
	IconArchive,
	IconChartBar,
	IconClipboardList,
	IconDatabaseExport,
	IconFileDescription,
	IconFolder,
	IconForms,
	IconHeartbeat,
	IconLayoutDashboard,
	IconReceipt,
	IconShieldLock,
	IconUserCog,
	IconUsers,
	IconTimeline,
	type Icon as TablerIcon
} from '@tabler/icons-svelte';
import type { PermissionKey } from './permissions';

export interface NavItem {
	title: string;
	href: string;
	icon: TablerIcon;
	/**
	 * Permission key(s) required to see this item and visit its route subtree.
	 * An array means ANY one key is sufficient (e.g. Archives). The same rule
	 * drives sidebar filtering and the (admin) layout route guard.
	 */
	permission: PermissionKey | PermissionKey[];
}

export interface NavGroup {
	label: string;
	items: NavItem[];
}

/**
 * Admin sidebar navigation. Each item's `permission` is the strict `.view` key
 * for its section, driving BOTH sidebar visibility (`filterNavByPermissions`)
 * and route access (`canAccessRoute` in the (admin) layout guard).
 */
export const adminNav: NavGroup[] = [
	{
		label: 'Overview',
		items: [
			{
				title: 'Dashboard',
				href: '/dashboard',
				icon: IconLayoutDashboard,
				permission: 'dashboard.view'
			}
		]
	},
	{
		label: 'Quick Actions',
		items: [
			{ title: 'New Filing', href: '/new-filing', icon: IconForms, permission: 'forms.view' },
			{
				title: 'Case Timeline',
				href: '/application/timeline',
				icon: IconTimeline,
				permission: 'applications.view'
			}
		]
	},
	{
		label: 'Management',
		items: [
			{ title: 'Clients', href: '/client', icon: IconUsers, permission: 'clients.view' },
			{
				title: 'Applications',
				href: '/application',
				icon: IconFileDescription,
				permission: 'applications.view'
			},
			{ title: 'Files', href: '/files', icon: IconFolder, permission: 'files.view' },
			{ title: 'Invoices', href: '/invoices', icon: IconReceipt, permission: 'invoices.view' },
			{ title: 'Reports', href: '/reports', icon: IconChartBar, permission: 'reports.view' }
		]
	},
	{
		label: 'System',
		items: [
			{ title: 'Users', href: '/users', icon: IconUserCog, permission: 'users.view' },
			{
				title: 'Audit Logs',
				href: '/audit-logs',
				icon: IconClipboardList,
				permission: 'audit_logs.view'
			},
			{
				title: 'Security',
				href: '/system/security',
				icon: IconShieldLock,
				permission: 'security.view'
			},
			{
				title: 'System Health',
				href: '/system/health',
				icon: IconHeartbeat,
				permission: 'system.health'
			},
			{
				title: 'Backups & Recovery',
				href: '/system/backups',
				icon: IconDatabaseExport,
				permission: 'system.backups'
			},
			{
				title: 'Archives',
				href: '/archive',
				icon: IconArchive,
				permission: ['clients.archive', 'applications.archive', 'files.archive']
			}
		]
	}
];

/** Flat list of all admin nav items (page-title lookup, active-state checks). */
export const adminNavItems: NavItem[] = adminNav.flatMap((group) => group.items);

/**
 * Titles for routes that intentionally have no sidebar entry (e.g. personal
 * account pages, reachable from the navbar user dropdown). Longest-prefix
 * matched like sidebar items.
 */
export const routeTitles: Record<string, string> = {
	'/account/settings': 'Account Settings',
	'/application/timeline': 'Application Timeline',
	'/system/details': 'Company Details'
};

/** True when `pathname` is exactly `href` or a nested route under it. */
export function isNavItemActive(pathname: string, href: string): boolean {
	return pathname === href || pathname.startsWith(href + '/');
}

/**
 * The single sidebar href that should render active for `pathname`, where the
 * longest matching item wins, so a nested page never lights up its parent
 * entry too (e.g. /system/backups must not also highlight a hypothetical
 * /system item, and /application/timeline highlights only Case Timeline).
 * Detail pages still light their section (only one prefix matches).
 */
export function getActiveNavHref(pathname: string): string | null {
	const match = adminNavItems
		.filter((item) => isNavItemActive(pathname, item.href))
		.sort((a, b) => b.href.length - a.href.length)[0];
	return match?.href ?? null;
}

/**
 * Resolves the navbar page title from the pathname (longest prefix match).
 * Explicit routeTitles win over sidebar items. A nested page like
 * /application/timeline keeps its own title instead of inheriting "Applications".
 */
export function getNavTitle(pathname: string): string {
	const explicit = Object.keys(routeTitles)
		.filter((route) => isNavItemActive(pathname, route))
		.sort((a, b) => b.length - a.length)[0];
	if (explicit) return routeTitles[explicit];

	const match = adminNavItems
		.filter((item) => isNavItemActive(pathname, item.href))
		.sort((a, b) => b.href.length - a.href.length)[0];
	return match ? match.title : 'Dashboard';
}

// ── View-permission access control ──────────────────────────────────────────
// Ported from the old system (filechain): a user without a page's `.view`
// permission must not see it in the sidebar nor be able to visit it. The nav
// `permission` field is the single source of truth for both. RLS and the RPC
// permission checks remain the enforcement layer; this is the UX layer.

/** True when `permissions` satisfies a nav item's rule (array = ANY key). */
function hasNavAccess(permissions: string[], rule: PermissionKey | PermissionKey[]): boolean {
	const keys = Array.isArray(rule) ? rule : [rule];
	return keys.some((key) => permissions.includes(key));
}

/**
 * Routes any authenticated (admin) user may visit regardless of permissions:
 * personal account pages and the logout action.
 */
const alwaysAllowedRoutes = ['/account', '/logout'];

/**
 * Access rules for routes whose gate is NARROWER than their parent section's
 * `.view` key. Checked before the sidebar-derived rules; prefix-matched.
 */
const routeAccessOverrides: { prefix: string; permission: PermissionKey }[] = [
	{ prefix: '/users/add', permission: 'users.create' },
	{ prefix: '/invoices/new', permission: 'invoices.create' },
	// Company Details has no sidebar entry; it is reached from the Invoices page.
	{ prefix: '/system/details', permission: 'system.details' }
];

/**
 * Returns the sidebar groups with only the items `permissions` grant access to.
 * Groups with no remaining items are omitted entirely.
 */
export function filterNavByPermissions(groups: NavGroup[], permissions: string[]): NavGroup[] {
	return groups
		.map((group) => ({
			...group,
			items: group.items.filter((item) => hasNavAccess(permissions, item.permission))
		}))
		.filter((group) => group.items.length > 0);
}

/**
 * True when `permissions` grant access to `pathname` (strict `.view` semantics).
 * Unmapped routes default to ALLOW, as every (admin) route is covered below, and
 * data access stays enforced by RLS regardless.
 */
export function canAccessRoute(permissions: string[], pathname: string): boolean {
	// Personal/system routes are always available once authenticated.
	if (alwaysAllowedRoutes.some((route) => isNavItemActive(pathname, route))) return true;

	// The per-user Edit Access page sits under /users but requires the manage key.
	if (/^\/users\/[^/]+\/permissions/.test(pathname)) {
		return permissions.includes('permissions.manage');
	}

	// Narrower-than-view action pages win over the sidebar-derived rules.
	for (const rule of routeAccessOverrides) {
		if (isNavItemActive(pathname, rule.prefix)) {
			return hasNavAccess(permissions, rule.permission);
		}
	}

	// Sidebar-derived: longest href prefix match wins (e.g. /application/timeline
	// resolves to the Case Timeline item rather than Applications).
	const match = adminNavItems
		.filter((item) => isNavItemActive(pathname, item.href))
		.sort((a, b) => b.href.length - a.href.length)[0];

	return match ? hasNavAccess(permissions, match.permission) : true;
}

/**
 * The first route `permissions` grant access to, used to redirect users who
 * land on a page they may not view. Falls back to the always-allowed account
 * page for users with no view permissions at all.
 */
export function getDefaultRoute(permissions: string[]): string {
	return filterNavByPermissions(adminNav, permissions)[0]?.items[0]?.href ?? '/account/settings';
}
