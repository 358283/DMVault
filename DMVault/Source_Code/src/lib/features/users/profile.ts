import { z } from 'zod';
import {
	UpdateUserSchema,
	type UpdateUserPayload,
	type UserActivityEntry,
	type UserActivityGroups,
	type UserEditData,
	type UserProfileDetail
} from './types';
import phoneFormats from '$lib/constants/phone_format.json';

interface PhoneFormatEntry {
	dial_code: string;
	digits: number;
}

const countries = phoneFormats as PhoneFormatEntry[];

// ─── Phone helpers ──────────────────────────────────────────────────────────

/**
 * Splits a stored contact number like "+63 912 345 6789" into dial code and
 * local number by matching the longest known dial codes first.
 */
export function parseUserPhone(raw: string | null | undefined): {
	dialCode: string;
	localNumber: string;
} {
	if (!raw) return { dialCode: '+63', localNumber: '' };
	const trimmed = raw.trim();
	const sorted = [...countries].sort((a, b) => b.dial_code.length - a.dial_code.length);
	for (const fmt of sorted) {
		if (trimmed.startsWith(fmt.dial_code)) {
			return {
				dialCode: fmt.dial_code,
				localNumber: trimmed.slice(fmt.dial_code.length).trim()
			};
		}
	}
	return { dialCode: '+63', localNumber: trimmed };
}

/** Combines the PhoneInput parts back into the stored representation. Pure. */
export function combineUserPhone(dialCode: string, localNumber: string): string {
	const local = localNumber.trim();
	return local ? `${dialCode} ${local}` : '';
}

/**
 * Inline-validation rule for the contact field: empty is allowed (nullable),
 * otherwise the local part's digit count must match the selected country's
 * expected digits (from phone_format.json metadata).
 */
export function isValidUserPhone(dialCode: string, localNumber: string): boolean {
	const local = localNumber.trim();
	if (!local) return true;
	const country = countries.find((c) => c.dial_code === dialCode);
	const digits = local.replace(/\D/g, '');
	if (digits.length === 0) return false;
	return country ? digits.length === country.digits : digits.length >= 4;
}

// ─── Edit-data snapshots, validation & diff ─────────────────────────────────

/** Fresh edit snapshot from the loaded profile. Pure. */
export function buildUserEditData(user: UserProfileDetail): UserEditData {
	return {
		first_name: user.first_name ?? '',
		last_name: user.last_name ?? '',
		middle_name: user.middle_name ?? '',
		role: user.role,
		contact_number: user.contact_number ?? '',
		address: user.address ?? '',
		is_active: user.is_active
	};
}

/** Empty strings → null so the payload matches the strict zod schema. Pure. */
export function editDataToPayload(data: UserEditData): UpdateUserPayload {
	return UpdateUserSchema.parse({
		first_name: data.first_name,
		last_name: data.last_name,
		middle_name: data.middle_name.trim() === '' ? null : data.middle_name,
		role: data.role,
		contact_number: data.contact_number.trim() === '' ? null : data.contact_number,
		address: data.address.trim() === '' ? null : data.address,
		is_active: data.is_active
	});
}

export type UserFieldErrors = Partial<Record<keyof UserEditData, string>>;

/**
 * Validates one field on blur via the shared strict schema. `contact_number`
 * additionally enforces the per-country digit count (real-time phone rule).
 * Pure.
 */
export function validateUserField(
	field: keyof UserEditData,
	data: UserEditData,
	phone?: { dialCode: string; localNumber: string }
): string | null {
	if (field === 'contact_number' && phone && !isValidUserPhone(phone.dialCode, phone.localNumber)) {
		return 'Phone number doesn’t match the selected country’s format';
	}
	const candidate = UpdateUserSchema.shape[field];
	const result = candidate.safeParse(editDataToPayloadLenient(data)[field]);
	return result.success ? null : (result.error.issues[0]?.message ?? 'Invalid value');
}

/** Full-form validation for gating the Save button. Pure. */
export function validateUserEditData(
	data: UserEditData,
	phone?: { dialCode: string; localNumber: string }
): UserFieldErrors {
	const errors: UserFieldErrors = {};
	const parsed = UpdateUserSchema.safeParse(editDataToPayloadRaw(data));
	if (!parsed.success) {
		for (const issue of parsed.error.issues) {
			const field = issue.path[0] as keyof UserEditData | undefined;
			if (field && errors[field] === undefined) errors[field] = issue.message;
		}
	}
	if (phone && !isValidUserPhone(phone.dialCode, phone.localNumber)) {
		errors.contact_number = 'Phone number doesn’t match the selected country’s format';
	}
	return errors;
}

/** zod input view of the edit data (empty strings where nullable will be null). */
function editDataToPayloadRaw(data: UserEditData): Record<keyof UserEditData, unknown> {
	return {
		first_name: data.first_name,
		last_name: data.last_name,
		middle_name: data.middle_name.trim() === '' ? null : data.middle_name,
		role: data.role,
		contact_number: data.contact_number.trim() === '' ? null : data.contact_number,
		address: data.address.trim() === '' ? null : data.address,
		is_active: data.is_active
	};
}

/** Lenient single-field read used by validateUserField (never throws). */
function editDataToPayloadLenient(data: UserEditData): Record<keyof UserEditData, unknown> {
	return editDataToPayloadRaw(data);
}

const USER_FIELD_LABELS: Record<keyof UserEditData, string> = {
	first_name: 'First Name',
	last_name: 'Last Name',
	middle_name: 'Middle Name',
	role: 'Role',
	contact_number: 'Contact Number',
	address: 'Address',
	is_active: 'Account Status'
};

/** Server-side audit diff between the stored profile and the submitted payload. Pure. */
export function computeUserChanges(
	original: UserEditData,
	updated: UserEditData
): Record<string, { old: unknown; new: unknown }> | null {
	const changes: Record<string, { old: unknown; new: unknown }> = {};
	for (const key of Object.keys(original) as (keyof UserEditData)[]) {
		const oldVal = original[key];
		const newVal = updated[key];
		if (String(oldVal) !== String(newVal)) {
			const displayOld = key === 'is_active' ? (oldVal ? 'Active' : 'Archived') : oldVal;
			const displayNew = key === 'is_active' ? (newVal ? 'Active' : 'Archived') : newVal;
			changes[USER_FIELD_LABELS[key]] = {
				old: displayOld === '' ? null : displayOld,
				new: displayNew === '' ? null : displayNew
			};
		}
	}
	return Object.keys(changes).length > 0 ? changes : null;
}

/** True when any field differs from the snapshot (drives the dirty guard). Pure. */
export function isUserEditDirty(original: UserEditData, current: UserEditData): boolean {
	return (Object.keys(original) as (keyof UserEditData)[]).some(
		(key) => String(original[key]) !== String(current[key])
	);
}

// ─── Role/status governance guard (D9/I10: System Admin immunity, RC-1) ────

export interface RoleGovernanceViewer {
	id: string;
	role: string;
	isRoot: boolean;
}

export interface RoleGovernanceTarget {
	id: string;
	role: string;
}

/**
 * Whether the viewer may CHANGE the target's role. Pure and target-role
 * aware (D9/I10):
 * - no one may govern themselves (self-demotion lockout),
 * - Root may govern any other account, including System Admins,
 * - a System Admin may govern non-admin accounts but NOT other System Admins.
 * Promotion (granting System Admin) is unchanged: a non-admin target is still
 * governable by a System Admin.
 */
export function canGovernTarget(
	viewer: RoleGovernanceViewer,
	target: RoleGovernanceTarget
): boolean {
	if (viewer.id === target.id) return false;
	if (viewer.isRoot) return true;
	return viewer.role === 'System Admin' && target.role !== 'System Admin';
}

/**
 * Human denial message for when `canGovernTarget` returns false. Pure; called
 * only on the denial path, so it reasons from failure rather than allowance.
 */
export function roleGovernanceDenial(
	viewer: RoleGovernanceViewer,
	target: RoleGovernanceTarget
): string {
	if (viewer.id === target.id) return 'You cannot change your own role.';
	if (target.role === 'System Admin') {
		return "Only the Root account can change a System Admin's role.";
	}
	return 'Only System Admins can change user roles.';
}

/**
 * Whether the viewer may archive/restore or delete the target's account
 * (D9/I10). This is the immunity half of the archive/delete rule — the
 * caller's `users.archive` / `users.delete` permission is checked separately.
 * Unlike `canGovernTarget` (role changes are System-Admin-only), status/delete
 * permissions are granted per user, so any permitted actor may govern a
 * non-admin target; only Root may govern a System Admin.
 */
export function canGovernStatus(
	viewer: RoleGovernanceViewer,
	target: RoleGovernanceTarget
): boolean {
	if (viewer.id === target.id) return false;
	if (viewer.isRoot) return true;
	return target.role !== 'System Admin';
}

// ─── Activity grouping ──────────────────────────────────────────────────────

const DOCUMENT_OP_EVENTS = new Set(['UPLOAD_FILE', 'DECRYPT_FILE', 'SHARE_FILE', 'ARCHIVE_FILE']);
const KEY_EVENTS = new Set(['GENERATE_ENCRYPTION_KEYS']);

/** Buckets the flat audit feed for the security summary card. Pure. */
export function groupUserActivity(entries: UserActivityEntry[]): UserActivityGroups {
	return {
		lastLogin: entries.find((e) => e.event_type === 'Logged In') ?? null,
		keyEvents: entries.filter((e) => KEY_EVENTS.has(e.event_type)),
		documentOps: entries.filter((e) => DOCUMENT_OP_EVENTS.has(e.event_type)),
		all: entries
	};
}

// ─── Misc display helpers ───────────────────────────────────────────────────

/** Relative "x ago" label for audit timestamps (compact security summary). */
export function formatRelativeTime(iso: string): string {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return 'N/A';
	const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
	if (seconds < 60) return 'just now';
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h ago`;
	const days = Math.floor(hours / 24);
	if (days < 30) return `${days}d ago`;
	return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** zod schema for the cases-tab team-role guard (pure, testable). */
export const TeamRoleGuardSchema = z.object({
	viewerHasApplicationsView: z.boolean(),
	targetRole: z.string()
});

/**
 * The cases tab is only meaningful for roles applications can be assigned to
 * (teams). Administrative roles get an explanatory empty state instead. Pure.
 */
export function isCaseBearingRole(role: string): boolean {
	return role !== 'System Admin' && role !== 'User Admin';
}
