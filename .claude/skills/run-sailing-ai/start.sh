#!/usr/bin/env bash
# Start MongoDB (Docker), the backend API (:3000) and the Expo web app (:8081)
# in the background. Run from the repo root. Logs go to $LOG_DIR (default .run-logs/).
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
LOG_DIR="${LOG_DIR:-$PWD/.run-logs}"; mkdir -p "$LOG_DIR"

# 1. Docker daemon (cloud containers don't start it automatically)
if ! docker info >/dev/null 2>&1; then
  (dockerd >"$LOG_DIR/dockerd.log" 2>&1 &)
  for i in $(seq 1 30); do docker info >/dev/null 2>&1 && break; sleep 1; done
fi

# 2. MongoDB 7 on :27017 (fastdl.mongodb.org is blocked here; Docker Hub is not)
if ! docker ps --format '{{.Names}}' | grep -qx sailing-mongo; then
  docker rm -f sailing-mongo >/dev/null 2>&1 || true
  docker run -d --name sailing-mongo -p 27017:27017 mongo:7 >/dev/null
fi

# 3. Backend. No backend/.env is committed, so pass local-only settings explicitly.
if ! curl -sf localhost:3000/api/health >/dev/null; then
  (cd backend && PORT=3000 NODE_ENV=development \
    MONGODB_URI=mongodb://localhost:27017/lagoon440 \
    JWT_SECRET=local-dev-only-secret \
    nohup npm run dev >"$LOG_DIR/backend.log" 2>&1 &)
fi
for i in $(seq 1 60); do curl -sf localhost:3000/api/health >/dev/null && break; sleep 2; done
curl -sf localhost:3000/api/health || { echo "backend failed; see $LOG_DIR/backend.log"; exit 1; }
echo

# 4. Expo web. Not `npm run web`: that script calls xdg-open, which fails headless.
# Don't set CI=1: it turns off Metro's file watcher, so source edits never reach the bundle.
# </dev/null keeps Expo non-interactive without CI mode.
if ! curl -sf -o /dev/null localhost:8081; then
  BROWSER=none nohup npx expo start --web --port 8081 </dev/null >"$LOG_DIR/web.log" 2>&1 &
fi
for i in $(seq 1 90); do curl -sf -o /dev/null localhost:8081 && break; sleep 2; done
curl -sf -o /dev/null localhost:8081 || { echo "web failed; see $LOG_DIR/web.log"; exit 1; }
echo "web ready on http://localhost:8081 (logs: $LOG_DIR)"
