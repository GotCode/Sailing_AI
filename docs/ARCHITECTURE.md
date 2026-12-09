# Sailing AI — Architecture Specification

## 1. System context

```mermaid
flowchart LR
  subgraph Client["Sailing AI app (Expo / React Native)"]
    UI[Screens: Sailing · Route · Polar · Weather · Profile · Settings]
    Logic[Sailing logic<br/>sail recs · polars · navigation · GPX]
    Mon[Weather monitoring agent]
    Map[Route map<br/>Google Maps / offline chart]
    Store[(AsyncStorage<br/>offline cache)]
  end

  subgraph Cloud["Backend API (Node.js / Express)"]
    Auth[/auth/]
    Routes[/routes/]
    Polars[/polars/]
    Wx[/weather/]
    Notif[/notifications/]
    DB[(MongoDB)]
  end

  Windy[(Windy.com<br/>Point Forecast API)]
  OpenMeteo[(Open-Meteo<br/>forecast + marine, no key)]
  NOMADS[(NOAA NOMADS<br/>GFS / GFS-Wave GRIB)]
  Grib[(GRIB file<br/>imported, offline)]
  GMaps[(Google Maps<br/>SDKs / JS API)]
  Expo[(Expo Push)]
  Zernio[(Zernio SMS + backup WhatsApp)]
  MetaWA[(Meta WhatsApp Cloud API)]
  GPS[(Device GPS)]

  UI --> Logic
  UI --> Map --> GMaps
  Mon --> Windy
  Mon --> OpenMeteo
  Logic --> Grib
  Wx -- gfs-grib --> NOMADS
  UI --> GPS
  UI <--> Store
  Mon -- weather alerts --> Notif
  UI -- JWT --> Auth & Routes & Polars & Wx
  Auth & Routes & Polars & Wx & Notif --> DB
  Notif --> Expo
  Notif --> Zernio
  Notif --> MetaWA
```

## 2. Technology stack

| Layer | Technology | Version | Purpose |
|---|---|---|---|
| Mobile / web app | Expo SDK | 54 | Cross-platform build & runtime |
| | React Native / React | 0.81 / 19.1 | UI |
| | React Navigation (bottom tabs) | 6 | Tab navigation |
| | react-native-maps (`PROVIDER_GOOGLE`) | 1.20 | Native Google map |
| | Google Maps JavaScript API | weekly | Web map |
| | react-native-svg | 15 | Offline route chart, polar & wind-rose charts |
| | expo-location | 19 | GPS, geocoding |
| | react-native-passkey / @simplewebauthn/browser | 3 / 13 | Native and web passkey ceremonies |
| | expo-document-picker / file-system / sharing | | GPX import/export |
| | AsyncStorage | 2.2 | Offline cache, settings |
| | axios, xml2js, open-location-code | | HTTP, GPX parsing, Plus Codes |
| Backend | Node.js | 22 LTS | Runtime |
| | Express | 4 | HTTP API |
| | Mongoose / MongoDB | 8 / 7 | Persistence |
| | jsonwebtoken, bcryptjs | | JWT auth, password hashing (cost 10, 12-char minimum) |
| | @simplewebauthn/server | 13 | Passkeys (WebAuthn) registration & sign-in |
| | express-validator, express-rate-limit | | Input validation, brute-force protection |
| | expo-server-sdk, Zernio + Meta Cloud API (HTTPS), nodemailer | | Push, SMS, WhatsApp and email delivery |
| Testing | Jest + ts-jest, supertest, mongodb-memory-server | 29 | Acceptance & unit tests |
| Delivery | Docker (node:22-alpine, nginx:1.27-alpine), Docker Compose | | Containerised deployment |
| | EAS Build | | Android APK/AAB, iOS IPA |
| | systemd / NSSM / Scheduled Task | | Native service installers |
| | GitHub Actions, Azure App Service | | CI and cloud hosting |

## 3. Front-end modules

| Module | Responsibility |
|---|---|
| `App.tsx` | Providers (safe area, auth, navigation); auth gate; tab navigator |
| `src/config/api.ts` | `API_URL`, `DEMO_MODE` from `EXPO_PUBLIC_*` env |
| `src/config/maps.ts` | Google Maps keys/flags, default map type |
| `src/contexts/AuthContext.tsx` | Password and passkey login, register, logout, token persistence, hands token to API clients |
| `src/services/passkeyApi.ts`, `passkeyClient(.web).ts` | Passkey ceremonies (native via react-native-passkey, web via WebAuthn) and backend calls |
| `src/services/passwordReset.ts`, `src/screens/PasswordResetScreens.tsx` | Password reset by email: reads `?reset=` links and pasted codes, Forgot / Reset screens, signs in with the returned session |
| `src/components/PasskeyManager.tsx` | Profile section to add / rename / remove passkeys |
| `src/utils/sailingCalculations.ts` | Apparent wind, sail recommendation, preventer, storm tactics, distance/bearing/ETA, tide vector, **course to steer** |
| `src/data/lagoon440Polar.ts` | Factory polar (6 sail configs), interpolation, VMG, reefing table |
| `src/services/navigationService.ts` | Active route, waypoint arrival (0.1 nm), recommendation to next waypoint |
| `src/services/routePlanningService.ts` | Auto route planning: each leg sailed with the forecast for its time (corridor weather series), departure solved for an arrive-by time or daylight arrival from polar speed (sunrise/sunset from `src/utils/sun.ts`), time buffer, Plan B port per leg, passage plan summary, storm re-planning |
| `src/services/weatherMonitoringService.ts` | Periodic forecast checks (through `weatherSource`), nearest Plan B port added to severe alerts, at position/waypoints/intermediate points; follows the boat (expo-location watch, waypoints reached within 0.1 nm); alert rules incl. daylight arrival at the destination; delivery via backend |
| `src/services/weatherSource.ts` | Point forecast from the best source: current GRIB → Windy (with key) → Open-Meteo (no key) → out-of-date GRIB; reports the source and errors |
| `packages/shared/src/grib.ts` (package `@sailing-ai/shared`), `src/services/gribStore.ts` | GRIB1 / GRIB2 decoder (simple, complex and spatial-differencing packing; bitmaps; regular lat/lon grids) and the loaded dataset (persisted in AsyncStorage up to 3 MB, sampled bilinearly per point) |
| `src/services/gfsGribDownload.ts` | Route area (+200 nm) and download of a NOAA GFS GRIB through the backend |
| `src/services/openMeteoService.ts` | Open-Meteo forecast (wind, gusts) and marine (wave height) APIs, no key |
| `src/utils/forecastSeries.ts` | Forecast at a given time from a series (interpolation, wind direction the short way round, beyond-range flag) |
| `src/utils/polarCsv.ts`, `src/components/PolarImportPanel.tsx` | Polar import from CSV / text tables (matrix, transposed, long) or JSON; sample table |
| `src/utils/planB.ts`, `src/utils/preDepartureChecklist.ts` | Plan B ports (parse, distances, nearest) and the pre-departure checklist (16 items, critical safety items) |
| `src/components/PassagePlanPanel.tsx`, `PassagePlanSummaryCard.tsx`, `PreDepartureChecklist.tsx` | Passage plan inputs (arrive-by, buffer, Plan B, GRIB), plan summary, checklist |
| `src/data/exampleRoutes.ts` | Copenhagen → Oslo example passage for first use (approximate, not for navigation) |
| `src/services/windyService.ts` | Windy Point Forecast API: wind and gusts (GFS) plus significant wave height (GFS Wave), merged by time step; wind-only if the wave request fails |
| `src/utils/sun.ts` | Sunrise/sunset (sunrise equation, UTC), daylight status with margin, polar day/night, approximate local solar time |
| `src/services/simulationService.ts` | Passage simulation |
| `src/utils/gpxHandler.ts` | GPX parse; GPX / KML / CSV generation |
| `src/components/RouteMapView.tsx` | Route map container, simulation/tracking controls, Google ⇄ offline chart |
| `src/components/maps/*` | Google map renderers (native + web) and shared map model |

**Offline-first principle:** sailing logic, polars, route planning maths and the offline chart run entirely on the device. A GRIB file imported or downloaded before departure keeps route planning and monitoring working without a network. Network services (Windy, Open-Meteo, NOAA through the backend, Google Maps, backend) enhance the experience and degrade gracefully when unavailable.

## 4. Backend API

Base path `/api`. All routes except `auth/register`, `auth/login`, `auth/password/*`, `health` and `polars/default/lagoon440` require `Authorization: Bearer <JWT>`. Every query is scoped by the authenticated `userId`.

| Method & path | Purpose |
|---|---|
| `POST /auth/register`, `POST /auth/login` | Create account / sign in (rate limited) → JWT (30 d) |
| `POST /auth/password/forgot`, `POST /auth/password/reset/verify`, `POST /auth/password/reset` | Password reset by email: single-use link/code (30 min, hashed), new password → JWT; earlier JWTs revoked (rate limited) |
| `GET/PUT /auth/profile` | Profile, notification preferences, monitoring config |
| `POST /auth/push-token` | Register Expo push token |
| `POST /auth/passkeys/{register,login}/{options,verify}`, `GET/PATCH/DELETE /auth/passkeys[/:id]` | Passkey (WebAuthn) registration, password-less sign-in, management (see `PASSKEYS.md`) |
| `GET /.well-known/apple-app-site-association`, `/.well-known/assetlinks.json` | Passkey domain association for the native apps |
| `GET/POST /routes`, `GET/PUT/DELETE /routes/:id`, `POST /routes/:id/activate` | Route sync; one active route per user |
| `GET/POST /polars`, `GET/PUT/DELETE /polars/:id`, `POST /polars/:id/clone`, `GET /polars/search/:model`, `GET /polars/default/lagoon440` | Polar storage, public library |
| `GET/POST/DELETE /weather/history`, `GET /weather/accuracy` | Forecast vs actual history |
| `GET /weather/gfs-grib?south&north&west&east&hours&waves` | NOAA GFS 1° wind/gusts + GFS-Wave 0.25° wave height for an area as one GRIB2 file (`services/gfsGrib.ts`; 10 per user per hour, 1-hour cache, previous cycle when the newest isn't out) |
| `POST /notifications/push`, `/sms`, `/weather-alert` | Alert delivery (SMS only for critical alerts) |
| `GET /health` | Liveness + DB status |

**Data model (MongoDB):** `User` (email unique, bcrypt hash, `passwordChangedAt`, preferences, push tokens, random WebAuthn handle) · `Passkey` (userId, credential id, public key, counter, transports) · `WebAuthnChallenge` (single-use, TTL 5 min) · `PasswordReset` (userId, SHA-256 token hash, expiresAt, usedAt; TTL index) · `Route` (userId, waypoints[], active, completed, `passagePlan` with Plan B ports, `checklist`) · `PolarDiagram` (owner optional, polarData[], isPublic, isDefault) · `WeatherHistory` (userId, routeId, forecast, actualConditions). Indexed on `userId` + time.

**Error contract:** validation → 400 `{errors|error}`; missing/foreign/malformed id → 404; auth → 401; unexpected → 500 `{error}` with details only in server logs.

## 5. Security

* Secrets only in environment (`.env` excluded from git and Docker contexts); installers generate a random `JWT_SECRET` and restrict file permissions.
* Passkeys (WebAuthn, user verification required, phishing-resistant) and a 12-character password minimum; see `PASSKEYS.md`.
* Password reset by email: 256-bit single-use tokens stored only as SHA-256 hashes, 30-minute expiry, no account enumeration, per-IP and per-account limits; a reset revokes every earlier session (`passwordChangedAt`).
* API fails fast without `JWT_SECRET`; `x-powered-by` disabled; configurable CORS allow-list; rate limiting on auth; `trust proxy` only when explicitly configured.
* Regex inputs escaped; payloads validated; per-user data isolation verified by acceptance tests.
* Containers run as non-root (`node` user) with health checks; systemd unit hardened (`ProtectSystem=strict`, `NoNewPrivileges`, …).
* Google Maps keys restricted per platform; native keys never reach the JS bundle.
* See `FEATURE_GAP_REVIEW.md` §5 for open recommendations (secure token storage, password policy, token lifetime).

## 6. Deployment topologies

```mermaid
flowchart LR
  subgraph Compose["Docker Compose (deploy/)"]
    nginx[web: nginx<br/>static app + /api proxy] --> api[api: node:22-alpine]
    seed[seed job] --> mongo
    api --> mongo[(mongo:7<br/>volume mongo-data)]
  end
  Browser --> nginx
  Phone[Android / iOS app<br/>EAS build] --> TLS[TLS proxy] --> api
```

Alternatives: native service via `installers/backend` (Linux systemd / Windows NSSM or Scheduled Task), or Azure App Service via GitHub Actions. Details in `INSTALLATION.md`.

Development setup: `scripts/setup.js` installs the app and backend dependencies (`npm ci`), from an offline package pack in `setup/` (`npm run setup:pack`, every platform's packages, not in git) when it matches the lockfiles, and checks them before the app or the backend dev server starts.

## 7. Quality

* Acceptance tests: `docs/ACCEPTANCE_TESTS.md` (front-end logic suites + backend HTTP suites with an isolated database).
* CI (`.github/workflows/ci.yml`, on every pull request and push to `main`): front-end tests, backend build + tests against a MongoDB service container, Docker image builds. Deploy (`.github/workflows/azure-deploy.yml`, on push to `main`): backend tests gate the Azure deploy, which runs only when the repository variable `AZURE_DEPLOY` is `true` (off by default). Release setup pack (`.github/workflows/release-setup-pack.yml`, when a release is published): builds the offline package pack for that release, checks it with an offline install and attaches it to the release.
