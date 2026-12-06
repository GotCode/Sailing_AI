# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project layout

- **Frontend**: Expo / React Native app in the repo root (`App.tsx`, `src/`, `app.json`, `package.json`). Targets Web, iOS and Android.
- **Backend**: Node.js/Express API in `backend/` (`backend/src/`, `backend/package.json`), deployed to Azure App Service.
- **Architecture**: read `docs/ARCHITECTURE.md` first (system diagram, dependent services, modules, API). Other docs: `docs/INSTALLATION.md`, `docs/ACCEPTANCE_TESTS.md`, `docs/FEATURE_GAP_REVIEW.md`, `docs/PASSKEYS.md`, `docs/GOOGLE_MAPS_SETUP.md`, `docs/TRACK.md` (releases, PRs, branches and open work: update it in each PR after its CI passes and before it is merged, and when a branch changes).
- **Tests**: front-end acceptance tests in `__tests__/acceptance/` (Jest + ts-jest in Node; native modules mocked through `jest.config.js` → `__tests__/mocks/`). API acceptance tests in `backend/src/__tests__/acceptance/` (supertest + mongodb-memory-server, or `MONGODB_URI_TEST`).
- **Deployment tooling**: `deploy/` (Docker Compose stack, `server.ps1` / `server.sh`, Caddy HTTPS, nginx), `installers/` (backend service installers, front-end build scripts), `eas.json` (mobile builds). CI: `.github/workflows/ci.yml` (pull requests and `main`) and `azure-deploy.yml` (build and test on push to `main`; deploys only when the repository variable `AZURE_DEPLOY` is `true`), `release-setup-pack.yml` (attaches the offline package pack to each published release).

## Rules

1. **Always apply changes to both backend and frontend.** Any cross-cutting change (version bumps, shared config, API contracts, dependency or runtime upgrades, docs) must be made in both `backend/` and the frontend in the same change, unless the change clearly cannot apply to one side — in that case say why.
2. **Keep versions in sync.** The version lives in all of these and must always match:
   - `package.json` and `package-lock.json` (root `version` and `packages[""].version`)
   - `app.json` → `expo.version`
   - `backend/package.json` and `backend/package-lock.json`
   - The `**Version:**` line at the top of `DEPLOYMENT.md` and `backend/azure-deploy.md`
3. **Web is the default platform.** Frontend instructions, docs and testing default to Web (`npm run web`); iOS and Android are secondary.
4. **Deployment docs.** `DEPLOYMENT.md` has a Backend Server section and a Frontend App section with Web (default), iOS and Android subsections. Keep that structure when updating it.
5. **Date the changes.** When `DEPLOYMENT.md` or `backend/azure-deploy.md` changes, update its `**Last updated:**` date and add the change, with its date and version, to the doc's **Change history** table.
6. Develop software for manging and monitoring sailing passages
7. Safety is priority, Use stable technologies
8. All features check in must passed functional acceptance test
9. All features implemented for extensible and operate off-grid
10. Follow good software engineering practices
11. Always ask before delete

## Commands

- Setup: `npm run setup` (`npm ci` for app and backend; uses the offline pack in `setup/` when it matches the lockfiles). Make the pack: `npm run setup:pack`. `npm run web` / `npm start` / backend `npm run dev` run `scripts/setup.js check` first
- Frontend (Web): `npm run web`
- Backend dev: `cd backend && npm run dev`
- Backend build/test: `npm run build:backend`, `npm run test:backend`
- Front-end tests: `npm test`; all acceptance suites: `npm run test:acceptance`
- Type check (run in CI): `npm run typecheck` (front end), `npm run typecheck:backend` (or `cd backend && npm run typecheck`)
- Multi-user server in Docker: `deploy/server.ps1` (Windows) or `deploy/server.sh`

## Conventions

- Every new feature gets acceptance tests named `AT-<AREA>-NN` and an entry in `docs/ACCEPTANCE_TESTS.md`.
- Keep `docs/ARCHITECTURE.md` (architecture spec and technology) current when adding modules, services or dependencies.
- Offline-first: on-device logic must work without a network; cloud calls go through `src/services/apiClient.ts` and `src/services/session.ts` and degrade quietly (demo mode / offline).
- **TRACK.md before every merge.** When a PR's CI passes, push one docs-only commit to that same PR that updates `docs/TRACK.md`: the PR's row in **Releases** and **Pull requests** as *Ready to merge* with the CI time and the head commit, **Branches**, **Current status**, and a timeline row. Merge only after CI passes again on that commit. The merge time and merge commit are filled in by the next PR's update, so no separate docs-only PR is needed after a merge.
- Safety-relevant sailing maths (TWA normalisation, course to steer, comfort routing) must keep their regression tests.

## Deployment note

Every push to `main` triggers `.github/workflows/azure-deploy.yml`, even for docs-only changes. It builds and tests the backend, and deploys to Azure only when the repository variable `AZURE_DEPLOY` is `true` (off by default).
