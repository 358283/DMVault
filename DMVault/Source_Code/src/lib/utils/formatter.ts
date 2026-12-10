/**
 * Formats an ISO date/timestamp string as "Mar 15, 2026". Null-safe.
 */
export function formatDate(dateString: string | null | undefined): string {
	if (!dateString) return 'N/A';
	const date = new Date(dateString);
	if (Number.isNaN(date.getTime())) return 'N/A';
	return date.toLocaleDateString('en-US', {
		month: 'short',
		day: 'numeric',
		year: 'numeric'
	});
}

/**
 * Formats an ISO timestamp as time-only, e.g. "10:15 AM". Null-safe.
 */
export function formatTime(dateString: string | null | undefined): string {
	if (!dateString) return 'N/A';
	const date = new Date(dateString);
	if (Number.isNaN(date.getTime())) return 'N/A';
	return date.toLocaleTimeString('en-US', {
		hour: 'numeric',
		minute: '2-digit',
		hour12: true
	});
}

/**
 * Returns a human-readable relative time string like "5 minutes ago".
 * Falls back to day count for anything older than 24 hours.
 */
export function formatRelativeTime(dateString: string | null | undefined): string {
	if (!dateString) return '';
	const date = new Date(dateString);
	if (Number.isNaN(date.getTime())) return '';
	const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
	if (seconds < 60) return 'just now';
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
	const days = Math.floor(hours / 24);
	return `${days} day${days === 1 ? '' : 's'} ago`;
}

/**
 * Formats a byte count as "1.2 MB". Null-safe, base-1024.
 */
export function formatBytes(bytes: number | null | undefined): string {
	if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return 'N/A';
	if (bytes < 1024) return `${bytes} B`;
	const units = ['KB', 'MB', 'GB', 'TB'];
	let value = bytes;
	let unit = -1;
	do {
		value /= 1024;
		unit++;
	} while (value >= 1024 && unit < units.length - 1);
	return `${value.toFixed(1)} ${units[unit]}`;
}

/**
 * Formats a number as Philippine pesos, e.g. "₱11,200.00". Null-safe.
 */
export function formatCurrency(value: number | string | null | undefined): string {
	const num = Number(value ?? 0);
	const safe = Number.isFinite(num) ? num : 0;
	return `₱${safe.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Formats a person's name as "F. M. Last" — first/middle initials + surname.
 * Matches the display format used in audit log entries.
 */

export function formatName(firstName: string, middleName: string | null, lastName: string): string {
	return (
		(firstName ? `${firstName[0]}. ` : '') +
		(middleName ? `${middleName[0]}. ` : '') +
		lastName
	).trim();
}

/**
 * Formats a person's full name as "First Middle Last". Null-safe; returns an
 * empty string when no name parts exist. Used where abbreviated names would be
 * ambiguous (e.g. two recipients sharing first/last initials).
 */
export function formatFullName(
	firstName: string | null | undefined,
	middleName: string | null | undefined,
	lastName: string | null | undefined
): string {
	return [firstName, middleName, lastName].filter((part) => part?.trim()).join(' ');
}
