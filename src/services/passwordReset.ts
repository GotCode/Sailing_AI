// Password reset by email: ask for a link, check it, and set a new password.
//
// The backend emails a link (`<app web address>/?reset=<token>`) and the same token as a code,
// so the phone apps can paste it. Resetting returns a session, so the user is signed in at once.
// See backend/src/routes/auth.ts (POST /auth/password/forgot, /reset/verify, /reset).
import { apiRequest, ApiError, FetchLike } from './apiClient';

/** Reset tokens are 32 random bytes in base64url: 43 characters. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface ResetResult {
  token: string;
  user: { id: string; email: string; name: string };
  /** Passkeys on the account: they keep working after a reset. */
  passkeyCount: number;
}

/** Cleans up a pasted code (spaces, line breaks, a whole link) and returns the token, or null. */
export function normalizeResetCode(input: string | null | undefined): string | null {
  if (!input) return null;
  const fromLink = parseResetToken(input.trim());
  if (fromLink) return fromLink;
  const code = input.replace(/\s+/g, '');
  return TOKEN_PATTERN.test(code) ? code : null;
}

/** Reads the token from a reset link (`...?reset=<token>`), or returns null. */
export function parseResetToken(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = /[?&#]reset=([^&#\s]+)/.exec(url);
  if (!match) return null;
  let token: string;
  try {
    token = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return TOKEN_PATTERN.test(token) ? token : null;
}

/** Turns a network failure into a message that can be shown as is. */
async function call<T>(path: string, body: unknown, fetchImpl?: FetchLike): Promise<T> {
  try {
    return await apiRequest<T>(path, { method: 'POST', body, fetchImpl });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new Error('Cannot reach the server. A password reset needs an internet connection - try again when online.');
  }
}

/** Asks the server to email a reset link. The reply is the same whether or not the account exists. */
export async function requestPasswordReset(email: string, fetchImpl?: FetchLike): Promise<string> {
  const data = await call<{ message: string }>('/auth/password/forgot', { email: email.trim() }, fetchImpl);
  return data.message;
}

/** True when the link or code can still be used; throws for a network failure. */
export async function verifyResetToken(token: string, fetchImpl?: FetchLike): Promise<boolean> {
  try {
    await call('/auth/password/reset/verify', { token }, fetchImpl);
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.status === 400) return false;
    throw error;
  }
}

/** Sets the new password and returns a session for immediate sign-in. */
export async function resetPassword(token: string, password: string, fetchImpl?: FetchLike): Promise<ResetResult> {
  return call<ResetResult>('/auth/password/reset', { token, password }, fetchImpl);
}
