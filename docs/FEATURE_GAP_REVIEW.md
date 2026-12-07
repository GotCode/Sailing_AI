# Feature Gap Review — README vs. Implementation

**Date:** 2026-12-01, gap status updated 2026-12-04 (2.6.0), configuration and setup review added 2026-12-06 (2.7.0), repository-side fixes 2026-12-06 (2.8.1), PassagePlannerFinal comparison 2026-12-06 (2.9.0) · **Scope:** root app (`App.tsx`, `src/`), `backend/`, docs. The stale nested `Sailing_AI/` duplicate has been deleted. All of its files matched the repo's committed history.

Legend: ✅ implemented · 🟡 partial · ❌ missing · 🔧 fixed in this change

## 1. Summary

The sailing logic (sail recommendations, polars, navigation maths, GPX, weather alert rules) is largely implemented. The main gap was **integration between the app and the cloud backend**: the backend exposed auth, route sync, polar storage, weather history and notifications, but the app was hard-wired to offline demo mode and never called most of those endpoints. As of 2.6.0 every gap in section 3 is implemented and covered by acceptance tests. Two safety defects in the navigation logic were also found and fixed.

The features are built, but the system is not yet set up to run in production: accounts, credentials, keys, store assets and operational settings are still missing. Section 6 lists that configuration and setup work.

## 2. Feature matrix

| README feature | Status | Evidence / notes |
|---|---|---|
| **Sailing tab** — GPS tracking | ✅ | `expo-location` in `SailingScreenEnhanced.tsx` |
| Manual wind speed / TWA input | ✅ | `utils/validation.ts` |
| Windy.com forecast (wind, gusts, waves) | ✅ | `services/windyService.ts`; key entered in **Settings** (README said edit source — doc fixed) |
| Sail configuration (main, jib, asym, spinnaker, Code Zero, storm jib) | ✅ 🔧 | `recommendSailConfiguration`; TWA > 180° defect fixed (D-01) |
| Speed from Lagoon 440 polars | ✅ | `data/lagoon440Polar.ts` interpolation |
| Speed / Comfort / Mixed modes | ✅ 🔧 | **Mixed** weighs speed and comfort: it sails like Speed when the ride is comfortable, and gives up speed (comfort sail plan) and adds distance (tacks at 60°, gybes at 150°) when it isn't. `assessComfort`, `planComfortRouting` in `utils/sailingCalculations.ts` (AT-MIXED-01…14) |
| Tide/current input | ✅ 🔧 | heading correction was applied the wrong way (D-02) |
| Navigation recommendation (distance, bearing, heading, ETA, sails) | ✅ | `services/navigationService.ts` |
| **Route tab** — add / edit / delete / reorder waypoints | ✅ | `RouteScreenEnhanced.tsx` |
| GPX import / export | ✅ 🔧 | also KML/CSV; invalid coordinates and unescaped KML fixed (D-03, D-04) |
| Route activation, arrival detection (0.1 nm) | ✅ | `NavigationService.updateNavigation` |
| **Polar tab** — 6 sail configurations, VMG, tables, JSON/CSV import/export | ✅ 🔧 | Export (JSON, CSV) existed, but **import did not** (the earlier ✅ was wrong). 2.9.0 adds import of CSV / text tables and JSON with a sample table (`utils/polarCsv.ts`, `components/PolarImportPanel.tsx`, G-23, AT-POLCSV-01…07) |
| "8+ wind speed curves per configuration" | ✅ 🔧 | All six configurations have 8+ curves; generated curves are flagged as estimated (G-11, AT-POL-04…04d) |
| Polar cloud storage, browse public, clone | ✅ 🔧 | Polar tab **Cloud polars** panel (`components/CloudPolarPanel.tsx`, `services/polarCloud.ts`); route planning uses the chosen polar (G-06, AT-PCLOUD-01…05). Default polar seeded (🔧 G-09) |
| **Weather monitoring** — interval/forecast window, storm (>40 kts), squall, high wind/waves, daytime arrival | ✅ 🔧 | `weatherMonitoringService.ts`; arrival estimate uses the planned leg speeds (G-17, AT-WXM-13…16) |
| Push, SMS, WhatsApp & email notifications | ✅ 🔧 | Device push token obtained and registered at sign-in, removed at sign-out; tokens Expo reports as gone are pruned (G-03, `services/pushNotifications.ts`, AT-PUSHREG-01…07, AT-PUSH-01…04). SMS/WhatsApp through Zernio and Meta (2.4.0/2.5.0). Auth token passed (🔧 G-04); duplicates fixed (🔧 G-05) |
| Weather history / forecast accuracy | ✅ 🔧 | Each checked forecast uploaded; forecast-accuracy card in Weather Monitor (G-07, `services/weatherHistorySync.ts`, `components/ForecastAccuracyCard.tsx`, AT-WHIST-01…05) |
| **Cloud backend & accounts** — JWT auth | 🟡 🔧 | Backend complete; app had `DEMO_MODE = true` hard-coded (🔧 G-01, now `EXPO_PUBLIC_DEMO_MODE`) |
| Multi-user support | ✅ (backend) | Per-user isolation verified by acceptance tests |
| Route sync to cloud | ✅ 🔧 | Offline-first: saved on the device first, queued, and synced with `/api/routes` when online (G-02, `services/routeStore.ts`, AT-SYNC-01…10) |
| Profile management (notification prefs, monitoring config) | ✅ 🔧 | Monitoring and notification settings saved to `PUT /api/auth/profile` and loaded on a new device, from Weather Monitor rather than the Profile screen (G-08, `services/profileSync.ts`, AT-PSYNC-01…05) |
| Email notifications preference | ✅ 🔧 | High and critical alerts emailed through SMTP (`services/mailer.ts`, `SMTP_*`) (G-16, AT-EMAIL-01…04) |
| `src/config/api.ts` (listed in project structure) | 🔧 | Did not exist; now created |
| `expo-sensors` (compass) | ✅ 🔧 | Magnetometer heading when GPS speed < 1 kt (G-14, `hooks/useCompassHeading.ts`, AT-COMPASS-01…06) |
| Map view ("Future Enhancements") | 🔧 | Offline SVG chart existed; **Google Maps now the default map** |

## 3. Gaps (all implemented in 2.6.0)

| ID | Priority | Gap | Implementation | Tests |
|---|---|---|---|---|
| G-02 | High | Route sync | `services/routeStore.ts`: offline-first store with a sync queue; `/api/routes` when online | AT-SYNC-01…10 |
| G-03 | High | Device push tokens | `services/pushNotifications.ts` (`expo-notifications`, `expo-device`): permission, `getExpoPushTokenAsync({ projectId })`, `POST /api/auth/push-token` at sign-in, unregister at sign-out; backend prunes `DeviceNotRegistered` tokens | AT-PUSHREG-01…07, AT-PUSH-01…04 |
| G-08 | Medium | Profile sync | `services/profileSync.ts`, from Weather Monitor (the Profile screen itself doesn't save to the server) | AT-PSYNC-01…05 |
| G-06 | Medium | Polar cloud | Polar tab: save, browse public, copy (`components/CloudPolarPanel.tsx`, `services/polarCloud.ts`) | AT-PCLOUD-01…05 |
| G-07 | Medium | Weather history | `services/weatherHistorySync.ts`; `components/ForecastAccuracyCard.tsx` | AT-WHIST-01…05 |
| G-11 | Low | Polar data density | Curves added for all configurations, flagged as estimated | AT-POL-04…04d |
| G-14 | Low | Compass | `hooks/useCompassHeading.ts` (Magnetometer below 1 kt) | AT-COMPASS-01…06 |
| G-16 | Low | Email alerts | `backend/src/services/mailer.ts` (nodemailer, `SMTP_*`) | AT-EMAIL-01…04 |
| G-17 | Low | Daytime arrival estimate | Planned leg speeds and tacking distance | AT-WXM-13…16 |
| — | — | Mixed mode (speed vs comfort) | Reduce speed or add distance when the ride is uncomfortable | AT-MIXED-01…14 |
| ~~G-18~~ | 🔧 Fixed | Expo SDK 54 threw when the classic file API was imported from `expo-file-system`, which broke polar and GPX export. | Imports switched to `expo-file-system/legacy` | — |

Not yet verified on a device: push delivery (needs an EAS project, APNs/FCM credentials and a development or production build) and the Magnetometer heading.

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
- Add a breached-password check (e.g. the HaveIBeenPwned k-anonymity API) and a change-password endpoint, so users with old short passwords can be prompted to update. *(2.8.0: password reset by email is in place, AT-RESET-01…12; a signed-in change-password screen is still open.)*
- JWTs live 30 days with no revocation; the app stores them in `AsyncStorage`. Prefer `expo-secure-store` and shorter tokens with refresh.
- CORS is open unless `CORS_ORIGINS` is set — set it in production (the Docker stack uses same-origin via nginx, so it isn't needed there).
- `express-validator`'s `normalizeEmail()` strips dots from Gmail addresses; existing accounts depend on it, so it was left as-is.
- `calculateETA` returns 0 when speed ≤ 0, which can read as "arrived"; the UI should show "—".

## 6. Configuration and setup still to do (reviewed 2026-12-06, 2.7.0)

The code is complete, but these items are not configured yet. Most need an account, a key or a decision from you; the rows marked **Repo** need a change in this repository. Checked against `backend/.env.example`, `.env.example`, `deploy/.env.example`, `deploy/docker-compose.yml`, `installers/backend/install.sh` / `install.ps1`, `app.json`, `app.config.js`, `eas.json`, the workflows, and the settings the code reads (`process.env.*`).

Owner: **You** means an account, a credential or a choice outside the repository; **Repo** means a change in this repository. 🔧 marks a repository change made in 2.8.1, checked by AT-CONFIG-01…08 (`__tests__/acceptance/deploymentConfig.acceptance.test.ts`) and AT-BACKUP-01…09 (`serverBackup.acceptance.test.ts`); the **You** part of those rows is still open.

### 6.1 Repository and CI

| ID | Priority | Missing | What to do | Owner |
|---|---|---|---|---|
| C-01 | High | `main` has **no branch protection** (GitHub reports "Branch not protected"). A direct push skips the CI acceptance tests, which rule 8 requires, and starts the deploy workflow. | Settings → Branches: protect `main`, require pull requests and the `ci.yml` checks (`frontend`, `backend`, `docker`) to pass. | You |
| C-02 | High | Azure deploy is switched off: the `AZURE_WEBAPP_PUBLISH_PROFILE` secret and the `AZURE_DEPLOY` variable are not set. The Web App name `lagoon440-api` is hard-coded in `azure-deploy.yml`, and App Service names are global, so it may be taken. | Create the Web App. If its name isn't `lagoon440-api`, change `app-name` in the workflow. Add the secret, set App Settings (`JWT_SECRET`, `MONGODB_URI`, `NODE_ENV=production`, `TRUST_PROXY=1`, `CORS_ORIGINS`), set `AZURE_DEPLOY=true`, run `npm --prefix backend run seed` once. See `DEPLOYMENT.md` Option A. | You (+ Repo if renamed) |
| C-03 | Low | `SECURITY.md` is GitHub's unedited template (versions 5.1.x / 4.0.x, no contact). | Supported versions (2.7.x) and a private way to report vulnerabilities. | Repo |

### 6.2 Backend server configuration

| ID | Priority | Missing | What to do | Owner |
|---|---|---|---|---|
| C-04 | **Safety** | Messaging providers have no real credentials, so SMS, WhatsApp and email alerts are not sent. The Zernio key that was shared in chat has not been rotated yet. | Meta: approved UTILITY template with two variables, System User token, Phone Number ID. Zernio: rotate the key, set the SMS number (US numbers need 10DLC or toll-free registration) and the WhatsApp account. Then send a test alert on each channel. | You |
| C-05 | **Safety** | No SMTP server is set up for email alerts. The `.env` that `installers/backend/install.sh` and `install.ps1` create has no `SMTP_*` or `MAIL_FROM` lines, so native installs don't show the option. | Pick an SMTP provider (with SPF/DKIM on the sending domain) and set `SMTP_URL` or `SMTP_*` and `MAIL_FROM`. 🔧 **Repo (2.8.1):** both installers now write the SMTP lines (a `.env` kept from an earlier install needs them added by hand). | You (+ Repo 🔧) |
| C-06 | Medium | Some settings the API reads can't be set in the Docker stack: `ZERNIO_WHATSAPP_TEMPLATE_LANGUAGE`, `META_WHATSAPP_TEMPLATE_LANGUAGE`, `ZERNIO_API_URL`, `IOS_BUNDLE_ID`, `ANDROID_PACKAGE` and the rate-limit settings are not passed through in `deploy/docker-compose.yml` and are not listed in `deploy/.env.example` or the installer templates. A WhatsApp template in any language other than `en_US` can't be used there. | 🔧 **Done (2.8.1):** passed through with blank defaults (blank = the code's default) and listed in `deploy/.env.example` and both installer templates. | Repo 🔧 |
| C-07 | Low | `PASSKEY_RATE_LIMIT_MAX` (default 20) is read by `routes/passkeys.ts` but is not documented anywhere. | 🔧 **Done (2.8.1):** in the configuration reference in `docs/INSTALLATION.md` and in `backend/.env.example`. | Repo 🔧 |
| C-08 | Low | Some documented settings are never read by the code: `WINDY_API_KEY` (forecasts are fetched on the device with the user's own key) and `AZURE_STORAGE_CONNECTION_STRING`. They appear in `backend/.env.example`, `deploy/.env.example`, `docker-compose.yml`, the installers, `backend/azure-deploy.md` and `PACKAGE_INFO.md`, so operators set keys that do nothing. | 🔧 **Done (2.8.1, approved 2026-12-06):** both removed from the example files, the Docker stack, the installers and the guides (`TWILIO_*`, unused since 2.4.0, also removed from `PACKAGE_INFO.md`). AT-CONFIG-08 fails if a deployment file sets a setting the API doesn't read. A server-side `WINDY_API_KEY` comes back only with the backend weather agent (C-19). Existing `.env` files that still set them are harmless. | Repo 🔧 |
| C-09 | Medium | Production passkeys and CORS are not configured. The defaults are `localhost` (the installers default to origin `http://localhost:8081`), and `CORS_ORIGINS` is open on Azure and on native installs. | Set `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGINS` and `CORS_ORIGINS` to the public HTTPS domain. Native passkeys also need `APPLE_TEAM_ID` and `ANDROID_CERT_SHA256`, the SHA-256 of the EAS signing certificate (see C-13). `deploy/server.*` with a domain sets the passkey values itself. | You |
| C-10 | High | There is no database backup for the Docker stack (`mongo-data` volume) or for native installs. Only Cosmos DB backups are described. Native installs also connect to MongoDB without a password by default. | Schedule `mongodump` (or volume snapshots) with an off-site copy and a test restore. Enable MongoDB authentication on native servers. 🔧 **Repo (2.8.1):** `deploy/server.sh backup` / `restore` and `deploy/server.ps1 backup` / `restore` (checked gzip archives, owner-only, git- and Docker-ignored; `--keep N` to prune; restore confirms and saves a safety backup first; AT-BACKUP-01…09). Still yours: schedule it, copy backups off the machine, enable MongoDB auth on native servers. | You (+ Repo 🔧) |
| C-11 | Medium | Server health isn't monitored. If the API goes down, server-sent alerts stop with no warning. Docker logs grow without limit. | Add an uptime check on `/api/health` that alerts you (Azure availability test, or any uptime monitor). 🔧 **Repo (2.8.1):** every container in `docker-compose.yml` and the HTTPS overlay now rotates its logs (3 × 10 MB). | You (+ Repo 🔧) |

### 6.3 Front-end (Web, iOS, Android)

| ID | Priority | Missing | What to do | Owner |
|---|---|---|---|---|
| C-12 | **Safety** | No Windy key is preset. Each user enters their own Windy API key in **Settings** on each device. It is kept on the device and is not synced with the profile, so on a new device weather monitoring has no forecasts until a key is entered. | Tell users in the onboarding/README. Decide whether to sync the key with the profile or move forecasts to the backend agent (see C-19). 🔧 **Mitigated (2.9.0):** without a Windy key the app uses Open-Meteo (no key; free for non-commercial use only) or a GRIB file, so monitoring and planning have forecasts on a new device. A Windy key is still needed for commercial use (G-27). | You → Repo |
| C-13 | High | There is no EAS project. `app.json` / `eas.json` have no `extra.eas.projectId` or `owner`, so phone builds can't be made and devices can't get push tokens. | `eas login`, `eas init` (writes the project id), or set `EAS_PROJECT_ID`. Create the EAS environment variables for **every** profile you build. `docs/INSTALLATION.md` shows only `preview`; `production` needs `EXPO_PUBLIC_API_URL`, the Maps keys and `EXPO_PUBLIC_PASSKEY_RP_ID` too. | You |
| C-14 | **Safety** | No push credentials: there is no APNs key, no FCM V1 service account and no `google-services.json` (`android.googleServicesFile` isn't set). Without them, push weather alerts can't reach phones. | `eas credentials`: upload an APNs key (Apple Developer account) and the FCM V1 key; upload the Firebase `google-services.json` as the EAS file variable `GOOGLE_SERVICES_JSON` (see `DEPLOYMENT.md`, Android push). Then test delivery on a device. 🔧 **Repo (2.8.1):** `app.config.js` sets `android.googleServicesFile` from `GOOGLE_SERVICES_JSON` or `./google-services.json`; both Firebase files are git-ignored. | You (+ Repo 🔧) |
| C-15 | High | The app icon, adaptive icon, splash and favicon in `assets/` are **1×1-pixel placeholders** (70 bytes). The app stores will reject the build, and the installed app shows a blank icon. | Supply a 1024×1024 icon, a 1024×1024 adaptive-icon foreground, a splash image and a favicon. | You |
| C-16 | Medium | App store submission isn't set up: `submit.production` in `eas.json` is empty. There is no App Store Connect app (`ascAppId`), no Google Play service-account key, no privacy policy URL and no Play data-safety form. The app uses location and an account, so both stores require a privacy policy. | Create the store listings, add the submit settings to `eas.json` (the key file stays out of git) and publish a privacy policy. | You + Repo |
| C-17 | Medium | No Google Maps keys are set (web, Android, iOS), so the map falls back to the offline chart. The Android key must be restricted to the EAS signing certificate's SHA-1. | Create the keys as described in `docs/GOOGLE_MAPS_SETUP.md`. Set `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` in `deploy/.env` / the web build, and the native keys as EAS secrets. | You |
| C-18 | Medium | Phone apps don't know where the server is. `EXPO_PUBLIC_API_URL` defaults to `http://localhost:3000/api`, which a phone can't reach. Native passkeys stay hidden until `EXPO_PUBLIC_PASSKEY_RP_ID` is set. | Set both for each EAS profile to the server's public HTTPS address (`deploy/server.*` prints it). | You |
| C-19 | **Safety** | Weather monitoring runs only while the app is open. There is no background task (`expo-task-manager`, background location, `UIBackgroundModes`) and no backend monitoring agent, so with the app closed no alerts are checked. | Decide: either background tasks in the app (location permission "Always", review by the stores), or the backend agent from `docs/TRACK.md` "Open work" (App Service B1 with Always On and a server-side `WINDY_API_KEY`). Until then, tell skippers to keep the app open. | You → Repo |

### 6.4 Not yet verified

These are set up in code but have not been tested end to end on real infrastructure. Each needs the items above first.

- Push delivery and the Magnetometer heading on iOS and Android devices (needs C-13, C-14).
- The Docker stack running on a server, in LAN and HTTPS mode (CI only builds the images).
- Azure deployment (C-02) and the seeded default polar in the production database.
- One live alert through each channel: Meta WhatsApp, Zernio SMS and backup WhatsApp, and email (C-04, C-05).
- Passkeys on a real domain from web, iOS and Android (C-09).
- The NOAA GFS GRIB download (`GET /api/weather/gfs-grib`) through a deployed server; the NOMADS URLs and the decoder were checked against live NOAA files, and the endpoint with a fake NOAA in the tests.

## 7. Comparison with PassagePlannerFinal (2026-12-06, 2.9.0)

PassagePlannerFinal (a Python passage planner) was compared with this app. These features were missing here and are now implemented in TypeScript (no Python). Every leg, arrival and alert uses them on Web, iOS and Android, and all of them work offline once a GRIB file is loaded.

| ID | Priority | Gap | Implementation | Tests |
|---|---|---|---|---|
| G-20 | **Safety** | Route planning used the forecast at the start of the passage for every leg. | Corridor weather keeps each point's forecast series; each leg uses the forecast at the time it is sailed (mid-leg, interpolated; direction the short way round); legs beyond the forecast are flagged (`utils/forecastSeries.ts`, `simulatePassage` in `routePlanningService.ts`) | AT-PLAN-01…03, AT-FCT-01…02 |
| G-21 | **Safety** | No offline forecasts. | GRIB1 / GRIB2 import (simple, complex and spatial-differencing packing, bitmaps), stored on the device, used first when it covers the point and time (`utils/grib.ts`, `services/gribStore.ts`) | AT-GRIB-01…15 |
| G-22 | Medium | Departure for daylight arrival assumed 6 kt. | Departure solved iteratively from the polar-based passage time (up to 4 passes, 5-minute tolerance), sunrise at the destination | AT-PLAN-04…05 |
| G-23 | Medium | No polar import. | CSV / text tables (matrix, transposed, long; `;` / tab with decimal commas) and JSON; sample table | AT-POLCSV-01…07 |
| G-24 | **Safety** | No arrive-by time or time margin. | Arrive-by time (UTC) solves the departure; time buffer (20 % default) gives the latest arrival; both saved in the route's passage plan | AT-PLAN-06…08, AT-ROUTE-11…12 |
| G-25 | **Safety** | No bail-out ports. | Up to 10 Plan B ports; nearest per leg in the plan and added to high and critical weather alerts (`utils/planB.ts`) | AT-PLANB-01…04 |
| G-26 | **Safety** | No pre-departure checklist. | 16 items (10 critical), saved with the route, warning on export while critical items are open (`utils/preDepartureChecklist.ts`) | AT-CHECK-01…03 |
| G-27 | High | Forecasts needed a Windy key; no GRIB download. | Open-Meteo without a key; NOAA GFS / GFS-Wave GRIB for the route area through `GET /api/weather/gfs-grib` (`services/openMeteoService.ts`, `services/weatherSource.ts`, `services/gfsGribDownload.ts`, `backend/src/services/gfsGrib.ts`) | AT-OMETEO-01…02, AT-WXSRC-01…05, AT-GFSDL-01…03, AT-GFS-01…06 |
| — | Onboarding | No example to start from. | Copenhagen → Oslo example passage (10 waypoints, 4 Plan B ports), offered on first use and from the Route tab; approximate and not for navigation (`data/exampleRoutes.ts`) | AT-EXAMPLE-01…03 |

Not taken over from PassagePlannerFinal: its Python code and server. Open-Meteo is free for non-commercial use only; commercial use needs an Open-Meteo plan or a Windy key.
