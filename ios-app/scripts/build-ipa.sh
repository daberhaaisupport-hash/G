#!/usr/bin/env bash
set -euo pipefail

# DABERHA AI iOS — Release Archive, Signed IPA Export & Cryptographic Verification Script
# Requires macOS with Xcode 15+ and valid Apple Distribution certificate + Provisioning Profile.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
IOS_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
PROJECT_PATH="$IOS_ROOT/DABERHA-AI.xcodeproj"
SCHEME="DABERHA-AI"
EXPORT_METHOD="${EXPORT_METHOD:-ad-hoc}" # ad-hoc | app-store-connect | enterprise
MARKETING_VERSION="${MARKETING_VERSION:-1.0.1}"
BUILD_NUMBER="${BUILD_NUMBER:-2}"
APPLE_TEAM_ID="${APPLE_TEAM_ID:-}"
PROVISIONING_PROFILE_NAME="${PROVISIONING_PROFILE_NAME:-}"
PROVISIONING_PROFILE_UUID="${PROVISIONING_PROFILE_UUID:-}"
SIGNING_IDENTITY="${SIGNING_IDENTITY:-Apple Distribution}"
OUT_DIR="${OUT_DIR:-$IOS_ROOT/dist-artifacts}"
BUILD_DIR="$IOS_ROOT/build"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "ERROR: Building an iOS IPA requires macOS with Xcode installed (detected $(uname -s))." >&2
  echo "Use GitHub Actions workflow (.github/workflows/build-ios-ipa.yml) on a macOS runner." >&2
  exit 1
fi

if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "ERROR: xcodebuild not found. Install Xcode and run 'sudo xcode-select -s /Applications/Xcode.app'." >&2
  exit 1
fi

if [ -z "$APPLE_TEAM_ID" ] || [ -z "$PROVISIONING_PROFILE_NAME" ]; then
  echo "ERROR: APPLE_TEAM_ID and PROVISIONING_PROFILE_NAME must be set for signed Release builds." >&2
  exit 1
fi

case "$EXPORT_METHOD" in
  app-store-connect) TEMPLATE="$IOS_ROOT/ExportOptions/ExportOptions-AppStore.plist" ;;
  ad-hoc) TEMPLATE="$IOS_ROOT/ExportOptions/ExportOptions-AdHoc.plist" ;;
  enterprise) TEMPLATE="$IOS_ROOT/ExportOptions/ExportOptions-Enterprise.plist" ;;
  *)
    echo "ERROR: Unsupported EXPORT_METHOD='$EXPORT_METHOD' (use ad-hoc, app-store-connect, or enterprise)." >&2
    exit 1
    ;;
esac

rm -rf "$BUILD_DIR" "$OUT_DIR"
mkdir -p "$BUILD_DIR" "$OUT_DIR"

EXPORT_PLIST="$BUILD_DIR/ExportOptions.plist"
cp "$TEMPLATE" "$EXPORT_PLIST"
/usr/libexec/PlistBuddy -c "Set :teamID ${APPLE_TEAM_ID}" "$EXPORT_PLIST"
/usr/libexec/PlistBuddy -c "Set :signingCertificate ${SIGNING_IDENTITY}" "$EXPORT_PLIST"
/usr/libexec/PlistBuddy -c "Set :provisioningProfiles:ai.daberha.ios ${PROVISIONING_PROFILE_NAME}" "$EXPORT_PLIST"

ARCHIVE_PATH="$BUILD_DIR/DABERHA-AI.xcarchive"
EXPORT_DIR="$BUILD_DIR/export"

echo "==> Archiving DABERHA AI iOS v${MARKETING_VERSION} (build ${BUILD_NUMBER})..."
ARCHIVE_ARGS=(
  -project "$PROJECT_PATH"
  -scheme "$SCHEME"
  -configuration Release
  -destination "generic/platform=iOS"
  -archivePath "$ARCHIVE_PATH"
  MARKETING_VERSION="$MARKETING_VERSION"
  CURRENT_PROJECT_VERSION="$BUILD_NUMBER"
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID"
  CODE_SIGN_STYLE=Manual
  CODE_SIGN_IDENTITY="$SIGNING_IDENTITY"
  PROVISIONING_PROFILE_SPECIFIER="$PROVISIONING_PROFILE_NAME"
)
if [ -n "$PROVISIONING_PROFILE_UUID" ]; then
  ARCHIVE_ARGS+=(PROVISIONING_PROFILE="$PROVISIONING_PROFILE_UUID")
fi

xcodebuild clean archive "${ARCHIVE_ARGS[@]}"

echo "==> Exporting signed IPA (${EXPORT_METHOD})..."
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE_PATH" \
  -exportPath "$EXPORT_DIR" \
  -exportOptionsPlist "$EXPORT_PLIST"

RAW_IPA="$(find "$EXPORT_DIR" -maxdepth 1 -name '*.ipa' | head -n 1)"
if [ -z "$RAW_IPA" ] || [ ! -f "$RAW_IPA" ]; then
  echo "ERROR: Export succeeded but no .ipa artifact was found in $EXPORT_DIR" >&2
  exit 1
fi

FINAL_IPA="$OUT_DIR/DABERHA-AI.ipa"
cp "$RAW_IPA" "$FINAL_IPA"

echo "==> Verifying IPA payload, signing artifacts, Apple signature, Bundle ID, Version, Build & MinimumOS..."
VERIFY_DIR="$BUILD_DIR/verify-ipa"
mkdir -p "$VERIFY_DIR"
unzip -q "$FINAL_IPA" -d "$VERIFY_DIR"
APP_BUNDLE="$(find "$VERIFY_DIR/Payload" -maxdepth 1 -name '*.app' | head -n 1)"
if [ -z "$APP_BUNDLE" ]; then
  echo "ERROR: Invalid IPA structure (missing Payload/*.app)" >&2
  exit 1
fi

[ -f "$APP_BUNDLE/_CodeSignature/CodeResources" ] || { echo "ERROR: Missing _CodeSignature/CodeResources in app bundle" >&2; exit 1; }
[ -f "$APP_BUNDLE/embedded.mobileprovision" ] || { echo "ERROR: Missing embedded.mobileprovision in app bundle" >&2; exit 1; }
[ -f "$APP_BUNDLE/Info.plist" ] || { echo "ERROR: Missing Info.plist in app bundle" >&2; exit 1; }

EXEC_NAME="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$APP_BUNDLE/Info.plist")"
[ -n "$EXEC_NAME" ] && [ -f "$APP_BUNDLE/$EXEC_NAME" ] || { echo "ERROR: Missing app executable ($EXEC_NAME)" >&2; exit 1; }

codesign --verify --deep --strict --verbose=4 "$APP_BUNDLE" 2>&1 | tee "$OUT_DIR/codesign-verification.txt"
codesign -dv --verbose=4 "$APP_BUNDLE" 2>&1 | tee -a "$OUT_DIR/codesign-verification.txt"

ACTUAL_BUNDLE_ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP_BUNDLE/Info.plist")"
ACTUAL_VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP_BUNDLE/Info.plist")"
ACTUAL_BUILD="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$APP_BUNDLE/Info.plist")"
ACTUAL_MIN_OS="$(/usr/libexec/PlistBuddy -c 'Print :MinimumOSVersion' "$APP_BUNDLE/Info.plist")"

[ "$ACTUAL_BUNDLE_ID" = "ai.daberha.ios" ] || { echo "ERROR: Bundle ID mismatch ($ACTUAL_BUNDLE_ID)" >&2; exit 1; }
[ "$ACTUAL_VERSION" = "$MARKETING_VERSION" ] || { echo "ERROR: Version mismatch ($ACTUAL_VERSION)" >&2; exit 1; }
[ "$ACTUAL_BUILD" = "$BUILD_NUMBER" ] || { echo "ERROR: Build number mismatch ($ACTUAL_BUILD)" >&2; exit 1; }
[ "$ACTUAL_MIN_OS" = "15.0" ] || { echo "ERROR: MinimumOSVersion mismatch ($ACTUAL_MIN_OS)" >&2; exit 1; }

FILE_SIZE="$(stat -f%z "$FINAL_IPA")"
FILE_SHA256="$(shasum -a 256 "$FINAL_IPA" | awk '{print $1}')"
echo "${FILE_SHA256}  DABERHA-AI.ipa" | tee "$OUT_DIR/SHA256SUMS.txt"

{
  echo "DABERHA AI iOS — Release IPA Verification Report"
  echo "App Name: DABERHA AI"
  echo "Bundle ID: ${ACTUAL_BUNDLE_ID}"
  echo "Version: ${ACTUAL_VERSION} (Build ${ACTUAL_BUILD})"
  echo "Minimum iOS: ${ACTUAL_MIN_OS}"
  echo "Export Method: ${EXPORT_METHOD}"
  echo "Output File: DABERHA-AI.ipa"
  echo "File Size (bytes): ${FILE_SIZE}"
  echo "SHA-256: ${FILE_SHA256}"
  echo "Payload & Signing Files: VERIFIED (_CodeSignature/CodeResources + embedded.mobileprovision + ${EXEC_NAME})"
  echo "Code Signature: VERIFIED (codesign --verify --deep --strict)"
} | tee "$OUT_DIR/DABERHA_IOS_BUILD_REPORT.txt"

echo "==> Signed & Verified IPA ready at: $FINAL_IPA"
