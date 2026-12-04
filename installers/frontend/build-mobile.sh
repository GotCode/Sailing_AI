#!/usr/bin/env bash
# Builds installable mobile apps with EAS Build (Expo Application Services).
#
#   ./installers/frontend/build-mobile.sh android-apk   # sideloadable .apk for testers
#   ./installers/frontend/build-mobile.sh android       # Play Store .aab
#   ./installers/frontend/build-mobile.sh ios           # App Store / TestFlight .ipa
#   ./installers/frontend/build-mobile.sh dev           # development client (both platforms)
#
# One-time setup:
#   npm install -g eas-cli && eas login && eas init
#   eas env:create --environment production --name EXPO_PUBLIC_API_URL --value https://api.example.com/api --visibility plaintext
#   eas env:create --environment production --name GOOGLE_MAPS_ANDROID_API_KEY --value <key> --visibility secret
#   eas env:create --environment production --name GOOGLE_MAPS_IOS_API_KEY --value <key> --visibility secret
#   (repeat for the "preview" environment)
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

command -v eas >/dev/null || { echo "Install EAS CLI first: npm install -g eas-cli" >&2; exit 1; }
eas whoami >/dev/null 2>&1 || { echo "Log in first: eas login" >&2; exit 1; }

case "${1:-}" in
  android-apk) eas build --platform android --profile preview ;;
  android)     eas build --platform android --profile production ;;
  ios)         eas build --platform ios --profile production ;;
  dev)         eas build --platform all --profile development ;;
  *) sed -n '2,15p' "$0"; exit 2 ;;
esac
