#!/usr/bin/env bash
# ==============================================================================
# DABERHA AI — Native iOS Unsigned IPA Build & Verification Script (macOS 15 + Xcode)
# Produces a real arm64 Release Unsigned IPA for subsequent signing via KSign.
# Requires ZERO Apple Distribution Certificates, Provisioning Profiles, or Signing Secrets.
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
IOS_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PROJECT_PATH="$IOS_DIR/DABERHA-AI.xcodeproj"
SCHEME="DABERHA-AI"
BUNDLE_ID="ai.daberha.ios"
EXPECTED_MIN_IOS="15.0"

MARKETING_VERSION="${MARKETING_VERSION:-1.0.1}"
BUILD_NUMBER="${BUILD_NUMBER:-2}"

BUILD_ROOT="$IOS_DIR/build-unsigned"
PRODUCTS_DIR="$BUILD_ROOT/Products"
STAGE_DIR="$BUILD_ROOT/Stage"
VERIFY_DIR="$BUILD_ROOT/Verify"
OUTPUT_DIR="$IOS_DIR/dist-unsigned"
FINAL_IPA="$OUTPUT_DIR/DABERHA-AI-unsigned.ipa"
SHA_FILE="$OUTPUT_DIR/SHA256SUMS.txt"
REPORT_FILE="$OUTPUT_DIR/DABERHA_IOS_UNSIGNED_BUILD_REPORT.txt"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "ERROR: Building an iOS IPA requires macOS with Xcode (run via GitHub Actions macos-15)." >&2
  exit 1
fi

echo "==> DABERHA AI iOS Unsigned IPA Release Build (KSign)"
echo "    Bundle ID:         $BUNDLE_ID"
echo "    Marketing Version: $MARKETING_VERSION (Build $BUILD_NUMBER)"
echo "    Minimum iOS:       $EXPECTED_MIN_IOS"
echo "    Signing Mode:      UNSIGNED (CODE_SIGNING_ALLOWED=NO — requires KSign later)"

rm -rf "$BUILD_ROOT" "$OUTPUT_DIR"
mkdir -p "$PRODUCTS_DIR" "$STAGE_DIR/Payload" "$VERIFY_DIR" "$OUTPUT_DIR"

echo "==> Step 1/4: Compiling Release iphoneos arm64 binary without Apple signing..."
xcodebuild clean build \
  -project "$PROJECT_PATH" \
  -scheme "$SCHEME" \
  -configuration Release \
  -sdk iphoneos \
  -destination "generic/platform=iOS" \
  CONFIGURATION_BUILD_DIR="$PRODUCTS_DIR" \
  PRODUCT_BUNDLE_IDENTIFIER="$BUNDLE_ID" \
  MARKETING_VERSION="$MARKETING_VERSION" \
  CURRENT_PROJECT_VERSION="$BUILD_NUMBER" \
  IPHONEOS_DEPLOYMENT_TARGET="$EXPECTED_MIN_IOS" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  CODE_SIGN_ENTITLEMENTS="" \
  DEVELOPMENT_TEAM="" \
  PROVISIONING_PROFILE_SPECIFIER="" \
  AD_HOC_CODE_SIGNING_ALLOWED=NO

COMPILED_APP="$(find "$PRODUCTS_DIR" -maxdepth 1 -name '*.app' -type d | head -n 1)"
if [[ -z "$COMPILED_APP" || ! -d "$COMPILED_APP" ]]; then
  echo "ERROR: No compiled .app bundle found in $PRODUCTS_DIR" >&2
  exit 1
fi

APP_BASENAME="$(basename "$COMPILED_APP")"
echo "==> Step 2/4: Packaging Payload/$APP_BASENAME into unsigned IPA..."
cp -R "$COMPILED_APP" "$STAGE_DIR/Payload/$APP_BASENAME"

# Ensure zero leftover signature or provisioning artifacts so KSign signs cleanly
rm -rf "$STAGE_DIR/Payload/$APP_BASENAME/_CodeSignature"
rm -f "$STAGE_DIR/Payload/$APP_BASENAME/embedded.mobileprovision"

(
  cd "$STAGE_DIR"
  zip -qry -9 "$FINAL_IPA" Payload
)

if [[ ! -s "$FINAL_IPA" ]]; then
  echo "ERROR: Failed to produce $FINAL_IPA" >&2
  exit 1
fi

echo "==> Step 3/4: Deeply verifying unsigned IPA structure, Mach-O binary & Info.plist..."
zip -T "$FINAL_IPA" >/dev/null
unzip -q "$FINAL_IPA" -d "$VERIFY_DIR"

APP_BUNDLE="$(find "$VERIFY_DIR/Payload" -maxdepth 1 -name '*.app' -type d | head -n 1)"
if [[ -z "$APP_BUNDLE" || ! -d "$APP_BUNDLE" ]]; then
  echo "ERROR: Invalid IPA structure — Payload/*.app missing." >&2
  exit 1
fi

INFO_PLIST="$APP_BUNDLE/Info.plist"
if [[ ! -f "$INFO_PLIST" ]]; then
  echo "ERROR: Info.plist missing inside $APP_BUNDLE" >&2
  exit 1
fi

BUILT_BUNDLE_ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$INFO_PLIST")"
BUILT_VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$INFO_PLIST")"
BUILT_BUILD="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$INFO_PLIST")"
BUILT_MIN_OS="$(/usr/libexec/PlistBuddy -c 'Print :MinimumOSVersion' "$INFO_PLIST")"
BUILT_DISPLAY_NAME="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleDisplayName' "$INFO_PLIST")"
EXEC_NAME="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$INFO_PLIST")"
EXEC_PATH="$APP_BUNDLE/$EXEC_NAME"

if [[ "$BUILT_BUNDLE_ID" != "$BUNDLE_ID" ]]; then
  echo "ERROR: Bundle ID mismatch (expected $BUNDLE_ID, got $BUILT_BUNDLE_ID)" >&2
  exit 1
fi
if [[ "$BUILT_VERSION" != "$MARKETING_VERSION" ]]; then
  echo "ERROR: Version mismatch (expected $MARKETING_VERSION, got $BUILT_VERSION)" >&2
  exit 1
fi
if [[ "$BUILT_BUILD" != "$BUILD_NUMBER" ]]; then
  echo "ERROR: Build number mismatch (expected $BUILD_NUMBER, got $BUILT_BUILD)" >&2
  exit 1
fi
if [[ "$BUILT_MIN_OS" != "$EXPECTED_MIN_IOS" ]]; then
  echo "ERROR: MinimumOSVersion mismatch (expected $EXPECTED_MIN_IOS, got $BUILT_MIN_OS)" >&2
  exit 1
fi

if [[ ! -s "$EXEC_PATH" ]]; then
  echo "ERROR: Compiled executable missing or empty: $EXEC_PATH" >&2
  exit 1
fi

FILE_TYPE="$(file "$EXEC_PATH")"
echo "    Executable Check: $FILE_TYPE"
if ! printf '%s' "$FILE_TYPE" | grep -q "Mach-O" || ! printf '%s' "$FILE_TYPE" | grep -q "arm64"; then
  echo "ERROR: Executable is not a valid iOS arm64 Mach-O binary: $FILE_TYPE" >&2
  exit 1
fi

if [[ ! -f "$APP_BUNDLE/Assets.car" ]]; then
  echo "ERROR: Compiled Assets.car missing inside $APP_BUNDLE" >&2
  exit 1
fi
if [[ ! -d "$APP_BUNDLE/LaunchScreen.storyboardc" && ! -d "$APP_BUNDLE/Base.lproj/LaunchScreen.storyboardc" ]]; then
  echo "ERROR: Compiled LaunchScreen.storyboardc missing inside $APP_BUNDLE" >&2
  exit 1
fi

if [[ -d "$APP_BUNDLE/_CodeSignature" || -f "$APP_BUNDLE/embedded.mobileprovision" ]]; then
  echo "ERROR: Unexpected code signature or provisioning profile present in unsigned IPA." >&2
  exit 1
fi

echo "==> Step 4/4: Computing real file size, SHA-256 checksum & build report..."
IPA_SIZE_BYTES="$(stat -f%z "$FINAL_IPA")"
IPA_SHA256="$(shasum -a 256 "$FINAL_IPA" | awk '{print $1}')"
XCODE_VERSION="$(xcodebuild -version | tr '\n' ' ' | sed 's/  */ /g; s/ $//')"

echo "${IPA_SHA256}  DABERHA-AI-unsigned.ipa" > "$SHA_FILE"

{
  echo "DABERHA AI iOS — Unsigned IPA Release Build Report"
  echo "=================================================="
  echo "Build Timestamp (UTC): $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo "Xcode Toolchain:       $XCODE_VERSION"
  echo "App Display Name:      $BUILT_DISPLAY_NAME"
  echo "Bundle Identifier:     $BUILT_BUNDLE_ID"
  echo "Marketing Version:     $BUILT_VERSION"
  echo "Build Number:          $BUILT_BUILD"
  echo "Minimum iOS Version:   $BUILT_MIN_OS"
  echo "Executable Binary:     $EXEC_NAME ($FILE_TYPE)"
  echo "Signing Status:        UNSIGNED IPA — NOT Apple-signed, NOT directly installable from Safari"
  echo "Installation Note:     Requires subsequent signing via KSign (or compatible iOS signer) before installing on iPhone/iPad"
  echo "IPA File Name:         DABERHA-AI-unsigned.ipa"
  echo "IPA File Size (bytes): $IPA_SIZE_BYTES"
  echo "IPA SHA-256:           $IPA_SHA256"
  echo "Bundle Assets Check:   PASS (Info.plist, Assets.car, LaunchScreen.storyboardc, arm64 Mach-O verified)"
} > "$REPORT_FILE"

cat "$REPORT_FILE"
echo "==> SUCCESS: Verified Unsigned IPA generated at $FINAL_IPA"
