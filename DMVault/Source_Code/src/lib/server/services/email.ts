import { env } from '$env/dynamic/private';
import { Resend } from 'resend';
import { buildEmailButton, buildEmailLayout, escapeHtml } from './email-layout';
import {
	buildNewIpLoginEmailHtml,
	buildNewIpLoginEmailText,
	NEW_IP_LOGIN_EMAIL_SUBJECT
} from './login-alert-email';

/**
 * Transactional email service backed by Resend.
 *
 * SERVER-ONLY: never import from client-side code. Configuration lives in
 * `RESEND_API_KEY` (required, the sender silently disables without it) and
 * `RESEND_FROM_EMAIL` (optional; falls back to the Resend sandbox sender,
 * which only delivers to the Resend account owner's address).
 */

export type EmailResult = { success: true } | { success: false; error: string };

const DEFAULT_FROM = 'DMV IP Consulting <onboarding@resend.dev>';

function buildResetPasswordHtml(recipientName: string, resetLink: string, siteUrl: string): string {
	const name = escapeHtml(recipientName);
	const link = escapeHtml(resetLink);
	return buildEmailLayout({
		heroTitle: 'Password Reset Requested',
		heroSubtitle: `Hi <strong>${name}</strong>, an administrator has reset the password for your <strong>DMV IP Consulting</strong> account.`,
		content: `<p style="margin: 0 0 32px 0; font-size: 16px; color: #3e4e4f; line-height: 1.6;">
      Use the button below to choose a new password. The link is <strong>single-use</strong> and <strong>time-limited</strong>.
    </p>
    ${buildEmailButton({ href: resetLink, label: 'Reset Your Password' })}
    <p style="margin: 32px 0 0 0; font-size: 13px; color: rgba(65, 74, 87, 0.71); line-height: 1.5;">
      If the button above doesn't work, copy and paste this URL into your web browser:<br>
      <a href="${link}" style="color: #3e4e4f; word-break: break-all; font-weight: 600; text-decoration: underline;">${link}</a>
    </p>
    <div style="margin: 32px 0 0 0; padding: 16px 20px; background-color: rgba(214, 138, 46, 0.08); border: 1px solid rgba(214, 138, 46, 0.35); border-radius: 11.2px; text-align: left;">
      <p style="margin: 0; font-size: 13px; line-height: 1.6; color: #92400e;">
        <strong>Encrypted files:</strong> your encrypted files stay accessible only if you confirm
        your recovery key during the reset. Without it, fresh encryption keys are generated and old
        files can no longer be decrypted.
      </p>
    </div>`,
		footerNote:
			'This password reset was requested by an administrator for your email address. If you did not expect it, please contact your system administrator immediately.',
		siteUrl
	});
}

function buildResetPasswordText(recipientName: string, resetLink: string): string {
	return `Hi ${recipientName},

An administrator has reset the password for your DMV IP Consulting account. Open the link below to choose a new password. The link is single-use and time-limited.

${resetLink}

Encrypted files: your encrypted files stay accessible only if you confirm your recovery key during the reset. Without it, fresh encryption keys are generated and old files can no longer be decrypted.

If you did not expect this reset, contact your system administrator immediately.

- DMV IP Consulting (automated message, do not reply)`;
}

/**
 * Sends a transactional email through Resend. When `to` is omitted the message
 * is addressed to the sender itself. Pair it with `bcc` for one-to-many
 * digests that keep recipient addresses private in a single Resend API call
 * (e.g. the weekly deadline digest).
 *
 * Fails closed: any provider/configuration problem returns success: false so
 * the caller surfaces the error instead of implying the email went out.
 */
export async function sendEmail(params: {
	to?: string;
	bcc?: string[];
	subject: string;
	html: string;
	text: string;
}): Promise<EmailResult> {
	const apiKey = env.RESEND_API_KEY;
	if (!apiKey) {
		console.error('Email aborted: RESEND_API_KEY is not configured.');
		return { success: false, error: 'The email service is not configured on the server.' };
	}

	const from = env.RESEND_FROM_EMAIL ?? DEFAULT_FROM;
	const resend = new Resend(apiKey);
	const { error } = await resend.emails.send({
		from,
		to: params.to ?? from,
		bcc: params.bcc,
		subject: params.subject,
		html: params.html,
		text: params.text
	});

	if (error) {
		console.error('Resend email error:', error);
		return { success: false, error: error.message ?? 'The email provider rejected the request.' };
	}
	return { success: true };
}

/**
 * Emails an admin-generated password recovery link to the target user.
 */
export async function sendPasswordResetEmail(params: {
	to: string;
	recipientName: string;
	resetLink: string;
	siteUrl: string;
}): Promise<EmailResult> {
	return sendEmail({
		to: params.to,
		subject: 'Reset your DMV IP Consulting password',
		html: buildResetPasswordHtml(params.recipientName, params.resetLink, params.siteUrl),
		text: buildResetPasswordText(params.recipientName, params.resetLink)
	});
}

function buildInviteHtml(recipientName: string, inviteLink: string, siteUrl: string): string {
	const name = escapeHtml(recipientName);
	const link = escapeHtml(inviteLink);
	return buildEmailLayout({
		heroTitle: 'Your DMV IP Consulting Account',
		heroSubtitle: `Hi <strong>${name}</strong>, you've been invited to join <strong>DMV IP Consulting</strong>.`,
		content: `<p style="margin: 0 0 32px 0; font-size: 16px; color: #3e4e4f; line-height: 1.6;">
      Use the button below to set up your account and create your password. The link is <strong>single-use</strong> and <strong>time-limited</strong>.
    </p>
    ${buildEmailButton({ href: inviteLink, label: 'Accept Invitation' })}
    <p style="margin: 32px 0 0 0; font-size: 13px; color: rgba(65, 74, 87, 0.71); line-height: 1.5;">
      If the button above doesn't work, copy and paste this URL into your web browser:<br>
      <a href="${link}" style="color: #3e4e4f; word-break: break-all; font-weight: 600; text-decoration: underline;">${link}</a>
    </p>`,
		footerNote:
			'This invitation was sent by a system administrator. If you did not expect it, please contact your system administrator immediately.',
		siteUrl
	});
}

function buildInviteText(recipientName: string, inviteLink: string): string {
	return `Hi ${recipientName},

You've been invited to join DMV IP Consulting. Open the link below to set up your account and create your password. The link is single-use and time-limited.

${inviteLink}

If you did not expect this invitation, contact your system administrator immediately.

- DMV IP Consulting (automated message, do not reply)`;
}

/**
 * Emails an admin-generated account setup invitation to the target user.
 * Used by the "Invite Again" flow to replace an expired/invalid invite link.
 */
export async function sendInviteEmail(params: {
	to: string;
	recipientName: string;
	inviteLink: string;
	siteUrl: string;
}): Promise<EmailResult> {
	return sendEmail({
		to: params.to,
		subject: 'You are invited to DMV IP Consulting',
		html: buildInviteHtml(params.recipientName, params.inviteLink, params.siteUrl),
		text: buildInviteText(params.recipientName, params.inviteLink)
	});
}

function buildLoginCodeHtml(code: string, expiresInMinutes: number, siteUrl: string): string {
	const escapedCode = escapeHtml(code);
	return buildEmailLayout({
		heroTitle: 'Your Login Verification Code',
		heroSubtitle:
			'Use the code below to finish signing in to your <strong>DMV IP Consulting</strong> account.',
		content: `<p style="margin: 0 0 24px 0; font-size: 16px; color: #3e4e4f; line-height: 1.6;">
      Enter the following 6-digit code on the sign-in screen to confirm it is you.
    </p>
    <div style="margin: 0 0 24px 0; padding: 20px; background-color: rgba(62, 78, 79, 0.06); border: 1px solid rgba(62, 78, 79, 0.2); border-radius: 11.2px;">
      <span style="font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 36px; font-weight: 700; letter-spacing: 12px; color: #3e4e4f;">${escapedCode}</span>
    </div>
    <p style="margin: 0; font-size: 13px; color: rgba(65, 74, 87, 0.71); line-height: 1.5;">
      This code is <strong>single-use</strong> and expires in <strong>${expiresInMinutes} minutes</strong>.
    </p>\n`,
		footerNote:
			'If you did not request this code, please contact your system administrator immediately.',
		siteUrl
	});
}

function buildLoginCodeText(code: string, expiresInMinutes: number): string {
	return `Your DMV IP Consulting login verification code is: ${code}

Enter this 6-digit code on the sign-in screen to confirm it is you. The code is single-use and expires in ${expiresInMinutes} minutes.

If you did not request this code, contact your system administrator immediately.

- DMV IP Consulting (automated message, do not reply)`;
}

/**
 * Emails a time-limited login verification code for the alternative
 * ("Other way to verify") second-factor path.
 */
export async function sendLoginCodeEmail(params: {
	to: string;
	code: string;
	expiresInMinutes: number;
	siteUrl: string;
}): Promise<EmailResult> {
	return sendEmail({
		to: params.to,
		subject: 'Your DMV IP Consulting login code',
		html: buildLoginCodeHtml(params.code, params.expiresInMinutes, params.siteUrl),
		text: buildLoginCodeText(params.code, params.expiresInMinutes)
	});
}

/** Alerts the account owner that their account signed in from a new IP. */
export async function sendNewIpLoginEmail(params: {
	to: string;
	recipientName: string;
	ipAddress: string;
	previousIp: string | null;
	siteUrl: string;
}): Promise<EmailResult> {
	return sendEmail({
		to: params.to,
		subject: NEW_IP_LOGIN_EMAIL_SUBJECT,
		html: buildNewIpLoginEmailHtml(params),
		text: buildNewIpLoginEmailText(params)
	});
}
