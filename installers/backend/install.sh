#!/usr/bin/env bash
# Sailing AI backend installer for Linux (systemd).
#
# Installs the API as a hardened systemd service running under a dedicated user.
#
# Usage (from the repository root):
#   sudo ./installers/backend/install.sh [--prefix /opt/sailing-ai] [--port 3000] \
#        [--mongo-uri mongodb://localhost:27017/lagoon440] [--no-seed]
#
# Re-running upgrades the code in place and keeps the existing .env (secrets).
set -euo pipefail

PREFIX="/opt/sailing-ai"
PORT="3000"
MONGO_URI="mongodb://localhost:27017/lagoon440"
SEED=1
SERVICE_USER="sailingai"
SERVICE_NAME="sailing-ai-api"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --prefix) PREFIX="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --mongo-uri) MONGO_URI="$2"; shift 2 ;;
    --no-seed) SEED=0; shift ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

log() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "Run as root (sudo)."
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
[[ -f "$REPO_ROOT/backend/package.json" ]] || die "Run from a checkout of the Sailing_AI repository."
command -v systemctl >/dev/null || die "systemd is required."
command -v node >/dev/null || die "Node.js 22+ is required (https://nodejs.org)."
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[[ "$NODE_MAJOR" -ge 22 ]] || die "Node.js 22+ is required (found $(node -v))."
command -v npm >/dev/null || die "npm is required."

log "Creating service user '$SERVICE_USER'"
id "$SERVICE_USER" >/dev/null 2>&1 || useradd --system --home-dir "$PREFIX" --shell /usr/sbin/nologin "$SERVICE_USER"

log "Copying application to $PREFIX"
install -d -m 755 "$PREFIX" "$PREFIX/app" "$PREFIX/app/backend" "$PREFIX/app/packages" "$PREFIX/app/src"
# Copy sources (excluding local artefacts); shared polar data is needed by the seed script and
# the API uses the shared package packages/shared (built by npm run build)
tar -C "$REPO_ROOT" \
  --exclude='node_modules' --exclude='dist' --exclude='dist-seed' --exclude='coverage' --exclude='vendor' --exclude='.env' \
  -cf - backend packages/shared src/data src/types | tar -C "$PREFIX/app" -xf -

log "Installing dependencies and building"
cd "$PREFIX/app/backend"
export MONGOMS_DISABLE_POSTINSTALL=1
if ! npm ci --no-audit --no-fund; then
  log "package-lock.json out of sync - falling back to npm install"
  npm install --no-audit --no-fund
fi
npm run build
npm run build:seed
npm prune --omit=dev --no-audit --no-fund

ENV_FILE="$PREFIX/.env"
if [[ ! -f "$ENV_FILE" ]]; then
  log "Generating $ENV_FILE with a random JWT secret"
  JWT_SECRET="$(openssl rand -hex 48 2>/dev/null || head -c 48 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  umask 077
  cat > "$ENV_FILE" <<EOF
NODE_ENV=production
PORT=$PORT
MONGODB_URI=$MONGO_URI
JWT_SECRET=$JWT_SECRET
# Set to 1 when running behind a reverse proxy (nginx, load balancer)
# TRUST_PROXY=1
# CORS_ORIGINS=https://sailing.example.com
# Passkeys (docs/PASSKEYS.md) - set to your public HTTPS domain
WEBAUTHN_RP_ID=localhost
WEBAUTHN_RP_NAME=Sailing AI
WEBAUTHN_ORIGINS=http://localhost:8081
ANDROID_CERT_SHA256=
APPLE_TEAM_ID=
# ANDROID_PACKAGE=com.sailing.lagoon440
# IOS_BUNDLE_ID=com.sailing.lagoon440
# Sign-in rate limits per client IP (defaults: 5 logins / 15 min, 3 registrations / hour,
# 20 passkey requests / 15 min)
# AUTH_RATE_LIMIT_MAX=5
# REGISTER_RATE_LIMIT_MAX=3
# PASSKEY_RATE_LIMIT_MAX=20
# SMS and WhatsApp alerts through Zernio (DEPLOYMENT.md, Part 5)
ZERNIO_API_KEY=
ZERNIO_SMS_FROM=
ZERNIO_WHATSAPP_ACCOUNT_ID=
ZERNIO_WHATSAPP_TEMPLATE=
# ZERNIO_WHATSAPP_TEMPLATE_LANGUAGE=en_US
# ZERNIO_API_URL=https://zernio.com/api
# WhatsApp through Meta's Cloud API (primary WhatsApp channel)
META_WHATSAPP_PHONE_NUMBER_ID=
META_WHATSAPP_ACCESS_TOKEN=
META_WHATSAPP_TEMPLATE=
# META_WHATSAPP_TEMPLATE_LANGUAGE=en_US
# Email weather alerts (high and critical) - either SMTP_URL, or the SMTP_* fields
# SMTP_URL=smtps://user:password@smtp.example.com:465
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_SECURE=false
# MAIL_FROM=Sailing AI <alerts@example.com>
# Password reset by email (needs SMTP): address of the Web app the emailed link opens
# (default: the first WEBAUTHN_ORIGINS entry), link lifetime and requests per IP per 15 minutes
# APP_WEB_URL=https://sailing.example.com
# PASSWORD_RESET_TTL_MINUTES=30
# PASSWORD_RESET_RATE_LIMIT_MAX=10
EOF
else
  log "Keeping existing $ENV_FILE"
fi
chown -R root:"$SERVICE_USER" "$PREFIX"
chmod 640 "$ENV_FILE"

log "Writing systemd unit /etc/systemd/system/$SERVICE_NAME.service"
cat > "/etc/systemd/system/$SERVICE_NAME.service" <<EOF
[Unit]
Description=Sailing AI backend API
After=network-online.target mongod.service
Wants=network-online.target

[Service]
Type=simple
User=$SERVICE_USER
Group=$SERVICE_USER
WorkingDirectory=$PREFIX/app/backend
EnvironmentFile=$ENV_FILE
ExecStart=$(command -v node) dist/index.js
Restart=on-failure
RestartSec=5
# Hardening
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectControlGroups=true
RestrictSUIDSGID=true
LockPersonality=true
ReadOnlyPaths=$PREFIX

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable "$SERVICE_NAME" >/dev/null
systemctl restart "$SERVICE_NAME"

if [[ $SEED -eq 1 ]]; then
  log "Seeding factory Lagoon 440 polar (idempotent)"
  ( set -a; . "$ENV_FILE"; set +a; cd "$PREFIX/app/backend" && runuser -u "$SERVICE_USER" -- node dist-seed/backend/scripts/seed-default-polar.js ) \
    || echo "  Seeding skipped/failed - is MongoDB reachable at $MONGO_URI? Re-run: sudo $0"
fi

log "Waiting for health check"
for _ in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    curl -fsS "http://127.0.0.1:$PORT/api/health"; echo
    log "Sailing AI API is running on port $PORT (service: $SERVICE_NAME)"
    exit 0
  fi
  sleep 1
done
die "API did not become healthy. Check: journalctl -u $SERVICE_NAME -n 100"
