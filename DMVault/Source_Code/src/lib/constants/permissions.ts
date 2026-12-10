/**
 * Permission keys mirrored from the `private.permissions` seed data.
 * The DB is the source of truth (enforced by RLS); these exist so the UI can
 * gate buttons/menus without hardcoding magic strings.
 */
export const PERMISSION_KEYS = [
	'dashboard.view',
	'applications.view',
	'applications.edit',
	'applications.archive',
	'files.view',
	'files.upload',
	'files.download',
	'files.revision',
	'files.archive',
	'files.share',

	'clients.view',
	'clients.edit',
	'clients.archive',
	'invoices.view',
	'invoices.create',
	'invoices.edit',
	'reports.view',
	'reports.generate',
	'users.view',
	'users.create',
	'users.edit',
	'users.archive',
	'users.delete',
	'users.reset_password',
	'forms.view',
	'forms.submit',
	'audit_logs.view',
	'security.view',
	'security.ip_block',
	'security.ip_unban',
	'security.file_quarantine',
	'security.file_restore',
	'security.file_resolve',
	'settings.company',
	'permissions.manage',
	'archive.purge',
	'system.health',
	'system.details',
	'system.backups'
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];

/** Checks if a specific permission key is in the granted set. */
export function hasPermission(permissions: string[], key: PermissionKey): boolean {
	return permissions.includes(key);
}
