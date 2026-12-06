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

Drive the UI. It registers `review@example.com` / `Review-harbour-2026` (OK if it already
exists), signs in, clicks each tab and saves full-page screenshots in
`.run-logs/shots/` (gitignored). It prints `ok` or `ERROR: <page error>` per tab
and exits 1 if any uncaught page error happened, or 2 if sign-in failed:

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
TOKEN=$(curl -s -X POST localhost:3000/api/auth/login -H 'Content-Type: application/json' -d '{"email":"review@example.com","password":"Review-harbour-2026"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
curl -s localhost:3000/api/routes -H "Authorization: Bearer $TOKEN"
```

Logs: `.run-logs/backend.log`, `.run-logs/web.log`, `.run-logs/dockerd.log`.
The backend runs under `ts-node-dev --respawn` and Expo hot-reloads, so source
edits apply without restarting (wait ~3 s for Metro to rebuild). Re-run the
driver after editing.

Stop everything (this also deletes the Mongo container, so data is lost):

```bash
.claude/skills/run-sailing-ai/stop.sh
```

## Test

```bash
npm run test:backend
npm test
```

The backend has 168 tests in 16 suites. The API acceptance suites use mongodb-memory-server, which downloads a MongoDB binary on the first run (or set `MONGODB_URI_TEST` to a running MongoDB). The frontend has 179 tests in 16 suites (`npm test`, Jest in Node with native modules mocked). CI also runs `npm run typecheck` and `npm run typecheck:backend`, which must report 0 errors.

The test account's password must meet the app's 12-character rule; a shorter one can't register, and the driver then exits 2 with `login failed: HTTP 401`.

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
- **Login is rate-limited: 5 attempts per 15 min per IP** (registration: 3 per hour).
  Each driver run signs in once, and curl logins count too, so a burst of runs
  hits HTTP 429. The driver then exits 2 and prints the fix. The counters live in
  backend memory, so restarting the backend clears them:
  `pkill -f 'ts-node-dev.*src/index.ts'; .claude/skills/run-sailing-ai/start.sh`
- **Don't run Expo with `CI=1`.** It turns off Metro's file watcher, so edits
  silently never reach the browser and you end up testing stale code. `start.sh`
  uses `</dev/null` instead to keep Expo non-interactive.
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
| A tab is a white page and the driver prints `ReferenceError: X is not defined` | A component is used without being imported (Settings once had this with `Switch`). Add it to the file's `react-native` import. |
| Driver prints `LOGIN RATE-LIMITED (429)` | Restart the backend (command above). |
| Edit made but the browser still shows old behaviour | Expo was started with `CI=1` (watcher off): `pkill -f 'expo start --web'` and re-run `start.sh`. |
| `curl: (6)`/403 from `fastdl.mongodb.org` | Expected. Use the Docker Mongo in `start.sh`. |
| `npm install` leaves `backend/package-lock.json` modified (`"peer": true` lines removed) | npm-version churn, not a real change: `git checkout -- backend/package-lock.json`. |
| `start.sh` says `backend failed` | Read `.run-logs/backend.log`. `Failed to start server` means Mongo isn't up: `docker ps` should list `sailing-mongo`. |
