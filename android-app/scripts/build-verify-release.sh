#!/usr/bin/env bash
set -euo pipefail

# DABERHA AI Android 1.0.4 — Local / External Host Build & Verification Script
# Requires: JDK 17 (java, keytool), Gradle 8.9+ (or initialized ./gradlew), Android SDK 35 (aapt2, apksigner)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ANDROID_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
APP_URL="${DABERHA_APP_URL:-https://daberha-ai.ai.studio/}"
VERSION_NAME="${APP_VERSION_NAME:-1.0.4}"
VERSION_CODE="${APP_VERSION_CODE:-5}"

echo "=== DABERHA AI Android ${VERSION_NAME} (versionCode=${VERSION_CODE}) Build & Verification ==="

for cmd in java keytool; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: Missing required JDK 17 tool: $cmd" >&2
    exit 1
  fi
done

if [ -x "${ANDROID_DIR}/gradlew" ]; then
  GRADLE_CMD="${ANDROID_DIR}/gradlew"
elif command -v gradle >/dev/null 2>&1; then
  GRADLE_CMD="gradle"
else
  echo "ERROR: Neither ./gradlew nor system gradle is installed. Install Gradle 8.9+ or run 'gradle wrapper --gradle-version 8.9'." >&2
  exit 1
fi

SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
if [ -z "$SDK_ROOT" ] || [ ! -d "$SDK_ROOT" ]; then
  echo "ERROR: ANDROID_SDK_ROOT / ANDROID_HOME is not set to a valid Android SDK directory." >&2
  exit 1
fi

BUILD_TOOLS_DIR="$(ls -d "${SDK_ROOT}/build-tools/"* 2>/dev/null | sort -V | tail -n 1 || true)"
if [ -z "$BUILD_TOOLS_DIR" ] || [ ! -x "${BUILD_TOOLS_DIR}/apksigner" ] || [ ! -x "${BUILD_TOOLS_DIR}/aapt2" ]; then
  echo "ERROR: Android Build-Tools (apksigner & aapt2) not found under ${SDK_ROOT}/build-tools/." >&2
  exit 1
fi

cd "$ANDROID_DIR"

echo "--- 1. Running Kotlin Unit Tests ---"
"$GRADLE_CMD" :app:testDebugUnitTest :app:testReleaseUnitTest \
  -PDABERHA_APP_URL="$APP_URL" \
  -PAPP_VERSION_NAME="$VERSION_NAME" \
  -PAPP_VERSION_CODE="$VERSION_CODE"

echo "--- 2. Building Debug APK ---"
"$GRADLE_CMD" :app:assembleDebug \
  -PDABERHA_APP_URL="$APP_URL" \
  -PAPP_VERSION_NAME="$VERSION_NAME" \
  -PAPP_VERSION_CODE="$VERSION_CODE"

DEBUG_APK="${ANDROID_DIR}/app/build/outputs/apk/debug/app-debug.apk"
echo "Debug APK built: ${DEBUG_APK}"
sha256sum "$DEBUG_APK"
echo "Debug Certificate SHA-256 (for testing App Links on debug builds):"
"${BUILD_TOOLS_DIR}/apksigner" verify --print-certs "$DEBUG_APK" | grep "SHA-256" || true

if [ -z "${ANDROID_KEYSTORE_PATH:-}" ] || [ -z "${ANDROID_KEYSTORE_PASSWORD:-}" ] || [ -z "${ANDROID_KEY_ALIAS:-}" ] || [ -z "${ANDROID_KEY_PASSWORD:-}" ]; then
  echo ""
  echo "STOP: Release signing environment variables are not set."
  echo "Set ANDROID_KEYSTORE_PATH, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, and ANDROID_KEY_PASSWORD to build a signed Release APK."
  exit 0
fi

echo "--- 3. Building Signed Release APK ---"
"$GRADLE_CMD" :app:assembleRelease \
  -PDABERHA_APP_URL="$APP_URL" \
  -PAPP_VERSION_NAME="$VERSION_NAME" \
  -PAPP_VERSION_CODE="$VERSION_CODE"

RELEASE_APK="${ANDROID_DIR}/app/build/outputs/apk/release/app-release.apk"
if [ ! -f "$RELEASE_APK" ]; then
  echo "ERROR: Expected signed APK not found at ${RELEASE_APK}" >&2
  exit 1
fi

echo "--- 4. Verifying Release Signature, Package ID, Version & Checksum ---"
SIGN_OUT="$("${BUILD_TOOLS_DIR}/apksigner" verify --verbose --print-certs "$RELEASE_APK")"
echo "$SIGN_OUT"
if echo "$SIGN_OUT" | grep -qi "CN=Android Debug"; then
  echo "ERROR: Refusing Debug-signed APK as Release!" >&2
  exit 1
fi

BADGING="$("${BUILD_TOOLS_DIR}/aapt2" dump badging "$RELEASE_APK")"
echo "$BADGING" | grep -E "package:|sdkVersion:|targetSdkVersion:"
echo "$BADGING" | grep -q "name='ai.daberha.android'" || { echo "ERROR: Package ID mismatch" >&2; exit 1; }
echo "$BADGING" | grep -q "versionName='${VERSION_NAME}'" || { echo "ERROR: versionName mismatch" >&2; exit 1; }
echo "$BADGING" | grep -q "versionCode='${VERSION_CODE}'" || { echo "ERROR: versionCode mismatch" >&2; exit 1; }

FILE_SIZE=$(wc -c < "$RELEASE_APK" | tr -d ' ')
FILE_SHA256=$(sha256sum "$RELEASE_APK" | awk '{print $1}')
RAW_CERT_SHA=$(echo "$SIGN_OUT" | grep -m1 "certificate SHA-256 digest:" | awk '{print $NF}' | tr '[:lower:]' '[:upper:]')
CERT_SHA_COLON=$(echo "$RAW_CERT_SHA" | sed 's/../&:/g;s/:$//')

NAMED_DIR="${ANDROID_DIR}/dist-artifacts"
mkdir -p "$NAMED_DIR"
NAMED_APK="${NAMED_DIR}/DABERHA_AI_${VERSION_NAME}.apk"
cp "$RELEASE_APK" "$NAMED_APK"
echo "${FILE_SHA256}  DABERHA_AI_${VERSION_NAME}.apk" > "${NAMED_DIR}/DABERHA_AI_${VERSION_NAME}.apk.sha256"

echo ""
echo "=== VERIFIED RELEASE READY FOR REAL-DEVICE TESTING ==="
echo "Release Name:     DABERHA AI Android ${VERSION_NAME}"
echo "APK Path:         ${NAMED_APK}"
echo "Package ID:       ai.daberha.android"
echo "Version:          ${VERSION_NAME} (versionCode=${VERSION_CODE})"
echo "File Size:        ${FILE_SIZE} bytes"
echo "APK SHA-256:      ${FILE_SHA256}"
echo "Cert SHA-256:     ${CERT_SHA_COLON}"
echo ""
echo "Next steps:"
echo "  1. Install on a real Android phone over 1.0.3: adb install -r \"${NAMED_APK}\""
echo "  2. Set ANDROID_APP_SHA256_FINGERPRINT=\"${CERT_SHA_COLON}\" on server & verify /.well-known/assetlinks.json"
echo "  3. Complete all real-device camera & login tests before publishing."
