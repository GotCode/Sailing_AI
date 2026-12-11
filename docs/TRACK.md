# Implementation Tracker

Progress of the Sailing AI (Lagoon 440) project: releases, pull requests, branches and open
work. Dates are UTC, from GitHub (when a pull request was merged, or when a commit reached `main`).

**Current release:** 3.1.4 on `main` (PR #36 merge `40909da`); GitHub release `3.1.4` (with the setup pack) · **Last updated:** 2026-12-11 · [Session history](#session-history-chronological)

## Current status

| Area | Status |
|---|---|
| `main` | 3.1.4: PRs #34 (`0b65a3c`, 06:26), #35 (`93311dd`, 06:58) and #36 (`40909da`, 2026-12-11 07:54) merged; GitHub release `3.1.4` published 07:56. CI passed on #36's last commit before the merge (front-end acceptance tests, backend build + acceptance tests, Docker images). Locally: front end 389 tests (374 passed, 5 known Windows-only failures: AT-CONFIG CRLF, PowerShell scripts), backend 190/190, type check 0 errors |
| Release download | Release `3.1.4` (tag on `40909da`), published 2026-12-11 07:56: `sailing-ai-3.1.4-setup-pack.zip` (256 MB) and its `.sha256`, attached by the *Release setup pack* workflow. Earlier: `3.1.3`, `2.9.0`, `2.7.0` |
| Server passage agent | v3.1.3: each passage plan has a *Server agent: new NOAA forecast* checkbox; the server tracks from the plan's departure (new NOAA GRIB every 24 h). Needs the backend running and a signed-in account: without it the plan shows a red safety warning. Not yet tried against a deployed server |
| Azure deploy | **Switched off** (repository variable `AZURE_DEPLOY` not set). The workflow passes on `main` (runs for `331169f`, `89e79eb`, `149e727`, `8dff1ec`, `ae9be42` and `cfbaab4`: install, build, tests and packaging pass; deploy skipped). To deploy: set the `AZURE_WEBAPP_PUBLISH_PROFILE` secret, set `AZURE_DEPLOY` to `true`, re-run the workflow (see `DEPLOYMENT.md`, Option A, step 4) |
| Docker stack | Images build in CI. Being tried on the owner's Windows PC (2026-12-06): that PC enforces `AllSigned`, so `deploy\server.ps1` runs as `powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\server.ps1 <command>`, and Docker Desktop must be running (with it stopped, the script crashed instead of saying so: fixed in 2.8.2). Backup not yet run there |
| Phone apps | Not yet built with EAS; push delivery and the compass not yet tested on a device |
| Password reset | In the app and API since 2.8.0; needs the SMTP settings and `APP_WEB_URL` on the server (without SMTP the app says reset is unavailable) |
| Messaging | Code complete (Meta WhatsApp primary, Zernio SMS and backup WhatsApp, SMTP email); needs real provider keys in App Settings or `deploy/.env` |

## Releases

| Version | Date | Pull request | Branch | Summary |
|---|---|---|---|---|
| 1.0.0 | 2025-11-10 – 2026-04-03 | — (direct to `main`) | — | Initial app and backend; beta tested 2026-03-30 (`049b7d5`) |
| 2.0.0 | 2026-12-02 | #1 – #5 | `claude/wonderful-carson-awlen7` | Deployment guide restructured (Backend; Web default, iOS, Android); version 2.0.0; `CLAUDE.md`; Node 20 LTS; coverage reports untracked |
| 2.1.0 | 2026-12-03 | — (direct to `main`) | — | Weather alert delivery fixed; notification rate limits; `TRUST_PROXY`; Azure guide (providers, `westus2`, free tiers, publish profile) |
| 2.2.0 | 2026-12-03 | — (direct to `main`) | — | Node.js 22 LTS; demo mode off by default; docs dated |
| 2.2.1 | 2026-12-04 | #6, #7, then direct merge | `claude/magical-galileo-bfhlfp`, `claude/nifty-galileo-89bxdi`, `claude/compassionate-brahmagupta-8t9dny` | Real app version shown; Settings crash fixed; `fast-xml-parser` replaces `xml2js`; `run-sailing-ai` skill |
| 2.3.0 | 2026-12-04 | #8 | `claude/inspiring-goodall-lvfwa1` | Expo SDK 58; backend refuses to start without `JWT_SECRET`; API errors shown in the app; `npm run web` fixed on Windows |
| — | 2026-12-04 | #9 | `claude/inspiring-goodall-lvfwa1` | `npm run web`: no more DEP0190 warning on Windows |
| 2.4.0 | 2026-12-04 | #10 | `claude/inspiring-goodall-lvfwa1` | Twilio replaced by Zernio (SMS and WhatsApp, user chooses); phone number and switches saved on the profile |
| 2.5.0 | 2026-12-04 | #11 | `claude/wonderful-wozniak-utarwe` | WhatsApp through Meta's Cloud API (primary), Zernio as secondary channel |
| 2.6.0 | 2026-12-04 | #12 | `claude/inspiring-goodall-lvfwa1` (work restored from `Claude-did-silly-work-and-forgot-real-stuff`) | All feature gaps (route sync, push tokens, profile sync, cloud polars, weather history, polar curves, compass, email alerts, arrival estimate), Mixed mode speed vs comfort, passkeys, Google Maps, installers (Docker, Linux/Windows services, web/mobile builds), CI workflow, `docs/` |
| 2.6.0 | 2026-12-04 | #13 | `claude/inspiring-goodall-lvfwa1` | Deploy workflow startup failure fixed (`runner` context moved to the test step) |
| 2.6.0 | 2026-12-04 | #14 | `claude/inspiring-goodall-lvfwa1` | Docs only: this tracker, session history, architecture diagram, deployment options |
| 3.1.4 | 2026-12-11 | #34 (merged `0b65a3c`), #35 (merged `93311dd`), #36 (merged `40909da`); released 2026-12-11 07:56 | `feature/v3.1.4`, `fix/route-rose-heading`, `feature/rose-laylines` | Magnetic variation range 0.0–180.0° (warning above 30°); exported GPX/KML name "Sailing AI 3.1.4" as creator; Route Review & Edit shows departure and arrival on one line; wind rose catamaran is the owner's Lagoon 440 deck plan picture (`assets/rose-catamaran.png`); Profile tab shows the current copyright; Simulation button removed from the top of the Sailing tab; Sailing Conditions (wind inputs, recommended sails, wind rose) moved into Route Review & Edit, above the waypoints; Add / Edit Waypoint shows the expected wind, heading and sails (route forecast within 20 nm, defaults outside); waypoint buttons ▲ Move Up / ▼ Move Down / ✏️ Edit / 🗑️ Remove; wind rose fields under the rose at half size, WATER → SPEED, bold degrees, red N; Route Map: rose left, Conditions above the map right |
| — | 2026-12-09 | #33 | `docs/track-3.1.3` | Docs only: this tracker for PRs #27 – #32 and release 3.1.3 |
| 3.1.3 | 2026-12-09 | #32 | `feature/v3.1.3` | Passage Plan shown once; per-plan *Server agent: new NOAA forecast* checkbox, server tracking starts at departure; red safety warning whenever the server is not tracking the passage (demo, no server, not signed in, unreachable); Passage Auto Logging asks for location at start and falls back to the last GPS fix or the Sailing tab GPS tracking |
| 3.1.2 | 2026-12-09 | #31 | `feature/v3.1.2` | Route Map conditions panel on the left with the planned conditions of the selected waypoint; sail-steering wind rose (A/T pointers, laylines and shift sectors, COG, waypoint bearing, tide); magnetic variation and boat shape settings; NWS storm warnings, Compare Routes in Passage Plan and Save Route To Profile removed; *Passage Auto Logging* rename |
| 3.1.1 | 2026-12-09 | #30 | `feature/v3.1.1` | Compare Routes on the Route tab; shared code as the npm workspace package `@sailing-ai/shared` |
| 3.1.0 | 2026-12-09 | #29 | `feature/v3.1-enhancements` | Passage planning, NOAA GRIB filter, NWS storm alerts, server passage agent |
| 3.0.0 | 2026-12-08 | #28 | `feature/v3.0-enhancements` | Tabbed UI, Passage tab, status bar, Auto Logging, 3D sail plans |
| 2.9.0 | 2026-12-07 | #27 | `code4food/passage-planner-parity` | Passage planning parity with PassagePlannerFinal (G-20 – G-27): forecast for the time each leg is sailed, GRIB1/GRIB2 import used offline, Open-Meteo without a key, NOAA GFS GRIB download (`GET /api/weather/gfs-grib`), daylight departure from polar speed, polar CSV import, arrive-by time with a 20 % buffer, Plan B ports, pre-departure checklist, Copenhagen → Oslo example route |
| 2.8.2 | 2026-12-06 | #25 | `code4food/dazzling-shannon-upvcp6` | Windows scripts show their own error messages: with Docker Desktop stopped, `deploy\server.ps1` crashed with a raw `NativeCommandError` (Windows PowerShell 5.1 under `$ErrorActionPreference = 'Stop'`) instead of "Start Docker Desktop and try again"; `installers\frontend\build-mobile.ps1`'s `eas login` check had the same fault. AT-PWSH-01…03 |
| 2.8.1 | 2026-12-06 | #19 | `code4food/dazzling-shannon-upvcp6` | Configuration and setup review (`docs/FEATURE_GAP_REVIEW.md` section 6, C-01 – C-19) and its repository-side fixes: Docker and installers pass through every setting the API reads (incl. the 2.8.0 password-reset settings), installers write the SMTP settings, unused `WINDY_API_KEY` / `AZURE_STORAGE_CONNECTION_STRING` removed, **database backup and restore** (`deploy/server.sh` / `server.ps1` `backup` / `restore`), log rotation for every container, Android `googleServicesFile` from `GOOGLE_SERVICES_JSON`; AT-CONFIG-01…08, AT-BACKUP-01…09 |
| 2.8.0 | 2026-12-06 | #23 | `code4food/modest-allen-5fbd56` | Docs only: new rule, update this tracker in each PR after CI passes and before the merge (`CLAUDE.md`, *How to update this file*); PR #24 recorded; PR #19 branch row brought up to date |
| 2.8.0 | 2026-12-06 | #24 | `claude/inspiring-goodall-lvfwa1` | Docs only: this tracker updated for PRs #21 and #22; `run-sailing-ai` test password meets the 12-character rule |
| 2.8.0 | 2026-12-06 | #21 | `code4food/modest-allen-5fbd56` | No version change: front-end type errors fixed (30 → 0) and `npm run typecheck` run in CI for the front end and backend; route summary total miles fixed (was always 0); `RouteScreen` waypoint coordinates set on add and edit; `PolarChart` highlight at TWA 0 |
| 2.8.0 | 2026-12-06 | #22 | `claude/inspiring-goodall-lvfwa1` | Docs only: this tracker updated for PR #20 |
| 2.8.0 | 2026-12-06 | #20 | `claude/inspiring-goodall-lvfwa1` | Password reset by email: *Forgot password?* emails a single-use link (Web) and code (phone apps), valid 30 minutes, stored hashed; the new password signs in at once and signs out other devices; passkeys kept and offered on the reset screens; no account enumeration, per-account and per-IP limits; `APP_WEB_URL`, `PASSWORD_RESET_TTL_MINUTES`, `PASSWORD_RESET_RATE_LIMIT_MAX`; AT-RESET-01…12, AT-PWRESET-01…10 |
| 2.7.0 | 2026-12-06 | #18 | `claude/inspiring-goodall-lvfwa1` | Docs only: this tracker updated for PR #17 and the 2.7.0 release download |
| 2.6.1 | 2026-12-04 | #16 | `claude/inspiring-goodall-lvfwa1` | Docs only: this tracker updated for PR #15 |
| 2.7.0 | 2026-12-06 | #17 | `claude/inspiring-goodall-lvfwa1` | GitHub release `2.7.0` with the pack as a download. Offline package pack (`npm run setup:pack` → `setup/`, every platform's packages, not in git); `npm run setup` uses `npm ci`, from the pack when it matches the lockfiles; dependency check before `npm run web` / `start` / `android` / `ios` and backend `npm run dev`; *Release setup pack* workflow attaches the pack to each published release |
| 2.6.1 | 2026-12-04 | #15 | `claude/inspiring-goodall-lvfwa1` | Weather monitoring, ported from `claude/modest-fermat-boi86k`: wave heights (Windy GFS Wave), `gust-surface` gusts, position follows the boat (waypoints reached within 0.1 NM), daylight arrival from sunrise/sunset at the destination, Start button stale-state fix; route planner daylight check on the same sun module; Azure deploy behind the `AZURE_DEPLOY` switch |

## Pull requests

| PR | Merged (UTC) | Branch | Title |
|---|---|---|---|
| #36 | 2026-12-11 07:54 (`40909da`) | `feature/rose-laylines` | feat(3.1.4): B&G wind rose laylines; Route Map zoom and North Up; Passage Plan Heading |
| #35 | 2026-12-11 06:58 (`93311dd`) | `fix/route-rose-heading` | fix(3.1.4): rose heading, calendar picker, equal rose fields and tide |
| #34 | 2026-12-11 06:26 (`0b65a3c`) | `feature/v3.1.4` | v3.1.4: variation 0-180°, exports name Sailing AI, one-line departure/arrival, Lagoon 440 rose, conditions and waypoint forecast in Route Review & Edit |
| #33 | 2026-12-09 07:15 (`e6406d6`) | `docs/track-3.1.3` | Docs: TRACK.md for PRs #27 – #32 and release 3.1.3 |
| #32 | 2026-12-09 07:10 (`1bd49d9`) | `feature/v3.1.3` | v3.1.3: Passage plan shown once; per-plan server NOAA tracking from departure |
| #31 | 2026-12-09 06:10 (`4a9a7f7`) | `feature/v3.1.2` | v3.1.2: Route Map conditions, sail-steering wind rose; remove NWS warnings and extra buttons |
| #30 | 2026-12-09 03:44 (`1d90c74`) | `feature/v3.1.1` | v3.1.1: Compare Routes on the Route tab; shared code as npm workspace package |
| #29 | 2026-12-09 03:05 (`8deb008`) | `feature/v3.1-enhancements` | v3.1.0: Passage planning, NOAA GRIB filter, NWS storm alerts, passage agent |
| #28 | 2026-12-08 23:58 (`8666af9`) | `feature/v3.0-enhancements` | v3.0: tabbed UI, Passage tab, status bar, Auto Logging, 3D sail plans |
| #27 | 2026-12-07 01:16 (`5219851`) | `code4food/passage-planner-parity` | Release 2.9.0: passage planning parity with PassagePlannerFinal (G-20 – G-27) |
| #23 | 2026-12-06 22:07 | `code4food/modest-allen-5fbd56` | Docs: TRACK.md for PR #21; update TRACK.md in each PR before merge |
| #24 | 2026-12-06 22:03 | `claude/inspiring-goodall-lvfwa1` | Docs: TRACK.md for PR #21 and #22; run-sailing-ai test password meets the 12-character rule |
| #22 | 2026-12-06 21:43 | `claude/inspiring-goodall-lvfwa1` | Docs: TRACK.md, PR #20 merged, 2.8.0 on main, PR #19 open |
| #21 | 2026-12-06 21:49 | `code4food/modest-allen-5fbd56` | Fix front-end type errors and run the type check in CI |
| #20 | 2026-12-06 21:35 | `claude/inspiring-goodall-lvfwa1` | Release 2.8.0: password reset by email, immediate sign-in, passkeys kept |
| #25 | 2026-12-06 22:31 | `code4food/dazzling-shannon-upvcp6` | Release 2.8.2: Windows scripts show their own error messages |
| #19 | 2026-12-06 22:17 | `code4food/dazzling-shannon-upvcp6` | Release 2.8.1: configuration review, deployment settings, database backups, log rotation, Android push config |
| #18 | 2026-12-06 20:43 | `claude/inspiring-goodall-lvfwa1` | Docs: TRACK.md, PR #17 merged and release 2.7.0 published with the setup pack |
| #17 | 2026-12-06 20:29 | `claude/inspiring-goodall-lvfwa1` | Release 2.7.0: offline package pack, dependency check at start, pack attached to releases |
| #16 | 2026-12-04 08:32 | `claude/inspiring-goodall-lvfwa1` | Docs: TRACK.md, PR #15 merged, 2.6.1 on main, Azure deploy switched off |
| #15 | 2026-12-04 08:26 | `claude/inspiring-goodall-lvfwa1` | Release 2.6.1: wave heights, position tracking, destination daylight checks, Azure deploy switch |
| #14 | 2026-12-04 07:57 | `claude/inspiring-goodall-lvfwa1` | Docs: implementation tracker, session log, architecture diagram and deployment options |
| #13 | 2026-12-04 07:28 | `claude/inspiring-goodall-lvfwa1` | Fix deploy workflow startup failure (runner context in job env) |
| #12 | 2026-12-04 07:22 | `claude/inspiring-goodall-lvfwa1` | Release 2.6.0: feature gaps, passkeys, installers, CI (with release fixes) |
| #11 | 2026-12-04 06:38 | `claude/wonderful-wozniak-utarwe` | Release 2.5.0: WhatsApp through Meta Cloud API, Zernio as secondary channel |
| #10 | 2026-12-04 06:20 | `claude/inspiring-goodall-lvfwa1` | Release 2.4.0: replace Twilio with Zernio (SMS and WhatsApp) |
| #9 | 2026-12-04 03:49 | `claude/inspiring-goodall-lvfwa1` | Fix DEP0190 warning from npm run web on Windows |
| #8 | 2026-12-04 03:39 | `claude/inspiring-goodall-lvfwa1` | Release 2.3.0: Expo SDK 58, backend config check and API error reporting, Windows npm run web fix |
| #7 | 2026-12-03 08:31 | `claude/nifty-galileo-89bxdi` | Replace xml2js with fast-xml-parser so the app bundles for iOS and Android |
| #6 | 2026-12-03 08:31 | `claude/magical-galileo-bfhlfp` | Fix Settings screen crash and add run-sailing-ai skill |
| #5 | 2026-12-02 02:12 | `claude/wonderful-carson-awlen7` | Upgrade Node runtime to 20 LTS (backend deploy + frontend) |
| #4 | 2026-12-02 02:04 | `claude/wonderful-carson-awlen7` | Ignore test coverage reports and stop tracking backend/coverage |
| #3 | 2026-12-02 01:54 | `claude/wonderful-carson-awlen7` | Add CLAUDE.md and update README setup steps |
| #2 | 2026-12-02 01:35 | `claude/wonderful-carson-awlen7` | Bump frontend and backend version to 2.0.0 |
| #1 | 2026-12-02 01:32 | `claude/wonderful-carson-awlen7` | Restructure deployment guide: backend + Web/iOS/Android, Web as default |

## Branches

| Branch | State (2026-12-11) | Notes |
|---|---|---|
| `main` | 3.1.4 | Default branch; every push builds and tests the backend, and deploys it to Azure when `AZURE_DEPLOY` is `true` |
| `claude/inspiring-goodall-lvfwa1` | Merged (through #22) | Used for 2.3.0 – 2.8.0, the deploy fix and the docs updates (PRs #8 – #10, #12 – #18, #20, #22); recreated from `main` after each merge |
| `code4food/dazzling-shannon-upvcp6` | Merged (PR #25, `a306fd9`) | Used for 2.8.1 (PR #19, merged 22:17 as `9cb647c`: configuration review and its repository-side fixes, backups, log rotation, Android push setting) and 2.8.2 (PR #25, Windows script error messages); recreated from `main` at `9cb647c` after PR #19 merged |
| `feature/rose-laylines` | Merged (PR #36, `40909da`); not deleted yet (waiting for the owner's OK) | 3.1.4 wind rose laylines, from `main` at `93311dd` |
| `fix/route-rose-heading` | Merged (PR #35, `93311dd`); not deleted yet (waiting for the owner's OK) | 3.1.4 fixes, from `main` at `0b65a3c` |
| `feature/v3.1.4` | Merged (PR #34, `0b65a3c`); not deleted yet (waiting for the owner's OK) | 3.1.4, from `main` at `e6406d6` |
| `feature/v3.1.3`, `docs/track-3.1.3` | Merged (PRs #32, #33) and deleted | 3.1.3 and its tracker update |
| `feature/v3.0-enhancements`, `feature/v3.1-enhancements`, `feature/v3.1.1`, `feature/v3.1.2` | Merged and deleted | 3.0.0 – 3.1.2 (PRs #28 – #31) |
| `code4food/passage-planner-parity` | Merged (PR #27, `5219851`) | 2.9.0: PassagePlannerFinal comparison (G-20 – G-27, `docs/FEATURE_GAP_REVIEW.md` §7) and the Copenhagen → Oslo example route. Started from `9cb647c` (PR #19 merge); `main` (PR #25, `a306fd9`) merged in |
| `claude/wonderful-wozniak-utarwe` | Merged | 2.5.0 (PR #11) |
| `Claude-did-silly-work-and-forgot-real-stuff` | Merged (through #12) | The 2.6.0 feature-gap work; can be deleted |
| `claude/compassionate-brahmagupta-8t9dny` | Merged | 2.2.1 docs |
| `Meta-WhatsApp-shit` | **Not merged** (1 commit) | Parked first attempt at Meta WhatsApp (an earlier 2.4.0); superseded by 2.5.0. Keep or delete |
| `code4food/modest-allen-5fbd56` | Merged (PR #21, `cfbaab4`; PR #23, `0eb558e`) | Session 9: TypeScript type check fixed (front end 30 errors → 0) and run in CI for front end and backend; recreated from `main` for PR #23 (tracker rule); no version change |
| `claude/modest-fermat-boi86k` | **Not merged** (2 commits), reviewed 2026-12-04 | "Move weather monitoring to a backend agent". Starts from 1.0.0, so it can't be merged. Its wave heights, sunrise/sunset daylight check and position updates are ported in 2.6.1; the backend agent itself (with lost-contact warning, forecast back-off, check-in interval, server-side `WINDY_API_KEY`) is not. 2.6.1 is merged, so it can be deleted, unless you want it as a reference for the agent |

## Open work

| Item | Owner | Notes |
|---|---|---|
| Set `AZURE_WEBAPP_PUBLISH_PROFILE` secret and App Settings | You | Then set the repository variable `AZURE_DEPLOY` to `true` and re-run the *Deploy to Azure* workflow; seed the default polar once |
| Messaging provider setup | You | Meta WhatsApp template and token, Zernio key (rotate the key shared in chat), SMTP |
| EAS project and device testing | You / next | `eas init`, push credentials (APNs/FCM), test push delivery and the compass on devices |
| Configuration and setup checklist | You / Repo | `docs/FEATURE_GAP_REVIEW.md` section 6 (2026-12-06): C-01 – C-19 (repository parts of C-05, C-06, C-07, C-08, C-10, C-11 and C-14 done in 2.8.1, PR #19 merged; still open for the repository: C-03, C-12, C-16, C-19), covering branch protection, Azure, messaging and SMTP, settings the Docker stack and installers don't pass through, unused settings, database backups, health monitoring, EAS project, push credentials, placeholder app icons, store submission, Maps keys, background monitoring |
| Backend weather-monitoring agent | Decide | `claude/modest-fermat-boi86k` reviewed: its app-side fixes are in 2.6.1. A backend agent would keep alerts working when the app is closed; it needs App Service `B1` with Always On (or an Azure Functions timer) and a server-side `WINDY_API_KEY`. Build it as a new project on current `main`, not by merging that branch |
| Security follow-ups | Decide | From `docs/FEATURE_GAP_REVIEW.md` §5: breached-password check, change-password endpoint, `expo-secure-store` for tokens, shorter JWTs with refresh, set `CORS_ORIGINS` in production |
| Server passage agent (3.1.3) | Next | Run the backend and try *Server agent: new NOAA forecast* signed in: tracking from departure, a new NOAA GRIB every 24 h, the update push. Covered by backend tests only |
| Passage planning 2.9.0 (G-20 – G-27) | Next | Merged (PR #27). Not yet verified: the NOAA GRIB download through a deployed server; Open-Meteo is free for non-commercial use only |
| React Navigation 7 | Next | Fixes known `query-string` / `decode-uri-component` vulnerabilities; major upgrade |
| Type-check the test files | Next | `__tests__/` is excluded from `tsconfig.json` and Jest runs ts-jest with `diagnostics: false`, so CI's type check (PR #21) does not cover tests |
| Shared rate-limit store | Later | Rate limits are in memory per instance (Redis needed for strict limits when scaled out) |

## Session history (chronological)

Every working session on the project, oldest first: who worked, where, what was decided, what
failed and what was left open. Claude sessions are identified by the `Claude-Session` trailer in
their commits and by the Claude Code session list; times are UTC. Sessions ran in parallel on
2026-12-03 and 2026-12-04, so their periods overlap.

### Timeline of progress and decisions

| When (UTC) | Who | Event or decision |
|---|---|---|
| 2025-11-04 | Owner | Repository created |
| 2025-11-10 – 11-12 | Claude (before session links were recorded) | Initial app and backend: route planning, weather monitoring, cloud backend, notifications, polar diagrams; P0–P2 code-review fixes |
| 2025-11-27 – 11-28 | Owner | Coordinate parser, sail configuration on the Wind Rose, GPX export fix, route planning statistics |
| 2026-03-30 – 04-03 | Owner | Beta test (2026-03-30), UI revisions and review enhancements; **1.0.0** (`049b7d5`) |
| 2026-12-02 01:26 | Session 1 | **Decision:** Web is the default platform; deployment guide split into Backend and Frontend (Web, iOS, Android) |
| 2026-12-02 01:36 | Session 1 | **Decision:** `CLAUDE.md` rules: change backend and frontend together, keep versions in sync. **2.0.0** |
| 2026-12-02 02:12 | Session 1 | Node 20 LTS (PR #5). Azure deploy blocked: publish-profile secret missing (still open) |
| 2026-12-03 03:58 | Session 2 | **Proposal:** run weather monitoring as a backend agent (branch `claude/modest-fermat-boi86k`); never merged |
| 2026-12-03 04:06 | Session 4 | **Decision:** `TRUST_PROXY=1` so login limits apply per client on Azure (`true` refused: spoofable) |
| 2026-12-03 05:27 – 05:41 | Session 4 | **Decisions:** all Azure resources in `westus2`; start on free tiers (App Service F1, Cosmos DB free tier) |
| 2026-12-03 07:58 | Session 4 | **Decision:** keep monitoring in the app and fix its alert delivery there. **2.1.0** |
| 2026-12-03 08:08 – 08:28 | Session 4 | **Decisions:** demo mode off by default; Node 22 LTS. **2.2.0** |
| 2026-12-03 08:20 – 08:31 | Sessions 3, 5 | **Decision:** `fast-xml-parser` replaces `xml2js` so native apps bundle (PR #7); `run-sailing-ai` skill and Settings crash fix (PR #6) |
| 2026-12-04 02:26 | Session 4 | **2.2.1** (real app version shown, Settings crash fix merged with #6) |
| 2026-12-04 03:03 – 03:49 | Session 6 | Windows `npm run web` fixes; backend refuses to start without `JWT_SECRET`; **Decision:** upgrade to Expo SDK 58. **2.3.0** (PRs #8, #9) |
| 2026-12-04 04:22 | Session 6 | Meta WhatsApp built to replace Twilio; **Decision (owner):** park it on `Meta-WhatsApp-shit` |
| 2026-12-04 05:44 – 06:20 | Session 6 | **Decision (owner):** Zernio for SMS and WhatsApp, user chooses the channel; API key kept out of the repository. **2.4.0** (PR #10) |
| 2026-12-04 06:27 – 06:38 | Session 7 | **Decision:** WhatsApp through Meta's Cloud API first, Zernio as fallback; SMS stays on Zernio. **2.5.0** (PR #11) |
| 2026-12-04 07:05 | Session 8 | Feature-gap work, lost from a local working tree, restored onto 2.5.0 as 2.6.0 (branch `Claude-did-silly-work-and-forgot-real-stuff`) |
| 2026-12-04 07:19 – 07:22 | Session 6 | Restored work verified and made releasable (lockfiles, CI, tests). **2.6.0** (PR #12) |
| 2026-12-04 07:28 | Session 6 | Deploy workflow startup failure fixed (PR #13); deploy now stops only at the missing secret |
| 2026-12-04 07:50 – 07:57 | Session 6 | Tracker, session history, architecture diagram and deployment options (PR #14) |
| 2026-12-04 08:00 – 08:16 | Session 6 | `claude/modest-fermat-boi86k` reviewed. **Decision (owner):** port its wave heights, position updates and sunrise/sunset daylight check into the app now (**2.6.1**); the backend agent stays a separate decision |
| 2026-12-04 08:20 | Session 6 | **Decision (owner):** route planner moves to the shared sun module in the same release (2.6.1) |
| 2026-12-04 08:22 | Session 6 | **Decision (owner):** Azure deploy behind a switch, the repository variable `AZURE_DEPLOY` (default `false`; `true` deploys) |
| 2026-12-04 08:26 | Session 6 | **2.6.1** merged (PR #15); first *Deploy to Azure* run on `main` passes with the deploy skipped |
| 2026-12-04 08:32 | Session 6 | Tracker updated for PR #15 (PR #16) |
| 2026-12-06 | Session 6 | Fresh clone to the owner's computer (`U:\AI_SW_DEV\Sailing_AI`) done by the owner: the session can't reach that computer (no folder shared through Remote Control) |
| 2026-12-06 | Session 6 | **Decision (owner):** keep all npm packages with the repo in `setup/` and install from there; **decision:** the pack stays out of git (about 260 MB, renewed with every lockfile change) and is made with `npm run setup:pack`. **2.7.0** |
| 2026-12-06 | Session 6 | **Decision (owner):** keep the pack with each GitHub release as a download. Creating releases is refused to this session (HTTP 403), so the owner publishes the release and the new *Release setup pack* workflow builds, checks and attaches `sailing-ai-<version>-setup-pack.zip` |
| 2026-12-06 20:29 | Session 6 | **2.7.0** merged (PR #17); *Deploy to Azure* passes with the deploy skipped; *Release setup pack* workflow registered |
| 2026-12-06 20:37 – 20:38 | Owner, Session 6 | Owner published GitHub release **2.7.0**; the *Release setup pack* workflow built, checked (offline install) and attached the pack and checksum on its first run |
| 2026-12-06 20:43 | Session 6 | PR #18 merged (this tracker, `8dff1ec`) |
| 2026-12-06 | Session 6 | **Request (owner):** password reset by email, sign in straight after the reset, check passkey support. **Decisions:** single-use 256-bit tokens stored only as SHA-256 hashes, valid 30 minutes; the same reply for every address (no account enumeration) and 3 emails per account per hour; the reset signs in at once and revokes every earlier session (`passwordChangedAt`); passkeys are kept and offered on both reset screens; the email carries the link (Web) and the code (phone apps, no deep-link domain set up yet). **2.8.0** |
| 2026-12-06 20:56 – 21:24 | Session 10 | Configuration and setup review: `docs/FEATURE_GAP_REVIEW.md` section 6 (C-01 – C-19); PR #19 opened (docs only) |
| 2026-12-06 21:24 – 21:46 | Session 10 | **Owner:** make the repository-side fixes, then remove the unused settings (`WINDY_API_KEY`, `AZURE_STORAGE_CONNECTION_STRING`) and add the backup command. Done on PR #19 (AT-CONFIG, AT-BACKUP; backup round trip checked against a real MongoDB 7 container); `main` 2.8.0 merged in twice, version 2.8.1 |
| 2026-12-06 21:35 | Session 6 | **2.8.0** merged (PR #20, `ae9be42`) after all three checks passed; CI and *Deploy to Azure* pass on `main` with the deploy skipped. Checked end to end in the Web app before merging |
| 2026-12-06 | Session 9 | Front-end `tsc` had 30 errors that CI never saw (CI ran only Jest). Fixed them all; **decision:** `npm run typecheck` runs in CI before the tests for the front end and the backend, so type errors now fail the build |
| 2026-12-06 21:43 | Session 6 | PR #22 merged (this tracker, `4bcad07`) |
| 2026-12-06 21:49 | Session 6, Session 9 | **PR #21 reviewed and merged** (`cfbaab4`). Review (Session 6): every change checked against the code (`legDistance` is the leg from the previous waypoint in NM, so the total-miles fix is right; the removed `mapButton` styles were overridden by later definitions); on the PR head, after it took in 2.8.0: type check 0 errors front end and backend, front-end 179, backend 168 and GPX tests pass; all six tabs clicked through in the Web app with no page errors. All three CI checks passed. Found while reviewing: the `run-sailing-ai` skill's test password `Review123!` is shorter than the 12-character rule, so its driver can't register a new user |
| 2026-12-06 | Session 6 | `run-sailing-ai` skill: test password changed to `Review-harbour-2026` (12+ characters) in `driver.mjs` and `SKILL.md`; test counts in the skill updated (front end 179, backend 168) |
| 2026-12-06 | Session 9 | **Decision (owner):** update this tracker inside each PR, after its CI passes and before it is merged (see [How to update this file](#how-to-update-this-file)); no more separate docs-only PRs after a merge. Recorded in `CLAUDE.md` |
| 2026-12-06 21:56 – 22:05 | Owner, Session 10 | Owner ran `server.ps1` on Windows: refused as unsigned (`LocalMachine` policy `AllSigned`, no Group Policy); the one-time `-ExecutionPolicy Bypass` form added to the docs on PR #19 |
| 2026-12-06 22:00 | Session 9 | PR #23: all three checks passed on `8a931f3`; first PR recorded under the new rule (this row, pushed before the merge) |
| 2026-12-06 22:03 | Session 6 | PR #24 merged (`54b93e2`: this tracker for PRs #21 and #22, `run-sailing-ai` test password); PR #23 updated from `main` (only `docs/TRACK.md` conflicted) |
| 2026-12-06 22:07 | Session 6 | PR #23 merged (`0eb558e`) after CI passed on `5d8aafb`; it had been left as a draft, marked ready for review on the owner's request to merge |
| 2026-12-06 22:10 – 22:14 | Session 6 | **PR #19 reviewed** (owner's request: review and merge). Merged `main` (PRs #21 – #24) into the branch; only `docs/TRACK.md` conflicted. Checked: versions 2.8.1 in every file, change-history rows, blank SMTP lines from the installers leave email off, backup/restore safety (archive checked before it is saved or restored, mode 600, safety backup and confirmation before `--drop`, pruning only with `--keep`). **Bug found and fixed:** `docker compose` runs in `deploy/`, so the help text's `restore deploy/backups/<file>` and any relative `--dir` / `-BackupDir` / `-File` pointed at the wrong folder and stopped with "Could not copy" (nothing changed); both scripts now make them absolute, and the test stand-in for `docker compose cp` fails on a bad path like the real one (AT-BACKUP-09 fails without the fix). On the merged code: type check 0 errors, front-end 204, backend 168 and GPX tests pass; CI passed on `3083f78` at 22:14 |
| 2026-12-06 22:17 | Owner | **2.8.1** merged (PR #19, `9cb647c`) |
| 2026-12-06 22:20 – 22:25 | Session 10 | Owner's backup run on Windows: Docker Desktop not running, and `server.ps1` crashed with a raw `NativeCommandError` instead of its own message. Fixed as **2.8.2** (PR #25); CI passed 22:25 on `a9f0c5d` |
| 2026-12-06 22:31 | Owner | **2.8.2** merged (PR #25, `a306fd9`) |
| 2026-12-06 | Session 11 | PassagePlannerFinal compared with Sailing AI (gaps G-20 – G-27). **Decision (owner):** implement all of them in TypeScript only (no Python), plus a Copenhagen → Oslo onboarding example. Done as 2.9.0 on `code4food/passage-planner-parity`: per-leg forecast timing, GRIB1/GRIB2 import, Open-Meteo without a key, NOAA GFS GRIB download (`GET /api/weather/gfs-grib`), polar CSV import, arrive-by time with a 20 % buffer, Plan B ports, pre-departure checklist. Earlier "polar JSON/CSV import ✅" in the gap review was wrong (export only) and is corrected |
| 2026-12-07 00:50 | Session 11 | PR #27 opened (2.9.0; `main` with PR #25 merged in at `57523f5`); all three CI checks passed on `57523f5`. Local Windows runs fail AT-CONFIG-02/06/08 (CRLF) and AT-PWSH-01 (`\` paths), also on `main`; CI (Linux) passes them. Commits re-authored with the GitHub noreply address after GitHub refused the push (email privacy) |
| 2026-12-07 01:16 | Owner | **2.9.0** merged (PR #27, `5219851`); GitHub release `2.9.0` published 01:18 |
| 2026-12-08 23:58 – 2026-12-09 06:10 | Session 12 | **3.0.0 – 3.1.2** (PRs #28 – #31). **Decisions (owner):** remove the NWS storm and hurricane warnings, Compare Routes in Passage Plan and Save Route To Profile; wind rose modelled on a sail-steering instrument page; boat shape setting, monohull by default. The tracker was not updated in PRs #28 – #32 (rule missed); brought up to date in PR #33 |
| 2026-12-09 07:10 | Session 12 | **3.1.3** merged (PR #32, `1bd49d9`) after CI passed on `2bd5598`. **Decision (owner):** server tracking and monitoring matter for safety: a clear warning whenever the server is not tracking a passage. Release `3.1.3` published from `main` |
| 2026-12-09 07:15 – 07:20 | Session 12 | PR #33 merged (`e6406d6`); **release `3.1.3`** published from `main` with the setup pack; branches `feature/v3.1.3` and `docs/track-3.1.3` deleted (owner's OK) |
| 2026-12-09 – 12-11 | Session 12 | PR #34 (3.1.4). **Decisions (owner):** magnetic variation 0–180°; exports name the app ("Sailing AI"), not "Lagoon 440 Sailing App"; departure and arrival on one line; wind rose catamaran: first drawn from the owner's coloured Lagoon 440 plan, then a plain grey outline, finally the owner's black-and-white deck plan picture used as it is; Simulation button removed from the Sailing tab header; Sailing tab Conditions view moved into Route Review & Edit; waypoint forecast and wind rose in Add Waypoint (defaults outside the route); labelled waypoint buttons; wind rose restyle (half-size fields below, SPEED, bold degrees, red N) and Route Map layout from the owner's picture. Open: `app.json` display name is still "Lagoon 440 Sailing" |
| 2026-12-11 06:26 – 06:38 | Session 12 | **3.1.4** merged (PR #34, `0b65a3c`) on the owner's OK; release `3.1.4`: owner said not now. PR #35: the owner reported the heading reversed going Oslo → Copenhagen. The route calculation was verified (about 166° south, 347° north); the Route Review & Edit wind rose pointed north (000°) without a live position and now sails the first leg. **Decisions (owner):** Departure (and Arrive by) open a calendar picker; wind rose fields all the same size in two columns, a TIDE field and a light orange tide arrow at the centre (B&G reference), with the tide from the Open-Meteo marine API |
| 2026-12-11 06:58 – 07:09 | Session 12 | PR #35 merged (`93311dd`) on the owner's OK; release `3.1.4`: not yet. PR #36: **Decisions (owner):** wind rose laylines as on B&G SailSteer: dashed laylines (green starboard, red port) on top of the boat; sectors from the biggest header to the biggest lift; target TWA from the polar or manual; wind history window; tide correction |
| 2026-12-11 07:12 – 07:28 | Session 12 | PR #36 extended. **Decisions (owner):** Passage Plan waypoints table: Heading after Leg, SOG shown as Est. SOG; Route Map: North Up switch (off = direction of travel up); the Route Map zoom buttons did not work (fixed: the chart never used the zoom value); the layline sectors must cover the dashed laylines, not sit outside them (fixed: the edges are the biggest recent shifts applied to the wind now) |
| 2026-12-11 07:30 – 07:39 | Session 12 | PR #36 extended. **Decisions (owner):** Route Map title on one line: "Route Map - Route: from → to - N waypoints, Comfort/Speed/Mixed sailing"; Edit Waypoint Sail Configuration as a drop-down to save space. Not done, waiting for the owner's OK: removing the now unused radio-button styles in `RouteScreenEnhanced.tsx` |
| 2026-12-11 07:40 – 07:53 | Session 12 | PR #36 extended. **Decisions (owner):** Polar → Sail Plans drawn on the owner's Lagoon 440 profile drawing (side view; the chosen sails on its rig); tab renamed "Sail Plans" (was "Sail Plans (3D)"). Owner ended the day. Not done, waiting for the owner's OK: removing the now unused 3D model code (`catamaranView.ts` projection, still used by its tests) and the unused radio-button styles |
| 2026-12-11 07:54 – 07:57 | Session 12 | **Decision (owner):** merge PR #36 and release 3.1.4 today. PR #36 merged (`40909da`); GitHub release `3.1.4` published (tag on `40909da`); the *Release setup pack* workflow attached `sailing-ai-3.1.4-setup-pack.zip` (256 MB) and its `.sha256`. Not done, waiting for the owner's OK: deleting merged branches `feature/v3.1.4`, `fix/route-rose-heading`, `feature/rose-laylines`; `app.json` display name still "Lagoon 440 Sailing" |

### Before session tracking (2025-11 to 2026-04)

- **2025-11-10 – 11-12, Claude** (author "Claude", no session link recorded): built the app and
  backend in one go (`7a23fa2` … `c25610e`), then fixed P0/P1/P2 issues from a code review.
- **2025-11-27 – 11-28, owner:** coordinate parser, Wind Rose sail configuration, GPX export and
  route planning improvements.
- **2026-03-30 – 04-03, owner:** beta test and UI revisions; tagged as **1.0.0** (`049b7d5`).

### Session 1: Deployment guide platform configurations

[`session_01VXRFAFnBChcs4Umdu1ByTB`](https://claude.ai/code/session_01VXRFAFnBChcs4Umdu1ByTB) · 2026-12-02 01:26 – 02:12 · branch `claude/wonderful-carson-awlen7` · PRs #1 – #5

- **Completed:** deployment guide restructured (Backend; Frontend with Web, iOS, Android);
  version 2.0.0 in app and backend; `CLAUDE.md` project rules; README setup steps; coverage
  reports untracked; Node 20 LTS for backend deploy and frontend.
- **Decisions:** Web is the default platform; every cross-cutting change goes to backend and
  frontend together; versions kept in sync across all listed files.
- **Failures / open:** the Azure deploy failed for lack of the `AZURE_WEBAPP_PUBLISH_PROFILE`
  secret; the session ended blocked on it. Still open.

### Session 2: Upgrade backend deploy runtime to Node 20 → backend weather agent

[`session_01VXRFAJmfn8JELuaf1QSVuF`](https://claude.ai/code/session_01VXRFAJmfn8JELuaf1QSVuF) · 2026-12-02 01:30 – 2026-12-03 03:59 · branch `claude/modest-fermat-boi86k` · no PR

- **Completed (on its branch):** Node 18 → 20 for the backend deploy; then a backend
  `MonitorAgent` that checks the weather for each passage every minute with a lease, stores
  passage state in MongoDB, adds `/api/monitor`, sunrise/sunset-based daylight arrival and GFS
  wave heights (66 tests).
- **Decision proposed:** move weather monitoring from the app to the backend, so it keeps running
  when the app is closed.
- **Outcome:** never merged. Session 4 took the other path the next hours (monitoring stays in the
  app, alert delivery fixed in 2.1.0), and later releases built on that. The branch is now far
  behind `main`.
- **Review (Session 6, 2026-12-04):** the branch starts from 1.0.0, so merging it would undo
  2.0.0 – 2.6.0. Missing from `main` were: wave heights, position updates, sunrise/sunset daylight
  arrival, the backend agent, a lost-contact warning, forecast back-off, a check-in interval and a
  server-side `WINDY_API_KEY`. The first three were ported into the app in **2.6.1** (rewritten
  for the current code, with tests); the sunrise maths in `src/utils/sun.ts` comes from its
  `sun.ts`. **Open:** decide whether to build the backend agent (with the remaining items) on
  current `main`.
- **Its notes:** it needed `WINDY_API_KEY` and *Always On* in Azure, and EAS builds for testers.

### Session 3: Fix app bundle failing on xml2js Node built-ins

[`session_01VXRFAGZtJLsebrgZVwLiAe`](https://claude.ai/code/session_01VXRFAGZtJLsebrgZVwLiAe) · 2026-12-03 04:03 – 08:31 · branch `claude/nifty-galileo-89bxdi` · PR #7

- **Completed:** GPX import/export moved from `xml2js` to `fast-xml-parser`, so the iOS and
  Android bundles build; `npm run test:gpx`.
- **Decision:** replace the dependency rather than polyfill Node built-ins in the app.

### Session 4: Make login rate limits per-client on Azure → 2.1.0, 2.2.0, 2.2.1

[`session_01VXRFAJqN2djiGf5ZdpprYj`](https://claude.ai/code/session_01VXRFAJqN2djiGf5ZdpprYj) · 2026-12-03 04:04 – 2026-12-04 02:29 · committed directly to `main` (last part via `claude/compassionate-brahmagupta-8t9dny`) · no PR

- **Completed:** `TRUST_PROXY` setting and per-client login/register limits; Azure guide fixes
  (register resource providers, recover failed Cosmos DB accounts, `westus2`, free tiers,
  publish-profile setup); 1.0.0 vs latest comparison; weather alert delivery fixed (token passed
  to the notification API, one alert per type and location, de-duplication, simulation crash),
  notification rate limits (**2.1.0**); demo mode off by default, Node 22 LTS, dated docs
  (**2.2.0**); real app version shown and Settings crash fixed (**2.2.1**).
- **Decisions:** `TRUST_PROXY=1` (never `true`); everything in `westus2`; free tiers first with an
  upgrade path; keep weather monitoring in the app (documented as app vs backend); demo mode off.
- **Failures / open:** Azure deploy still blocked by the missing secret; it suggested a GitHub
  release for tag 2.2.1 (not done).

### Session 5: Local backend app review

[`session_01VXRFAGwFSBCLVhGQUjh95e`](https://claude.ai/code/session_01VXRFAGwFSBCLVhGQUjh95e) · 2026-12-03 08:15 – 08:32 · branch `claude/magical-galileo-bfhlfp` · PR #6

- **Completed:** project skill `run-sailing-ai` (start the backend and Web app, drive them with
  Playwright, hot reload, handle the login rate limit); Settings screen crash fixed (missing
  `Switch` import).
- **Failures / open:** noted that the Azure deploy fails on every push to `main` (missing secret).

### Session 6: Command to run → 2.3.0, 2.4.0, 2.6.0 release, tracker

[`session_01VXRFAFS5DjfwBQS2o222Tj`](https://claude.ai/code/session_01VXRFAFS5DjfwBQS2o222Tj) · 2026-12-04 02:57 – ongoing · branch `claude/inspiring-goodall-lvfwa1` · PRs #8, #9, #10, #12, #13, #14, #15, #16, #17

**Completed**

| Item | Result |
|---|---|
| `npm run web` on Windows | Fixed `spawn EINVAL` (run through a shell on Windows) and Node 24's `DEP0190` warning (one command string); released in 2.3.0 and PR #9 |
| Backend configuration errors | Backend refuses to start without `JWT_SECRET` (or with the example secret in production) instead of failing inside sign-up; every API error is JSON with a readable message; sign-in and sign-up errors shown in the app form, including on Web (2.3.0) |
| Expo SDK 58 upgrade | React Native 0.88, React 19.3, TypeScript 6; splash screen moved to the `expo-splash-screen` plugin (fixes the `npx expo-doctor` schema error); `npm audit fix` (36 → 9 known vulnerabilities) (2.3.0, PR #8) |
| Twilio placeholder crash | Backend no longer crashes on the `.env.example` Twilio placeholders (`accountSid must start with AC`) (2.3.1 on the branch, folded into 2.4.0) |
| Meta WhatsApp, first attempt | Built, then parked on branch `Meta-WhatsApp-shit` at your request (later done differently in 2.5.0 by another session) |
| Zernio messaging | Twilio replaced by Zernio: SMS and WhatsApp, user picks the channels in Weather Monitor; phone number and switches saved on the profile (before, no SMS was ever sent); E.164 validation; 5 messages per hour per user; 60 backend tests (2.4.0, PR #10) |
| Recovery of the lost 2.6.0 work | Found it on `Claude-did-silly-work-and-forgot-real-stuff`, verified every feature and document against your instructions, and fixed what blocked release (below) (PR #12) |
| 2.6.0 release fixes | Lockfiles updated so `npm ci` works; CI workflow put in place; 8 failing tests reconciled with 2.5.0; type-check 35 → 30 app errors, test files 0; shell scripts executable; installers require Node 22; `expo-notifications` ~58.1.11; gap review, test catalogue and installation guide corrected. Front-end 142/142 and backend 155/155 tests pass; CI green including Docker image builds |
| Deploy workflow fix | Fixed the startup failure introduced in PR #12 (PR #13); the workflow now runs install, build, tests and packaging on `main` |
| Azure deploy switch | The deploy step runs only when the repository variable `AZURE_DEPLOY` is `true` (default `false`), with a clear error if it is on but the publish-profile secret is missing (2.6.1, PR #15). Verified on `main`: the run passes and skips the deploy |
| Offline package pack (2.7.0) | `scripts/setup.js`: `npm run setup:pack` saves all 1,297 packages of both lockfiles (all platforms) to `setup/`; `npm run setup` installs with `npm ci` from it, offline, when it matches the lockfiles; the app and backend dev server check their dependencies before starting. Verified with the registry unreachable (both projects installed from the pack in 28 s); AT-SETUP-01…06. Release download: the *Release setup pack* workflow attaches the zipped pack (256 MB, 4,512 files) and a checksum to each published release; the zip was tested by extracting it into a clean copy and installing offline |
| Password reset by email (2.8.0) | Backend routes, hashed single-use tokens, session revocation, reset and confirmation emails; Forgot / Reset screens with passkey sign-in; AT-RESET-01…12 and AT-PWRESET-01…10; checked end to end in the Web app with a local SMTP sink (PR #20) |
| Documentation | Deployment guide kept current for every release; architecture diagram and step-by-step deployment options (Azure, Docker, local host); this tracker (PR #14) |
| Review of `claude/modest-fermat-boi86k` | Listed what it has that `main` lacks; recommended porting the app-side fixes and treating the backend agent separately (see Session 2) |
| 2.6.1 weather monitoring | Wave heights from Windy's GFS Wave model (wind-only fallback) and gusts from `gust-surface`; monitoring follows the boat (location watch, waypoints reached within 0.1 NM); daylight arrival judged by sunrise/sunset at the destination in UTC, arrival window in destination local time, slow-down or stand-off suggestion; Start button stale-state fix. 18 new front-end tests (AT-WXM-17…25, AT-SUN-01…05, AT-WIN-01…04); 160/160 pass (PR #15) |
| Route planner daylight check | `routePlanningService` had its own sunrise code: polar day/night gave invalid dates (always "night"), and in western longitudes an evening after 00:00 UTC was judged by the next day's sunrise. Now uses `src/utils/sun.ts`; delays keep fractional hours (`setHours` truncated them); warnings show UTC and local time. 3 tests (AT-PLANDAY-01…03), which fail on the old code; 163/163 pass |

**Failures and problems**

| Problem | Cause | Outcome |
|---|---|---|
| Azure deploy failed on every push to `main` | The `AZURE_WEBAPP_PUBLISH_PROFILE` repository secret is not set ("No credentials found") | Since 2.6.1 the deploy is off until `AZURE_DEPLOY` is `true`, so runs pass. **Open**: add the secret and turn the switch on to deploy (see Open work) |
| Deploy workflow failed at startup after PR #12 | Claude's mistake: job-level `env` used `${{ runner.temp }}`, which GitHub does not allow there, so the whole workflow was rejected | Fixed in PR #13 |
| Zernio integration not tested against Zernio | zernio.com and its docs could not be reached from the session container; you declined to save the API key in the environment (correct: it belongs in `backend/.env` / App Settings) | **Open**: first real test message is the first live call. Request shapes were taken from the official `@zernio/node` SDK types |
| Zernio API key posted in chat | Shared in the conversation | Not stored anywhere by Claude; **you should rotate it** in the Zernio dashboard |
| First push of 2.3.x rejected | GitHub push protection flagged a made-up Twilio account SID in a test | Test value changed; protection not bypassed |
| `expo install --check` / `expo-doctor` could not reach Expo's servers | Network limits in the container | Checked offline (`EXPO_OFFLINE=1`) and against Expo's config types |
| Restored 2.6.0 work was not releasable | It was merged onto 2.5.0 without updating lockfiles or tests; workflow files could not be written by that session | Fixed in PR #12 (see Completed) |
| Creating the 2.7.0 GitHub release | Releases can't be created, edited or deleted from this session type (HTTP 403) | Not worked around: you publish the release; the *Release setup pack* workflow attaches the pack |
| Deleting merged branches | The session's GitHub proxy refused branch deletion (HTTP 403) | Not worked around; delete them on GitHub (Branches page) |
| Workflow linter (actionlint) not run | Installing it was blocked by the session's permission check | Fix verified by GitHub's own run on `main` instead |
| Not tested in the session | No Docker daemon or PowerShell in the container; no phone | Docker images built in CI; PowerShell installers, push delivery and the compass still untested |

**Pending (at the end of this session)**

| Item | Who | Notes |
|---|---|---|
| Type-check test files | Later | From PR #21: `__tests__/` is excluded from `tsconfig.json` and ts-jest runs with `diagnostics: false`, so test files are not type-checked |
| Password reset on the server | You | Set the SMTP settings (`SMTP_URL` or `SMTP_*`, `MAIL_FROM`) and `APP_WEB_URL` in App Settings or `deploy/.env` |
| `server.ps1` backup / restore on Windows | You | 2.8.1: run `deploy\server.ps1 backup` and a test restore once on Windows (PowerShell is not run in CI; its safety rules are checked in the script text, AT-BACKUP-08) |
| Install 2.7.0 on your computer | You | `git pull`, then extract `sailing-ai-2.7.0-setup-pack.zip` from the release in the repository root (or `npm run setup:pack`) and `npm run setup` |
| Test 2.6.1 at sea or with a simulated location | You / next | Wave heights need a Windy key with access to the GFS Wave model; location tracking needs the permission |
| Set `AZURE_WEBAPP_PUBLISH_PROFILE` and the App Settings, set `AZURE_DEPLOY` to `true`, then deploy | You | `DEPLOYMENT.md`, Option A, steps 3–6 |
| Rotate the Zernio API key; configure Meta WhatsApp, Zernio and SMTP | You | Keys only in `backend/.env`, App Settings or `deploy/.env` |
| Test SMS, WhatsApp and email alerts end to end | You / next session | Weather Monitor → Test SMS / Test WhatsApp |
| Decide on the backend weather agent and on `Meta-WhatsApp-shit` | You | `claude/modest-fermat-boi86k` is reviewed and its app-side fixes ported; 2.6.1 is merged, so delete it unless kept as a reference |
| Delete merged branches (optional) | You | e.g. `Claude-did-silly-work-and-forgot-real-stuff` |
| EAS project, phone builds, device tests | Next | Push delivery and compass |

### Session 7: WhatsApp SMS service → 2.5.0

[`session_01VXRFAEcdhFxEvSaHuoJJxn`](https://claude.ai/code/session_01VXRFAEcdhFxEvSaHuoJJxn) · 2026-12-04 05:41 – 06:39 · branch `claude/wonderful-wozniak-utarwe` · PR #11

- **Completed:** WhatsApp through Meta's WhatsApp Cloud API (`services/metaWhatsApp.ts`, 10 s
  timeout, token never logged), merged with the 2.4.0 Zernio work; configuration reference for
  every Zernio and Meta setting in the providers' own terms (**2.5.0**).
- **Decisions:** Meta Cloud API is the primary WhatsApp channel (approach from the open-source
  wacrm project); Zernio stays as the WhatsApp fallback and the SMS provider; one message counts
  against the budget whichever provider sends it.
- **Failures / open:** merged, but not live: the Azure deploy needs the publish-profile secret.

### Session 8: Restore the feature-gap work → 2.6.0 (local)

[`session_01VXRFAFnFv4XnSwuhkmbJ1L`](https://claude.ai/code/session_01VXRFAFnFv4XnSwuhkmbJ1L) · commit 2026-12-04 07:05 (`b2a8f08`, local time 2026-12-03 23:05 −08:00) · branch `Claude-did-silly-work-and-forgot-real-stuff` · merged through PR #12

Not in the cloud session list; the commit's time zone suggests it ran on the owner's computer.

- **Background:** feature-gap work (review dated 2026-12-01) had been done in an earlier session,
  but it stayed in a local working tree and never reached GitHub.
- **Completed:** re-applied that work on top of 2.5.0 as **2.6.0**: passkeys and a 12-character
  password minimum, Google Maps as default map, push token registration, email alerts, Mixed
  mode speed vs comfort, offline-first route sync, cloud polars, weather history, compass,
  acceptance tests, Docker/Caddy deployment, installers, EAS config, `docs/`.
- **Decisions:** keep `main`'s Zernio/Meta delivery, `TRUST_PROXY`, JSON errors and in-form
  messages; profile sync does not send the phone number or SMS/WhatsApp switches (they keep
  their own Save button).
- **Failures / open:** lockfiles not updated (`npm ci` failed); tests not reconciled with 2.5.0
  (8 failures); workflow files left in `deploy/github/` because it could not write
  `.github/workflows/`. All fixed by Session 6 in PR #12.

### Session 9: Type check in CI

Branch `code4food/modest-allen-5fbd56` · PR #21 (merged 2026-12-06 21:49, `cfbaab4`) and this tracker update · no version change (tooling and fixes only)

- **Background:** `npx tsc --noEmit -p tsconfig.json` reported 30 errors in the app; the CI
  `frontend` job only ran `npm test`, so they were never caught. The backend already type-checked clean.
- **Completed:** every error fixed properly (no `any`, no `@ts-ignore`):
  - `catch` variables of type `unknown` narrowed with `instanceof Error` (`polarImportExport.ts`, `RouteScreen.tsx`).
  - `title` props on `TouchableOpacity` removed (not a React Native prop; react-native-web drops it,
    so no tooltip was ever shown); where the text added detail and no hint existed it became `accessibilityHint`.
  - **Bug:** the route summary's total miles summed `distanceFromPrevious`, a field that does not exist,
    so it always showed 0; now sums `legDistance`, as the route planner sets it.
  - **Bug:** `RouteScreen` waypoints lacked `coordinates` (and editing one left them stale); both paths now set them.
  - `PolarChart`: row highlight used `currentTWA && …`, which put `0` into a style and skipped TWA 0; now `currentTWA !== undefined`.
  - Duplicate `mapButton` / `mapButtonText` style keys: the earlier, already overridden copies removed (no visual change).
  - Type declarations for `open-location-code` (`src/types/open-location-code.d.ts`).
- **CI:** `typecheck` script in `package.json` (`tsc --noEmit -p tsconfig.json`) and `backend/package.json`
  (`tsc --noEmit`), each run as a *Type check* step in the `frontend` and `backend` jobs of `ci.yml`;
  root `typecheck:backend` added and both included in `npm run ci`.
- **Checks:** front-end type check 0 errors, backend 0; `npm test` 169 passed, `npm run test:gpx` passed,
  `npm run test:backend` 155 passed.
- **Merge:** `main` moved twice while the PR was open (2.8.0, then its tracker update); both times
  only `docs/TRACK.md` conflicted (timeline rows) and was resolved by keeping both sides.
- **Decision (owner):** update this tracker in each PR after CI passes and before the merge (PR #23,
  `CLAUDE.md` and *How to update this file*).
- **Open:** `__tests__/` is excluded from `tsconfig.json` and Jest runs with `diagnostics: false`, so test files are still not type-checked.

### Session 10: Configuration and setup review → 2.8.1, 2.8.2

Branch `code4food/dazzling-shannon-upvcp6` · PR #19 (2.8.1, merged 2026-12-06 22:17, `9cb647c`) · PR #25 (2.8.2)

- **Request (owner):** review the system and list in `docs/FEATURE_GAP_REVIEW.md` all configuration and setup still missing.
- **Completed:** section 6 of the gap review (C-01 – C-19: repository and CI, backend settings, front-end and stores,
  not yet verified). Repository-side fixes in 2.8.1: every setting the API reads passed through by the Docker stack and
  installers (incl. SMTP and, after merging 2.8.0, the password-reset settings) and documented (C-05 – C-07);
  unused `WINDY_API_KEY` and `AZURE_STORAGE_CONNECTION_STRING` removed with the owner's approval (C-08); `server.sh` /
  `server.ps1` `backup` and `restore` (C-10); log rotation (C-11); Android `google-services.json` build setting (C-14).
  Tests AT-CONFIG-01…08, AT-BACKUP-01…09, AT-PWSH-01…03.
- **Failures found and fixed:** a real-MongoDB test showed `docker compose exec` swallowing the typed restore confirmation
  (compose calls now read no stdin); relative backup paths (fixed by Session 6 on the same branch); on the owner's PC,
  `server.ps1` crashed with a raw error when Docker Desktop was stopped (2.8.2).
- **Decisions (owner):** remove the unused settings (rule 11 approval); backups deleted only with `--keep N`; restore
  confirms and saves a safety backup first.
- **Open:** the owner's backup run on Windows (Docker Desktop must be running); the owner's items in gap review
  section 6 (branch protection, SMTP, Firebase/APNs, icons, scheduled off-site backups, …); PowerShell isn't in CI, so
  the `.ps1` scripts are checked only in their text.

## How to update this file

Update this file inside each pull request, after its CI passes and before it is merged:

1. When CI passes on the PR, push one docs-only commit to the same PR. Add the PR to
   **Releases** and **Pull requests** as *Ready to merge* (with the time CI passed and the head
   commit), and update **Branches**, **Current status** and the timeline.
2. That commit runs CI again; merge only when it passes.
3. The merge time and merge commit are not known until the merge. The next PR's update fills them
   in (step 1), so no separate docs-only PR is needed after a merge.

Also update **Branches** when one is created, merged or deleted, and move items in **Open work** as they
are done. At the end of each session, add it to **Session history** (a timeline row for each
decision, and an entry with completed, decisions, failures and open items), in start order. Keep **Current status** and **Last updated** current.
