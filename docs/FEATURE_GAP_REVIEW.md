# Feature Gap Review — README vs. Implementation

**Date:** 2026-12-01 (updated same day) · **Scope:** root app (`App.tsx`, `src/`), `backend/`, docs. The stale nested `Sailing_AI/` duplicate has been deleted. All of its files matched the repo's committed history.

Legend: ✅ implemented · 🟡 partial · ❌ missing · 🔧 fixed in this change

## 1. Summary

The sailing logic (sail recommendations, polars, navigation maths, GPX, weather alert rules) is largely implemented. The main gap is **integration between the app and the cloud backend**: the backend exposes auth, route sync, polar storage, weather history and notifications, but the app was hard-wired to offline demo mode and never called most of those endpoints. Two safety defects in the navigation logic were also found and fixed.

## 2. Feature matrix

| README feature | Status | Evidence / notes |
|---|---|---|
| **Sailing tab** — GPS tracking | ✅ | `expo-location` in `SailingScreenEnhanced.tsx` |
| Manual wind speed / TWA input | ✅ | `utils/validation.ts` |
| Windy.com forecast (wind, gusts, waves) | ✅ | `services/windyService.ts`; key entered in **Settings** (README said edit source — doc fixed) |
| Sail configuration (main, jib, asym, spinnaker, Code Zero, storm jib) | ✅ 🔧 | `recommendSailConfiguration`; TWA > 180° defect fixed (D-01) |
| Speed from Lagoon 440 polars | ✅ | `data/lagoon440Polar.ts` interpolation |
| Speed / Comfort modes | ✅ | plus an undocumented **Mixed** mode |
| Tide/current input | ✅ 🔧 | heading correction was applied the wrong way (D-02) |
| Navigation recommendation (distance, bearing, heading, ETA, sails) | ✅ | `services/navigationService.ts` |
| **Route tab** — add / edit / delete / reorder waypoints | ✅ | `RouteScreenEnhanced.tsx` |
| GPX import / export | ✅ 🔧 | also KML/CSV; invalid coordinates and unescaped KML fixed (D-03, D-04) |
| Route activation, arrival detection (0.1 nm) | ✅ | `NavigationService.updateNavigation` |
| **Polar tab** — 6 sail configurations, VMG, tables, JSON/CSV import/export | ✅ | |
| "8+ wind speed curves per configuration" | 🟡 | Only *Main + Jib* has 8 curves; the other five have 2–3 (G-11) |
| Polar cloud storage, browse public, clone | 🟡 | Backend complete; **app never calls `/api/polars`** (G-06). Default Lagoon 440 polar was never seeded (🔧 G-09) |
| **Weather monitoring** — interval/forecast window, storm (>40 kts), squall, high wind/waves, daytime arrival | ✅ | `weatherMonitoringService.ts`; daytime check assumes a fixed 6 kts (G-17) |
| Push & SMS notifications | 🟡 🔧 | Auth token was never passed to the notification client (🔧 G-04); duplicate sends (🔧 G-05); **device push tokens are never obtained or registered** — `expo-notifications` is not installed (G-03) |
| Weather history / forecast accuracy | 🟡 | Backend complete; app keeps history in memory only (G-07) |
| **Cloud backend & accounts** — JWT auth | 🟡 🔧 | Backend complete; app had `DEMO_MODE = true` hard-coded (🔧 G-01, now `EXPO_PUBLIC_DEMO_MODE`) |
| Multi-user support | ✅ (backend) | Per-user isolation verified by acceptance tests |
| Route sync to cloud | ❌ | Routes saved only to `AsyncStorage`; `/api/routes` unused (G-02) |
| Profile management (notification prefs, monitoring config) | 🟡 | Saved locally via `updateUser`, never `PUT /api/auth/profile` (G-08) |
| Email notifications preference | ❌ | Stored in profile; nothing sends email (G-16) |
| `src/config/api.ts` (listed in project structure) | 🔧 | Did not exist; now created |
| `expo-sensors` (compass) | ❌ | Dependency present, unused (G-14) |
| Map view ("Future Enhancements") | 🔧 | Offline SVG chart existed; **Google Maps now the default map** |

## 3. Open gaps (recommended next work)

| ID | Priority | Gap | Suggested implementation |
|---|---|---|---|
| G-02 | High | Route sync | `services/routeSyncService.ts`: on save/activate call `/api/routes`; keep AsyncStorage as offline cache with a pending-sync queue (boats are often offline). |
| G-03 | High | Device push tokens | `npx expo install expo-notifications expo-device`; after login request permission, `getExpoPushTokenAsync({ projectId })`, `POST /api/auth/push-token`. |
| G-08 | Medium | Profile sync | `ProfileScreen` save → `PUT /api/auth/profile`, then `updateUser`. |
| G-06 | Medium | Polar cloud | Polar tab: "Save to cloud", "Browse public", "Clone" using `/api/polars`. |
| G-07 | Medium | Weather history | Post each monitoring sample to `/api/weather/history`; show `/api/weather/accuracy` in Weather tab. |
| G-11 | Low | Polar data density | Add curves (6–40 kts) for the five non-jib configurations, or soften the README claim. Tracked as `it.todo` AT-POL-04. |
| G-14 | Low | Compass | Use `Magnetometer` for heading when GPS speed < 1 kt, or remove the dependency. |
| G-16 | Low | Email alerts | Add a mail provider in `routes/notifications.ts`, or hide the toggle. |
| G-17 | Low | Daytime arrival estimate | Use the planned route's leg speeds instead of a fixed 6 kts. |
| ~~G-18~~ | 🔧 Fixed | Expo SDK 54 throws when the classic file API (`writeAsStringAsync`, `documentDirectory`) is imported from `expo-file-system`, which broke polar and GPX export. | Imports switched to `expo-file-system/legacy` in `polarImportExport.ts`, `RouteScreen.tsx`, `RouteScreenEnhanced.tsx`. |

## 4. Defects found and fixed

| ID | Severity | Defect | Fix | Test |
|---|---|---|---|---|
| D-01 | **Safety** | `recommendSailConfiguration` treated TWA > 180° as downwind. Route planning passes `abs(windDir − bearing)` (0–359), so wind 20° off the bow on port (TWA 340) produced a **spinnaker run** recommendation. | Normalise TWA to 0–180° inside the function. | AT-SPEED-02, AT-SPEED-03 |
| D-02 | **Safety** | With tide/current entered, "recommended heading" was the *resulting course over ground* — it added the set to the heading, steering the boat further off track. | New `calculateCourseToSteer` (steers into the current); flags non-achievable cross-currents. | AT-NAV-05b/c, AT-NAV-11 |
| D-03 | Medium | GPX import accepted `NaN` / out-of-range coordinates. | Invalid points dropped and re-numbered. | AT-GPX-05 |
| D-04 | Medium | KML export didn't XML-escape names (`Miami & Bimini` produced an invalid file). | Escaped. | AT-GPX-06 |
| D-05 | Medium | Backend returned 500 for validation errors and malformed ids. | `utils/errors.ts` → 400 / 404. | AT-ROUTE-06, AT-POLAR-02, AT-WX-02 |
| D-06 | Medium | Activating an unknown route id deactivated the user's current active route. | Look up the route first. | AT-ROUTE-09 |
| D-07 | Low | Forecast accuracy treated 350° vs 10° as a 340° error. | Circular difference. | AT-WX-03 |
| D-08 | Medium (security) | Polar search built a `RegExp` from raw user input (ReDoS). | Escaped + length-limited. | AT-POLAR-06 |
| D-09 | Low | Missing alert/message bodies caused 500s. | 400 validation. | AT-NOTIF-02/06 |
| D-10 | Medium (security) | Tests loaded the developer's real `backend/.env` (live messaging credentials). | `.env` skipped under `NODE_ENV=test`; messaging provider vars cleared. | — |
| D-11 | Low | No validation on routes (≥ 2 waypoints, coordinate ranges). | `express-validator`. | AT-ROUTE-02/03 |
| D-12 | Low | API started without `JWT_SECRET` and failed only at first login. | Fail fast at startup. | — |
| D-13 | Low | Deploy workflow used Node 18 (EOL) and deployed untested code. | Node 22 + test gate. | — |

## 5. Security

**Implemented**
- 🔧 **Passkeys (WebAuthn)**: password-less, phishing-resistant sign-in on web, iOS and Android, with user verification, single-use challenges, origin/RP checks and clone detection. See `docs/PASSKEYS.md` (AT-PASSKEY-01…16, AT-SEC-03…07).
- 🔧 **Password minimum raised from 6 to 12 characters** in the app and API; passwords over bcrypt's 72-byte limit are refused instead of silently truncated (AT-AUTH-03, AT-SEC-01/02). Existing shorter passwords still sign in.

**Still open (decisions for you)**
- Add a breached-password check (e.g. the HaveIBeenPwned k-anonymity API) and a change-password endpoint, so users with old short passwords can be prompted to update.
- JWTs live 30 days with no revocation; the app stores them in `AsyncStorage`. Prefer `expo-secure-store` and shorter tokens with refresh.
- CORS is open unless `CORS_ORIGINS` is set — set it in production (the Docker stack uses same-origin via nginx, so it isn't needed there).
- `express-validator`'s `normalizeEmail()` strips dots from Gmail addresses; existing accounts depend on it, so it was left as-is.
- `calculateETA` returns 0 when speed ≤ 0, which can read as "arrived"; the UI should show "—".
