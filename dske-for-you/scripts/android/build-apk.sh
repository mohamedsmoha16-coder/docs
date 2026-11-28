#!/usr/bin/env bash
# Free local Android build (no Expo/Google account): APK for one app variant, installable on any Android phone.
# Usage: pnpm android:apk <customer|desk|owner> <api-url>     e.g. pnpm android:apk desk https://api.example.com
# Needs: JDK 17+, Android SDK (platform 36, build-tools 36.0.0, NDK 27.1.12297006) in $ANDROID_HOME.
# Output: dist/android/dske-<variant>-<date>.apk  (signed with the standard debug key: for testing, not for the store)
set -euo pipefail
VARIANT="${1:-customer}"; API="${2:-${EXPO_PUBLIC_API_BASE_URL:-}}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; cd "$ROOT"
[ -n "$API" ] || { echo "Give the server address the phones will use, e.g. https://api.example.com or http://192.168.1.20:3000"; exit 2; }
export ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}" ANDROID_SDK_ROOT="${ANDROID_HOME:-/opt/android-sdk}"
export APP_VARIANT="$VARIANT" NODE_ENV=production EXPO_PUBLIC_API_BASE_URL="$API" CI=1
cp package.json "$ROOT/.package.json.bak"   # expo prebuild rewrites the android/ios scripts; keep ours
npx expo prebuild --platform android --clean --no-install >/dev/null
mv -f "$ROOT/.package.json.bak" package.json
(cd android && ./gradlew assembleRelease -I "$ROOT/scripts/android/maven-central-mirror.gradle" \
  -PreactNativeArchitectures="${ABIS:-arm64-v8a}" --no-daemon --console=plain -q)
mkdir -p dist/android
OUT="dist/android/dske-$VARIANT-$(date +%Y%m%d-%H%M).apk"
cp android/app/build/outputs/apk/release/app-release.apk "$OUT"
"$ANDROID_HOME/build-tools/36.0.0/aapt2" dump badging "$OUT" | grep -E "^package:|^application-label:" | sed "s/ platformBuild.*//"
echo "APK: $OUT ($(du -h "$OUT" | cut -f1)) — server: $API"
