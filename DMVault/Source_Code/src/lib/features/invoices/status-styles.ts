import type { InvoiceStatus } from './types';

/**
 * Dynamic HSL configuration per invoice status. Hue/saturation/lightness
 * triplets consumed by InvoiceStatusBadge as `hsl(...)` / `hsl(... / alpha)` -
 * readable on light & dark surfaces. Receivable lifecycle progresses
 * neutral (draft) → cool (issued) → warm (partial/overdue) → green (paid).
 */
export const STATUS_STYLES: Record<InvoiceStatus, { hsl: string }> = {
	Draft: { hsl: '215 16% 47%' },
	Issued: { hsl: '217 91% 50%' },
	'Partially Paid': { hsl: '32 95% 40%' },
	Overdue: { hsl: '0 84% 60%' },
	Paid: { hsl: '142 71% 38%' },
	Cancelled: { hsl: '215 14% 55%' },
	Void: { hsl: '240 5% 45%' }
};

export function getStatusHsl(status: InvoiceStatus): string {
	return STATUS_STYLES[status]?.hsl ?? '215 16% 47%';
}
