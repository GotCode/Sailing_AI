---
name: run-sailing-ai
description: Run, start, launch, screenshot or smoke-test the Sailing AI app locally (Expo web frontend + Express/MongoDB backend). Use to see a change working in the real app, drive the web UI with Playwright, sign in, click through tabs (Sailing, Route, Polar, Weather Monitor, Profile, Settings), or curl the backend API.
---

# Run Sailing AI (web + backend)

The full stack runs headless in a Linux container: MongoDB in Docker, the
backend API on `:3000`, and the Expo web app on `:8081`. A Playwright driver
signs in and screenshots tabs. The backend is driven with `curl`.
All paths are relative to the repo root.

## Prerequisites

Node 20+, Docker and the preinstalled Playwright/Chromium. Nothing else needed
`apt-get`. Install deps once:

```bash
npm run setup
```

## Run (agent path)

Start everything. It is idempotent, so re-running only starts what is down.
The first run pulls `mongo:7` (about 1 min). After that it takes ~5 s:

```bash
.claude/skills/run-sailing-ai/start.sh
```

Drive the UI. It registers `review@example.com` / `Review123!` (OK if it already
exists), signs in, clicks each tab and saves full-page screenshots in
`.run-logs/shots/` (gitignored). It prints `ok` or `ERROR: <page error>` per tab
and exits 1 if any uncaught page error happened:

```bash
node .claude/skills/run-sailing-ai/driver.mjs
```

Only some tabs, into another folder (the tab names are the visible labels):

```bash
node .claude/skills/run-sailing-ai/driver.mjs .run-logs/shots2 Polar Profile
```

**Look at the PNGs.** A white frame means React crashed (see Gotchas).

Backend smoke test with curl:

```bash
curl -s localhost:3000/api/health
```

```bash
TOKEN=$(curl -s -X POST localhost:3000/api/auth/login -H 'Content-Type: application/json' -d '{"email":"review@example.com","password":"Review123!"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
curl -s localhost:3000/api/routes -H "Authorization: Bearer $TOKEN"
```

Logs: `.run-logs/backend.log`, `.run-logs/web.log`, `.run-logs/dockerd.log`.
The backend runs under `ts-node-dev --respawn` and Expo hot-reloads, so source
edits apply without restarting. Re-run the driver after editing.

Stop everything (this also deletes the Mongo container, so data is lost):

```bash
.claude/skills/run-sailing-ai/stop.sh
```

## Test

```bash
npm run test:backend
```

There are 26 tests in 3 suites, and they need no MongoDB. The frontend has no test suite.

## Run (human path)

`npm run web` and `cd backend && npm run dev` from CLAUDE.md work on a desktop.
Headless they fall short: `npm run web` (`scripts/open-web.js`) calls `xdg-open`,
and the backend needs a MongoDB plus a `backend/.env` that isn't committed.
`start.sh` handles both.

## Gotchas

- **No MongoDB binary download.** `fastdl.mongodb.org` is blocked by the
  container's proxy (403), so `mongod`/`mongodb-memory-server` can't install.
  Docker Hub is reachable, so `start.sh` runs `mongo:7` in Docker. `dockerd`
  isn't running at session start, and the script launches it.
- **No `backend/.env`.** Without `MONGODB_URI` the backend defaults to
  `mongodb://localhost:27017/lagoon440`. `JWT_SECRET` must be set for
  login/register to sign tokens. `start.sh` passes local-only values inline,
  so don't create a `.env` with secrets.
- **Expo runs offline.** The web log prints "Networking has been disabled /
  Dependency validation is unreliable in offline-mode". That's harmless.
- **The first page load is slow** (Metro bundles on demand), so the driver waits
  up to 180 s for `networkidle`.
- **The app opens on a sign-in screen.** The tabs only render after login.
  The frontend calls `http://localhost:3000/api` (override with
  `EXPO_PUBLIC_API_URL`).
- **One page error blanks the entire app**, not just the tab, because there's no
  error boundary. The driver stops at the first error because later tabs can't be clicked.
- **Tab-bar icons render as ⏷ placeholders** on web. Every tab shows the same
  glyph, so match tabs by label text, not icon.
- **Weather/map features need outside APIs** (Windy etc.) that are blocked or
  lack keys here. Expect them to fail. That's not a regression.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Settings tab is a white page, driver prints `ReferenceError: Switch is not defined` | Known bug at time of writing: `src/screens/SettingsScreen.tsx` uses `<Switch>` without importing it from `react-native`. |
| `curl: (6)`/403 from `fastdl.mongodb.org` | Expected. Use the Docker Mongo in `start.sh`. |
| `npm install` leaves `backend/package-lock.json` modified (`"peer": true` lines removed) | npm-version churn, not a real change: `git checkout -- backend/package-lock.json`. |
| `start.sh` says `backend failed` | Read `.run-logs/backend.log`. `Failed to start server` means Mongo isn't up: `docker ps` should list `sailing-mongo`. |
