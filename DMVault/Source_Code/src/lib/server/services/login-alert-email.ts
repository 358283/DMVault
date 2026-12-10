import { buildEmailButton, buildEmailLayout, escapeHtml } from './email-layout';

/**
 * Pure builders for the "new IP sign-in" security alert email.
 *
 * Kept free of env / Resend imports so they stay unit-testable under Vitest's
 * node project (same split as `deadline-reminders.ts`).
 */

export const NEW_IP_LOGIN_EMAIL_SUBJECT = 'Security alert: new sign-in from a new IP address';

export interface NewIpLoginEmailParams {
	recipientName: string;
	ipAddress: string;
	previousIp: string | null;
	siteUrl: string;
}

function securitySettingsUrl(siteUrl: string): string {
	return `${siteUrl.replace(/\/+$/, '')}/account/settings`;
}

/** Builds the HTML body for the new-IP sign-in alert. */
export function buildNewIpLoginEmailHtml(params: NewIpLoginEmailParams): string {
	const name = escapeHtml(params.recipientName);
	const ip = escapeHtml(params.ipAddress);
	const previousIp = escapeHtml(params.previousIp ?? 'Unknown');
	const settingsUrl = securitySettingsUrl(params.siteUrl);

	return buildEmailLayout({
		heroTitle: 'New Sign-In Detected',
		heroSubtitle: `Hi <strong>${name}</strong>, we detected a sign-in to your <strong>DMV IP Consulting</strong> account from a new IP address.`,
		content: `<p style="margin: 0 0 24px 0; font-size: 16px; color: #3e4e4f; line-height: 1.6;">
      If this was you, no action is needed. If you do not recognize this sign-in, change your password immediately and contact your system administrator.
    </p>
    <div style="margin: 0 0 32px 0; padding: 20px; background-color: rgba(62, 78, 79, 0.06); border: 1px solid rgba(62, 78, 79, 0.2); border-radius: 11.2px; text-align: left;">
      <p style="margin: 0 0 8px 0; font-size: 13px; color: rgba(65, 74, 87, 0.71);">Current IP address</p>
      <p style="margin: 0 0 16px 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 18px; font-weight: 700; color: #3e4e4f;">${ip}</p>
      <p style="margin: 0 0 8px 0; font-size: 13px; color: rgba(65, 74, 87, 0.71);">Previous IP address</p>
      <p style="margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 16px; font-weight: 600; color: #3e4e4f;">${previousIp}</p>
    </div>
    ${buildEmailButton({ href: settingsUrl, label: 'Review Account Security' })}
    <p style="margin: 32px 0 0 0; font-size: 13px; color: rgba(65, 74, 87, 0.71); line-height: 1.5;">
      If the button above doesn't work, copy and paste this URL into your web browser:<br>
      <a href="${escapeHtml(settingsUrl)}" style="color: #3e4e4f; word-break: break-all; font-weight: 600; text-decoration: underline;">${escapeHtml(settingsUrl)}</a>
    </p>`,
		footerNote:
			'This security alert was sent because your account signed in from a new IP address. If you did not perform this sign-in, contact your system administrator immediately.',
		siteUrl: params.siteUrl
	});
}

/** Plain-text twin of {@link buildNewIpLoginEmailHtml}. */
export function buildNewIpLoginEmailText(params: NewIpLoginEmailParams): string {
	return `Hi ${params.recipientName},

We detected a sign-in to your DMV IP Consulting account from a new IP address.

Current IP address: ${params.ipAddress}
Previous IP address: ${params.previousIp ?? 'Unknown'}

If this was you, no action is needed. If you do not recognize this sign-in, change your password immediately and contact your system administrator.

Review your account security: ${securitySettingsUrl(params.siteUrl)}

- DMV IP Consulting (automated message, do not reply)`;
}
