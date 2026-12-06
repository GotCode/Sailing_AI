/**
 * Password reset by email.
 *
 * A reset token is 32 random bytes (base64url, 43 characters). The email carries it twice: in a
 * link to the Web app (APP_WEB_URL/?reset=<token>) and as a code the phone apps accept. Only its
 * SHA-256 hash is stored. Tokens expire after PASSWORD_RESET_TTL_MINUTES (default 30) and work once.
 *
 *   APP_WEB_URL                 Address of the Web app the link opens, e.g. https://sailing.example.com.
 *                               Defaults to the first http(s) WEBAUTHN_ORIGINS entry, else
 *                               http://localhost:8081 (Expo web dev server).
 *   PASSWORD_RESET_TTL_MINUTES  Token lifetime, 5-120 minutes (default 30).
 */
import crypto from 'crypto';
import { sendAlertEmail } from './mailer';

export const DEFAULT_RESET_TTL_MINUTES = 30;
/** Reset emails per account per hour; further requests are answered the same way but send nothing. */
export const MAX_RESET_EMAILS_PER_HOUR = 3;

export function resetTtlMinutes(env: Record<string, string | undefined> = process.env): number {
  const value = Number(env.PASSWORD_RESET_TTL_MINUTES);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_RESET_TTL_MINUTES;
  return Math.min(120, Math.max(5, Math.round(value)));
}

export function createResetToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, tokenHash: hashResetToken(token) };
}

export function hashResetToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

/** A reset token as issued: 43 base64url characters. Anything else is rejected before a database lookup. */
export function isWellFormedResetToken(token: unknown): token is string {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);
}

/** Problem with APP_WEB_URL, or null when it is unset or usable. */
export function appWebUrlProblem(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('scheme');
    return null;
  } catch {
    return `APP_WEB_URL must be the Web app's address, like https://sailing.example.com (got "${value}").`;
  }
}

export function appWebUrl(env: Record<string, string | undefined> = process.env): string {
  if (env.APP_WEB_URL && !appWebUrlProblem(env.APP_WEB_URL)) return env.APP_WEB_URL.replace(/\/+$/, '');
  const origin = (env.WEBAUTHN_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .find((o) => /^https?:\/\//.test(o));
  return (origin || 'http://localhost:8081').replace(/\/+$/, '');
}

export function resetLink(token: string, env: Record<string, string | undefined> = process.env): string {
  return `${appWebUrl(env)}/?reset=${encodeURIComponent(token)}`;
}

export async function sendResetEmail(to: string, name: string, token: string, ttlMinutes: number) {
  const text = [
    `Hello ${name},`,
    '',
    'Someone (hopefully you) asked to reset the password of your Sailing AI account.',
    '',
    'To choose a new password, open this link:',
    resetLink(token),
    '',
    `Or, in the Sailing AI phone app, tap "Forgot password?" then "I have a reset code" and enter this code:`,
    token,
    '',
    `The link and code work once and expire in ${ttlMinutes} minutes.`,
    'After you set the new password you are signed in straight away, and other devices are signed out.',
    '',
    'If you have a passkey on this device, you can also just sign in with it; no reset is needed.',
    '',
    "If you didn't ask for this, ignore this email: your password stays the same.",
  ].join('\n');
  return sendAlertEmail({ to, subject: 'Reset your Sailing AI password', text });
}

export async function sendPasswordChangedEmail(to: string, name: string, passkeyCount: number) {
  const passkeyLine =
    passkeyCount > 0
      ? `Your account also has ${passkeyCount} passkey${passkeyCount === 1 ? '' : 's'}, which still work. ` +
        "If you don't recognise one, remove it in the app: Profile > Passkeys."
      : 'Tip: add a passkey in the app (Profile > Passkeys) to sign in without a password next time.';
  const text = [
    `Hello ${name},`,
    '',
    'The password of your Sailing AI account was just changed with a reset link, and all other devices were signed out.',
    '',
    passkeyLine,
    '',
    "If you didn't do this, reset your password again straight away and check your passkeys.",
  ].join('\n');
  return sendAlertEmail({ to, subject: 'Your Sailing AI password was changed', text });
}
