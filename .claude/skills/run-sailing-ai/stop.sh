#!/usr/bin/env bash
# Stop the web app, backend and MongoDB container started by start.sh.
pkill -f 'expo start --web' || true
pkill -f 'ts-node-dev.*src/index.ts' || true
docker rm -f sailing-mongo >/dev/null 2>&1 || true
echo stopped
