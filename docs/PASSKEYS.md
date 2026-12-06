# Passkeys & Password Policy

Sailors can sign in with a **passkey**: Face ID, Touch ID, Android fingerprint/PIN, Windows Hello, or a security key. No password is typed and nothing reusable is stored on the server. Only the passkey's public key is kept. Passwords still work as a fallback, and new passwords must be **at least 12 characters**.

## How it works

```mermaid
sequenceDiagram
  participant App as App / browser
  participant OS as OS passkey sheet
  participant API as Backend /api/auth/passkeys
  Note over App,API: Add a passkey (signed in)
  App->>API: POST register/options (JWT)
  API-->>App: challengeId + options (challenge, rp, user handle)
  App->>OS: create(options)
  OS-->>App: attestation (public key, signed by device)
  App->>API: POST register/verify {challengeId, response, name}
  API-->>App: 201 passkey saved
  Note over App,API: Sign in (no email, no password)
  App->>API: POST login/options
  API-->>App: challengeId + options
  App->>OS: get(options) - user picks passkey, unlocks with biometric/PIN
  OS-->>App: assertion (signature over challenge)
  App->>API: POST login/verify {challengeId, response}
  API-->>App: JWT + user
```

**Security properties**

| Property | How |
|---|---|
| Phishing-resistant | Origin and RP ID are verified; a look-alike site's assertions are rejected (AT-PASSKEY-04/11). |
| User verification | Biometric or device PIN is required for both ceremonies (AT-PASSKEY-05). |
| Replay-proof | Random challenges are single-use and expire after 5 minutes (AT-PASSKEY-03/12). |
| Clone detection | Signature counters must increase (AT-PASSKEY-09). |
| No account enumeration | Sign-in asks for no email; discoverable credentials are used (AT-PASSKEY-07). |
| Private user handle | A random 32-byte handle is used, never the database id or email (AT-PASSKEY-01). |
| Owner-only management | Rename/delete scoped to the signed-in user (AT-PASSKEY-14). |

Library: [SimpleWebAuthn](https://simplewebauthn.dev) v13 on the server and in the browser; [react-native-passkey](https://github.com/f-23/react-native-passkey) on iOS and Android.

## Configuration

Passkeys are bound to a domain, the **Relying Party ID (RP ID)**. Use the domain where the web app is served, for example `sailing.example.com`.

### Backend (`backend/.env`, `deploy/.env`, or App Service settings)

| Variable | Example | Notes |
|---|---|---|
| `WEBAUTHN_RP_ID` | `sailing.example.com` | Host only. `localhost` for local testing. |
| `WEBAUTHN_RP_NAME` | `Sailing AI` | Shown in the OS prompt. |
| `WEBAUTHN_ORIGINS` | `https://sailing.example.com` | Comma-separated web origins. HTTPS is required except on localhost. |
| `ANDROID_CERT_SHA256` | `AB:CD:…` | SHA-256 of your Android signing cert(s): `eas credentials`, or Play Console → App integrity. Also used to accept the Android app's `android:apk-key-hash:` origin automatically. |
| `ANDROID_PACKAGE` | `com.sailing.lagoon440` | |
| `APPLE_TEAM_ID` | `ABCDE12345` | Apple Developer → Membership. |
| `IOS_BUNDLE_ID` | `com.sailing.lagoon440` | |

The API serves the domain-association files the phones check:

* `https://<RP ID>/.well-known/apple-app-site-association`
* `https://<RP ID>/.well-known/assetlinks.json`

The bundled nginx proxies `/.well-known/` to the API. With another host, route those two paths to the API. They must be served over HTTPS with no redirects.

### App

| Variable | Where | Notes |
|---|---|---|
| `EXPO_PUBLIC_PASSKEY_RP_ID` | `.env` / EAS env var | Same value as `WEBAUTHN_RP_ID`. Adds the iOS Associated Domain `webcredentials:<RP ID>` and turns on the passkey UI in the native apps. |
| `EXPO_PUBLIC_DEMO_MODE` | | Must be `false`; passkeys need a real account. |

Native passkeys need a **development or production build** (`npm run build:android:apk`, `eas build`). They don't work in Expo Go. Devices need iOS 15+ or Android 9+ (API 28). On web, any modern browser on HTTPS (or `http://localhost`) works.

### Local test

```bash
cd deploy && cp .env.example .env   # WEBAUTHN_RP_ID=localhost, WEBAUTHN_ORIGINS=http://localhost:8080
docker compose up -d --build
# open http://localhost:8080 -> register (12+ char password) -> Profile -> Passkeys -> Add passkey
# sign out -> "Sign in with a passkey"
```

## Using it

* **Profile → Passkeys:** add a passkey (optionally named, e.g. "Chart-table iPad"), rename it, or remove it. Removing a passkey here stops it from working; also delete it from the device's password manager.
* **Sign in screen → "Sign in with a passkey":** shown when the device supports passkeys and demo mode is off.

## Password policy

* New passwords need **≥ 12 characters**, enforced in the app (`src/utils/passwordPolicy.ts`) and the API (`backend/src/routes/auth.ts`).
* Passwords longer than **72 bytes** are refused, because bcrypt ignores the rest.
* **Existing accounts** with shorter passwords can still sign in; the rule applies when a password is set. Encourage those users to add a passkey.

## Forgotten password (2.8.0)

* **Sign-in → Forgot password?** emails a reset link and code (needs SMTP on the backend). The new password signs the user in straight away and signs out other devices.
* **Passkeys are not touched by a reset**: they keep working, and the confirmation email lists how many the account has (remove one in Profile → Passkeys if a device is lost). Both reset screens show *Sign in with a passkey* when the device supports it, so a user with a passkey doesn't need a reset at all.

## API reference

| Method & path | Auth | Body → Response |
|---|---|---|
| `POST /api/auth/passkeys/register/options` | JWT | → `{ challengeId, options }` |
| `POST /api/auth/passkeys/register/verify` | JWT | `{ challengeId, response, name? }` → `201 { passkey }` |
| `POST /api/auth/passkeys/login/options` | — (rate limited) | → `{ challengeId, options }` |
| `POST /api/auth/passkeys/login/verify` | — (rate limited) | `{ challengeId, response }` → `{ token, user }` |
| `GET /api/auth/passkeys` | JWT | → `{ passkeys: [{ id, name, deviceType, backedUp, createdAt, lastUsedAt }] }` |
| `PATCH /api/auth/passkeys/:id` | JWT | `{ name }` → `{ passkey }` |
| `DELETE /api/auth/passkeys/:id` | JWT | → `{ success }` |
