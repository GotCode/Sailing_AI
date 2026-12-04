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
#
# LAN mode : users on the same network open http://<server-ip>:8080. Password sign-in works for
#            everyone; passkeys only on the server itself (browsers require HTTPS or localhost).
# HTTPS    : https://<domain> with a free Let's Encrypt certificate. Needs DNS pointing at this
#            machine and ports 80/443 reachable. Passkeys and phone apps work from anywhere.
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$DEPLOY_DIR/.env"
ACTION="${1:-start}"
[[ $# -gt 0 ]] && shift
DOMAIN=""
LAN_ONLY=0
PORT=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2 ;;
    --lan-only) LAN_ONLY=1; shift ;;
    --port) PORT="$2"; shift 2 ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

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
  (cd "$DEPLOY_DIR" && docker compose --env-file "$ENV_FILE" "${files[@]}" "$@")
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
  *) die "Unknown action '$ACTION' (start|stop|restart|status|logs|update)" ;;
esac
