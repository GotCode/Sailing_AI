#!/usr/bin/env bash
# Start / stop / check the Sailing AI server (Linux / macOS) so multiple users can use the app.
#
# Runs MongoDB + API + web app (nginx) in Docker, plus Caddy for public HTTPS when a domain is
# set. Creates deploy/.env on first run with a random JWT secret and prints the addresses to share.
#
#   ./deploy/server.sh                                  # start (LAN mode)
#   ./deploy/server.sh start --domain sailing.example.com   # HTTPS mode (passkeys for everyone)
#   ./deploy/server.sh start --lan-only                 # switch back to LAN mode
#   ./deploy/server.sh start --port 9090
#   ./deploy/server.sh status | logs | update | restart | stop
#   ./deploy/server.sh backup [--dir DIR] [--keep N]   # database backup -> deploy/backups/
#   ./deploy/server.sh restore FILE [--yes]            # replace the database with a backup
#
# LAN mode : users on the same network open http://<server-ip>:8080. Password sign-in works for
#            everyone; passkeys only on the server itself (browsers require HTTPS or localhost).
# HTTPS    : https://<domain> with a free Let's Encrypt certificate. Needs DNS pointing at this
#            machine and ports 80/443 reachable. Passkeys and phone apps work from anywhere.
# Backups: gzip mongodump archives of the whole database (accounts, routes, polars, history),
#          checked after writing and readable by the owner only. Copy them off this machine.
#          Old backups are deleted only with --keep N. Restore asks for confirmation and saves
#          a safety backup of the current data first.
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$DEPLOY_DIR/.env"
ACTION="${1:-start}"
[[ $# -gt 0 ]] && shift
DOMAIN=""
LAN_ONLY=0
PORT=""
BACKUP_DIR="$DEPLOY_DIR/backups"
KEEP=""
RESTORE_FILE=""
ASSUME_YES=0
if [[ "$ACTION" == "restore" && $# -gt 0 && "$1" != -* ]]; then RESTORE_FILE="$1"; shift; fi
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2 ;;
    --lan-only) LAN_ONLY=1; shift ;;
    --port) PORT="$2"; shift 2 ;;
    --dir) BACKUP_DIR="$2"; shift 2 ;;
    --keep) KEEP="$2"; shift 2 ;;
    --yes) ASSUME_YES=1; shift ;;
    -h|--help) sed -n '2,22p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done
# Paths on the command line are relative to the folder the script was started from, but
# docker compose runs in deploy/ (see compose): make them absolute before they are used.
abs_path() { if [[ "$1" == /* ]]; then printf '%s' "$1"; else printf '%s/%s' "$PWD" "$1"; fi; }
BACKUP_DIR="$(abs_path "$BACKUP_DIR")"
if [[ -n "$RESTORE_FILE" ]]; then RESTORE_FILE="$(abs_path "$RESTORE_FILE")"; fi

step() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
note() { printf '    %s\n' "$*"; }
die() { printf '\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

get_env() { [[ -f "$ENV_FILE" ]] && grep -E "^[[:space:]]*$1=" "$ENV_FILE" | tail -n1 | cut -d= -f2- | tr -d '\r' || true; }
set_env() {
  local key="$1" value="$2" tmp
  touch "$ENV_FILE"
  tmp="$(mktemp)"
  awk -v k="$key" -v v="$value" -F= '
    BEGIN { done = 0 }
    $0 ~ "^[[:space:]]*" k "=" { if (!done) { print k "=" v; done = 1 } ; next }
    { print }
    END { if (!done) print k "=" v }
  ' "$ENV_FILE" > "$tmp"
  cat "$tmp" > "$ENV_FILE" && rm -f "$tmp"
}

lan_ip() {
  local ip=""
  if command -v hostname >/dev/null && hostname -I >/dev/null 2>&1; then
    ip="$(hostname -I | tr ' ' '\n' | grep -Ev '^(127\.|169\.254\.|172\.1[7-9]\.|172\.2[0-9]\.|172\.3[01]\.)' | grep -E '^[0-9.]+$' | head -n1)"
  fi
  [[ -z "$ip" ]] && command -v ipconfig >/dev/null && ip="$(ipconfig getifaddr en0 2>/dev/null || true)"
  echo "${ip:-$(hostname)}"
}

compose() {
  local files=(-f "$DEPLOY_DIR/docker-compose.yml")
  [[ -n "$(get_env SITE_DOMAIN)" ]] && files+=(-f "$DEPLOY_DIR/docker-compose.https.yml")
  # No compose command reads the terminal: `exec` would otherwise swallow input meant for a prompt
  (cd "$DEPLOY_DIR" && docker compose --env-file "$ENV_FILE" "${files[@]}" "$@" </dev/null)
}

# docker compose cp, quiet unless it fails
compose_cp() {
  local out
  out="$(compose cp "$1" "$2" 2>&1)" || { printf '%s\n' "$out" >&2; return 1; }
}

check_docker() {
  command -v docker >/dev/null || die "Docker is not installed (https://docs.docker.com/engine/install/)."
  docker info >/dev/null 2>&1 || die "Docker is not running (or this user can't access it - try sudo or add yourself to the docker group)."
  docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is required."
}

init_config() {
  if [[ ! -f "$ENV_FILE" ]]; then
    step "Creating deploy/.env"
    cp "$DEPLOY_DIR/.env.example" "$ENV_FILE"
    chmod 600 "$ENV_FILE"
  fi
  if [[ -z "$(get_env JWT_SECRET)" ]]; then
    step "Generating a random JWT secret"
    set_env JWT_SECRET "$(openssl rand -hex 48 2>/dev/null || head -c 48 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  fi
  [[ $LAN_ONLY -eq 1 ]] && set_env SITE_DOMAIN ""
  if [[ -n "$DOMAIN" ]]; then
    DOMAIN="$(echo "$DOMAIN" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#/.*$##')"
    [[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || die "'$DOMAIN' is not a valid domain name"
    set_env SITE_DOMAIN "$DOMAIN"
  fi
  [[ -n "$PORT" ]] && set_env WEB_PORT "$PORT"
  [[ -z "$(get_env WEB_PORT)" ]] && set_env WEB_PORT 8080

  local site web_port
  site="$(get_env SITE_DOMAIN)"
  web_port="$(get_env WEB_PORT)"
  if [[ -n "$site" ]]; then
    set_env WEB_BIND 127.0.0.1
    set_env TRUST_PROXY 2
    set_env WEBAUTHN_RP_ID "$site"
    set_env WEBAUTHN_ORIGINS "https://$site"
  else
    set_env WEB_BIND 0.0.0.0
    set_env TRUST_PROXY 1
    set_env WEBAUTHN_RP_ID localhost
    set_env WEBAUTHN_ORIGINS "http://localhost:$web_port"
  fi
}

# ---------------------------------------------------------------- backup / restore
DB_NAME="lagoon440"            # database in MONGODB_URI (docker-compose.yml)
CONTAINER_TMP="/tmp/sailing-ai-backup.archive.gz"

require_mongo_running() {
  [[ -f "$ENV_FILE" ]] || die "deploy/.env not found. Start the server first: $0 start"
  compose ps --status running --services 2>/dev/null | grep -qx mongo ||
    die "The database container is not running. Start the server first: $0 start"
}

# Checks an archive inside the mongo container: mongorestore reads all of it without writing.
verify_archive_in_container() {
  compose exec -T mongo mongorestore --quiet --archive="$1" --gzip --nsInclude="$DB_NAME.*" --dryRun >/dev/null
}

do_backup() {
  require_mongo_running
  [[ -z "$KEEP" || "$KEEP" =~ ^[1-9][0-9]*$ ]] || die "--keep must be a whole number of 1 or more"
  mkdir -p "$BACKUP_DIR"
  chmod 700 "$BACKUP_DIR"
  local name="sailing-ai-$(date -u +%Y%m%d-%H%M%S).archive.gz"
  # One backup per second at most, so a name is never reused (e.g. the safety backup of a restore)
  while [[ -e "$BACKUP_DIR/$name" ]]; do sleep 1; name="sailing-ai-$(date -u +%Y%m%d-%H%M%S).archive.gz"; done
  local target="$BACKUP_DIR/$name" partial="$BACKUP_DIR/.$name.partial"
  step "Backing up database '$DB_NAME'"
  compose exec -T mongo rm -f "$CONTAINER_TMP"
  if ! compose exec -T mongo mongodump --quiet --db="$DB_NAME" --archive="$CONTAINER_TMP" --gzip; then
    compose exec -T mongo rm -f "$CONTAINER_TMP" || true
    die "mongodump failed; no backup was written"
  fi
  if ! verify_archive_in_container "$CONTAINER_TMP"; then
    compose exec -T mongo rm -f "$CONTAINER_TMP" || true
    die "The new backup could not be read back; no backup was written"
  fi
  if ! (umask 077 && compose_cp "mongo:$CONTAINER_TMP" "$partial"); then
    rm -f "$partial"; compose exec -T mongo rm -f "$CONTAINER_TMP" || true
    die "Could not copy the backup out of the database container; no backup was written"
  fi
  compose exec -T mongo rm -f "$CONTAINER_TMP" || true
  if [[ ! -s "$partial" ]]; then rm -f "$partial"; die "The backup file is empty; no backup was written"; fi
  chmod 600 "$partial"
  mv "$partial" "$target"
  note "Saved $target ($(du -h "$target" | cut -f1))"
  note "Keep a copy off this machine (another disk or cloud storage)."
  if [[ -n "$KEEP" ]]; then
    local old
    old="$(ls -1 "$BACKUP_DIR" | grep -E '^sailing-ai-[0-9]{8}-[0-9]{6}\.archive\.gz$' | sort -r | tail -n +"$((KEEP + 1))" || true)"
    for f in $old; do rm -f "$BACKUP_DIR/$f"; note "Removed old backup $f (--keep $KEEP)"; done
  fi
  LAST_BACKUP="$target"
}

do_restore() {
  [[ -n "$RESTORE_FILE" ]] || die "Name the backup to restore: $0 restore deploy/backups/<file>.archive.gz"
  [[ -s "$RESTORE_FILE" ]] || die "Backup file not found or empty: $RESTORE_FILE"
  require_mongo_running
  step "Checking $RESTORE_FILE"
  compose_cp "$RESTORE_FILE" "mongo:$CONTAINER_TMP" || die "Could not copy $RESTORE_FILE into the database container"

  if ! verify_archive_in_container "$CONTAINER_TMP"; then
    compose exec -T mongo rm -f "$CONTAINER_TMP" || true
    die "$RESTORE_FILE is not a readable Sailing AI backup; nothing was changed"
  fi
  echo
  printf '\033[1;33m  This replaces ALL accounts, routes, polars and history with the backup.\033[0m\n'
  if [[ $ASSUME_YES -ne 1 ]]; then
    local answer=""
    read -r -p "  Type 'restore' to continue: " answer || true
    if [[ "$answer" != "restore" ]]; then
      compose exec -T mongo rm -f "$CONTAINER_TMP" || true
      die "Restore cancelled; nothing was changed"
    fi
  fi
  # Safety copy of the current data, so the restore itself can be undone.
  local upload="/tmp/sailing-ai-restore.archive.gz"
  compose exec -T mongo mv -f "$CONTAINER_TMP" "$upload"
  KEEP="" do_backup
  note "Safety backup of the current data: $LAST_BACKUP"
  step "Stopping the API during the restore"
  compose stop api >/dev/null
  step "Restoring database '$DB_NAME'"
  if ! compose exec -T mongo mongorestore --quiet --archive="$upload" --gzip --nsInclude="$DB_NAME.*" --drop; then
    compose exec -T mongo rm -f "$upload" || true
    compose start api >/dev/null || true
    die "mongorestore failed. Undo with: $0 restore $LAST_BACKUP"
  fi
  compose exec -T mongo rm -f "$upload" || true
  compose start api >/dev/null
  if wait_healthy; then note "Restored from $RESTORE_FILE"; else die "Restored, but the API did not report healthy; check: $0 logs"; fi
}

wait_healthy() {
  local port; port="$(get_env WEB_PORT)"
  step "Waiting for the server to become healthy"
  for _ in $(seq 1 90); do
    if curl -fsS "http://127.0.0.1:$port/api/health" 2>/dev/null | grep -q '"status":"healthy"'; then return 0; fi
    sleep 2
  done
  return 1
}

show_access() {
  local site port ip
  site="$(get_env SITE_DOMAIN)"; port="$(get_env WEB_PORT)"
  echo
  printf '\033[1;32m  Sailing AI server is running\033[0m\n'
  echo "  ---------------------------------------------------------------"
  if [[ -n "$site" ]]; then
    echo "  Share with users (web):     https://$site"
    echo "  Phone app API URL:          https://$site/api"
    echo "  Passkeys:                   enabled for all users"
    note "If https://$site doesn't load yet, check DNS and that ports 80/443 reach this machine."
  else
    ip="$(lan_ip)"
    echo "  Share with users (web):     http://$ip:$port"
    echo "  On this machine:            http://localhost:$port"
    echo "  Phone app API URL:          http://$ip:$port/api"
    echo "  Passkeys:                   only at http://localhost:$port on this machine"
    note "Other users: email + password sign-in (12+ character passwords)."
    note "Can't connect from another device? Allow TCP $port in the firewall (e.g. sudo ufw allow $port/tcp)."
    note "For internet access and passkeys for everyone: $0 start --domain <your-domain>"
  fi
  echo "  Stop:                       $0 stop"
  echo "  ---------------------------------------------------------------"
}

check_docker
case "$ACTION" in
  start|update)
    init_config
    step "Starting Sailing AI ($([[ -n "$(get_env SITE_DOMAIN)" ]] && echo 'HTTPS mode' || echo 'LAN mode')) - the first build takes several minutes"
    compose up -d --build --remove-orphans
    if wait_healthy; then show_access; else
      echo "Server did not report healthy in time. Recent logs:" >&2
      compose logs --tail 60 api
      exit 1
    fi
    ;;
  restart)
    compose restart
    wait_healthy && show_access
    ;;
  stop)
    step "Stopping Sailing AI (accounts, routes and other data are kept)"
    compose down
    ;;
  status)
    compose ps
    if curl -fsS "http://127.0.0.1:$(get_env WEB_PORT)/api/health"; then echo; show_access; else echo "Server is not responding." >&2; fi
    ;;
  logs)
    compose logs -f --tail 100
    ;;
  backup)
    do_backup
    ;;
  restore)
    do_restore
    ;;
  *) die "Unknown action '$ACTION' (start|stop|restart|status|logs|update|backup|restore)" ;;
esac
