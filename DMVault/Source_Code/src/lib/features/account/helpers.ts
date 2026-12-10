import { NEW_IP_LOGIN_EVENT_TYPE } from '$lib/features/audit-logs/types';
import type { GeoIpResponse } from './types';

// ─── User-agent parsing (regex-based, no dependency) ────────────────────────

export type DeviceType = 'desktop' | 'mobile' | 'tablet' | 'unknown';

export interface ParsedUserAgent {
	/** e.g. "Chrome 126", "Safari", "Firefox 127". */
	browser: string;
	/** e.g. "Windows", "macOS", "Android". */
	os: string;
	deviceType: DeviceType;
}

/** Parses a GoTrue session user-agent into display-friendly parts. Pure. */
export function parseUserAgent(ua: string | null | undefined): ParsedUserAgent {
	if (!ua) return { browser: 'Unknown browser', os: 'Unknown OS', deviceType: 'unknown' };

	return { browser: parseBrowser(ua), os: parseOs(ua), deviceType: parseDeviceType(ua) };
}

function parseBrowser(ua: string): string {
	// Order matters: derivative browsers must be checked before their engines.
	const rules: [RegExp, string][] = [
		[/Edg(?:e|A|iOS)?\/([\d.]+)/, 'Edge'],
		[/OPR\/([\d.]+)/, 'Opera'],
		[/Chrome\/([\d.]+)/, 'Chrome'],
		[/Firefox\/([\d.]+)/, 'Firefox'],
		[/Version\/([\d.]+).*Safari\//, 'Safari'],
		[/Safari\//, 'Safari']
	];
	for (const [re, name] of rules) {
		const match = ua.match(re);
		if (match) {
			const major = match[1] ? match[1].split('.')[0] : '';
			return major ? `${name} ${major}` : name;
		}
	}
	return 'Unknown browser';
}

function parseOs(ua: string): string {
	if (/Windows NT/.test(ua)) return 'Windows';
	if (/Android/.test(ua)) return 'Android';
	if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
	if (/Mac OS X/.test(ua)) return 'macOS';
	if (/Linux/.test(ua)) return 'Linux';
	if (/CrOS/.test(ua)) return 'ChromeOS';
	return 'Unknown OS';
}

function parseDeviceType(ua: string): DeviceType {
	if (/iPad|Tablet/.test(ua)) return 'tablet';
	if (/Mobi|iPhone|iPod|Android.*Mobile/.test(ua)) return 'mobile';
	if (/Windows NT|Mac OS X|Linux|CrOS/.test(ua)) return 'desktop';
	return 'unknown';
}

// ─── GeoIP label + private-IP handling ──────────────────────────────────────

/** True for loopback / RFC-1918 / link-local addresses (no GeoIP lookup). Pure. */
export function isPrivateIp(ip: string | null | undefined): boolean {
	if (!ip) return false;
	if (ip === '::1' || ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) {
		return true;
	}
	return (
		ip.startsWith('10.') ||
		ip.startsWith('127.') ||
		ip.startsWith('169.254.') ||
		ip.startsWith('192.168.') ||
		/^172\.(1[6-9]|2\d|3[01])\./.test(ip)
	);
}

/** Builds the "City, Country" (or partial) label from an ipwho.is payload. Pure. */
export function formatGeoLabel(geo: GeoIpResponse | null | undefined): string | null {
	if (!geo) return null;
	const parts = [geo.city, geo.region, geo.country]
		.map((p) => p?.trim())
		.filter((p): p is string => !!p);
	// City + country is the compact form; dedupe when region == city.
	const unique = parts.filter((p, i) => parts.indexOf(p) === i);
	if (unique.length === 0) return null;
	if (unique.length >= 2) return `${unique[0]}, ${unique[unique.length - 1]}`;
	return unique[0];
}

// ─── Security activity feed ─────────────────────────────────────────────────

/**
 * Event types treated as security-relevant for the personal audit log's
 * "Security" filter chip. Everything the account page itself writes is here
 * plus auth lifecycle events.
 */
export const SECURITY_EVENT_TYPES = new Set([
	'Logged In',
	NEW_IP_LOGIN_EVENT_TYPE,
	'Failed Login',
	'Logged Out',
	'Changed Password',
	'Changed 2FA Device',
	'Enabled 2FA',
	'Regenerated Recovery Key',
	'Revoked Other Sessions',
	'GENERATE_ENCRYPTION_KEYS',
	'Edited Account'
]);

/** True when an audit event belongs in the Security-filtered feed. Pure. */
export function isSecurityEvent(eventType: string): boolean {
	return SECURITY_EVENT_TYPES.has(eventType);
}

// ─── Profile edit diff ──────────────────────────────────────────────────────

export interface ProfileEditFields {
	first_name: string;
	middle_name: string | null;
	last_name: string;
	contact_number: string | null;
}

const PROFILE_FIELD_LABELS: Record<keyof ProfileEditFields, string> = {
	first_name: 'First Name',
	middle_name: 'Middle Name',
	last_name: 'Last Name',
	contact_number: 'Contact Number'
};

/**
 * Server-side audit diff between the stored profile and the submitted payload.
 * Returns null when nothing changed (no-op short-circuit). Pure.
 */
export function computeProfileChanges(
	original: ProfileEditFields,
	updated: ProfileEditFields
): Record<string, { old: unknown; new: unknown }> | null {
	const changes: Record<string, { old: unknown; new: unknown }> = {};
	for (const key of Object.keys(PROFILE_FIELD_LABELS) as (keyof ProfileEditFields)[]) {
		const oldVal = original[key] ?? '';
		const newVal = updated[key] ?? '';
		if (oldVal !== newVal) {
			changes[PROFILE_FIELD_LABELS[key]] = { old: oldVal || null, new: newVal || null };
		}
	}
	return Object.keys(changes).length > 0 ? changes : null;
}

/** Severity → badge palette for the activity feed rows. Pure. */
export function severityBadgeClass(severity: string): string {
	switch (severity) {
		case 'danger':
			return 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400';
		case 'warning':
			return 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400';
		case 'notice':
			return 'border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400';
		default:
			return 'border-border bg-muted/50 text-muted-foreground';
	}
}
