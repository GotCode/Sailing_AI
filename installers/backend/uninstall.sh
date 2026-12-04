#!/usr/bin/env bash
# Removes the Sailing AI backend systemd service. Data in MongoDB is NOT touched.
# Usage: sudo ./installers/backend/uninstall.sh [--prefix /opt/sailing-ai] [--purge]
#   --purge  also deletes the install directory, including the .env file with secrets
set -euo pipefail
PREFIX="/opt/sailing-ai"
PURGE=0
SERVICE_NAME="sailing-ai-api"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --prefix) PREFIX="$2"; shift 2 ;;
    --purge) PURGE=1; shift ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done
[[ $EUID -eq 0 ]] || { echo "Run as root (sudo)." >&2; exit 1; }

systemctl disable --now "$SERVICE_NAME" 2>/dev/null || true
rm -f "/etc/systemd/system/$SERVICE_NAME.service"
systemctl daemon-reload

if [[ $PURGE -eq 1 ]]; then
  read -r -p "Delete $PREFIX including its .env secrets? [y/N] " answer
  [[ "$answer" =~ ^[Yy]$ ]] && rm -rf -- "$PREFIX" && echo "Removed $PREFIX"
else
  echo "Service removed. Files kept in $PREFIX (use --purge to delete)."
fi
