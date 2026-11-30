#!/usr/bin/env bash
# Free local Android build (no Expo/Google account): APK for one app variant, installable on any Android phone.
# Usage: pnpm android:apk <customer|desk|owner|dev> [api-url]   e.g. pnpm android:apk desk https://api.example.com
# Without an api-url the app asks for the server address on first launch and saves it on the phone.
# Needs: JDK 17+, Android SDK (platform 36, build-tools 36.0.0, NDK 27.1.12297006) in $ANDROID_HOME.
# Output: dist/android/dske-<variant>-<date>.apk  (signed with the standard debug key: for testing, not for the store)
set -euo pipefail
VARIANT="${1:-customer}"; API="${2:-${EXPO_PUBLIC_API_BASE_URL:-}}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; cd "$ROOT"
export ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}" ANDROID_SDK_ROOT="${ANDROID_HOME:-/opt/android-sdk}"
export APP_VARIANT="$VARIANT" NODE_ENV=production EXPO_PUBLIC_API_BASE_URL="$API" CI=1
# Build number = minutes since 2026-01-01 UTC: always higher than the last build, so a new APK installs over the old
# one (same debug key) and keeps the phone's sign-in and server address.
export APP_BUILD_NUMBER="${APP_BUILD_NUMBER:-$(( ($(date -u +%s) - 1767225600) / 60 ))}"
cp package.json "$ROOT/.package.json.bak"   # expo prebuild rewrites the android/ios scripts; keep ours
npx expo prebuild --platform android --clean --no-install >/dev/null
mv -f "$ROOT/.package.json.bak" package.json
(cd android && ./gradlew assembleRelease -I "$ROOT/scripts/android/maven-central-mirror.gradle" \
  -PreactNativeArchitectures="${ABIS:-arm64-v8a}" --no-daemon --console=plain -q)
BUILT=android/app/build/outputs/apk/release/app-release.apk
node scripts/android/check-permissions.mjs "$BUILT" "$VARIANT"   # stops here if the app asks for anything it does not use
# The barcode scanner (Google ML Kit) belongs in the apps that may use the camera, and only there.
SCANNER=$( (unzip -l "$BUILT" | grep -c "libbarhopper") || true)
case "$VARIANT" in
  desk|owner) [ "$SCANNER" -gt 0 ] || { echo "The $VARIANT app is missing the barcode scanner it needs"; exit 1; } ;;
  *) [ "$SCANNER" -eq 0 ] || { echo "The $VARIANT app carries a barcode scanner it can never use"; exit 1; } ;;
esac
# Our expo-print fix (patches/, expo/expo#52422) must be compiled in. Expo links a prebuilt copy of the library unless
# package.json lists it under expo.autolinking.android.buildFromSource, and that copy would silently drop the fix.
MAP=android/app/build/outputs/mapping/release/mapping.txt
if ! { [ -f "$MAP" ] && grep -q activeRenderTasks "$MAP"; } && ! grep -aq activeRenderTasks <(unzip -p "$BUILT" 'classes*.dex'); then
  echo "The expo-print fix is not in this APK (see package.json expo.autolinking.android.buildFromSource)"; exit 1
fi
mkdir -p dist/android
OUT="dist/android/dske-$VARIANT-$(date +%Y%m%d-%H%M).apk"
cp "$BUILT" "$OUT"
# R8 renames code in release builds: keep the mapping that turns a phone's crash report back into real names.
[ -f "$MAP" ] && cp "$MAP" "${OUT%.apk}.mapping.txt"
"$ANDROID_HOME/build-tools/36.0.0/aapt2" dump badging "$OUT" | grep -E "^package:|^application-label:" | sed "s/ platformBuild.*//"
echo "APK: $OUT ($(du -h "$OUT" | cut -f1)) — server: ${API:-asked on first launch}"
