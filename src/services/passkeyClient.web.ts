// Web passkey ceremonies via the browser WebAuthn API (@simplewebauthn/browser).
// Browsers only allow WebAuthn on HTTPS origins (or http://localhost) whose host matches the
// server's WEBAUTHN_RP_ID.
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import type { PasskeyAssertion, PasskeyAttestation } from './passkeyTypes';

export async function isPasskeySupported(): Promise<boolean> {
  try {
    return browserSupportsWebAuthn();
  } catch {
    return false;
  }
}

export async function createPasskey(options: Record<string, unknown>): Promise<PasskeyAttestation> {
  return (await startRegistration({ optionsJSON: options as any })) as unknown as PasskeyAttestation;
}

export async function getPasskey(options: Record<string, unknown>): Promise<PasskeyAssertion> {
  return (await startAuthentication({ optionsJSON: options as any })) as unknown as PasskeyAssertion;
}

export function isPasskeyCancellation(error: unknown): boolean {
  const e = error as { name?: string; message?: string };
  return e?.name === 'NotAllowedError' || /cancel|NotAllowed|timed out/i.test(e?.message ?? '');
}
