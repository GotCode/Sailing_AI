// Backend calls for passkey registration, sign-in and management.
// The platform ceremony (OS passkey sheet) is injected so this module is testable in Node.
import { API_URL } from '../config/api';
import * as defaultClient from './passkeyClient';
import type { PasskeyClient, PasskeySummary } from './passkeyTypes';

export interface PasskeySignInResult {
  token: string;
  user: { id: string; email: string; name: string };
}

async function call<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const { token, headers, ...rest } = init;
  const response = await fetch(`${API_URL}${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers as Record<string, string> | undefined),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      (data as { error?: string }).error ||
      (data as { errors?: Array<{ msg: string }> }).errors?.[0]?.msg ||
      `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data as T;
}

/** Create a passkey on this device and attach it to the signed-in account. */
export async function registerPasskey(token: string, name?: string, client: PasskeyClient = defaultClient): Promise<PasskeySummary> {
  const { challengeId, options } = await call<{ challengeId: string; options: Record<string, unknown> }>(
    '/auth/passkeys/register/options',
    { method: 'POST', token }
  );
  const response = await client.createPasskey(options);
  const { passkey } = await call<{ passkey: PasskeySummary }>('/auth/passkeys/register/verify', {
    method: 'POST',
    token,
    body: JSON.stringify({ challengeId, response, ...(name ? { name } : {}) }),
  });
  return passkey;
}

/** Sign in with any passkey saved on this device for the Sailing AI domain - no email or password. */
export async function signInWithPasskey(client: PasskeyClient = defaultClient): Promise<PasskeySignInResult> {
  const { challengeId, options } = await call<{ challengeId: string; options: Record<string, unknown> }>(
    '/auth/passkeys/login/options',
    { method: 'POST' }
  );
  const response = await client.getPasskey(options);
  return call<PasskeySignInResult>('/auth/passkeys/login/verify', {
    method: 'POST',
    body: JSON.stringify({ challengeId, response }),
  });
}

export async function listPasskeys(token: string): Promise<PasskeySummary[]> {
  const { passkeys } = await call<{ passkeys: PasskeySummary[] }>('/auth/passkeys', { token });
  return passkeys;
}

export async function renamePasskey(token: string, id: string, name: string): Promise<PasskeySummary> {
  const { passkey } = await call<{ passkey: PasskeySummary }>(`/auth/passkeys/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    token,
    body: JSON.stringify({ name }),
  });
  return passkey;
}

export async function deletePasskey(token: string, id: string): Promise<void> {
  await call(`/auth/passkeys/${encodeURIComponent(id)}`, { method: 'DELETE', token });
}
