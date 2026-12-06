# Acceptance Tests

Each test ID maps to a README feature. Tests are written as *Given / When / Then* behaviour checks against the public surface (HTTP API or app logic), not implementation details.

## How to run

```bash
# one-time (refreshes lockfiles for the new test dependencies)
npm install --legacy-peer-deps
cd backend && npm install && cd ..

npm test                       # front-end acceptance suites (Node, no simulator)
npm run test:acceptance        # front-end + backend acceptance suites
cd backend && npm test         # backend unit + acceptance, with coverage
```

**Backend database:** tests start an ephemeral in-memory MongoDB (`mongodb-memory-server`; the first run downloads a MongoDB binary). To use an existing server instead — e.g. offline or in CI — set `MONGODB_URI_TEST` to a database whose name contains `test` (the harness refuses any other name, so real data can't be wiped):

```bash
docker run -d --name mongo-test -p 27017:27017 mongo:7
MONGODB_URI_TEST=mongodb://localhost:27017/lagoon440_test npm --prefix backend test
```

No test sends real push/SMS traffic or calls Windy.com: Zernio and Meta WhatsApp credentials are cleared in `setupTests.ts`, email uses nodemailer's JSON transport, push tests use non-Expo tokens, and the forecast service is replaced with a test double.

## Front-end suites (`__tests__/acceptance/`)

| Suite | IDs | Feature covered |
|---|---|---|
| `sailConfiguration` | AT-SAIL-01…06 | README "Configuration Rules": storm (>35 kts), heavy (25–35), moderate, light, very light (Code Zero) |
| | AT-MODE-01…02 | Comfort mode never flies spinnaker/asym/Code Zero; Speed ≥ Comfort speed |
| | AT-SPEED-01…03 | Polar speed is sane over the whole envelope; port/starboard symmetry; TWA 340° regression |
| `navigation` | AT-NAV-01…05c | Distance (nm), bearing, ETA, tide vector, **course to steer** |
| | AT-NAV-06…09 | Arrival within 0.1 nm, route completion, reset on activation, distance travelled |
| | AT-NAV-10…12 | Recommendation to next waypoint, Gulf Stream heading correction, none after completion |
| `gpx` | AT-GPX-01…07 | GPX round trip, wpt/rtept/trkpt import, malformed files, invalid coordinates, KML escaping, CSV |
| `polar` | AT-POL-01…10 | 6 configurations, TWA 40–180°, interpolation, VMG, JSON/CSV export/import, validation. AT-POL-04…04d cover the added curves (gap G-11) |
| `coordinates` | AT-COORD-01…04 | DD / DDM / DMS / Plus Code entry, range validation, DM display |
| `weatherMonitoring` | AT-WXM-01…12 | Storm, high wind, high waves, squall, storm tactic, avoid-storms toggle, service errors, single delivery per alert, opt-out, daytime arrival (judged at the destination in UTC since 2.6.1) |
| | AT-WXM-13…16 | Arrival estimate from planned leg speeds, tacking distance, 6 kt fallback, arrival window in destination local time |
| | AT-WXM-17…20 | Daylight at the destination, not the phone's time zone; slow-down suggestion to arrive after first light; stand off when too close; polar day and polar night |
| | AT-WXM-21…25 | Monitoring follows the boat: position watch starts/stops with monitoring, late watch removed, no permission still monitors, waypoints reached within 0.1 nm (route not mutated), checks use the latest position |
| `sunAndWaves` | AT-SUN-01…05 | Sunrise/sunset (London midsummer, equator equinox, Tromsø polar day/night, sunset after midnight UTC), local solar time and formatting |
| | AT-PLANDAY-01…03 | Route planner daylight check on the shared sun module: evening after 00:00 UTC in western longitudes, polar day and night, independent of the phone's time zone |
| | AT-WIN-01…04 | Windy wind (GFS) + waves (GFS Wave) merged by time step, `gust-surface` gusts, wind-only when the wave request fails, distant or invalid wave steps ignored |
| `setupPack` | AT-SETUP-01…06 | Offline package pack: every package once incl. other platforms' native builds; pack used only for the lockfile it was made from; dependency check (missing, stale, pre-existing install accepted, wrong version rejected); both real lockfiles packable (registry URLs with integrity). The pack → offline install round trip (registry unreachable) was checked by hand: 1,297 packages, both projects installed in 28 s |
| `deploymentConfig` | AT-CONFIG-01…08 | Deployment configuration (2.8.1): every setting the API reads (scanned from `backend/src`) is passed through by `deploy/docker-compose.yml`, listed in `deploy/.env.example`, written by both native installers (incl. SMTP email) and documented; no deployment file sets a server setting the API doesn't read; every container has log rotation; Android builds pick up the Firebase `google-services.json` (`GOOGLE_SERVICES_JSON` or the repository root), which is git-ignored |
| `powershellScripts` | AT-PWSH-01…03 | Windows PowerShell scripts (2.8.2): every native command with redirected error output (`*>`, `2>`) runs with `$ErrorActionPreference = 'Continue'` in its scope, so Windows PowerShell 5.1 can't turn its error text into a NativeCommandError; `server.ps1` still stops with "Start Docker Desktop and try again" when Docker isn't running. Checked in the script text (no PowerShell in CI) |
| `serverBackup` | AT-BACKUP-01…09 | Database backup and restore (2.8.1): the real `deploy/server.sh` against a stand-in `docker` that records each call: dump of `lagoon440` to a gzip archive, read back before it is saved, mode 600 in a 700 folder; no file left when the dump or the check fails or MongoDB is down; old backups deleted only with `--keep N` (newest kept, other files untouched); restore needs `restore` typed or `--yes`, refuses unreadable files, and runs safety backup → stop API → `mongorestore --drop` → start API; backups git- and Docker-ignored; `server.ps1` follows the same rules (checked in the script text, as PowerShell isn't available in CI). The round trip (backup, data changed, cancelled restore, unreadable file, restore) was also checked by hand against a real MongoDB 7 container; relative `--dir` and restore paths work from the repository root, as the help text shows (`docker compose` runs in `deploy/`) |
| `passwordReset` | AT-PWRESET-01…10 | Password reset in the app: token read from the web link or a pasted code (spaces, whole link), malformed links ignored, request / verify / reset calls, server errors shown as is, offline message, session returned for immediate sign-in, same password rules as registration |
| `accountSecurity` | AT-SEC-01…07 | 12-character password policy (incl. 72-byte limit); passkey add / sign-in / cancel / error / list / remove client flow |
| `routeMap` | AT-MAP-01…06 | Google Maps model: marker roles/colours, sail vs motor legs, hazard circles, camera framing, invalid-coordinate filtering |

## Backend suites (`backend/src/__tests__/acceptance/`)

| Suite | IDs | Feature covered |
|---|---|---|
| `auth` | AT-AUTH-01…06 | Register, duplicate email, input validation (12-char minimum, 72-byte maximum), login, no account enumeration, token required |
| | AT-PROF-01…04 | Profile defaults, no password leak, persisted preferences, idempotent push-token registration |
| `passkeys` | AT-PASSKEY-01…16 | Real WebAuthn ceremonies via a software authenticator: registration, single-use challenges, phishing origin, user verification, duplicate exclusion, password-less sign-in, cloned-counter / wrong-key / foreign-user-handle rejection, rename/delete ownership, iOS/Android domain-association files |
| `passwordReset` | AT-RESET-01…12 | Reset email with link and code (only a hash stored, 30-minute expiry); same reply for unknown addresses; 3 emails per account per hour and only the newest link works; 503 without SMTP; new password signs in at once and the old one stops working; single use; expiry; weak or over-72-byte password refused with the link kept; forged/malformed/NoSQL-object tokens refused; earlier sessions revoked; passkeys keep working and the confirmation email mentions them |
| `routes` | AT-ROUTE-01…10 | Save route, ≥ 2 waypoints, coordinate validation, pagination/order, edit/reorder/delete, malformed id, **per-user isolation**, single active route, failed activation is harmless, auth required |
| `polars` | AT-POLAR-01…07 | Save, validation, private vs public, clone & customise, ownership, regex-safe search, default Lagoon 440 seed |
| `weather` | AT-WX-01…04 | Record + filter by route, validation, forecast accuracy (circular direction error), per-user deletion |
| `notifications` | AT-NOTIF-01…08 | No device, payload validation, opt-out, invalid token filtering, SMS not configured (503), weather alert fan-out, auth required |
| `platform` | AT-PLAT-01…04 | Health probe, JSON 404, malformed JSON → 400, no `X-Powered-By` |

## Verification status (2026-12-06, 2.8.2)

All suites were run with real Jest: front-end 207 tests in 19 suites (`npm test`) and backend 168 tests in 16 suites (`npm run test:backend`, mongodb-memory-server), all passing. CI (`.github/workflows/ci.yml`) runs both on every pull request, plus the Docker image builds. The password reset flow was also run end to end in the Web app (Chromium, local SMTP sink): forgot → email → link → weak password refused → new password signs in → old password refused → reused link shows "Link expired". Not covered by automated tests: push delivery to a real device and the Magnetometer heading on hardware.
