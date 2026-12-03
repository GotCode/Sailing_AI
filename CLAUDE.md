# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project layout

- **Frontend**: Expo / React Native app in the repo root (`App.tsx`, `src/`, `app.json`, `package.json`). Targets Web, iOS and Android.
- **Backend**: Node.js/Express API in `backend/` (`backend/src/`, `backend/package.json`), deployed to Azure App Service.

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

## Commands

- Setup: `npm run setup`
- Frontend (Web): `npm run web`
- Backend dev: `cd backend && npm run dev`
- Backend build/test: `npm run build:backend`, `npm run test:backend`

## Deployment note

Every push to `main` triggers `.github/workflows/azure-deploy.yml` (backend deploy to Azure), even for docs-only changes.
