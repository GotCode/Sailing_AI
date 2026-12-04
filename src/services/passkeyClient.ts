// Native (iOS / Android) passkey ceremonies via react-native-passkey.
//
// Requires a development or production build (not Expo Go), iOS 15+ / Android 9+ (API 28),
// and the app associated with the Relying Party domain:
//   iOS     - Associated Domains "webcredentials:<rpId>" (added by app.config.js from
//             EXPO_PUBLIC_PASSKEY_RP_ID) + apple-app-site-association served by the backend
//   Android - assetlinks.json with get_login_creds served by the backend
// See docs/PASSKEYS.md. Metro uses passkeyClient.web.ts for the web build instead.
import Constants from 'expo-constants';
import type { PasskeyAssertion, PasskeyAttestation } from './passkeyTypes';

// Loaded defensively: the native module is absent in Expo Go and in Jest.
let NativePasskey: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  NativePasskey = require('react-native-passkey').Passkey;
} catch {
  NativePasskey = null;
}

function domainConfigured(): boolean {
  const extra = (Constants.expoConfig?.extra ?? {}) as { passkeys?: { rpId?: string } };
  return !!extra.passkeys?.rpId;
}

export async function isPasskeySupported(): Promise<boolean> {
  try {
    return !!NativePasskey && domainConfigured() && NativePasskey.isSupported() === true;
  } catch {
    return false;
  }
}

/** Ensure the fields the server expects are present (some platforms omit them). */
function normalize<T extends { id: string; rawId?: string; clientExtensionResults?: object; type?: string }>(result: T) {
  return {
    ...result,
    rawId: result.rawId ?? result.id,
    type: 'public-key',
    clientExtensionResults: result.clientExtensionResults ?? {},
  };
}

export async function createPasskey(options: Record<string, unknown>): Promise<PasskeyAttestation> {
  if (!NativePasskey) throw new Error('Passkeys need the installed Sailing AI app (not Expo Go).');
  const result = await NativePasskey.create(options);
  return normalize(result) as PasskeyAttestation;
}

export async function getPasskey(options: Record<string, unknown>): Promise<PasskeyAssertion> {
  if (!NativePasskey) throw new Error('Passkeys need the installed Sailing AI app (not Expo Go).');
  const result = await NativePasskey.get(options);
  return normalize(result) as PasskeyAssertion;
}

/** True when the user dismissed the OS sheet (not an error worth an alert). */
export function isPasskeyCancellation(error: unknown): boolean {
  const e = error as { error?: string; name?: string; message?: string };
  return /cancel|NotAllowed|UserCancelled/i.test(`${e?.error ?? ''} ${e?.name ?? ''} ${e?.message ?? ''}`);
}
