/**
 * E-mail delivery for weather alerts (gap G-16), via nodemailer.
 *
 * Configure ONE of:
 *   SMTP_URL=smtps://user:password@smtp.example.com:465
 *   SMTP_HOST, SMTP_PORT (default 587), SMTP_USER, SMTP_PASS, SMTP_SECURE (true for port 465)
 * plus MAIL_FROM="Sailing AI <alerts@example.com>".
 *
 * SMTP_URL=json uses nodemailer's JSON transport (nothing is sent) - used by the tests.
 * With nothing configured, email alerts are skipped and the API reports email: null.
 */
import nodemailer, { Transporter } from 'nodemailer';

let cached: { key: string; transporter: Transporter | null } | null = null;

function configKey(): string {
  const e = process.env;
  return [e.SMTP_URL, e.SMTP_HOST, e.SMTP_PORT, e.SMTP_USER, e.SMTP_SECURE].join('|');
}

export function getMailer(): Transporter | null {
  const key = configKey();
  if (cached && cached.key === key) return cached.transporter;

  const e = process.env;
  let transporter: Transporter | null = null;
  if (e.SMTP_URL === 'json') {
    transporter = nodemailer.createTransport({ jsonTransport: true });
  } else if (e.SMTP_URL) {
    transporter = nodemailer.createTransport(e.SMTP_URL);
  } else if (e.SMTP_HOST) {
    transporter = nodemailer.createTransport({
      host: e.SMTP_HOST,
      port: Number(e.SMTP_PORT || 587),
      secure: e.SMTP_SECURE === 'true',
      auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASS } : undefined,
    });
  }
  cached = { key, transporter };
  return transporter;
}

/** Strip line breaks (header injection) and cap length for e-mail subject lines. */
export function safeSubject(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
}

export interface AlertEmail {
  to: string;
  subject: string;
  text: string;
}

export async function sendAlertEmail(mail: AlertEmail): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const transporter = getMailer();
  if (!transporter) return { success: false, error: 'Email service not configured' };
  try {
    const info = await transporter.sendMail({
      from: process.env.MAIL_FROM || 'Sailing AI <no-reply@localhost>',
      to: mail.to,
      subject: safeSubject(mail.subject),
      text: mail.text, // plain text only - no HTML rendering of user/forecast content
    });
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error('Email send error:', error);
    return { success: false, error: 'Email could not be sent' };
  }
}
