# Lagoon 440 Sailing App - Complete Deployment Guide

**Version:** 3.1.4 (matches `package.json`, `app.json`, `backend/package.json` and `packages/shared/package.json`) · **Last updated:** 2026-12-09 · [Change history](#change-history)

## Contents

- [Architecture Overview](#architecture-overview)
- [Deployment options: Azure, Docker or local host](#deployment-options-azure-docker-or-local-host)
- [Quick Start (Web — default)](#quick-start-web--default)
- [Part 1: Backend Server](#part-1-backend-server)
- [Part 2: Frontend App](#part-2-frontend-app)
  - [2.1 Shared configuration (all platforms)](#21-shared-configuration-all-platforms)
  - [2.2 Web (default)](#22-web-default)
  - [2.3 iOS](#23-ios)
  - [2.4 Android](#24-android)
- [Parts 3–8: Features, testing and operations](#part-3-weather-monitoring-setup)
- [Upgrading from the free tiers](#upgrading-from-the-free-tiers)
- [Change history](#change-history)

## Architecture Overview

The Lagoon 440 Sailing App has two main components (full specification: `docs/ARCHITECTURE.md`):

1. **Backend Server** (Node.js 22 / Express API with MongoDB), hosted on Azure App Service, in
   Docker, or on any machine as a service
2. **Frontend App** (Expo SDK 58 / React Native), one codebase with three targets:
   - **Web** (default installation)
   - iOS
   - Android

```
┌────────────────────────────────────────────────────────────────────────┐
│             Frontend App (Expo SDK 58, offline-first)                  │
│  ┌───────────┐  ┌───────┐  ┌─────────┐                                 │
│  │ Web       │  │ iOS   │  │ Android │   Screens: Sailing · Route ·    │
│  │ (default) │  │       │  │         │   Polar · Weather · Profile ·   │
│  └───────────┘  └───────┘  └─────────┘   Settings                      │
│  On device: sail plans & polars · Speed / Comfort / Mixed routing ·    │
│  navigation · GPX/KML · weather monitoring loop · route store and      │
│  sync queue (AsyncStorage) · push registration · passkeys · compass    │
└───────┬───────────────────────────────────────────┬────────────────────┘
        │ from the device                           │ HTTPS/REST + JWT
        ├─► Windy.com Point Forecast                │ (EXPO_PUBLIC_API_URL)
        ├─► Google Maps (offline chart fallback)    │
        └─► GPS / Magnetometer                      ▼
                                ┌───────────────────┴────────────────────┐
                                │     Backend API (Node.js 22 / Express) │
                                │  /api/auth (+ passkeys) · /api/routes  │
                                │  /api/polars · /api/weather            │
                                │  /api/notifications · /.well-known     │
                                └───────────────────┬────────────────────┘
                                                    │
                      ┌─────────────────────────────┘
                      ├─► MongoDB (Cosmos DB / Atlas / Docker mongo:7)
                      ├─► Expo Push Service (dead tokens pruned)
                      ├─► Meta WhatsApp Cloud API (WhatsApp, primary)
                      ├─► Zernio (SMS; WhatsApp backup)
                      └─► SMTP server (email alerts)
```

**Where it runs:**

| Deployment | Frontend | Backend | Database | Guide |
|---|---|---|---|---|
| **Azure** (cloud) | Azure Static Web Apps (Web); App Store / Play Store builds (EAS) | Azure App Service (Linux, Node 22), deployed by GitHub Actions | Cosmos DB for MongoDB | [Option A](#option-a-azure-cloud) |
| **Docker** (your server) | nginx container serving the Web app, proxying `/api` | API container | `mongo:7` container (volume `mongo-data`) | [Option B](#option-b-docker-your-own-server) |
| **Local host** (development) | `npm run web` (Expo dev server, port 8081) | `npm run dev` (port 3000) | Local MongoDB | [Option C](#option-c-local-host-development) |

In the Docker HTTPS mode, Caddy sits in front of nginx and gets a Let's Encrypt certificate.

### Version comparison: 1.0.0 vs latest (2.9.0)

Compares **1.0.0** (commit `049b7d5`, the beta-tested release) with the **latest** version,
**2.9.0** (2.9.0 adds passage planning with the forecast for the time each leg is sailed, offline GRIB files, keyless Open-Meteo forecasts and a NOAA GFS GRIB download, polar CSV import, arrive-by time with a time buffer, Plan B ports, a pre-departure checklist and a Copenhagen → Oslo example route; 2.8.0 adds password reset by email; 2.8.1 completes the deployment settings and adds database backups and the Android push build setting; 2.8.2 fixes the Windows scripts' error messages; 2.6.1 adds wave heights, position tracking and a destination-based daylight check to weather monitoring and route planning; 2.7.0 adds an offline package pack for installing without the internet). Screens, routes, data models and sailing calculations are unchanged, except that 2.4.0 sends SMS and WhatsApp alerts through Zernio instead of Twilio and 2.5.0 sends WhatsApp through Meta first, with Zernio as the backup. 2.0.0 changed the
runtime, the deployment and how the backend behaves behind Azure. 2.2.0 moves to Node 22 LTS and
turns demo mode off by default; 2.2.1 fixes the version display and a Settings screen crash; 2.3.0 moves the app to
Expo SDK 58 and makes the backend refuse to start without `JWT_SECRET`; 2.4.0 sends critical alerts by SMS and/or WhatsApp through Zernio instead of Twilio SMS. 2.1.0 fixes how weather alerts are
built and delivered (see [How weather monitoring works: app vs backend](#how-weather-monitoring-works-app-vs-backend)).

**Where the computing happens (same in both versions)**

| Work | Runs on | Notes |
|------|---------|-------|
| Polar/VMG calculations, route planning, simulation | Client (Web/iOS/Android) | `src/utils`, `src/services`; no server cost, works offline once loaded |
| Weather forecasts | Client → imported GRIB file, Windy.com or Open-Meteo (2.9.0) | Direct from the app; the backend is only involved for the optional NOAA GFS GRIB download (`GET /api/weather/gfs-grib`) |
| Weather monitoring loop | Client (`setInterval` in `weatherMonitoringService`) | Runs only while the app or browser tab is open |
| Auth, saved routes, weather history, polars, push/SMS/WhatsApp | Backend (Express) → MongoDB/Cosmos DB | Stateless request/response; no background jobs |

The backend is a thin, stateless API, so a small App Service plan is enough for testing.

#### Computing

| Aspect | 1.0.0 | Latest | Effect |
|--------|-------|--------|--------|
| App framework | Expo SDK 54, React Native 0.81, React 19.1 | Expo SDK 58, React Native 0.88, React 19.3, TypeScript 6 (2.3.0) | Current Expo SDK with security fixes; 36 → 9 known vulnerabilities in app dependencies (remaining: React Navigation 6 and Expo internals) |
| Node.js runtime | 18 LTS (CI and App Service) | 22 LTS (CI, App Service, `engines: >=22`); 2.0.0 had moved to 20 | Main gain is security support (Node 18 and 20 are end-of-life); newer V8 engine; no app-level speed change measured |
| App Service plan (docs default) | `B1`: dedicated 1 core, 1.75 GB, Always On (~$13/month) | `F1`: shared, 1 GB, 60 CPU-min/day, sleeps after ~20 min idle ($0) | **Less capacity** for testing, in exchange for no cost. One command back to `B1` (see [Upgrading from the free tiers](#upgrading-from-the-free-tiers)) |
| Cosmos DB throughput (docs default) | 400 RU/s, billed (~$24/month) | 1000 RU/s shared database on the free tier ($0) | **More headroom** at lower cost; all 4 collections share it |
| Region | East US | West US 2 for all resources | API and database in the same region (fewer cross-region round trips); avoids East US Cosmos DB capacity shortages |

#### Reliability

| Aspect | 1.0.0 | Latest |
|--------|-------|--------|
| Login/register rate limits behind Azure | Keyed on the App Service front end's address, so **all users shared one bucket**: 5 failed logins in 15 minutes could lock everyone out | Keyed per client (`TRUST_PROXY=1`), so one user's failures don't affect others |
| Runtime support | Node 18, end-of-life April 2025 (no security fixes) | Node 22 LTS, supported until April 2027 (2.0.0's Node 20 reached end-of-life April 2026) |
| Deployment repeatability | Steps failed on new subscriptions (unregistered providers, East US capacity, failed-state Cosmos accounts) with no guidance | Provider registration, region choice, failed-account recovery and CI publish-profile setup documented, each with a troubleshooting entry |
| Weather alert delivery | No alert ever reached push/SMS (token never passed); a storm produced dozens of duplicate alerts per check; starting a simulation crashed | Alerts reach the backend (outside demo mode); one alert per type per location, de-duplicated between checks; simulation fixed (2.1.0) |
| CI pipeline | `actions/checkout@v3`, `setup-node@v3` (deprecated Node 16 action runtime) | `@v4` actions; builds on Node 22 |
| Automated tests (backend) | 1 test (health endpoint) | 155 backend tests (unit and API acceptance: auth, passkeys, routes, polars, weather, notifications, rate limiting, configuration, API errors) and 169 front-end acceptance tests; CI runs both on every pull request |
| Repository hygiene | Coverage reports committed | Coverage reports ignored |
| Availability on free tier | n/a (B1, Always On) | F1 adds cold starts and a daily CPU cap; App Service stops the app when the cap is reached |

#### Robustness (resistance to misuse and misconfiguration)

| Aspect | 1.0.0 | Latest |
|--------|-------|--------|
| Client IP spoofing | Not applicable (proxy not trusted, so IP was always the proxy's) | Only the right-most `X-Forwarded-For` hop is trusted; addresses a client adds itself are ignored |
| Unsafe proxy setting | n/a | `TRUST_PROXY=true` refused at startup, so it can't be enabled by mistake |
| Source port in forwarded address | n/a | `IP:port` is normalized, so a changing port can't create a fresh rate-limit bucket per request |
| IPv6 clients | Grouped per /56 subnet (library default) | Same; the custom key keeps the /56 grouping |
| Push/message abuse | Any signed-in user could send unlimited push and SMS (Twilio cost) | 30 notification requests / 15 min per user; 5 SMS/WhatsApp messages / hour per user; alert payload validated (2.1.0) |
| Config validation | None for proxy settings | Invalid hop counts (>10) rejected at startup; missing `JWT_SECRET` (or the example secret in production) stops startup with a clear log message (2.3.0) |
| Error reporting to the app | Sign-in/sign-up errors invisible on Web (native alert dialog); validation errors returned without a readable message | Errors shown in the form on every platform, including "cannot reach the server"; every API error is JSON with a readable `error` message (2.3.0) |

#### Open risks (both versions, not yet addressed)

- **Node 22 support ends April 2027.** Plan the move to the next LTS (Node 24) before then,
  as one cross-cutting change (CI, App Service, `engines`).
- **React Navigation 6 has known vulnerabilities** (`query-string` / `decode-uri-component`); the
  fix is React Navigation 7, a major upgrade with code changes. Expo's own build tooling
  (`@expo/fingerprint`, `minimatch`) also has audit findings with no fix inside SDK 58.
- **Rate-limit counters are in memory** (login/register limits, notification limits and the SMS/WhatsApp
  budget). They reset whenever the app restarts, including every F1 cold start, and each instance keeps its own count if you scale out. A shared store (e.g.
  Redis) is needed for strict limits.
- **Health check always returns HTTP 200,** even when the database is down (`status: "degraded"`),
  so an App Service health check wouldn't take an unhealthy instance out of rotation.
- **No database reconnect at startup:** if MongoDB is unreachable when the app starts, the
  process exits and relies on App Service to restart it; there is no graceful shutdown on
  `SIGTERM`.
- **CORS allows any origin** (`cors()` with no options), and there are no security headers
  (e.g. `helmet`). See [Step 6: CORS](#step-6-cors-allow-the-web-apps-origin).
- **Single region, single instance:** no failover; Cosmos DB has one region.
- **Weather monitoring is client-side:** alerts stop when the app or browser tab is closed or
  suspended; server-side monitoring would be needed for alerts while the app isn't open. See
  [How weather monitoring works: app vs backend](#how-weather-monitoring-works-app-vs-backend).

## Deployment options: Azure, Docker or local host

Pick one. Each option lists the steps in order and links to the detailed sections. All three
need a `JWT_SECRET` (a long random value, e.g. `openssl rand -hex 48`); never commit it.

### Option A: Azure (cloud)

Backend on Azure App Service with Cosmos DB, Web app on Azure Static Web Apps. Free tiers
(App Service F1, Cosmos DB free tier, Static Web Apps Free) are enough for testing.

1. **Install tools:** Azure CLI (`az login`), Node.js 22, and Git.
2. **Register the resource providers and create the database:** Cosmos DB for MongoDB in
   `westus2`, then copy its connection string ([Part 1, Step 3](#step-3-set-up-mongodb)).
3. **Create the App Service plan and Web App** (`NODE:22-lts`), set the App Settings and
   enforce HTTPS ([Part 1, Step 5](#step-5-deploy-the-backend-to-azure)). Required App
   Settings: `NODE_ENV=production`, `TRUST_PROXY=1`, `MONGODB_URI`, `JWT_SECRET`. Optional:
   messaging (`META_WHATSAPP_*`, `ZERNIO_*`, see [Part 5](#part-5-sms-and-whatsapp-alerts-zernio)),
   email (`SMTP_*`, `MAIL_FROM`), passkeys (`WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGINS`, see
   `docs/PASSKEYS.md`) and `CORS_ORIGINS`.
4. **Turn on continuous deployment:** allow publish-profile authentication, then save the
   publish profile as the GitHub secret `AZURE_WEBAPP_PUBLISH_PROFILE`, then set the
   repository variable `AZURE_DEPLOY` to `true` (Part 1, Step 5, *Continuous deployment*).
   From then on, every push to `main` runs the backend tests and deploys
   (`.github/workflows/azure-deploy.yml`). Until `AZURE_DEPLOY` is `true`, pushes only build
   and test the backend.
5. **Deploy:** re-run the *Deploy to Azure* workflow from the Actions tab, or push to `main`.
   Check it: `curl https://lagoon440-api.azurewebsites.net/api/health`.
6. **Load the default polar once** (from your machine, against the production database):
   ```bash
   cd backend && npm run build:seed
   MONGODB_URI="<cosmos-db-connection-string>" npm run seed
   ```
7. **Web app:** build with `EXPO_PUBLIC_API_URL=https://lagoon440-api.azurewebsites.net/api`
   and deploy `dist/` to Azure Static Web Apps ([2.2 Web](#22-web-default)).
8. **CORS:** allow the Web app's URL on the backend ([Part 1, Step 6](#step-6-cors-allow-the-web-apps-origin)).
9. **Phone apps (optional):** EAS builds with the same `EXPO_PUBLIC_API_URL`
   ([2.3 iOS](#23-ios), [2.4 Android](#24-android)).

### Option B: Docker (your own server)

MongoDB, the API and the Web app in containers on one machine, started with one command.
Details: `docs/INSTALLATION.md`.

1. **Install Docker** (Docker Desktop on Windows/macOS, Docker Engine on Linux) and Git, then
   clone the repository.
2. **Start the stack.** On first run the script creates `deploy/.env` with a random
   `JWT_SECRET`, builds the images, waits until the API is healthy and prints the addresses:
   ```bash
   ./deploy/server.sh start                  # LAN: http://<this-machine-ip>:8080
   ```
   Windows (PowerShell): `.\deploy\server.ps1` (add `-OpenFirewall`, as Administrator, to
   allow port 8080 on private networks). If PowerShell refuses with "not digitally signed"
   (execution policy; files on a network drive count as remote), run it as
   `powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\server.ps1 <command>`: this
   applies to that run only. If that is refused too, a Group Policy requires signed scripts:
   ask your IT team rather than changing the policy.
3. **Optional settings:** edit `deploy/.env` (Google Maps key, messaging,
   `SMTP_*`, passkeys), then `./deploy/server.sh restart`.
4. **Public HTTPS (optional):** point a domain's DNS at the machine, forward ports 80 and 443
   to it, then run `./deploy/server.sh start --domain sailing.example.com`. Caddy gets the
   certificate; passkeys then work for every user.
5. **Operate it:** `./deploy/server.sh status | logs | update | restart | stop`. Data stays in
   the `mongo-data` volume (`stop` keeps it); the default polar is seeded automatically.
6. **Back up:** `./deploy/server.sh backup` saves the database to `deploy/backups/` (Windows:
   `.\deploy\server.ps1 backup`); schedule it daily with `--keep 14` and copy the backups off the
   machine. See [Backup Database](#backup-database) for restoring.
6. **Phone apps (optional):** build with `EXPO_PUBLIC_API_URL` set to the "Phone app API URL"
   the script prints (and, in HTTPS mode, `EXPO_PUBLIC_PASSKEY_RP_ID=<domain>`).

Without the script: `cd deploy && cp .env.example .env` (set `JWT_SECRET`), then
`docker compose up -d --build`. To run only the backend as a service without Docker, use
`installers/backend/install.sh` (Linux, systemd) or `install.ps1` (Windows); see
`docs/INSTALLATION.md`.

### Option C: Local host (development)

Everything on your own computer, for development and testing. Web is the default platform.

1. **Install:** Node.js 22.13 or later, Git, and MongoDB Community Server (or start one with
   Docker: `docker run -d -p 27017:27017 --name mongo mongo:7`).
2. **Install dependencies** from the repository root: `npm run setup` (`npm ci` for the app
   and the backend, so the installed versions match the lockfiles exactly). Optional: run
   `npm run setup:pack` once while online to keep every package in `setup/` (about 260 MB, not
   kept in git); `npm run setup` then installs from there without the internet. The app and the
   backend check their dependencies when started (`npm run web`, `npm run dev`) and install only
   when they are missing or out of date, from `setup/` when it matches. Releases from 2.7.0
   also carry the pack as a download (`sailing-ai-<version>-setup-pack.zip`): extract it in the
   repository root instead of running `setup:pack`. See `setup/README.md`.
3. **Configure the backend:** `cd backend && cp .env.example .env`, then set `JWT_SECRET`
   (and `MONGODB_URI` if MongoDB isn't at `mongodb://localhost:27017/lagoon440`). Leave the
   messaging and SMTP lines commented out unless you need them ([Part 1, Step 1](#step-1-backend-configuration-environment-variables)).
4. **Start the backend** (terminal 1): `cd backend && npm run dev`. Check it:
   `curl http://localhost:3000/api/health`.
5. **Load the default polar once:** `cd backend && npm run build:seed && npm run seed`.
6. **Start the Web app** (terminal 2, repository root): `npm run web`. It opens
   `http://localhost:8081` and talks to `http://localhost:3000/api`.
7. **Run the tests:** `npm test` (front end) and `npm run test:backend`.

The [Quick Start](#quick-start-web--default) below is the short version of Option C.

---

## Quick Start (Web — default)

The Web app is the default installation. To run the full stack locally:

```bash
# 1. Install frontend + backend dependencies
npm run setup
```

```bash
# 2. Configure and start the backend (terminal 1)
cd backend
cp .env.example .env      # then edit values — see Part 1, Step 1
npm run dev
```

```bash
# 3. Start the Web app (terminal 2, from the repo root)
npm run web
```

`npm run web` starts Expo in web mode and opens your browser automatically.
The app talks to `http://localhost:3000/api` unless `EXPO_PUBLIC_API_URL` is set (see 2.1).

Only follow 2.3 / 2.4 if you also need native iOS or Android builds.

---

## Part 1: Backend Server

### Prerequisites

- Azure account (https://azure.microsoft.com/)
- Azure CLI installed
- Node.js 22 LTS (Node 18 and 20 are end-of-life; Node 22 is supported until April 2027)
- MongoDB Atlas account OR Azure Cosmos DB

### Step 1: Backend configuration (environment variables)

The backend reads its configuration from environment variables (locally from `backend/.env`,
in Azure from App Settings). A template is in `backend/.env.example`.

| Variable | Required | Purpose |
|----------|----------|---------|
| `PORT` | No (default `3000`) | HTTP port. Azure sets this automatically. |
| `NODE_ENV` | Yes in production | Set to `production` in Azure. |
| `TRUST_PROXY` | **Yes on Azure** (`1`) | Express `trust proxy` hop count, so login/register rate limits apply per client IP rather than to the App Service front end. Unset (`false`) locally. `true` is refused because it lets clients spoof their IP. Add 1 per extra proxy (Front Door, Application Gateway). |
| `MONGODB_URI` | Yes | MongoDB / Cosmos DB connection string (default `mongodb://localhost:27017/lagoon440`). Include the database name (`/lagoon440`) after the host/port. |
| `JWT_SECRET` | **Yes** | Secret used to sign login tokens. Use a long random value; never the example value. The backend refuses to start without it (and, with `NODE_ENV=production`, with the `.env.example` value) and logs `Cannot start server: configuration problem(s)`. |
| `ZERNIO_API_KEY` | Only for SMS/WhatsApp through Zernio | Zernio **API key** (create it in the Zernio dashboard; starts with `sk_`). A secret: App Settings / Key Vault only, never in the app or the repository. |
| `ZERNIO_SMS_FROM` | Only for SMS | One of your Zernio **SMS-enabled numbers**, E.164 (e.g. `+15551234567`). US numbers need an approved carrier registration (10DLC or toll-free). |
| `ZERNIO_WHATSAPP_ACCOUNT_ID` | Only for WhatsApp through Zernio | Zernio **account ID** (`accountId`) of your connected WhatsApp account: its `_id` in `GET /v1/accounts`. |
| `ZERNIO_WHATSAPP_TEMPLATE` | No (default `weather_alert`) | Name of the approved WhatsApp message template used for alerts. |
| `ZERNIO_WHATSAPP_TEMPLATE_LANGUAGE` | No (default `en_US`) | Language code the template was approved in. |
| `ZERNIO_API_URL` | No (default `https://zernio.com/api`) | Zernio API base URL; must be `https://`. |
| `META_WHATSAPP_PHONE_NUMBER_ID` | Only for WhatsApp through Meta | **Phone Number ID** of your WhatsApp Business number (your Meta app → WhatsApp → API Setup; digits only, not the phone number). With the token, makes Meta the **primary** WhatsApp channel. |
| `META_WHATSAPP_ACCESS_TOKEN` | Only for WhatsApp through Meta | **Permanent access token** of a **System User** (Business Settings → System Users) with `whatsapp_business_management` and `whatsapp_business_messaging`. Not the 24-hour temporary token. A secret: App Settings / Key Vault only. |
| `META_WHATSAPP_TEMPLATE` | No (default `weather_alert`) | Approved template sent through Meta (same two-variable template as Zernio). |
| `META_WHATSAPP_TEMPLATE_LANGUAGE` | No (default `en_US`) | Language code the template was approved in. |

SMS and WhatsApp are optional. Leave the `ZERNIO_*` settings out (they are commented out in
`.env.example`) to run without them. Set `ZERNIO_API_KEY` plus `ZERNIO_SMS_FROM` for SMS,
`ZERNIO_WHATSAPP_ACCOUNT_ID` for WhatsApp, or both. If they are set but unusable (the
`.env.example` placeholders, a number not in E.164 format, an invalid template name), the backend
still starts with that channel off and logs `SMS disabled: ...`, `WhatsApp disabled: ...` or
`SMS and WhatsApp disabled: ...` with the reason. See [Part 5: SMS and WhatsApp alerts (Zernio)](#part-5-sms-and-whatsapp-alerts-zernio).

WhatsApp can go through **Meta's WhatsApp Cloud API** (primary, `META_WHATSAPP_*`), **Zernio**
(`ZERNIO_WHATSAPP_ACCOUNT_ID`), or both. With both, every WhatsApp message goes to Meta first and
to Zernio only if the Meta send fails. Unusable `META_WHATSAPP_*` settings log
`Meta WhatsApp disabled: ...` and leave Zernio in use. See
[WhatsApp through Meta (primary channel)](#whatsapp-through-meta-primary-channel).

**Added in 2.8.0** (password reset by email; all optional):

| Variable | Required | Purpose |
|----------|----------|---------|
| `SMTP_URL` *or* `SMTP_*`, `MAIL_FROM` | For password reset | The same SMTP settings as email alerts. Without them `POST /api/auth/password/forgot` answers 503 and the app says password reset is unavailable. |
| `APP_WEB_URL` | Recommended in production | Address of the Web app, used in the reset link (`<APP_WEB_URL>/?reset=<token>`), e.g. `https://sailing.example.com`. Default: the first http(s) entry of `WEBAUTHN_ORIGINS`, else `http://localhost:8081`. Must be an http(s) URL without a query; the server refuses to start otherwise. |
| `PASSWORD_RESET_TTL_MINUTES` | No (default 30) | Minutes a reset link or code stays valid (5–120). |
| `PASSWORD_RESET_RATE_LIMIT_MAX` | No (default 10) | Reset requests per client IP per 15 minutes. Each account also gets at most 3 reset emails per hour. |

**Added in 2.6.0** (all optional):

| Variable | Required | Purpose |
|----------|----------|---------|
| `CORS_ORIGINS` | Recommended in production | Comma-separated Web origins allowed to call the API (e.g. `https://sailing.example.com`). Unset = all origins (local development). |
| `SMTP_URL` *or* `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE` | Only for email alerts | SMTP server for **email weather alerts** (high and critical), sent with nodemailer to the user's alert email or account email. Unset = no email. `SMTP_PASS` is a secret. |
| `MAIL_FROM` | With SMTP | Sender, e.g. `"Sailing AI <alerts@example.com>"`. |
| `WEBAUTHN_RP_ID` | For passkeys | Passkey domain: the Web app's host name, no scheme or port (e.g. `sailing.example.com`; `localhost` locally). Must equal the app's `EXPO_PUBLIC_PASSKEY_RP_ID`. |
| `WEBAUTHN_RP_NAME` | No (default `Sailing AI`) | Name shown in the passkey prompt. |
| `WEBAUTHN_ORIGINS` | For passkeys | Comma-separated origins allowed to use passkeys (e.g. `https://sailing.example.com`). |
| `APPLE_TEAM_ID`, `IOS_BUNDLE_ID` | iOS passkeys | Served in `/.well-known/apple-app-site-association`. |
| `ANDROID_PACKAGE`, `ANDROID_CERT_SHA256` | Android passkeys | Served in `/.well-known/assetlinks.json`. |

Passwords for **new** accounts and password changes now need **at least 12 characters**
(existing accounts still sign in). See `docs/PASSKEYS.md` for the passkey setup, including the
`.well-known` files that must be served from the `WEBAUTHN_RP_ID` domain.

**Seed the default polar** (once per database, after the first deploy):

```bash
cd backend && npm run build:seed && npm run seed
```

Generate a strong JWT secret:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

> Never commit `backend/.env`. In Azure, store secrets in App Settings or Azure Key Vault.

### Step 2: Run the backend locally

```bash
cd backend
npm install
npm run dev          # hot-reload development server on http://localhost:3000
```

Production-style run and tests:

```bash
cd backend
npm run build && npm start
```

```bash
cd backend
npm test
```

Check it is up:

```bash
curl http://localhost:3000/api/health
```

### Step 3: Set up MongoDB

**Option A: Azure Cosmos DB (Recommended for Azure)**

First sign in and register the resource providers (one time per subscription):

```bash
az login
```

Register the Azure resource providers this guide uses. A subscription must register each
provider once before it can create that kind of resource; otherwise commands fail with
`MissingSubscriptionRegistration`. Registering is free and safe to re-run. It needs a role that
can register providers on the subscription (Owner or Contributor).

```bash
for ns in Microsoft.DocumentDB Microsoft.Web Microsoft.Insights Microsoft.OperationalInsights; do
  az provider register --namespace "$ns" --wait
done

# Check: each line should end in "Registered"
for ns in Microsoft.DocumentDB Microsoft.Web Microsoft.Insights Microsoft.OperationalInsights; do
  echo "$ns: $(az provider show --namespace "$ns" --query registrationState -o tsv)"
done
```

| Provider | Needed for |
|----------|-----------|
| `Microsoft.DocumentDB` | Cosmos DB (MongoDB API) |
| `Microsoft.Web` | App Service (backend) and Static Web Apps (Web frontend) |
| `Microsoft.Insights`, `Microsoft.OperationalInsights` | Application Insights and alerts |

Then create the resource group and Cosmos DB account:

```bash
# Create resource group
az group create --name lagoon440-rg --location westus2

# Create Cosmos DB with MongoDB API (free tier)
az cosmosdb create \
  --name lagoon440-cosmos \
  --resource-group lagoon440-rg \
  --kind MongoDB \
  --server-version 4.2 \
  --default-consistency-level Session \
  --enable-free-tier true \
  --locations regionName=westus2 failoverPriority=0 isZoneRedundant=False

# Create the app's database with shared throughput. All collections then share the free
# 1000 RU/s; collections created without it would each get their own throughput, billed
# separately (the app has 4 collections).
az cosmosdb mongodb database create \
  --account-name lagoon440-cosmos \
  --resource-group lagoon440-rg \
  --name lagoon440 \
  --throughput 1000

# Get connection string
az cosmosdb keys list \
  --name lagoon440-cosmos \
  --resource-group lagoon440-rg \
  --type connection-strings \
  --query "connectionStrings[0].connectionString"
```

> **Region:** this guide uses **West US 2 (`westus2`)** for every resource, so the API runs in the
> same region as its database. Cosmos DB is often out of capacity for new accounts in East US.
> If you already created `lagoon440-rg` in another region, keep it and don't recreate it: a resource
> group's region only says where its metadata is stored, and each command below sets its own location.

> **Free tier (testing).** `--enable-free-tier true` makes the first 1000 RU/s and 25 GB free for
> the life of the account. It can only be set when the account is created, and only one account
> per subscription can have it (creation fails if another already does). An account created
> without it can't be switched: if it is still empty, delete it (`az cosmosdb delete --name
> lagoon440-cosmos --resource-group lagoon440-rg --yes`) and run the commands above again.
>
> **Add the database name to the connection string.** The string from `keys list` has no database,
> so the app would write to a database called `test` instead of the shared-throughput one. Insert
> `lagoon440` after the port when you set `MONGODB_URI`:
> `mongodb://lagoon440-cosmos:<key>@lagoon440-cosmos.mongo.cosmos.azure.com:10255/lagoon440?ssl=true&replicaSet=globaldb&...`
>
> To move off the free tier later, see [Upgrading from the free tiers](#upgrading-from-the-free-tiers).

**Option B: MongoDB Atlas (Alternative)**

1. Sign up at https://www.mongodb.com/cloud/atlas
2. Create a free cluster
3. Get connection string from Atlas dashboard

### Step 4: Set up SMS and WhatsApp alerts (Optional)

Critical weather alerts can be sent by SMS (Zernio) and/or WhatsApp (Meta's WhatsApp Cloud API,
with Zernio as the secondary channel); each user picks the channels in the app. You need a Zernio
**API key** and an **SMS-enabled number** for SMS; for WhatsApp, an approved **message template**
plus a Meta **Phone Number ID** and **permanent access token** and/or a Zernio-connected
WhatsApp account. The [configuration reference](#configuration-reference) lists every setting. See [Part 5: SMS and WhatsApp alerts (Zernio)](#part-5-sms-and-whatsapp-alerts-zernio).

### Step 5: Deploy the backend to Azure

```bash
cd backend

# Install dependencies
npm install

# Create App Service Plan (F1 = free tier; see note below)
az appservice plan create \
  --name lagoon440-plan \
  --resource-group lagoon440-rg \
  --location westus2 \
  --sku F1 \
  --is-linux

# Create Web App
az webapp create \
  --resource-group lagoon440-rg \
  --plan lagoon440-plan \
  --name lagoon440-api \
  --runtime "NODE:22-lts"

# Configure environment variables (see Step 1 for the full list)
az webapp config appsettings set \
  --resource-group lagoon440-rg \
  --name lagoon440-api \
  --settings \
    NODE_ENV=production \
    TRUST_PROXY=1 \
    MONGODB_URI="<your-mongodb-connection-string>" \
    JWT_SECRET="<generate-random-secret-key>" \
    ZERNIO_API_KEY="<your-zernio-api-key>" \
    ZERNIO_SMS_FROM="<your-zernio-sms-number>" \
    ZERNIO_WHATSAPP_ACCOUNT_ID="<your-zernio-whatsapp-account-id>" \
    META_WHATSAPP_PHONE_NUMBER_ID="<your-meta-phone-number-id>" \
    META_WHATSAPP_ACCESS_TOKEN="<your-meta-system-user-token>"

# Enforce HTTPS
az webapp update \
  --resource-group lagoon440-rg \
  --name lagoon440-api \
  --https-only true

# Build and deploy (the backend ships with the shared package: see backend/azure-deploy.md, Step 7)
npm ci
npm run build                           # also builds packages/shared
npm prune --omit=dev
node scripts/bundle-shared.js --deploy  # puts the shared package inside backend/
az webapp up \
  --name lagoon440-api \
  --resource-group lagoon440-rg \
  --runtime "NODE:22-lts"
# Put the working copy back (bundle-shared changed package.json and package-lock.json)
git checkout -- package.json package-lock.json
npm ci

# Test deployment
curl https://lagoon440-api.azurewebsites.net/api/health
```

> **Free tier (testing).** `F1` costs nothing but: the app unloads after about 20 idle minutes,
> so the next request takes several seconds (no Always On); it has 60 CPU minutes per day, after
> which the app is stopped until the next day; it runs on shared hardware with 1 GB memory; and a
> subscription can have only one free Linux plan per region. Fine for a handful of testers; move
> to `B1` when these get in the way (see [Upgrading from the free tiers](#upgrading-from-the-free-tiers)).

Your backend API should now be live at: `https://lagoon440-api.azurewebsites.net`

**Upgrading an existing Web App to Node 22** (from Node 18 or 20): the runtime is a setting on
the Web App itself, so redeploying code does not change it. Switch it once, then restart:

```bash
az webapp config set \
  --resource-group lagoon440-rg \
  --name lagoon440-api \
  --linux-fx-version "NODE|22-lts"
```

Check it took effect (should print `NODE|22-lts`):

```bash
az webapp config show --resource-group lagoon440-rg --name lagoon440-api --query linuxFxVersion -o tsv
```

```bash
az webapp restart --resource-group lagoon440-rg --name lagoon440-api
```

**Continuous deployment:** `.github/workflows/azure-deploy.yml` builds and tests the
backend on every push to `main` (docs-only changes included) and deploys it when the
repository variable `AZURE_DEPLOY` is `true` (off by default). One-time setup, after the Web
App exists:

1. Allow publish-profile authentication. New Web Apps have publish-profile (basic) authentication turned off, and the workflow can't
deploy without it: the run fails at *Deploy to Azure Web App* with `No credentials found` or a
401. Turn it on for the deployment (SCM) endpoint only:
```bash
az resource update \
  --resource-group lagoon440-rg \
  --name scm \
  --namespace Microsoft.Web \
  --resource-type basicPublishingCredentialsPolicies \
  --parent sites/lagoon440-api \
  --set properties.allow=true
```

2. Get the publish profile (or download it from the Web App's *Overview → Download publish profile*):
```bash
az webapp deployment list-publishing-profiles \
  --name lagoon440-api \
  --resource-group lagoon440-rg \
  --xml
```

3. In GitHub: **Settings → Secrets and variables → Actions → New repository secret**, name
   `AZURE_WEBAPP_PUBLISH_PROFILE`, value: the whole XML from step 2.

4. Turn the deploy on: **Settings → Secrets and variables → Actions → Variables → New repository variable**, name
   `AZURE_DEPLOY`, value `true`. The deploy runs only while this variable is `true`; unset or
   `false` (the default), the workflow still builds and tests the backend and skips the deploy
   step (a notice in the run says so). Set it back to `false` to pause deployments.

5. Re-run the *Deploy to Azure* workflow from the Actions tab, or push to `main`.

The publish profile contains deployment credentials: store it only as a GitHub secret, never
commit it or share it. If it leaks, reset it in the Azure portal (Web App → *Overview → Reset
publish profile*), then save the new profile as the secret again.

### Step 6: CORS (allow the Web app's origin)

Native iOS/Android apps are not subject to CORS; the **Web app is**. Allow only the
origin(s) the Web app is served from — avoid `*` in production:

```bash
az webapp cors add \
  --resource-group lagoon440-rg \
  --name lagoon440-api \
  --allowed-origins "https://<your-web-app-domain>"
```

For local development, `http://localhost:8081` (the Expo web dev server) also needs access;
the backend allows all origins when `CORS_ORIGINS` is unset. In production, also set the
`CORS_ORIGINS` App Setting to the same origin(s), so the API itself refuses other sites
(since 2.6.0).

### Step 7: Monitor the backend

```bash
# View real-time logs
az webapp log tail --name lagoon440-api --resource-group lagoon440-rg

# View metrics
az monitor metrics list \
  --resource /subscriptions/<subscription-id>/resourceGroups/lagoon440-rg/providers/Microsoft.Web/sites/lagoon440-api
```

---

## Part 2: Frontend App

### 2.1 Shared configuration (all platforms)

These settings apply to Web, iOS and Android alike.

**Backend URL** — the app reads `EXPO_PUBLIC_API_URL` at build time
(`src/contexts/AuthContext.tsx`, `src/services/notificationApi.ts`).
The value **must include the `/api` suffix**. If unset, it falls back to `http://localhost:3000/api`.

| Environment | `EXPO_PUBLIC_API_URL` |
|-------------|------------------------|
| Local (Web / iOS Simulator) | `http://localhost:3000/api` (default — nothing to set) |
| Local (Android Emulator) | `http://10.0.2.2:3000/api` |
| Local (physical phone via Expo Go) | `http://<your-computer-LAN-IP>:3000/api` |
| Production | `https://lagoon440-api.azurewebsites.net/api` |

Set it in a `.env` file in the repository root (Expo loads it automatically):

```bash
echo "EXPO_PUBLIC_API_URL=https://lagoon440-api.azurewebsites.net/api" > .env
```

> `EXPO_PUBLIC_*` values are embedded in the shipped app and visible to anyone.
> Never put secrets (JWT secret, Zernio API key, DB strings) in them — those belong on the backend only.

**Demo mode** (`EXPO_PUBLIC_DEMO_MODE`) — **off by default** (since 2.2.0, 2026-12-03). Users sign in
and register through the backend, so the backend must be deployed and `EXPO_PUBLIC_API_URL` set.

| `EXPO_PUBLIC_DEMO_MODE` | Behaviour |
|-------------------------|-----------|
| unset or `false` (default) | Real login against the backend; routes and settings saved there; push/SMS/WhatsApp weather alerts sent |
| `true` | Any email/password is accepted and the user is signed in locally only; nothing is saved to the backend and **no push/SMS/WhatsApp alerts are sent**. For UI testing without a backend only |

Never set it to `true` for builds you give to testers or users. Anyone who signed in with an
earlier demo build is signed out on first launch of a non-demo build and must register (or log in)
for real.

**Google Maps (default map, since 2.6.0)** — the route map uses Google Maps on all platforms and
falls back to the offline chart when no key is set. Web reads `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`
(Maps JavaScript API, restricted by HTTP referrer; optional `EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID`);
iOS and Android read `GOOGLE_MAPS_IOS_API_KEY` / `GOOGLE_MAPS_ANDROID_API_KEY` at build time
through `app.config.js`. See `docs/GOOGLE_MAPS_SETUP.md`.

**Passkeys** — `EXPO_PUBLIC_PASSKEY_RP_ID` (= backend `WEBAUTHN_RP_ID`) turns on passkey sign-in
in the iOS/Android builds; on Web the browser's passkey support is used. See `docs/PASSKEYS.md`.

All front-end settings are listed in the root `.env.example`.

**App identity** — `app.json` holds shared metadata: `name` (`Lagoon 440 Sailing`),
`slug`, `version` and icon. Bump `version` for each release. The native splash screen is set in the
`expo-splash-screen` entry under `plugins`: since Expo SDK 58 a top-level `splash` key is rejected
by `npx expo-doctor` (`Additional property "splash" is not allowed`).

**Expo SDK** — the app is on **Expo SDK 58** (React Native 0.88, React 19.3) since 2.3.0, which
needs **Node 22.13+ or 24.3+**. Keep Expo packages on the versions the SDK expects:

```bash
npx expo install --check
```

```bash
npx expo-doctor
```

**Install dependencies** (once, from the repository root):

```bash
npm install --legacy-peer-deps
```

### 2.2 Web (default)

Web is the default installation and needs no app-store accounts or device tooling.

**Configuration** — `app.json → expo.web`:

```json
"web": {
  "favicon": "./assets/favicon.png"
}
```

The route map uses the Google Maps JavaScript API when `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` is set, and the offline chart otherwise (see 2.1).
Location uses the browser Geolocation API, which only works on `https://` origins (or `localhost`).

**Run locally:**

```bash
npm run web
```

This runs `scripts/open-web.js`, which starts `expo start --web` and opens the browser
(normally `http://localhost:8081`).

**Build for production** (static site written to `dist/`):

```bash
EXPO_PUBLIC_API_URL=https://lagoon440-api.azurewebsites.net/api npx expo export --platform web
```

**Deploy to Azure Static Web Apps** (recommended, keeps everything in Azure):

```bash
# Create the Static Web App (one time)
az staticwebapp create \
  --name lagoon440-web \
  --resource-group lagoon440-rg \
  --location westus2 \
  --sku Free
```

```bash
# Deploy the dist/ folder
npx @azure/static-web-apps-cli deploy ./dist --env production \
  --deployment-token "$(az staticwebapp secrets list --name lagoon440-web --resource-group lagoon440-rg --query properties.apiKey -o tsv)"
```

So that page refreshes don't 404, add `public/staticwebapp.config.json` (copied into `dist/` on export):

```json
{
  "navigationFallback": { "rewrite": "/index.html" }
}
```

Any static host works (Netlify, Vercel, S3 + CloudFront, Nginx) — upload `dist/` and add an
SPA fallback to `index.html`.

**After deploying:** add the Web app's URL to the backend CORS list (Part 1, Step 6).

**Web limitations:**
- Push notifications (Expo push) are not available on Web — use SMS or WhatsApp alerts instead (Weather Monitor → Notifications).
- Device sensors (compass/motion via `expo-sensors`) depend on browser support and are limited on desktop.

### 2.3 iOS

**Prerequisites:** Apple Developer account ($99/year), Expo account, EAS CLI
(`npm install -g eas-cli`). A Mac with Xcode is needed only for the local simulator.

**Configuration** — `app.json → expo.ios`:

| Key | Value | Notes |
|-----|-------|-------|
| `bundleIdentifier` | `com.sailing.lagoon440` | Must be unique and match App Store Connect. |
| `supportsTablet` | `true` | iPad support. |
| `infoPlist.NSLocationWhenInUseUsageDescription` | location permission text | Required by Apple for GPS access. |
| `buildNumber` | e.g. `"1"` | Add and increment for each App Store upload. |

**Run locally:**

```bash
npm run ios
```

(Opens the iOS Simulator on a Mac, or scan the QR code with Expo Go on an iPhone.)

**Build and submit:**

```bash
eas login
```

```bash
eas build:configure     # creates eas.json (first time only)
```

Add the production backend URL to the build profile in `eas.json`:

```json
{
  "build": {
    "production": {
      "env": { "EXPO_PUBLIC_API_URL": "https://lagoon440-api.azurewebsites.net/api" }
    }
  }
}
```

```bash
eas build --platform ios --profile production
```

```bash
eas submit --platform ios
```

**Push notifications:** EAS manages the Apple Push Notification (APNs) key when you build;
accept the prompt to generate one. See Part 4.

### 2.4 Android

**Prerequisites:** Google Play Console account ($25 one-time), Expo account, EAS CLI.
Android Studio is needed only for the local emulator.

**Configuration** — `app.json → expo.android`:

| Key | Value | Notes |
|-----|-------|-------|
| `package` | `com.sailing.lagoon440` | Must be unique and match the Play Console listing. |
| `permissions` | `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` | GPS access. |
| `adaptiveIcon` | `./assets/adaptive-icon.png` on white | Launcher icon. |
| `versionCode` | e.g. `1` | Add and increment for each Play Store upload. |

**Run locally:**

```bash
npm run android
```

(The Android Emulator reaches your computer's backend at `10.0.2.2` — set
`EXPO_PUBLIC_API_URL=http://10.0.2.2:3000/api`. See 2.1.)

**Build and submit** (uses the same `eas.json` production profile as iOS):

```bash
eas build --platform android --profile production
```

```bash
eas submit --platform android
```

The first Play Store upload must be done manually in the Play Console; `eas submit` works after that.

**Push notifications:** Android push requires Firebase Cloud Messaging (FCM) credentials —
upload them with `eas credentials`. See Part 4. The build also needs the Firebase project's
`google-services.json` (Firebase console → Project settings → your Android app
`com.sailing.lagoon440`). It is never committed: upload it as an EAS file variable, which
`app.config.js` reads as `GOOGLE_SERVICES_JSON`:

```bash
eas env:create --environment production --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --visibility secret
```

For a local build, put `google-services.json` in the repository root instead (it is git-ignored).

---

## Part 3: Weather Monitoring Setup

### Configure Weather Monitoring

In the mobile app, users can configure:

```typescript
const monitoringConfig = {
  intervalHours: 6,        // Check every 6 hours
  forecastDays: 3,         // Look ahead 3 days
  maxWindSpeed: 25,        // Alert if wind > 25 kts
  maxWaveHeight: 3,        // Alert if waves > 3m
  avoidStorms: true,       // Detect and avoid storms
  ensureDaytimeArrival: true, // Plan for daylight arrival
  notifyViaPush: true,     // Enable push notifications
  notifyViaSMS: false,     // SMS for critical alerts (through Zernio, charged per message)
  notifyViaWhatsApp: false, // WhatsApp for critical alerts (through Zernio, charged per message)
};
```

### Start Monitoring

```typescript
import { getWeatherMonitoringService } from './src/services/weatherMonitoringService';

const monitoringService = getWeatherMonitoringService(monitoringConfig);
monitoringService.startMonitoring(currentRoute, currentGPSPosition);
```

### How weather monitoring works: app vs backend

Weather monitoring runs **in the app**. The backend only relays the alerts it receives to push,
SMS and WhatsApp.

| Part | App (`src/services/weatherMonitoringService.ts`) | Backend |
|------|---|---|
| Schedule | `setInterval` every *N* hours while the app is open | None |
| Forecast data | Since 2.9.0, in this order: an imported or downloaded **GRIB file** that covers the point and time (works offline), **Windy.com** with the user's API key (Settings: GFS wind and gusts, GFS Wave significant wave height; if the wave request fails, the wind forecast is still used, with waves at 0), **Open-Meteo** with no key (wind, gusts and marine wave height; free for non-commercial use), and last an out-of-date GRIB file, marked as such. Forecast steps more than 3 hours in the past are skipped | Not involved, except `GET /api/weather/gfs-grib`, which fetches a NOAA GFS / GFS-Wave GRIB for the route area on request (signed-in users, 10 per hour) |
| Points checked | Current position, each unvisited waypoint, every 50 NM toward the next waypoint. Since 2.6.1 the position follows the boat (device location, about every 60 s or 200 m, with the location permission the app already has) and a waypoint is marked reached within 0.1 NM | None |
| Alert rules | Wind/waves over limits, storm (> 40 kt), squall (gusts > wind + 15 kt), Lagoon 440 storm tactic (≥ 25 kt), daylight arrival: the arrival estimate (planned leg speeds) must fall between 30 min after sunrise and 30 min before sunset **at the destination**, worked out in UTC, and inside the arrival window in the destination's approximate local time (from its longitude). The alert suggests a slower speed to arrive after first light, or standing off when that would be under 2 kt | None |
| Alert history | In memory; lost on restart | `/api/weather/history` and `/accuracy` exist but the app doesn't call them yet |
| Notifications | `POST /api/notifications/weather-alert`, one request per alert | Expo push; SMS (Zernio) and/or WhatsApp (template message; Meta first, Zernio as backup) for critical alerts only |

**Fixed in this version**

| Problem | Effect before | Fix |
|---------|---------------|-----|
| The login token was never given to the notification API (`setAuthToken` had no callers) | No weather alert ever reached the backend, so no push or SMS | `AuthContext` shares the token on login, register, restore and logout (demo tokens excluded) |
| `isMonitoring()` didn't exist but was called when starting a simulation | Starting a simulation threw a `TypeError` | Added to the monitoring service |
| One alert per forecast time step, Windy's whole range used (`forecastDays` ignored) | A stormy stretch produced dozens of alerts (e.g. 10 stormy steps → 40 alerts) per check | One alert per type per location, describing the worst step and when; forecasts limited to `forecastDays` |
| Same alerts re-sent every check; push and SMS each sent the same request; simulated alerts added twice | Repeated and duplicated notifications | Notified only when new, more severe, or still active after 12 hours; one request per alert, with the enabled channels; simulated alerts added once |
| `/api/notifications/*` had no rate limit and no input checks | Any signed-in user could send unlimited push/SMS (Twilio charges per SMS) | Per-user limit (30 requests / 15 min) on all notification routes; per-user SMS budget (5 / hour) shared by `/sms` and weather alerts (push still goes out when the SMS budget is used up); alert payload validated. Since 2.4.0 the budget is shared by SMS and WhatsApp (`/sms`, `/whatsapp`, weather alerts) |

**Still open**

- **Demo mode** (only if a build sets `EXPO_PUBLIC_DEMO_MODE=true`; off by default since 2.2.0):
  users get a local demo token that the backend doesn't accept, so alerts are shown in the app but
  **not sent** as push, SMS or WhatsApp. See [2.1 Shared configuration](#21-shared-configuration-all-platforms).
- **Monitoring needs the app open and in the foreground.** iOS/Android suspend timers in the
  background, and closing the browser tab stops them.
- **Wave height is 0 where the wave model has no data** (on land, some inshore points, or when
  the wave request fails), so high-wave alerts can't fire there.
- **Arrival window uses approximate local time** (UTC + longitude / 15), within about an hour of
  the civil time zone in most places; the device can't look up time zones offline. Daylight
  itself is computed exactly from sunrise and sunset at the destination.
- **Position tracking needs the location permission** (granted when monitoring is started); on
  Web it uses the browser's geolocation and stops when the tab is closed.

Fixed in 2.6.1: wave height was always 0 (wind-only request); the position was frozen at the
start; the Start button could read stale route and GPS state; the daylight check used the phone's
time zone.

**Recommended next step: monitor on the backend.** Store active monitoring sessions (route,
settings, last position) in Cosmos DB and run the checks on a schedule on the server with a
server-side Windy key (including waves). Apply the same rules and de-duplication, and save results
with the existing `WeatherHistory` model. The app then posts position updates and shows alerts.
This keeps alerts working when the app is closed. An in-process scheduler won't run reliably on
App Service **F1** (it sleeps when idle): use `B1` with Always On, or an Azure Functions timer
trigger.

## Part 4: Push Notifications Setup (iOS & Android)

Push notifications are native-only (not available on Web). Install the required packages first:

```bash
npx expo install expo-notifications expo-secure-store
```

### Configure Expo Notifications

1. Get Expo push token in your app:

```typescript
import * as Notifications from 'expo-notifications';

async function registerForPushNotifications() {
  const { status } = await Notifications.requestPermissionsAsync();
  if (status !== 'granted') {
    alert('Push notifications permission denied');
    return;
  }

  const token = (await Notifications.getExpoPushTokenAsync()).data;

  // Send token to backend
  await fetch(`${API_BASE_URL}/api/auth/push-token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${userToken}`,
    },
    body: JSON.stringify({ token }),
  });
}
```

2. Handle incoming notifications:

```typescript
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});
```

## Part 5: SMS and WhatsApp alerts (Zernio)

Since 2.4.0, critical weather alerts can go out by **SMS**, **WhatsApp**, or both. Each user
chooses the channels in Weather Monitor. Push notifications are unchanged.

| Channel | Sent through | Since |
|---------|--------------|-------|
| SMS | Zernio (`POST /v1/sms/messages`) | 2.4.0 (replaced Twilio) |
| WhatsApp, primary | Meta's WhatsApp Cloud API (`POST /{Phone-Number-ID}/messages`) | 2.5.0 |
| WhatsApp, secondary | Zernio (`POST /v1/inbox/conversations`) | 2.4.0 |

**Why a message template (WhatsApp only):** outside the **24-hour customer service window**
(the 24 hours after the user last wrote to your WhatsApp number), WhatsApp delivers a
business-initiated message only as an approved **message template**. Weather alerts are sent
unprompted, so every WhatsApp message the backend sends (alerts and the test message) is a
template. SMS has no template; the backend sends plain text (at most 612 characters; Zernio
accepts up to 10 SMS segments).

> **Terms below are the providers' own.** Zernio terms and field names are from Zernio's
> official SDK and API reference ([zernio-dev/zernio-node](https://github.com/zernio-dev/zernio-node),
> generated from Zernio's OpenAPI spec). Meta terms are those Zernio's reference and the
> [wacrm](https://github.com/ArnasDon/wacrm) project use for Meta's screens and settings. Meta's
> own guide: [WhatsApp Cloud API](https://developers.facebook.com/docs/whatsapp/cloud-api).

### Configuration reference

| Setting | Provider term | Where to get it | Needed for |
|---------|---------------|-----------------|------------|
| `ZERNIO_API_KEY` | **API key** (starts with `sk_`; sent as `Authorization: Bearer <key>`) | Zernio dashboard ([zernio.com/dashboard](https://zernio.com/dashboard)) | Zernio SMS and Zernio WhatsApp |
| `ZERNIO_API_URL` | API base URL, default `https://zernio.com/api` | Leave unset unless Zernio tells you otherwise | – |
| `ZERNIO_SMS_FROM` | `from`: "one of your **SMS-enabled numbers** (E.164)" | A phone number in your Zernio account with SMS enabled | SMS |
| `ZERNIO_WHATSAPP_ACCOUNT_ID` | `accountId`: "the **account ID** to send from" | The `_id` of your connected WhatsApp account (`platform: "whatsapp"`) in `GET https://zernio.com/api/v1/accounts` | Zernio WhatsApp |
| `ZERNIO_WHATSAPP_TEMPLATE` | `templateName`: "name of the **approved template**" | Your template's name (default `weather_alert`) | Zernio WhatsApp |
| `ZERNIO_WHATSAPP_TEMPLATE_LANGUAGE` | `templateLanguage`: "template **language code** (e.g. `en_US`)" | The language the template was approved in | Zernio WhatsApp |
| `META_WHATSAPP_PHONE_NUMBER_ID` | **Phone Number ID** (digits only; not the phone number itself) | your Meta app → **WhatsApp → API Setup**, or WhatsApp Manager → **Account Tools → Phone Numbers** (click the number) | Meta WhatsApp |
| `META_WHATSAPP_ACCESS_TOKEN` | **Permanent access token** of a **System User** | Meta Business Suite → **Business Settings → System Users** → generate token | Meta WhatsApp |
| `META_WHATSAPP_TEMPLATE` | Template **name** | Your template's name (default `weather_alert`) | Meta WhatsApp |
| `META_WHATSAPP_TEMPLATE_LANGUAGE` | Template **language** code | The language the template was approved in (default `en_US`) | Meta WhatsApp |

`ZERNIO_API_KEY` and `META_WHATSAPP_ACCESS_TOKEN` are **secrets**: put them only in
`backend/.env` (local) or the Azure App Settings / Key Vault, never in the app, the repository or
a chat. If one was ever shared, revoke it and create a new one.

### Configure Zernio (SMS, and WhatsApp as secondary channel)

1. **API key.** Create an account at [zernio.com](https://zernio.com), create an **API key** in
   the [dashboard](https://zernio.com/dashboard) (it starts with `sk_`) and put it in
   `ZERNIO_API_KEY`.
2. **SMS (optional).** Put one of your **SMS-enabled numbers**, in E.164 format (e.g.
   `+15551234567`), in `ZERNIO_SMS_FROM`. **US numbers must have an approved carrier
   registration** before messages deliver: **10DLC** (needs a `brand` and a `campaign`) or
   **toll-free** (`tollFree`). Registration is done in Zernio (`/v1/sms/registrations`) and
   approval is asynchronous. A recipient who replied **STOP** is opted out; Zernio refuses sends to
   that number with `409`.
3. **WhatsApp (optional, secondary).** Connect your **WhatsApp Business Account (WABA)** to
   Zernio, either with Meta's **Embedded Signup** (Zernio's hosted connect flow) or by providing
   the **WABA ID**, the **Phone Number ID** and a **permanent access token** (the same Meta
   credentials as in [WhatsApp through Meta](#whatsapp-through-meta-primary-channel), steps 1–2).
   Then put the connected account's `_id` from `GET /v1/accounts` in `ZERNIO_WHATSAPP_ACCOUNT_ID`.

   > Zernio's reference warns: connecting a WABA by credentials **redirects that WABA's webhook
   > delivery to Zernio**; events stop reaching any callback URL you set up before, and you must
   > not unsubscribe your app from the WABA afterwards. This backend doesn't use WhatsApp webhooks,
   > so sending through Meta keeps working.
4. **Message template** (shared by Zernio and Meta). Create it on the WhatsApp Business Account
   (Zernio: `POST /v1/whatsapp/templates`; Meta: WhatsApp Manager → message templates):
   - **Name:** `weather_alert` (or set `ZERNIO_WHATSAPP_TEMPLATE` / `META_WHATSAPP_TEMPLATE`)
   - **Category:** `UTILITY` (the categories are `AUTHENTICATION`, `MARKETING` and `UTILITY`; an
     alert the user asked for is utility)
   - **Language:** `en_US` (or set the `..._TEMPLATE_LANGUAGE` settings)
   - **Body** with exactly **two positional variables**, `{{1}}` and `{{2}}`, for example:
     `⚠️ Lagoon 440 weather alert ({{1}}): {{2}}`
     with sample values `CRITICAL storm` and `Storm with gusts of 50 kn ahead. Reef and head for shelter.`
   - **No variables in a header or URL button.** Zernio fills a template's variables in order
     (header, then body, then URL buttons) and rejects a send with too few values (`400`,
     `INVALID_TEMPLATE_PARAMS`); the backend sends exactly two.

   A custom template is **submitted to Meta for review**, which Zernio says can take up to 24
   hours. Wait until it is **approved**. The backend fills `{{1}}` with the alert level and type
   and `{{2}}` with the message and recommendation, each on one line (line breaks and runs of
   spaces become single spaces, as WhatsApp template variables require).
5. **Restart the backend.** A startup log line `SMS disabled: ...`, `WhatsApp disabled: ...` or
   `SMS and WhatsApp disabled: ...` means a setting is wrong; it names the setting.
6. **In the app.** Weather Monitor → Notifications: turn on **SMS (critical alerts)** and/or
   **WhatsApp (critical alerts)**, enter the number with `+` and country code, **Save**, then
   **Test SMS** / **Test WhatsApp**. Errors (for example an unregistered SMS number or an
   unapproved template) are shown under the buttons. Turning a channel on and saving is the
   user's opt-in, which SMS and WhatsApp rules require before a business messages someone.

### WhatsApp through Meta (primary channel)

Since 2.5.0 the backend can send WhatsApp directly through **Meta's official WhatsApp Cloud API**
(the approach of the open-source [wacrm](https://github.com/ArnasDon/wacrm) project). When it is
configured, Meta is the **primary** WhatsApp channel and Zernio the **secondary** one:

| Configured | WhatsApp is sent through |
|------------|--------------------------|
| Meta and Zernio | Meta; if Meta refuses the message, times out or can't be reached, Zernio |
| Meta only | Meta (its error is shown if it fails) |
| Zernio only | Zernio, as in 2.4.0 |

A fallback counts as **one** message in the 5-per-hour budget. After a Meta timeout the message
may, rarely, arrive twice (once from each); for critical alerts a duplicate is preferred over a
missed alert. Replies and alert results say which service sent it (`"provider": "meta"` or
`"zernio"`), and the app shows it after **Test WhatsApp** ("sent ... via Meta").

1. **Phone Number ID.** In [Meta for Developers](https://developers.facebook.com/), create an app
   and add the **WhatsApp** product. Under **WhatsApp → API Setup**, copy the **Phone Number ID**
   (digits only) into `META_WHATSAPP_PHONE_NUMBER_ID`. The same page shows the **WhatsApp
   Business Account ID** (WABA ID), which Zernio's credential connect needs.
2. **Permanent access token.** In Meta Business Suite ([business.facebook.com](https://business.facebook.com)),
   **Business Settings → System Users**: create a **System User**, assign it the
   `whatsapp_business_management` and `whatsapp_business_messaging` permissions, and **generate a
   permanent access token**. Put it in `META_WHATSAPP_ACCESS_TOKEN`; the backend never logs it or
   sends it to the app. Don't use the **temporary access token** shown on the API Setup page: it
   expires after 24 hours.
3. **Template.** Use the `weather_alert` template from step 4 of
   [Configure Zernio](#configure-zernio-sms-and-whatsapp-as-secondary-channel); it must be
   approved on the WhatsApp Business Account that owns the Phone Number ID. Set
   `META_WHATSAPP_TEMPLATE` / `META_WHATSAPP_TEMPLATE_LANGUAGE` if yours differs.
4. **Restart the backend;** `Meta WhatsApp disabled: ...` in the log names a wrong setting.
   Then use **Test WhatsApp** in Weather Monitor.

Meta errors include Meta's error code and `fbtrace_id`, which Meta support asks for.

**Cost:** Zernio bills SMS and WhatsApp it sends, and Meta bills WhatsApp template messages sent
through the Cloud API; see each provider's pricing page for current rates. The backend caps SMS
and WhatsApp together at 5 messages per user per hour.

### Send a test message

The test goes to the number saved on the signed-in user's profile:

```bash
curl -X PUT https://lagoon440-api.azurewebsites.net/api/auth/profile \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <your-jwt-token>" \
  -d '{ "phoneNumber": "+15551234567", "notificationPreferences": { "sms": true, "whatsapp": true } }'
```

```bash
curl -X POST https://lagoon440-api.azurewebsites.net/api/notifications/sms \
  -H "Authorization: Bearer <your-jwt-token>"
```

```bash
curl -X POST https://lagoon440-api.azurewebsites.net/api/notifications/whatsapp \
  -H "Authorization: Bearer <your-jwt-token>"
```

Replies: `200` sent; `503` the channel isn't configured on the server; `400` no number saved or
the channel is off for the user; `429` the 5-per-hour limit is reached; `502` Zernio (or, for
WhatsApp, Meta and any backup) refused the message, with the provider's error (for example, an
unregistered US number or an unapproved template). A `200` reply includes `provider`.

## Part 6: User Authentication Flow

### Register New User

```bash
curl -X POST https://lagoon440-api.azurewebsites.net/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "email": "sailor@example.com",
    "password": "SecurePass123!",
    "name": "Captain Jack",
    "phoneNumber": "+15551234567"
  }'
```

### Login

```bash
curl -X POST https://lagoon440-api.azurewebsites.net/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "sailor@example.com",
    "password": "SecurePass123!"
  }'
```

Response:
```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "507f1f77bcf86cd799439011",
    "email": "sailor@example.com",
    "name": "Captain Jack"
  }
}
```

## Part 7: Testing

### Test Weather Monitoring

```bash
# Get weather history
curl -X GET "https://lagoon440-api.azurewebsites.net/api/weather/history?limit=10" \
  -H "Authorization: Bearer <your-token>"

# Save weather data
curl -X POST https://lagoon440-api.azurewebsites.net/api/weather/history \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <your-token>" \
  -d '{
    "timestamp": "2025-11-10T12:00:00Z",
    "location": {
      "latitude": 14.6037,
      "longitude": -61.0589
    },
    "forecast": {
      "windSpeed": 15.5,
      "windDirection": 90,
      "gustSpeed": 20.2,
      "waveHeight": 1.5
    }
  }'
```

### Test Routes API

```bash
# Create route
curl -X POST https://lagoon440-api.azurewebsites.net/api/routes \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <your-token>" \
  -d '{
    "name": "Caribbean Cruise",
    "waypoints": [
      {
        "id": "wp1",
        "name": "Martinique",
        "latitude": 14.6037,
        "longitude": -61.0589,
        "order": 0
      },
      {
        "id": "wp2",
        "name": "St. Lucia",
        "latitude": 14.0833,
        "longitude": -60.9667,
        "order": 1
      }
    ]
  }'
```

## Part 8: Monitoring & Maintenance

### Application Insights

```bash
# Enable Application Insights
az monitor app-insights component create \
  --app lagoon440-insights \
  --location westus2 \
  --resource-group lagoon440-rg
```

### Set Up Alerts

```bash
# Alert on high error rate
az monitor metrics alert create \
  --name high-error-rate \
  --resource-group lagoon440-rg \
  --scopes /subscriptions/<sub-id>/resourceGroups/lagoon440-rg/providers/Microsoft.Web/sites/lagoon440-api \
  --condition "avg Http5xx > 5"
```

### Backup Database

**Docker server (Option B).** Back up the database with the same script. A backup is a gzip `mongodump` archive of the whole database (accounts, routes, polars, history) in `deploy/backups/`. The script checks each archive before saving it, makes it readable only by you, and never puts it in git or a Docker image. Copy backups to another disk or cloud storage, because a backup on the same machine is lost with it.

```bash
./deploy/server.sh backup                     # -> deploy/backups/sailing-ai-<UTC date-time>.archive.gz
./deploy/server.sh backup --keep 14           # ... and delete all but the newest 14 (only with --keep)
./deploy/server.sh backup --dir /mnt/backup   # another folder, e.g. a mounted disk
./deploy/server.sh restore deploy/backups/sailing-ai-20261206-120000.archive.gz
```

```powershell
.\deploy\server.ps1 backup [-Keep 14] [-BackupDir D:\SailingBackups]
.\deploy\server.ps1 restore -File .\deploy\backups\sailing-ai-20261206-120000.archive.gz
```

`restore` replaces **all** data with the backup. It checks the file first, asks you to type `restore` (or pass `--yes` / `-Yes`), saves a safety backup of the current data, stops the API, restores, and starts the API again. To undo a restore, restore the safety backup. For daily backups, schedule `server.sh backup --keep 14` with cron (e.g. `15 3 * * * /path/to/deploy/server.sh backup --keep 14`), or with Windows Task Scheduler (program `powershell.exe`, arguments `-NoProfile -ExecutionPolicy Bypass -File <repo>\deploy\server.ps1 backup -Keep 14`).

**Azure (Cosmos DB).**

```bash
# Cosmos DB automatic backups are enabled by default
# Restore from backup:
az cosmosdb restore \
  --target-database-account-name lagoon440-cosmos-restored \
  --account-name lagoon440-cosmos \
  --resource-group lagoon440-rg \
  --restore-timestamp "2025-11-10T10:00:00Z"
```

## Upgrading from the free tiers

The deployment starts on free tiers for testing. Upgrade when you see these signs:

| Sign | Cause | Upgrade |
|------|-------|---------|
| First request after a quiet spell takes several seconds | F1 unloads idle apps | App Service → `B1` + Always On |
| App returns 403 "site stopped" / "quota exceeded" | F1 daily 60 CPU-minute quota used up | App Service → `B1` |
| API errors with Cosmos DB `16500` / "Request rate is large" (HTTP 429) | Database needs more than 1000 RU/s | Raise Cosmos DB throughput |

**App Service: F1 → B1** (about $13/month; no redeploy, same URL and settings):
```bash
az appservice plan update --name lagoon440-plan --resource-group lagoon440-rg --sku B1
az webapp config set --name lagoon440-api --resource-group lagoon440-rg --always-on true
```
For production, use `P1V2` instead (about $75/month). To go back to free:
`az webapp config set --name lagoon440-api --resource-group lagoon440-rg --always-on false`, then `az appservice plan update ... --sku F1`.

**Cosmos DB: above 1000 RU/s.** The free-tier discount stays on the account, so you only pay for
throughput above the first 1000 RU/s (roughly $6/month per extra 100 RU/s):
```bash
az cosmosdb mongodb database throughput update \
  --account-name lagoon440-cosmos \
  --resource-group lagoon440-rg \
  --name lagoon440 \
  --throughput 2000
```
Check current pricing with the [Azure pricing calculator](https://azure.microsoft.com/pricing/calculator/)
before upgrading.

## Cost Estimates

### Monthly Costs (Testing — default in this guide)
- Azure App Service F1: free
- Cosmos DB free tier (1000 RU/s, 25 GB): free
- Static Web Apps Free: free
- **Total: ~$0/month** (SMS/WhatsApp messages billed separately by Zernio if used)

### Monthly Costs (Development)
- Azure App Service B1: $13/month
- Cosmos DB free tier (up to 1000 RU/s): free
- **Total: ~$13/month**

### Monthly Costs (Production)
- Azure App Service P1V2: $75/month
- Cosmos DB (2000 RU/s; first 1000 free on the free tier): $58/month
- SMS and WhatsApp messages: billed by Zernio per message, by country (see Zernio's pricing page)
- Storage & Bandwidth: $5/month
- **Total: ~$140/month**

## Security Checklist

- [ ] Change default JWT secret
- [ ] Build the app without `EXPO_PUBLIC_DEMO_MODE=true` (demo mode off)
- [ ] Set `TRUST_PROXY=1` on App Service
- [ ] Enable HTTPS only
- [ ] Set up Azure Key Vault for secrets
- [ ] Configure CORS for your Web app domain only (no `*` in production)
- [ ] Enable Azure AD authentication
- [x] Rate limiting (login/register per client IP; notifications and SMS/WhatsApp messages per user)
- [ ] Enable database encryption
- [ ] Regular security updates
- [ ] Monitor logs for suspicious activity
- [ ] Backup data regularly

## Troubleshooting

### Backend won't start
```bash
az webapp log tail --name lagoon440-api --resource-group lagoon440-rg
```

### `MissingSubscriptionRegistration` ("The subscription is not registered to use namespace ...")
The subscription hasn't registered that resource provider yet. Register the namespace named in the
error, wait for it to finish, then re-run the failed command:
```bash
az provider register --namespace Microsoft.DocumentDB --wait
az provider show --namespace Microsoft.DocumentDB --query registrationState -o tsv   # Registered
```
See the provider list in Part 1, Step 3 for the namespaces this guide uses.

### Cosmos DB create fails: "DatabaseAccount ... is in a failed provisioning state"
An earlier `az cosmosdb create` failed (for example with `MissingSubscriptionRegistration`) and
left an empty account behind in the `Failed` state. Azure won't create the account again until
the failed one is deleted. Check that it really is the failed, empty account, delete it, then re-run
the create command:
```bash
az cosmosdb show --name lagoon440-cosmos --resource-group lagoon440-rg --query provisioningState -o tsv   # Failed
az cosmosdb delete --name lagoon440-cosmos --resource-group lagoon440-rg --yes   # can take 5-15 minutes
az cosmosdb check-name-exists --name lagoon440-cosmos   # wait until this prints false
```
Only delete an account whose state is `Failed`; deleting a working account deletes its data.

### Cosmos DB create fails: "ServiceUnavailable ... experiencing high demand in <region>"
That region has no Cosmos DB capacity for new accounts right now. The failed attempt usually
leaves a `Failed` account behind, so first delete it (see the entry above), then re-run
`az cosmosdb create` with another region in `--locations regionName=...`, e.g. `westus3` or `centralus`. Alternatively, request
region access for your subscription via https://aka.ms/cosmosdbquota and retry later.

### GitHub Actions deploy is skipped ("Azure deploy skipped")
The repository variable `AZURE_DEPLOY` is unset or not `true`. Set it to `true` (Settings →
Secrets and variables → Actions → Variables) and re-run the workflow.

### GitHub Actions deploy fails: "Missing secret", "No credentials found" or 401
`AZURE_DEPLOY` is `true` but the `AZURE_WEBAPP_PUBLISH_PROFILE` secret is missing ("Missing
secret"), or publish-profile authentication is off on the Web App. Follow **Continuous deployment** in Part 1, Step 5 (enable basic auth for SCM, then
save the publish profile as the secret), and re-run the workflow.

### Database connection fails
- Check connection string in app settings
- Verify IP whitelist in Cosmos DB/Atlas
- Test connection locally first

### Push notifications not working
- Verify Expo push token is valid
- Check notification permissions in app
- Test with Expo push notification tool

### SMS or WhatsApp messages not sending
- Startup log says `SMS disabled: ...`, `WhatsApp disabled: ...` or `SMS and WhatsApp disabled: ...`:
  fix the setting it names (Part 5).
- Use **Test SMS** / **Test WhatsApp** in Weather Monitor; they show Zernio's error. Common ones:
  an invalid or revoked `ZERNIO_API_KEY`; a US SMS number without an approved carrier
  registration (10DLC or toll-free); a recipient who opted out by replying STOP (`409`); a WhatsApp template that isn't
  approved yet, or whose name/language doesn't match `ZERNIO_WHATSAPP_TEMPLATE` /
  `ZERNIO_WHATSAPP_TEMPLATE_LANGUAGE`.
- The number must include `+` and the country code (E.164, e.g. `+15551234567`).
- Only **critical** alerts go to SMS/WhatsApp; others are push only.

## Support

For issues:
1. Check logs: `az webapp log tail`
2. Review Azure metrics
3. Test API endpoints with curl
4. Check GitHub issues

## Next Steps

1. ✅ Deploy backend to Azure
2. ✅ Configure environment variables
3. ✅ Test all API endpoints
4. ✅ Deploy the Web app (default), then iOS/Android if needed
5. ✅ Set up push notifications
6. ✅ Configure SMS/WhatsApp alerts (Zernio)
7. ✅ Test weather monitoring
8. ✅ Monitor usage and costs
9. ⬜ Scale as needed
10. ⬜ Add custom domain

## Change history

Dates are when the change reached `main`.

| Version | Date | Changes |
|---------|------|---------|
| 3.1.4 | 2026-12-09 | **Magnetic variation range 0.0–180.0°; exports name Sailing AI.** Exported routes name the app as their creator: GPX `creator="Sailing AI 3.1.4"` and the KML description "Generated by Sailing AI 3.1.4" (was "Lagoon 440 Sailing App"). Route tab, **Route Review & Edit**: departure and arrival on one line ("Departure: … · Arrival: …"). Wind rose: the **Catamaran** boat shape is the owner's Lagoon 440 deck plan picture, used as it is (`assets/rose-catamaran.png`: cropped to the boat, transparent outside the hulls), bow up and centred, the same length as the monohull. The **Sailing** tab header no longer has the **Simulation** button (run the simulation from Route Map → Run Simulation). The **Profile** tab footer shows the current copyright, the same as Settings → About (was "© 2025 Sailing AI. All rights reserved."). App: Settings → Passage → **Magnetic variation setting** accepts 0.0 to 180.0° East or West (was 0.0–5.0°), in 0.1° steps (scroll, ▲ ▼ or type). Above 30° a warning asks to check the value against the chart, as it turns every compass heading. Saved values are kept (any old value is within the new range). **Sailing Conditions moved to Route Review & Edit:** the Sailing tab's Conditions view (wind speed and true wind angle, recommended sails, wind rose) is now at the top of Route → Route Review & Edit, above the waypoints ("💨 Sailing Conditions & Wind Rose", tap to hide or show), and the Sailing tab has Plan, Weather and Route Map. The recommendation is now worked out (it was never filled in before), with the active polar. While Realtime GPS Tracking or the route simulation runs, the rose and the wind there follow the boat live (heading, COG, simulated wind, next waypoint). **Add / Edit Waypoint** shows, on the right of the form, the expected wind direction and speed, heading, true wind angle and recommended sails at the waypoint: from the route's planned forecast, interpolated along the nearest leg, when the point is within 20 nm of the current route; otherwise the defaults (10 kt at 90° TWA on the course from the previous waypoint), marked "Default: outside the current route", with a wind rose for the waypoint under the form. Waypoint buttons show a symbol and a word: ▲ Move Up, ▼ Move Down, ✏️ Edit, 🗑️ Remove. **Wind rose:** the data fields sit under the rose in two columns at about half their old size (values 13 pt, were 24), WATER is renamed SPEED, the ring's degree numbers are bold and N is red; this applies everywhere the rose is shown (Route Map, Route Review & Edit, Add Waypoint). **Sailing → Route Map:** the wind rose at the selected waypoint is on the left; the Conditions details are on the right, above the map. **Fix: Route Review & Edit wind rose direction.** Without a live position (no GPS tracking or simulation) the rose pointed north (000°), the reverse of a southbound route such as Oslo → Copenhagen (166°), and drew the wind from the wrong side. It now sails the route's first leg ("Heading 166°: the route's course Start → Waypoint 1"), shows that waypoint ahead with its distance, and takes the entered wind angle from that heading. The route calculation itself was checked and is correct both ways (Oslo → Copenhagen about 166°, Copenhagen → Oslo about 347°). **Calendar picker:** Sailing → Plan → Departure 📅 ("Select Departure Date") pops up a month calendar: ◀ ▶ change the month, tap a day (it replaces the year / month / day − + steppers, which allowed dates such as 31 February). Days before today are greyed out. Arrive by (UTC) has its own 📅: days before the departure are greyed out and the time already entered is kept. No extra package; works offline. **Wind rose fields and tide:** every field under the rose is the same size (second line always kept), in two columns. A **TIDE** field shows the tide speed at the waypoint and the direction it flows towards ("—" / "no tide data" when the forecast has none, "slack" at 0). A light orange arrow at the centre shows the tide's direction and speed (as on B&G displays): it points where the tide flows, grows with the speed and carries the knots. The tide comes from the Open-Meteo marine API (`ocean_current_velocity`, `ocean_current_direction`, which include tidal currents), fetched with the waves; if those variables are refused the waves are fetched alone. It is interpolated through time as a vector (a reversing stream passes slack water), stored on each planned waypoint, and shown in the Route Map Conditions ("Tide speed") and in Add Waypoint. **Wind rose laylines (B&G SailSteer):** the dashed lines are the courses to steer now at the target TWA on each tack (green starboard: wind over the right side; red port), drawn on top of the boat with a white edge. The shaded sectors around them run from the layline at the biggest recent header to the one at the biggest recent lift. New **Settings → Passage → Wind Rose Laylines** (kept on the device): target TWA from the polar (default) or manual angles (upwind 25–80°, downwind 100–180°); wind history window 2/5/10 (default)/20/30/60 min for the sectors (live and simulated wind; along a planned route the sectors use the forecast winds at the nearby waypoints); tide correction (default on): laylines as tracks over the ground with the forecast tide or, live, the COG/SOG against heading and boat speed. A line under the rose shows the basis ("Laylines: polar TWA 42°/150° · shifts 10 min · tide corrected 0.3 kn"). **Route Map:** the offline chart's zoom buttons work (+ and − zoom in and out on the selected waypoint, ⟲ shows the whole route); a **North Up** switch beside them (on by default; off = Course Up: the course at the selected waypoint points up and the N arrow turns to true north; the Google map turns too, on the web only with a vector Map ID). **Passage Plan waypoints table:** a Heading column after Leg; SOG is now "Est. SOG". **Route Map title** on one line: "Route Map - Route: from → to - 7 waypoints, Comfort sailing" (the mode the route was planned with). **Edit Waypoint:** Sail Configuration is a drop-down (one field; tap to open the list). **Polar → Sail Plans** (tab renamed from "Sail Plans (3D)"): the owner's Lagoon 440 profile drawing is the boat outline (side view, bow right; `assets/lagoon440-profile.png`, its own sails removed), with the chosen configuration's sails drawn on its mast, boom and forestay. No backend change. |
| 3.1.3 | 2026-12-09 | **Passage Plan: shown once; server NOAA tracking per plan.** App: Passage → Passage Plan shows the auto-created plan once (the bottom "Active passage" copy is gone; a one-line note says which passage is active). Each plan has a **Server agent: new NOAA forecast** checkbox, saved with the plan: ticked, the passage is registered with the server using the Settings → NOAA GRIB configuration, and the server starts tracking it at the plan's departure time (a new NOAA GRIB every 24 h, push notification and "Update passage plan" when the plan should change); unticked, the server stops. Make Active Passage no longer registers a passage with the server unless it is ticked. The checkbox can always be ticked: when the app is not signed in to a Sailing AI account or is offline, the tick is saved with the plan and the plan is sent to the server once signed in (another tracked passage is never replaced silently). **Safety warning:** whenever the server is not tracking the passage, the plan shows a red warning with the reason (demo mode, no Sailing AI server answering at the configured address, not signed in, server not reachable, another passage tracked, or the Settings switch off) and tells the user to check the forecast themself; an amber warning shows when server tracking is not available at all, and Make Active Passage warns in the status bar. The app checks `GET /api/health` to tell "no server" apart. **Passage Auto Logging** asks for location when logging starts; when location is refused or the GPS does not answer, an entry uses the device's last GPS fix or the Sailing tab's GPS tracking (no older than 15 min; the simulated boat only in the demo), and the refusal message says how to allow location on Web, iOS and Android. Backend: `PUT /api/agent/passage` with a future `departure` sets the first GRIB to the departure time (a passage not started yet follows a new departure); `GET /api/agent/status` also returns `departure` and `waitingForDeparture`. No data migration. |
| 3.1.2 | 2026-12-08 | **Route Map conditions; NWS warnings removed.** App: **Sailing → Route Map** shows a **Conditions** panel left of the map (stacked above it on narrow screens): click a waypoint on the chart or the Google Map, or step with ◀ ▶, to see its planned time, wind, gusts, waves, the course of the leg sailed from it, the true wind angle and side, sails or engine, planned speed, the plan's tacking/gybing note, and the wind rose for the boat on that course. **New wind rose** (Conditions tab and Route Map), styled as a sail-steering instrument page: heading-up compass ring with the heading box at the top and a T/M reference (true unless a magnetic variation is supplied); **A** (apparent wind) and **T** (true wind) pointers, T green on the polar target TWA and blue when 10° or more off it or on a free leg; red/green wind shift arcs (headers and lifts); red/green layline sectors bounded by the shifts, with dashed lines at the target-TWA laylines for the wind now, corrected for current; the COG as an orange hourglass and the waypoint bearing as a yellow dot on the ring; the boat drawn as a monohull (default) or a catamaran with wide hulls and a short bowsprit on the centre line, chosen in **Settings → Passage → Wind Rose Boat Shape**; Monitor Agent's **Auto Logging** is renamed **Passage Auto Logging**; the tide arrow with its drift at the centre. The A pointer is shown when a boat speed or SOG is known. **Settings → Passage → Magnetic variation setting** (0.0–5.0°, East/West, scroll edit box): corrects the device compass to true and shows the wind rose in °M (tap the badge for °T); until it is set, bearings are true and the compass is not corrected. Data tiles around it: boat speed, TWA, target, AWA/AWS, TWS, TWD, time to the port/starboard laylines, time and distance to the waypoint, waypoint bearing, SOG, COG, current, shifts, waves, sail. **Passage Planning** no longer has **Save Route to Profile** (save routes on the Route tab). Settings → NOAA GRIB: the server box is **Server: Fetch new GRIB every 24 hours**. Settings → About: the copyright is below the disclaimer. The **Storm & hurricane warnings (NWS)** feature (v3.1 #8) is removed: the Passage Plan box, **Settings → Weather Agent**, the app's NWS checks and the shared package's NWS rules. **Compare Routes** is no longer in the Passage Plan (it stays on the Route tab). Backend: the passage agent no longer calls api.weather.gov; it keeps the 24-hour NOAA GRIB check. `PUT /api/agent/passage` ignores `stormAlerts`/`stormCheckHours`, and `GET /api/agent/status` no longer returns `alerts` or storm check times. Old storm fields stored on agent passages are left in the database and ignored. No setting migration needed. |
| 3.1.1 | 2026-12-08 | **Shared package and Compare Routes fix.** App: **Compare Routes** is on the **Route** tab, in place of its "Example route" button (v3.1 had put it in place of the Sailing tab's sample-route button); the Sailing tab has **Load Example: Copenhagen → Oslo** again. Code shared by the app and the backend (GRIB decoder, NOAA GRIB filter, NWS alert rules) is now one npm workspace package, `packages/shared` (`@sailing-ai/shared`), instead of a copy in each: the app uses its TypeScript source (`metro.config.js`, `jest.config.js`, `tsconfig.json` paths), the backend its build (`file:../packages/shared`, built by `npm run build:shared` before the backend's build, tests and dev). `npm ci` at the root now also links the workspace. Deployment: the backend Docker image copies `packages/shared` and bundles it; the Azure workflow runs `node scripts/bundle-shared.js --deploy` before deploying; the web image copies the workspace's `package.json`; the backend installers copy `packages/shared`. Manual `az webapp up` has new steps (`backend/azure-deploy.md`, Step 7) and `npm run deploy` in `backend/` now only points to them. No API, data or setting changes. |
| 3.1.0 | 2026-12-08 | **v3.1 enhancements** (`Enhancements.md`). App: "Route Planning" is **Passage Planning**; **Default Sea Room** is a stepper box (default 10 nm); centred copyright in About; the daylight-arrival warning only applies to the **End Point**; **Weather Source: Online / GRIB** (GRIB shows the GRIB commands and the manual NOAA filter steps for `gribfilter.php?ds=gfs_0p25`); **hover tips** on buttons (web); **Auto Create Passage Route** (greyed with "Fetch Weather First" until the forecast is loaded) opens Passage → Passage Plan and shows the **average speed**; Reverse Route styled like Fetch Weather; **Compare Routes** (replaces Example route in the top bar) compares two planned routes named after their forecast (NOAA GRIB, Windy, Open-Meteo and its date); "Load Saved Route In Profile"; **NWS storm and hurricane warnings** for the route (`api.weather.gov`, every 12 h by default, hourly with a hurricane warning); **Settings → NOAA GRIB** builds the NOAA GRIB filter automatically (passage days + 1, variables and levels, resolution within a size budget), **Settings → Weather Agent** and **Settings → Operation Log** (`Sailing_AI_Run.log`). Backend: `GET /api/weather/gfs-grib` takes `res` (0p25/0p50/1p00) and `vars` and up to 384 h with them; new **passage agent** (`/api/agent`, collection `agentpassages`) checks NWS warnings for the watched passage and fetches a new NOAA GRIB every 24 h, re-evaluates the passage and pushes "update your passage plan"; it runs inside the API process every 5 minutes. Needs outbound HTTPS to `api.weather.gov` (new) and `nomads.ncep.noaa.gov`; no new settings. Web: no deployment change. |
| 3.0.0 | 2026-12-06 | **v3.0 app enhancements** (`Enhancements.md`). App: inner tabs on every window tab and a new **Passage** tab with the pre-departure checklist; a **status bar** at the bottom reports every message and error; **Arrive by** recommended for a 07:00 UTC arrival, with the recommended departure; **Settings → Passage settings** holds the buffer time, planning speed, morning arrival hour and the **wind threshold to run the engine** (moved from the Polar tab); detailed **GRIB download error** explanations; forecast circles show the date; **3D sail plans** of the Lagoon 440 on the Polar tab; **Weather Monitor** renamed **Monitor Agent**, with **Auto Logging** of the passage to `<passage>-<date>.log` on the device; password eye button on sign-in; About shows the copyright. Backend: no changes (version bumped to stay in sync). Web: no deployment change. |
| 2.9.0 | 2026-12-06 | **Passage planning** (comparison with PassagePlannerFinal, `docs/FEATURE_GAP_REVIEW.md` section 7, G-20…G-27). App: each leg is planned with the forecast for the time it is sailed (G-20); **GRIB files** (GRIB1 and GRIB2, incl. complex packing) can be imported and are used offline (G-21); departure for daylight arrival uses the polar speed instead of a fixed 6 kt (G-22); **polar CSV import** (matrix, transposed or long tables) and a sample table (G-23); **arrive-by time** with a time buffer, 20 % by default (G-24); up to 10 **Plan B ports**, with the nearest shown per leg and in severe-weather alerts (G-25); a **pre-departure checklist** (16 items, safety items critical), warned about when exporting the route (G-26); forecasts from **Open-Meteo** without a key when there is no GRIB or Windy key (G-27); a **Copenhagen → Oslo example route** for first use. Backend: `GET /api/weather/gfs-grib` downloads NOAA GFS 1° wind/gusts and GFS-Wave 0.25° wave height for the route area (signed-in users, 10 per user per hour, 1-hour cache; needs outbound HTTPS to `nomads.ncep.noaa.gov`, no new settings); routes store `passagePlan` (times, buffer, Plan B ports) and `checklist`. Web: no deployment change. |
| 2.8.2 | 2026-12-06 | **Windows scripts show their own error messages.** In Windows PowerShell 5.1, `deploy\server.ps1` stopped with a raw `NativeCommandError` ("failed to connect to the docker API ... dockerDesktopLinuxEngine") instead of "Docker is installed but not running. Start Docker Desktop and try again." when Docker Desktop wasn't running, for every command. The Docker checks are now judged by their exit code only; `installers\frontend\build-mobile.ps1`'s `eas login` check had the same fault and is fixed the same way. New acceptance tests AT-PWSH-01…03 check that every PowerShell script runs native commands with redirected error output where they can't stop the script. No app or API changes (version bumped to stay in sync). |
| 2.8.1 | 2026-12-06 | **Deployment configuration completed** (configuration review, `docs/FEATURE_GAP_REVIEW.md` section 6). Docker stack: the API now receives `ZERNIO_WHATSAPP_TEMPLATE_LANGUAGE`, `META_WHATSAPP_TEMPLATE_LANGUAGE`, `ZERNIO_API_URL`, `ANDROID_PACKAGE`, `IOS_BUNDLE_ID` and the rate limits `AUTH_RATE_LIMIT_MAX`, `REGISTER_RATE_LIMIT_MAX`, `PASSKEY_RATE_LIMIT_MAX` (blank = the previous defaults, so existing `deploy/.env` files keep working), all listed in `deploy/.env.example`; every container's logs are rotated (3 × 10 MB). Native installers: the generated `.env` now has the SMTP email settings and the same optional settings (existing `.env` files are kept on upgrade; add the lines by hand if you need them). `PASSKEY_RATE_LIMIT_MAX` documented. App: Android builds use the Firebase `google-services.json` for push when `GOOGLE_SERVICES_JSON` (EAS file variable) is set or the file is in the repository root; the file is git-ignored. **Unused settings removed:** `WINDY_API_KEY` (forecasts come from the device, with each user's key in Settings) and `AZURE_STORAGE_CONNECTION_STRING` were never read by the API and are gone from the example files, the Docker stack, the installers and the guides; values left in an existing `.env` or App Settings are ignored and can be deleted. **Database backup and restore** for the Docker server: `deploy/server.sh backup [--dir DIR] [--keep N]` / `restore FILE [--yes]` and `deploy/server.ps1 backup [-BackupDir DIR] [-Keep N]` / `restore -File FILE [-Yes]` (see Backup Database). Archives are checked before they are saved, readable by the owner only, and excluded from git and Docker builds; old backups are deleted only with `--keep`; restore asks for confirmation, saves a safety backup first and stops the API while it runs; relative paths (`--dir`, the restore file, `-BackupDir`, `-File`) are taken from the folder the command is run in (AT-BACKUP-01…09). Windows: the docs now show how to run `deploy\server.ps1` when the execution policy refuses unsigned scripts (a one-time `-ExecutionPolicy Bypass`, also for scheduled backups). The Docker stack and installers also pass through the 2.8.0 password-reset settings (`APP_WEB_URL`, `PASSWORD_RESET_TTL_MINUTES`, `PASSWORD_RESET_RATE_LIMIT_MAX`). New acceptance tests AT-CONFIG-01…08 check that every setting the API reads is wired into Docker, the installers and the docs, and that no deployment file sets one it doesn't read. |
| 2.8.0 | 2026-12-06 | **Password reset by email** (app and backend). Sign-in screen: *Forgot password?* → enter the account email → the backend emails a link (`<APP_WEB_URL>/?reset=<token>`) and the same token as a code for the phone apps (*I have a reset code*). Setting a new password (12-character rule) signs the user in at once and signs out every other device (tokens issued before the reset are refused); passkeys keep working, and both reset screens offer *Sign in with a passkey* where the device supports it. Links work once and expire after 30 minutes; only a SHA-256 hash is stored, and used or expired requests are deleted by MongoDB a day later. The reply is the same whether or not the account exists; at most 3 emails per account per hour plus a per-IP limit; a "your password was changed" email follows each reset. New endpoints `POST /api/auth/password/forgot`, `/password/reset/verify`, `/password/reset`; new collection `passwordresets`; `User.passwordChangedAt`. New App Settings (optional): `APP_WEB_URL`, `PASSWORD_RESET_TTL_MINUTES`, `PASSWORD_RESET_RATE_LIMIT_MAX`; password reset needs the SMTP settings. |
| 2.7.0 | 2026-12-06 | **Offline package pack and dependency check** (`scripts/setup.js`, app and backend). `npm run setup:pack` saves every package in both lockfiles to `setup/` (about 260 MB; all platforms' native packages, so a pack made on one OS installs on another; ignored by git and Docker). `npm run setup` now runs `npm ci` for both projects (exact lockfile versions; it used to run `npm install`), from `setup/` without network access when the pack matches the lockfiles, otherwise from the npm registry. `npm run web`, `npm start`, `npm run android`, `npm run ios` and `npm run dev` in `backend/` first check the dependencies and install only when they are missing or out of date (instant when up to date). Production start, Docker images, CI and the Azure deploy are unchanged. New workflow `.github/workflows/release-setup-pack.yml`: when a GitHub release is published (or by hand for a tag), builds the pack from that release's lockfiles, checks it with an offline install and attaches `sailing-ai-<version>-setup-pack.zip` and its `.sha256` to the release. |
| 2.6.1 | 2026-12-04 | Weather monitoring (app only): **wave heights** from Windy's GFS Wave model, merged with the GFS wind forecast by time step (wind-only if the wave request fails; doubles Windy requests per check), and gusts read from Windy's `gust-surface` series. Monitoring **follows the boat** (device location; waypoints marked reached within 0.1 NM). **Daylight arrival** judged by sunrise and sunset at the destination in UTC, not the phone's time zone; the arrival window is the destination's approximate local time; alerts suggest a slower speed or standing off until first light. Start button no longer reads stale route/GPS state. **Route planner** daylight check uses the same sun module: it no longer treats polar day as night (invalid dates) or a western-longitude evening after 00:00 UTC as night, departure/arrival shifts keep fractional hours, and waypoint daylight warnings show UTC and approximate local time instead of the phone's time zone. Ported from the `claude/modest-fermat-boi86k` prototype. No backend code changes (version bumped to stay in sync). **Azure deploy switch:** the deploy workflow deploys only when the repository variable `AZURE_DEPLOY` is `true` (off by default; build and tests still run on every push to `main`), and fails with a clear message if it is on but the publish-profile secret is missing. |
| 2.6.0 | 2026-12-04 | Docs: Architecture Overview has the current system diagram (app modules, backend routes, MongoDB, Expo Push, Meta WhatsApp, Zernio, SMTP; Windy, Google Maps and GPS from the device) and a where-it-runs table. New **Deployment options** section with step-by-step deployment on Azure, Docker or local host. Web map note corrected (Google Maps or offline chart, not Leaflet). Implementation tracker added: `docs/TRACK.md`. Deploy workflow fixed: it failed at startup because job-level `env` used the `runner` context (PR #13). |
| 2.6.0 | 2026-12-04 | **Passkeys** (WebAuthn, `@simplewebauthn/server` + `@simplewebauthn/browser` / `react-native-passkey`) for sign-in, and a **12-character minimum** for new passwords. **Google Maps** as the default route map (react-native-maps Google provider on iOS/Android, Maps JavaScript API on Web, offline chart fallback). **Push tokens** are now obtained and registered on sign-in (`expo-notifications`), and tokens Expo reports as `DeviceNotRegistered` are pruned. **Email weather alerts** (nodemailer, `SMTP_*`). **Mixed sailing mode** weighs speed and comfort: in uncomfortable sea states it reduces speed or adds distance. Offline-first **route sync** across devices, cloud **polar library**, forecast-accuracy history, monitoring settings synced to the profile (thresholds, push/email; SMS/WhatsApp still use their own Save button), compass heading. New `CORS_ORIGINS`, `WEBAUTHN_*`, `SMTP_*` settings (see Part 1, Step 1). Front-end and backend acceptance tests (`npm test`, `npm run test:acceptance`); Docker Compose / Caddy server deployment (`deploy/`), backend installers and front-end build scripts (`installers/`), architecture and setup docs in `docs/`. New dependencies need `npm install` (lockfiles not yet regenerated). Before release: lockfiles updated so `npm ci` works (Docker builds, CI, Azure deploy); shell scripts marked executable; installers require Node.js 22 (app build 22.13+); `expo-notifications` ~58.1.11; CI workflow (`.github/workflows/ci.yml`) and the test-gated deploy workflow put in place; tests reconciled with 2.5.0 (rate-limit, 404, passkey and email-result tests; KML test now parses the export); the app type-check skips the Jest test files and web map code no longer needs DOM types; feature gap review and test catalogue updated. |
| 2.5.0 | 2026-12-04 | Docs: Part 5 now has a **configuration reference** for every Zernio and Meta WhatsApp setting, using the providers' own terms (Zernio: API key, SMS-enabled number, carrier registration 10DLC / toll-free, account ID, approved template, `UTILITY` category; Meta: Phone Number ID, WhatsApp Business Account ID, System User permanent access token, `whatsapp_business_management` / `whatsapp_business_messaging`). Added how to connect WhatsApp to Zernio (Embedded Signup or credentials, and the webhook-redirect warning), the template's variable rules, and the STOP opt-out (`409`). Removed statements no source backs (a `403` for unregistered US numbers, an "API Keys" menu name, Meta test-recipient and pricing details). |
| 2.5.0 | 2026-12-04 | **WhatsApp through Meta's WhatsApp Cloud API as the primary channel, Zernio kept as the secondary one** (approach from the open-source [wacrm](https://github.com/ArnasDon/wacrm) project, MIT). New optional settings `META_WHATSAPP_PHONE_NUMBER_ID`, `META_WHATSAPP_ACCESS_TOKEN` (secret), `META_WHATSAPP_TEMPLATE`, `META_WHATSAPP_TEMPLATE_LANGUAGE`; same `weather_alert` template as Zernio. With both configured, WhatsApp goes to Meta and falls back to Zernio if Meta fails; a fallback counts as one message in the 5 / hour budget. SMS still goes through Zernio only. Replies and alert results include `provider` (`meta` / `zernio`); Weather Monitor shows it after **Test WhatsApp**. Unusable `META_WHATSAPP_*` settings log `Meta WhatsApp disabled: ...` and leave Zernio in use. No new dependencies. |
| 2.4.0 | 2026-12-04 | **Zernio replaces Twilio** for SMS alerts and adds **WhatsApp**: critical weather alerts go by SMS and/or WhatsApp (approved message template) through Zernio, as each user chooses (`ZERNIO_*` settings, see Part 5; `twilio` package and `TWILIO_*` settings removed). `POST /api/notifications/sms` and new `POST /api/notifications/whatsapp` send a test message; the per-user budget (5 / hour) is shared by SMS and WhatsApp; new `notificationPreferences.whatsapp`. Weather Monitor: SMS and WhatsApp switches, number, **Save**, **Test SMS** / **Test WhatsApp**, with results shown on screen; the number and switches are now saved on the profile (before, the SMS number and switch never left the app, so no SMS was ever sent). Profile updates check the number (E.164) and update only the notification channels sent. Missing, placeholder or invalid `ZERNIO_*` settings turn the channel off with a `... disabled: ...` log line instead of failing; this also fixes the startup crash (`accountSid must start with AC`) with the Twilio placeholders from `.env.example` (released on the branch as 2.3.1). App type-check no longer includes the backend (`tsconfig.json` excludes `backend/`), and app code uses `globalThis` and portable timer types instead of Node-only ones. `npm run web` on Windows no longer prints Node 24's `DEP0190` deprecation warning. |
| 2.3.0 | 2026-12-04 | **Expo SDK 58** (React Native 0.88, React 19.3, TypeScript 6; app `engines: >=22.13.0`). Native splash screen moved from the top-level `splash` key to the `expo-splash-screen` plugin (fixes `npx expo-doctor` schema error). Removed the SDK 54 `@expo/image-utils` / `jimp-compact` overrides; non-breaking `npm audit fix` (known vulnerabilities in app dependencies 36 → 9). Settings screen no longer renders a bare empty string when no Windy key is saved. Backend checks its configuration at startup and refuses to start without `JWT_SECRET` (or with the example secret in production), instead of failing inside sign-up and leaving a half-created account. Sign-up issues the login token before saving the user. Removed the duplicate `email` index declaration (Mongoose warning). API errors are always JSON with a readable `error` message (validation, malformed JSON, unknown paths). App: sign-in and sign-up errors, including "cannot reach the server", are shown in the form, so they appear on Web too. `npm run web` works on Windows with Node ≥ 18.20.2 (no more `spawn EINVAL`). |
| 2.2.1 | 2026-12-04 | Profile and Settings show the real app version (read from `app.json`) instead of a hard-coded 1.0.0. Settings screen no longer crashes on open (missing `Switch` import). GPX import/export uses `fast-xml-parser` instead of `xml2js`, so the app bundles for iOS/Android (`npm run test:gpx`). Project skill `run-sailing-ai` to launch and drive the app locally. |
| 2.2.0 | 2026-12-03 | **Node.js 22 LTS** for backend, CI, App Service and frontend (`engines: >=22`; Node 20 reached end-of-life April 2026). **Demo mode off by default** (`EXPO_PUBLIC_DEMO_MODE`, see 2.1); real backend login required, and sessions from demo builds are signed out. Deployment docs dated (Last updated, change history). |
| 2.1.0 | 2026-12-03 | Weather alerts fixed: the login token now reaches the notification API, one alert per type per location, de-duplicated between checks, simulation crash fixed. Notification routes rate-limited per user, SMS budget 5/hour per user. Login/register rate limits now per client behind Azure (`TRUST_PROXY=1`). Deployment guide: resource-provider registration, failed Cosmos DB recovery, all resources in `westus2`, free tiers by default (App Service F1, Cosmos DB free tier) with upgrade path, GitHub Actions publish-profile setup, 1.0.0 vs latest comparison, weather monitoring app-vs-backend analysis. |
| 2.0.0 | 2026-12-02 | Node.js 20 LTS for backend, CI and frontend (`engines: >=20`); CI actions v4. Deployment guide restructured (Backend Server; Frontend App with Web as default, iOS, Android). README setup steps updated. `CLAUDE.md` project rules added. Test coverage reports no longer committed. |
| 1.0.0 | 2025-11-10 – 2026-04-03 | Initial app and backend (2025-11-10); route planning, simulation, weather monitoring, polars and storm handling; beta tested 2026-03-30, last 1.0.0 update 2026-04-03 (`049b7d5`). |
