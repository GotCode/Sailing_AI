# setup/: offline package pack

This folder holds every npm package the app (repo root) and the backend (`backend/`) need, so
they can be installed without the npm registry: on a boat, behind a firewall, or many times
without downloading again.

Only this README is kept in git. The pack itself (`npm-cache/`, `manifest.json`, about 260 MB)
is made on your machine and ignored by git and Docker.

## Commands (from the repo root)

| Command | What it does |
|---|---|
| `npm run setup:pack` | Downloads all packages in `package-lock.json` and `backend/package-lock.json` into `setup/npm-cache/` and writes `setup/manifest.json`. Needs the internet once. Includes the native packages for every platform (Windows, macOS, Linux), so a pack made on one computer installs on the others |
| `npm run setup` | Installs both projects with `npm ci`. Uses `setup/` with no network access when the pack matches the current lockfiles; otherwise installs from the npm registry and says so |
| `npm run setup:check` | Installs a project only when its `node_modules` is missing or doesn't match its lockfile. Runs automatically before `npm run web`, `npm start`, `npm run android`, `npm run ios` (app) and `npm run dev` in `backend/` |

Options for `node scripts/setup.js install|check`: `--only root` or `--only backend`, `--online`
(ignore the pack), `--offline` (fail instead of downloading).

## When to re-pack

Whenever `package-lock.json` or `backend/package-lock.json` changes (after a pull that changes
dependencies). An out-of-date pack is never used: install falls back to the registry and tells
you to run `npm run setup:pack` again.

## Download it with a release

Every published GitHub release (from 2.7.0) gets the pack attached by the *Release setup pack*
workflow (`.github/workflows/release-setup-pack.yml`): `sailing-ai-<version>-setup-pack.zip`
and a `.sha256` checksum. The workflow builds the pack from that release's lockfiles and checks
it with an offline install before uploading.

1. Check out the release tag (for example `git checkout 2.7.0`).
2. Download both files from the release page and check the zip:
   - Windows (PowerShell): `Get-FileHash .\sailing-ai-2.7.0-setup-pack.zip -Algorithm SHA256`,
     then compare with the `.sha256` file.
   - Linux / macOS: `sha256sum -c sailing-ai-2.7.0-setup-pack.zip.sha256`
3. Extract it in the repository root (it contains the `setup/` folder):
   - Windows (PowerShell): `Expand-Archive .\sailing-ai-2.7.0-setup-pack.zip -DestinationPath . -Force`
   - Linux / macOS: `unzip sailing-ai-2.7.0-setup-pack.zip`
4. `npm run setup` (it prints `installing from setup/ (offline)` for the app and the backend).

To attach the pack to an existing release, or again: Actions → *Release setup pack* → Run
workflow, with the release tag.

## Copying to another computer

Copy the whole `setup/` folder (or zip it) into the same place in another clone of the same
commit, then run `npm run setup`. Node.js 22 and npm must already be installed there.
