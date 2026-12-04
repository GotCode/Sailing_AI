/**
 * WebAuthn / passkey configuration, read from the environment on each call so tests and
 * deployments can change it without code changes.
 *
 *   WEBAUTHN_RP_ID        Relying Party ID = the registrable domain passkeys are bound to,
 *                         e.g. "sailing.example.com". Must match the web origin's host and the
 *                         domain in the iOS associated-domains / Android assetlinks files.
 *   WEBAUTHN_RP_NAME      Name shown in the OS passkey prompt (default "Sailing AI").
 *   WEBAUTHN_ORIGINS      Comma-separated allowed web origins, e.g. "https://sailing.example.com".
 *   ANDROID_PACKAGE       Android application id (default com.sailing.lagoon440).
 *   ANDROID_CERT_SHA256   Comma-separated SHA-256 signing-cert fingerprints ("AA:BB:..").
 *                         Used for assetlinks.json AND to derive the Android app origins
 *                         ("android:apk-key-hash:<base64url>") that native passkeys present.
 *   APPLE_TEAM_ID         Apple developer team id, for apple-app-site-association.
 *   IOS_BUNDLE_ID         iOS bundle identifier (default com.sailing.lagoon440).
 */
export interface WebAuthnConfig {
  rpId: string;
  rpName: string;
  origins: string[];
  androidPackage: string;
  androidCertFingerprints: string[];
  appleTeamId: string;
  iosBundleId: string;
}

const list = (value: string | undefined) =>
  (value || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

/** "AA:BB:CC..." SHA-256 fingerprint -> "android:apk-key-hash:<base64url>" WebAuthn origin. */
export function androidOriginFromFingerprint(fingerprint: string): string | null {
  const hex = fingerprint.replace(/:/g, '').trim();
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) return null;
  return `android:apk-key-hash:${Buffer.from(hex, 'hex').toString('base64url')}`;
}

export function getWebAuthnConfig(): WebAuthnConfig {
  const rpId = process.env.WEBAUTHN_RP_ID || 'localhost';
  const androidCertFingerprints = list(process.env.ANDROID_CERT_SHA256).map((f) => f.toUpperCase());

  const webOrigins = list(process.env.WEBAUTHN_ORIGINS);
  if (webOrigins.length === 0) {
    webOrigins.push(
      rpId === 'localhost'
        ? 'http://localhost:8081' // Expo web dev server
        : `https://${rpId}`
    );
  }
  const androidOrigins = androidCertFingerprints
    .map(androidOriginFromFingerprint)
    .filter((o): o is string => !!o);

  return {
    rpId,
    rpName: process.env.WEBAUTHN_RP_NAME || 'Sailing AI',
    origins: [...webOrigins, ...androidOrigins],
    androidPackage: process.env.ANDROID_PACKAGE || 'com.sailing.lagoon440',
    androidCertFingerprints,
    appleTeamId: process.env.APPLE_TEAM_ID || '',
    iosBundleId: process.env.IOS_BUNDLE_ID || 'com.sailing.lagoon440',
  };
}
