import type { ApplicationStatus } from './types';

/**
 * Returns the raw HSL triplet (e.g. `'221.2 83.2% 53.3%'`) for an application
 * status. Components inject this into CSS inline styles so they can build
 * `hsl(...)` / `hsl(... / alpha)` - readable on light & dark surfaces.
 * Pipeline order progresses cool (early) → warm-green (done).
 */
export const STATUS_STYLES: Record<ApplicationStatus, { hsl: string }> = {
	'Client Intake': { hsl: '215 16% 47%' },
	Drafting: { hsl: '32 95% 40%' },
	Filing: { hsl: '217 91% 50%' },
	Examination: { hsl: '262 83% 55%' },
	Publication: { hsl: '188 86% 35%' },
	Grant: { hsl: '160 84% 32%' },
	Completed: { hsl: '142 71% 38%' }
};

export function getStatusHsl(status: ApplicationStatus): string {
	return STATUS_STYLES[status]?.hsl ?? '215 16% 47%';
}
