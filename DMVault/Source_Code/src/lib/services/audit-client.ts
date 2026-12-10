export type AuditSeverity = 'warning' | 'danger' | 'neutral' | 'notice';

export interface BrowserAuditParams {
	eventType: string;
	details: string;
	severityLevel?: AuditSeverity;
	changes?: Record<string, { old: unknown; new: unknown }> | null;
}

/** Sends browser-originated audit events through the server proxy. */
export async function logAudit(params: BrowserAuditParams): Promise<void> {
	try {
		const response = await fetch('/api/audit', {
			method: 'POST',
			credentials: 'same-origin',
			keepalive: true,
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(params)
		});

		if (!response.ok) {
			console.error(`Failed to log audit event via proxy (${response.status}).`);
		}
	} catch (error) {
		console.error('Failed to log audit event via proxy:', error);
	}
}
