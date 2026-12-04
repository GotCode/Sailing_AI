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
| `polar` | AT-POL-01…10 | 6 configurations, TWA 40–180°, interpolation, VMG, JSON/CSV export/import, validation. AT-POL-04 is a `todo` for gap G-11 |
| `coordinates` | AT-COORD-01…04 | DD / DDM / DMS / Plus Code entry, range validation, DM display |
| `weatherMonitoring` | AT-WXM-01…12 | Storm, high wind, high waves, squall, storm tactic, avoid-storms toggle, service errors, single delivery per alert, opt-out, daytime arrival |
| `accountSecurity` | AT-SEC-01…07 | 12-character password policy (incl. 72-byte limit); passkey add / sign-in / cancel / error / list / remove client flow |
| `routeMap` | AT-MAP-01…06 | Google Maps model: marker roles/colours, sail vs motor legs, hazard circles, camera framing, invalid-coordinate filtering |

## Backend suites (`backend/src/__tests__/acceptance/`)

| Suite | IDs | Feature covered |
|---|---|---|
| `auth` | AT-AUTH-01…06 | Register, duplicate email, input validation (12-char minimum, 72-byte maximum), login, no account enumeration, token required |
| | AT-PROF-01…04 | Profile defaults, no password leak, persisted preferences, idempotent push-token registration |
| `passkeys` | AT-PASSKEY-01…16 | Real WebAuthn ceremonies via a software authenticator: registration, single-use challenges, phishing origin, user verification, duplicate exclusion, password-less sign-in, cloned-counter / wrong-key / foreign-user-handle rejection, rename/delete ownership, iOS/Android domain-association files |
| `routes` | AT-ROUTE-01…10 | Save route, ≥ 2 waypoints, coordinate validation, pagination/order, edit/reorder/delete, malformed id, **per-user isolation**, single active route, failed activation is harmless, auth required |
| `polars` | AT-POLAR-01…07 | Save, validation, private vs public, clone & customise, ownership, regex-safe search, default Lagoon 440 seed |
| `weather` | AT-WX-01…04 | Record + filter by route, validation, forecast accuracy (circular direction error), per-user deletion |
| `notifications` | AT-NOTIF-01…08 | No device, payload validation, opt-out, invalid token filtering, SMS not configured (503), weather alert fan-out, auth required |
| `platform` | AT-PLAT-01…04 | Health probe, JSON 404, malformed JSON → 400, no `X-Powered-By` |

## Verification status (2026-12-01)

Package installs were blocked in the environment used to write these tests, so they could not be run with real Jest there. The **sailConfiguration, navigation, polar, weatherMonitoring, routeMap and accountSecurity** suites (64 tests) were executed with a Jest-compatible harness against the real source and all pass. The software authenticator used by the passkey suite was checked separately (its CBOR attestation decodes correctly and its ES256 signatures verify). The **gpx** and **coordinates** suites (need `xml2js` / `open-location-code`) and all **backend** suites (need MongoDB + Express) were syntax-checked only; run them locally with the commands above.
