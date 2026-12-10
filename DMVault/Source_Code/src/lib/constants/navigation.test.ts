import { describe, expect, it } from 'vitest';
import {
	adminNav,
	canAccessRoute,
	filterNavByPermissions,
	getActiveNavHref,
	getDefaultRoute
} from './navigation';
import { PERMISSION_KEYS } from './permissions';

const ALL_PERMISSIONS: string[] = [...PERMISSION_KEYS];

describe('filterNavByPermissions', () => {
	it('returns every group and item when all permissions are granted', () => {
		const filtered = filterNavByPermissions(adminNav, ALL_PERMISSIONS);
		expect(filtered.map((g) => g.label)).toEqual([
			'Overview',
			'Quick Actions',
			'Management',
			'System'
		]);
		expect(filtered.flatMap((g) => g.items)).toHaveLength(14);
	});

	it('returns no groups when no permissions are granted', () => {
		expect(filterNavByPermissions(adminNav, [])).toEqual([]);
	});

	it('keeps only permitted items and drops groups left empty', () => {
		const filtered = filterNavByPermissions(adminNav, ['clients.view']);
		expect(filtered).toHaveLength(1);
		expect(filtered[0].label).toBe('Management');
		expect(filtered[0].items.map((i) => i.href)).toEqual(['/client']);
	});

	it('shows Archives when ANY archive permission is granted', () => {
		for (const key of ['clients.archive', 'applications.archive', 'files.archive']) {
			const filtered = filterNavByPermissions(adminNav, [key]);
			expect(filtered).toHaveLength(1);
			expect(filtered[0].items.map((i) => i.title)).toEqual(['Archives']);
		}
	});

	it('hides Archives when no archive permission is granted', () => {
		const filtered = filterNavByPermissions(adminNav, ALL_PERMISSIONS).map((g) => [
			g.label,
			g.items.map((i) => i.title)
		]);
		const without = filterNavByPermissions(
			adminNav,
			ALL_PERMISSIONS.filter(
				(k) => !['clients.archive', 'applications.archive', 'files.archive'].includes(k)
			)
		);
		expect(without.flatMap((g) => g.items.map((i) => i.title))).not.toContain('Archives');
		expect(filtered.flatMap(([, titles]) => titles)).toContain('Archives');
	});

	it('shows Security only when security.view is granted', () => {
		const filtered = filterNavByPermissions(adminNav, ['security.view']);
		expect(filtered).toHaveLength(1);
		expect(filtered[0].label).toBe('System');
		expect(filtered[0].items.map((i) => i.title)).toEqual(['Security']);
	});
});

describe('canAccessRoute', () => {
	it('grants exact routes via the strict .view key', () => {
		expect(canAccessRoute(['dashboard.view'], '/dashboard')).toBe(true);
		expect(canAccessRoute([], '/dashboard')).toBe(false);
	});

	it('grants nested routes under a permitted section', () => {
		expect(canAccessRoute(['clients.view'], '/client/b47ac10b-58cc-4372-a567-0e02b2c3d479')).toBe(
			true
		);
		expect(canAccessRoute([], '/client/b47ac10b-58cc-4372-a567-0e02b2c3d479')).toBe(false);
	});

	it('does not grant access via non-view keys of the same module', () => {
		expect(canAccessRoute(['invoices.edit'], '/invoices')).toBe(false);
		expect(canAccessRoute(['applications.edit'], '/application')).toBe(false);
	});

	it('gates /users/add on users.create, not users.view', () => {
		expect(canAccessRoute(['users.create'], '/users/add')).toBe(true);
		expect(canAccessRoute(['users.view'], '/users/add')).toBe(false);
	});

	it('gates /invoices/new on invoices.create, not invoices.view', () => {
		expect(canAccessRoute(['invoices.create'], '/invoices/new')).toBe(true);
		expect(canAccessRoute(['invoices.view'], '/invoices/new')).toBe(false);
	});

	it('gates the per-user Edit Access page on permissions.manage', () => {
		const path = '/users/b47ac10b-58cc-4372-a567-0e02b2c3d479/permissions';
		expect(canAccessRoute(['permissions.manage'], path)).toBe(true);
		expect(canAccessRoute(['users.view'], path)).toBe(false);
	});

	it('gates the user profile page on users.view', () => {
		const path = '/users/b47ac10b-58cc-4372-a567-0e02b2c3d479';
		expect(canAccessRoute(['users.view'], path)).toBe(true);
		expect(canAccessRoute([], path)).toBe(false);
	});

	it('gates Archives via anyOf archive permissions', () => {
		expect(canAccessRoute(['files.archive'], '/archive')).toBe(true);
		expect(canAccessRoute(['files.view'], '/archive')).toBe(false);
	});

	it('gates the system pages on their own dedicated keys', () => {
		expect(canAccessRoute(['system.details'], '/system/details')).toBe(true);
		expect(canAccessRoute(['system.backups'], '/system/backups')).toBe(true);
		expect(canAccessRoute(['system.backups'], '/system/details')).toBe(false);
		expect(canAccessRoute(['system.health'], '/system/backups')).toBe(false);
		expect(canAccessRoute([], '/system/details')).toBe(false);
		expect(canAccessRoute([], '/system/backups')).toBe(false);
	});

	it('gates the Security page on security.view, not security.ip_unban', () => {
		expect(canAccessRoute(['security.view'], '/system/security')).toBe(true);
		expect(canAccessRoute(['security.ip_unban'], '/system/security')).toBe(false);
		expect(canAccessRoute([], '/system/security')).toBe(false);
	});

	it('always allows personal and session routes', () => {
		expect(canAccessRoute([], '/account/settings')).toBe(true);
		expect(canAccessRoute([], '/logout')).toBe(true);
	});

	it('defaults unmapped routes to allow', () => {
		expect(canAccessRoute([], '/some/future/page')).toBe(true);
	});
});

describe('getActiveNavHref', () => {
	it('lights the exact item for top-level routes', () => {
		expect(getActiveNavHref('/dashboard')).toBe('/dashboard');
		expect(getActiveNavHref('/system/backups')).toBe('/system/backups');
		expect(getActiveNavHref('/system/health')).toBe('/system/health');
		expect(getActiveNavHref('/system/security')).toBe('/system/security');
	});

	it('has no active sidebar item for Company Details', () => {
		expect(getActiveNavHref('/system/details')).toBeNull();
	});

	it('prefers a nested item over its parent section', () => {
		// The sidebar must light Case Timeline only, never Applications too.
		expect(getActiveNavHref('/application/timeline')).toBe('/application/timeline');
	});

	it('keeps the section lit on detail pages', () => {
		expect(getActiveNavHref('/client/b47ac10b-58cc-4372-a567-0e02b2c3d479')).toBe('/client');
		expect(getActiveNavHref('/invoices/new')).toBe('/invoices');
	});

	it('returns null for routes with no sidebar entry', () => {
		expect(getActiveNavHref('/account/settings')).toBeNull();
	});
});

describe('getDefaultRoute', () => {
	it('prefers the dashboard when permitted', () => {
		expect(getDefaultRoute(ALL_PERMISSIONS)).toBe('/dashboard');
		expect(getDefaultRoute(['dashboard.view'])).toBe('/dashboard');
	});

	it('returns the first visible nav item in sidebar order', () => {
		expect(getDefaultRoute(['clients.view'])).toBe('/client');
		expect(getDefaultRoute(['forms.view'])).toBe('/new-filing');
		expect(getDefaultRoute(['audit_logs.view'])).toBe('/audit-logs');
	});

	it('falls back to account settings when nothing is permitted', () => {
		expect(getDefaultRoute([])).toBe('/account/settings');
	});
});
