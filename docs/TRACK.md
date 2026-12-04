# Implementation Tracker

Progress of the Sailing AI (Lagoon 440) project: releases, pull requests, branches and open
work. Dates are UTC, from GitHub (when a pull request was merged, or when a commit reached `main`).

**Current release:** 2.6.0 on `main` (merge commit `a6d9646`) · **Last updated:** 2026-12-04

## Current status

| Area | Status |
|---|---|
| `main` | 2.6.0, CI green (front-end 142 tests, backend 155 tests, Docker image builds) |
| Azure deploy | Workflow runs (install, build, tests, packaging all pass) but stops at the last step, *Deploy to Azure Web App*: the `AZURE_WEBAPP_PUBLISH_PROFILE` repository secret is not set (see `DEPLOYMENT.md`, Option A, step 4) |
| Docker stack | Images build in CI; not yet run on a server |
| Phone apps | Not yet built with EAS; push delivery and the compass not yet tested on a device |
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

## Pull requests

| PR | Merged (UTC) | Branch | Title |
|---|---|---|---|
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

| Branch | State (2026-12-04) | Notes |
|---|---|---|
| `main` | 2.6.0 | Default branch; every push deploys the backend to Azure |
| `claude/inspiring-goodall-lvfwa1` | Merged | Used for 2.3.0 – 2.6.0 and the deploy fix (PRs #8 – #10, #12, #13) |
| `claude/wonderful-wozniak-utarwe` | Merged | 2.5.0 (PR #11) |
| `Claude-did-silly-work-and-forgot-real-stuff` | Merged (through #12) | The 2.6.0 feature-gap work; can be deleted |
| `claude/compassionate-brahmagupta-8t9dny` | Merged | 2.2.1 docs |
| `Meta-WhatsApp-shit` | **Not merged** (1 commit) | Parked first attempt at Meta WhatsApp (an earlier 2.4.0); superseded by 2.5.0. Keep or delete |
| `claude/modest-fermat-boi86k` | **Not merged** (2 commits) | "Move weather monitoring to a backend agent": not reviewed or merged yet |

## Open work

| Item | Owner | Notes |
|---|---|---|
| Set `AZURE_WEBAPP_PUBLISH_PROFILE` secret and App Settings | You | Then re-run the *Deploy to Azure* workflow; seed the default polar once |
| Messaging provider setup | You | Meta WhatsApp template and token, Zernio key (rotate the key shared in chat), SMTP |
| EAS project and device testing | You / next | `eas init`, push credentials (APNs/FCM), test push delivery and the compass on devices |
| Backend weather-monitoring agent | Decide | Review `claude/modest-fermat-boi86k` (monitoring currently runs in the app, only while it is open) |
| Security follow-ups | Decide | From `docs/FEATURE_GAP_REVIEW.md` §5: breached-password check, change-password endpoint, `expo-secure-store` for tokens, shorter JWTs with refresh, set `CORS_ORIGINS` in production |
| React Navigation 7 | Next | Fixes known `query-string` / `decode-uri-component` vulnerabilities; major upgrade |
| Shared rate-limit store | Later | Rate limits are in memory per instance (Redis needed for strict limits when scaled out) |

## How to update this file

Add a row to **Releases** and **Pull requests** when a pull request is merged, update
**Branches** when one is created, merged or deleted, and move items in **Open work** as they
are done. Keep **Current status** and **Last updated** current.
