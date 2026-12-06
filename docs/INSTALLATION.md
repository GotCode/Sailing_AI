# Installation & Deployment

Pick one backend option and one front-end option.

The native installers and the app build scripts need Node.js 22 (the app build needs 22.13 or later); the Docker options need only Docker.

## Backend

### Multi-user server in one command (recommended)

`deploy/server.ps1` (Windows) and `deploy/server.sh` (Linux/macOS) start MongoDB, the API and the web app in Docker. On first run they create `deploy/.env` with a random `JWT_SECRET`, wait until the server is healthy, and print the addresses to share with users.

```powershell
.\deploy\server.ps1                               # LAN mode: http://<this-PC-IP>:8080
.\deploy\server.ps1 -OpenFirewall                 # also allow port 8080 on private networks (run as Administrator)
.\deploy\server.ps1 -Domain sailing.example.com   # HTTPS mode: public https://sailing.example.com
.\deploy\server.ps1 status | logs | update | restart | stop
.\deploy\server.ps1 backup | restore -File <backup>    # database backup (see Backups below)
```

If PowerShell refuses with *"server.ps1 is not digitally signed"* (the execution policy blocks unsigned scripts, and files on a network drive count as remote), run it with a one-time bypass that changes no system setting: `powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\server.ps1 <command>`. If that is refused too, a Group Policy enforces signed scripts (`Get-ExecutionPolicy -List` shows `MachinePolicy` or `UserPolicy`); ask your IT team rather than changing the policy yourself.

```bash
./deploy/server.sh start [--domain sailing.example.com] [--port 8080]
./deploy/server.sh status | logs | update | restart | stop
./deploy/server.sh backup | restore <backup>              # database backup (see Backups below)
```

| Mode | Who can use it | Sign-in | Requirements |
|---|---|---|---|
| **LAN** (default) | Devices on the same network | Email + password for everyone; passkeys only on the server PC (browsers require HTTPS or localhost) | Docker Desktop; port 8080 allowed in the firewall |
| **HTTPS** (`-Domain`) | Anyone on the internet | Email + password **and passkeys** for everyone | A domain whose DNS points at this machine, and ports 80/443 forwarded to it. Caddy gets a free Let's Encrypt certificate automatically |

Phone apps: build with `EXPO_PUBLIC_API_URL` set to the "Phone app API URL" the script prints, and in HTTPS mode `EXPO_PUBLIC_PASSKEY_RP_ID=<domain>`. Data lives in the `mongo-data` Docker volume, and `stop` keeps it.

#### Backups

Back up the database with the same script. A backup is a gzip `mongodump` archive of the whole database (accounts, routes, polars, history) in `deploy/backups/`. The script checks each archive before saving it, makes it readable only by you, and never puts it in git or a Docker image. Copy backups to another disk or cloud storage, because a backup on the same machine is lost with it.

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

Docker and the server must be running. Backups don't include `deploy/.env` (the `JWT_SECRET` and provider keys), so keep a private copy of it too. On Windows, give a scheduled task a local or UNC path, not a mapped drive such as `U:`, and keep Docker Desktop starting at sign-in. **The full guide**, with schedules, off-machine copies, restore on a new machine, a troubleshooting table and backups for native-service installs, is in `DEPLOYMENT.md` under [Backup Database](../DEPLOYMENT.md#backup-database).

### Option A — Docker Compose by hand (API + MongoDB + web)

Requires Docker Desktop / Docker Engine.

```bash
cd deploy
cp .env.example .env          # set JWT_SECRET (required) and your Google web key
docker compose up -d --build
```

* Web app: <http://localhost:8080> (nginx serves the app and proxies `/api` to the API)
* API: <http://127.0.0.1:3000/api/health>
* The `seed` job loads the factory Lagoon 440 polar once.
* Data is kept in the `mongo-data` volume. Upgrade with `git pull && docker compose up -d --build`.

For a public server, put a TLS reverse proxy (Caddy, Traefik, Azure Front Door…) in front of port 8080.

### Option B — Native service on Linux (systemd)

Requires Node.js 22+ and a reachable MongoDB.

```bash
sudo ./installers/backend/install.sh --mongo-uri mongodb://localhost:27017/lagoon440 --port 3000
# remove:  sudo ./installers/backend/uninstall.sh [--purge]
```

Creates a `sailingai` system user, installs to `/opt/sailing-ai`, generates `/opt/sailing-ai/.env` with a random `JWT_SECRET` (mode 640), registers a hardened `sailing-ai-api` systemd unit, seeds the default polar and checks `/api/health`. Re-running upgrades in place and keeps `.env`.

### Option C — Native service on Windows

Requires Node.js 22+ (`winget install OpenJS.NodeJS.LTS`), MongoDB, and an **elevated** PowerShell. Installing NSSM (`winget install nssm`) gives a true Windows service; otherwise a startup Scheduled Task running as SYSTEM is used.

```powershell
powershell -ExecutionPolicy Bypass -File .\installers\backend\install.ps1 -Port 3000 -MongoUri "mongodb://localhost:27017/lagoon440"
# remove:  .\installers\backend\uninstall.ps1 [-Purge]
```

Installs to `C:\Program Files\SailingAI`; the generated `.env` is ACL-restricted to Administrators and SYSTEM.

### Option D — Azure App Service

`.github/workflows/azure-deploy.yml` deploys on every push to `main` when the repository variable `AZURE_DEPLOY` is `true` (off by default; Node 22; the backend tests must pass first; needs the `AZURE_WEBAPP_PUBLISH_PROFILE` repository secret) or `npm --prefix backend run deploy`. Set `JWT_SECRET`, `MONGODB_URI`, `TRUST_PROXY=1` and `CORS_ORIGINS` as App Settings, then run `npm --prefix backend run seed` once against the production database.

## Front-end

All builds read `EXPO_PUBLIC_*` settings — see `.env.example`. Demo mode is off by default (real accounts through the backend), except in the `development` EAS profile below; set `EXPO_PUBLIC_DEMO_MODE=true` to sign in locally without a backend.

### Web

```bash
./installers/frontend/build-web.sh            # -> dist-web/ (any static host, SPA fallback to index.html)
./installers/frontend/build-web.sh --docker   # -> nginx image sailing-ai-web
```

Windows: `.\installers\frontend\build-web.ps1 [-Docker]`.

### Android / iOS (EAS Build)

```bash
npm install -g eas-cli && eas login && eas init
eas env:create --environment preview --name EXPO_PUBLIC_API_URL --value https://api.example.com/api --visibility plaintext
eas env:create --environment preview --name GOOGLE_MAPS_ANDROID_API_KEY --value <key> --visibility secret
eas env:create --environment preview --name EXPO_PUBLIC_PASSKEY_RP_ID --value sailing.example.com --visibility plaintext
eas env:create --environment preview --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --visibility secret   # Android push (Firebase)

./installers/frontend/build-mobile.sh android-apk   # installable APK for testers (QR / download link)
./installers/frontend/build-mobile.sh android       # Play Store bundle (.aab)
./installers/frontend/build-mobile.sh ios           # App Store / TestFlight (.ipa, needs Apple Developer account)
```

Windows: `.\installers\frontend\build-mobile.ps1 -Target android-apk`.

| Profile | Output | Demo mode |
|---|---|---|
| `development` | dev client, internal | on |
| `preview` | Android `.apk`, internal distribution | off |
| `production` | `.aab` / `.ipa`, store submission, auto-incremented build number | off |

## Offline install (package pack)

For development machines and app builds without internet access, keep the npm packages with the
repository:

```bash
npm run setup:pack      # once, online: every package for the app and backend -> setup/ (~260 MB)
npm run setup           # installs from setup/ when it matches the lockfiles, else from the registry
```

The pack holds every platform's native packages, so one made on Linux installs on Windows and
macOS. It is ignored by git and Docker: copy the `setup/` folder to another clone of the same
commit to install there. Re-pack after a pull that changes `package-lock.json` or
`backend/package-lock.json` (an out-of-date pack is never used). `npm run web`, `npm start` and
`npm run dev` (backend) check the dependencies first and install only when needed. Each
published GitHub release (from 2.7.0) also carries the pack as a download,
`sailing-ai-<version>-setup-pack.zip`, attached by `.github/workflows/release-setup-pack.yml`:
extract it in the repository root and run `npm run setup`. Details: `setup/README.md`.

## Configuration reference

| Variable | Component | Required | Notes |
|---|---|---|---|
| `JWT_SECRET` | API | ✅ | ≥ 32 random bytes; API refuses to start without it |
| `MONGODB_URI` | API | ✅ | |
| `PORT` | API | | default 3000 |
| `CORS_ORIGINS` | API | | comma-separated; blank = allow all |
| `TRUST_PROXY` | API | | set `1` behind a reverse proxy |
| `AUTH_RATE_LIMIT_MAX` / `REGISTER_RATE_LIMIT_MAX` / `PASSKEY_RATE_LIMIT_MAX` | API | | per client IP; defaults 5 sign-ins / 15 min, 3 registrations / hour, 20 passkey requests / 15 min |
| `ZERNIO_*` | API | | SMS alerts, and the backup WhatsApp channel (see `backend/.env.example`); `ZERNIO_WHATSAPP_TEMPLATE_LANGUAGE` (default `en_US`), `ZERNIO_API_URL` (default `https://zernio.com/api`) |
| `META_WHATSAPP_*` | API | | WhatsApp alerts through the Meta Cloud API (primary WhatsApp channel); `META_WHATSAPP_TEMPLATE_LANGUAGE` (default `en_US`) |
| `WEBAUTHN_RP_ID` / `WEBAUTHN_ORIGINS` / `WEBAUTHN_RP_NAME` | API | for passkeys | see `PASSKEYS.md` |
| `ANDROID_CERT_SHA256` / `APPLE_TEAM_ID` | API | for native passkeys | served as `/.well-known` association files |
| `ANDROID_PACKAGE` / `IOS_BUNDLE_ID` | API | | app ids in those files; default `com.sailing.lagoon440` |
| `EXPO_PUBLIC_PASSKEY_RP_ID` | app | for native passkeys | equals `WEBAUTHN_RP_ID` |
| `SMTP_URL` or `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS`/`SMTP_SECURE`, `MAIL_FROM` | API | for email alerts | high and critical weather alerts by email |
| `APP_WEB_URL` / `PASSWORD_RESET_TTL_MINUTES` / `PASSWORD_RESET_RATE_LIMIT_MAX` | API | for password reset links | the Web app address the emailed reset link opens (default: the first `WEBAUTHN_ORIGINS` entry); link lifetime 5–120 min (default 30); requests per IP per 15 min (default 10). Password reset needs the SMTP settings |
| `GOOGLE_SERVICES_JSON` | app (Android build) | for Android push | path to the Firebase `google-services.json`; set it as an EAS **file** environment variable, or put the file in the repository root (git-ignored). Read by `app.config.js` |
| EAS project id (`eas init`, or `EAS_PROJECT_ID`) | app | for push alerts | needed to get device push tokens; push also needs APNs/FCM credentials (`eas credentials`) and a development or production build |
| `EXPO_PUBLIC_API_URL` | app | ✅ (non-demo) | include `/api` |
| `EXPO_PUBLIC_DEMO_MODE` | app | | `false` for real accounts |
| Google Maps keys | app | | see `GOOGLE_MAPS_SETUP.md` |
