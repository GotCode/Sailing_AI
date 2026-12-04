#!/usr/bin/env bash
# Builds the Sailing AI web front-end.
#
#   ./installers/frontend/build-web.sh              -> static site in dist-web/ (host anywhere)
#   ./installers/frontend/build-web.sh --docker     -> nginx image "sailing-ai-web" (proxies /api to "api")
#
# Configuration comes from environment variables or a root .env file:
#   EXPO_PUBLIC_API_URL, EXPO_PUBLIC_GOOGLE_MAPS_API_KEY, EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID,
#   EXPO_PUBLIC_DEMO_MODE (defaults to false for builds)
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

export EXPO_PUBLIC_DEMO_MODE="${EXPO_PUBLIC_DEMO_MODE:-false}"

if [[ "${1:-}" == "--docker" ]]; then
  command -v docker >/dev/null || { echo "Docker is required for --docker" >&2; exit 1; }
  docker build -f deploy/web.Dockerfile \
    --build-arg EXPO_PUBLIC_API_URL="${EXPO_PUBLIC_API_URL:-/api}" \
    --build-arg EXPO_PUBLIC_DEMO_MODE="$EXPO_PUBLIC_DEMO_MODE" \
    --build-arg EXPO_PUBLIC_GOOGLE_MAPS_API_KEY="${EXPO_PUBLIC_GOOGLE_MAPS_API_KEY:-}" \
    --build-arg EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID="${EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID:-}" \
    -t sailing-ai-web:latest .
  echo "Built image sailing-ai-web:latest (run the full stack with: cd deploy && docker compose up -d)"
  exit 0
fi

command -v node >/dev/null || { echo "Node.js 22.13+ is required (https://nodejs.org)" >&2; exit 1; }
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' || { echo "Node.js 22.13+ is required (found $(node -v))" >&2; exit 1; }
if [[ -z "${EXPO_PUBLIC_GOOGLE_MAPS_API_KEY:-}" ]] && ! grep -qs '^EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=.' .env; then
  echo "Note: no EXPO_PUBLIC_GOOGLE_MAPS_API_KEY - the web app will use the offline route chart."
fi

npm ci --legacy-peer-deps --no-audit --no-fund || npm install --legacy-peer-deps --no-audit --no-fund
npx expo export --platform web --output-dir dist-web
echo "Web build ready in $REPO_ROOT/dist-web - serve it with any static host (SPA fallback to index.html)."
