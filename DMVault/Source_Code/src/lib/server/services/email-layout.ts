/**
 * Shared DMV IP Consulting email shell — logo header, dark hero band, body
 * slot, and footer. Kept free of env / Resend imports so modules that must
 * stay unit-testable under Vitest's node project (e.g. deadline-reminders.ts)
 * can use it.
 *
 * `heroSubtitle` / `content` are trusted markup — escape interpolated values
 * with {@link escapeHtml} before passing them in. Plain-value params
 * (`heroTitle`, `footerNote`, `siteUrl`, button `href` / `label`) are escaped
 * here.
 */

export const EMAIL_LOGO_URL =
	'https://fudnknuvhfdspnlyqlgs.supabase.co/storage/v1/object/public/public-data/dmv-logo.png';

/** Escapes HTML-significant characters in interpolated email values. */
export function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/** Brand CTA button, centered through a full-width table for email-client support. */
export function buildEmailButton(params: { href: string; label: string }): string {
	const href = escapeHtml(params.href);
	const label = escapeHtml(params.label);
	return `<table width="100%" border="0" cellspacing="0" cellpadding="0">
  <tr>
    <td align="center">
      <a href="${href}" target="_blank" style="display: inline-block; padding: 14px 32px; background-color: #3e4e4f; color: #F4F5F8; text-decoration: none; border-radius: 11.2px; font-size: 16px; font-weight: 600; letter-spacing: 0.02em;">${label}</a>
    </td>
  </tr>
</table>`;
}

export function buildEmailLayout(params: {
	/** Plain text — escaped; also used as the document title. */
	heroTitle: string;
	/** Trusted markup shown under the hero title. */
	heroSubtitle: string;
	/** Trusted markup for the body slot. */
	content: string;
	/** Plain-text disclaimer above the copyright line — escaped. */
	footerNote: string;
	/** Full origin (https://…) linked in the footer; displayed protocol-free. */
	siteUrl: string;
}): string {
	const heroTitle = escapeHtml(params.heroTitle);
	const footerNote = escapeHtml(params.footerNote);
	const siteUrl = escapeHtml(params.siteUrl);
	const siteLabel = escapeHtml(params.siteUrl.replace(/^https?:\/\//, ''));
	return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${heroTitle} — DMV IP Consulting</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F4F5F8; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; color: #3e4e4f;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F4F5F8; padding: 60px 20px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; width: 100%; background-color: #F4F5F8; border: 1px solid #EBEBEB; border-radius: 11.2px; overflow: hidden; box-shadow: 0 1px 3px 0px rgba(65, 74, 87, 0.1), 0 1px 2px -1px rgba(65, 74, 87, 0.1);">
          <tr>
            <td align="center" style="padding: 32px 40px; background-color: #F4F5F8; border-bottom: 1px solid #EBEBEB;">
              <img src="${EMAIL_LOGO_URL}" alt="DMV IP CONSULTING" height="48" style="height: 48px; width: auto; display: block; border: 0;" />
            </td>
          </tr>
          <tr>
            <td style="background-color: #3e4e4f; padding: 48px 40px; text-align: center;">
              <h1 style="color: #F4F5F8; margin: 0 0 12px 0; font-size: 28px; font-weight: 700; letter-spacing: -0.02em;">${heroTitle}</h1>
              <p style="color: rgba(244, 245, 248, 0.9); margin: 0; font-size: 16px; line-height: 1.5; max-width: 480px; display: inline-block;">${params.heroSubtitle}</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 40px; text-align: center; background-color: #F4F5F8;">
              ${params.content}
            </td>
          </tr>
          <tr>
            <td style="background-color: #F4F5F8; padding: 32px 40px; text-align: center; border-top: 1px solid #EBEBEB;">
              <p style="margin: 0 0 12px 0; font-size: 14px; font-weight: 600; color: #3e4e4f;">DMV IP CONSULTING</p>
              <p style="margin: 0 0 16px 0; font-size: 13px; color: rgba(65, 74, 87, 0.71); line-height: 1.5;">${footerNote}</p>
              <p style="margin: 0; font-size: 12px; color: rgba(65, 74, 87, 0.5);">
                &copy; DMV IP Consulting. All rights reserved.<br>
                <a href="${siteUrl}" style="color: #3e4e4f; text-decoration: underline; font-weight: 600;">${siteLabel}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
