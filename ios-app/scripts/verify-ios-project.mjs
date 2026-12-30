#!/usr/bin/env node
/**
 * Cross-platform static integrity, Xcode project structure, asset, plist, and security verifier
 * for DABERHA AI iOS (runs on Linux, macOS, and CI without requiring Xcode).
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const iosRoot = path.join(repoRoot, 'ios-app');
const appRoot = path.join(iosRoot, 'DABERHA-AI');

function readText(relFromRepo) {
  const full = path.join(repoRoot, relFromRepo);
  assert.ok(fs.existsSync(full), `Missing expected file: ${relFromRepo}`);
  return fs.readFileSync(full, 'utf8');
}

function readPngHeader(filePath) {
  const buf = fs.readFileSync(filePath);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `Not a valid PNG: ${filePath}`);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const colorType = buf.readUInt8(25); // 2 = RGB (no alpha), 6 = RGBA
  return { width, height, colorType };
}

function walkFiles(dir, extFilter) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, extFilter));
    } else if (!extFilter || full.endsWith(extFilter)) {
      results.push(full);
    }
  }
  return results;
}

function checkBalancedDelimiters(filePath, source) {
  // Strip single-line comments, multi-line comments, and string literals (including triple-quoted Swift strings)
  let i = 0;
  const stack = [];
  const pairs = { '{': '}', '(': ')', '[': ']' };
  const closers = new Set(['}', ')', ']']);

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    // Triple-quoted Swift string
    if (ch === '"' && next === '"' && source[i + 2] === '"') {
      i += 3;
      while (i < source.length && !(source[i] === '"' && source[i + 1] === '"' && source[i + 2] === '"')) {
        i++;
      }
      i += 3;
      continue;
    }
    // Single-line comment
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    // Multi-line comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    // Regular string literal
    if (ch === '"') {
      i++;
      while (i < source.length) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === '"') {
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    if (pairs[ch]) {
      stack.push(pairs[ch]);
    } else if (closers.has(ch)) {
      const expected = stack.pop();
      assert.equal(expected, ch, `Unbalanced delimiter '${ch}' in ${path.relative(repoRoot, filePath)}`);
    }
    i++;
  }
  assert.equal(stack.length, 0, `Unclosed delimiters [${stack.join('')}] in ${path.relative(repoRoot, filePath)}`);
}

const checks = [];
function runCheck(name, fn) {
  fn();
  checks.push(`PASS: ${name}`);
}

// 1. Info.plist build & security metadata
runCheck('Info.plist configuration (Bundle ID, Version, Live URL, Deep Links, ATS, Privacy Strings)', () => {
  const plist = readText('ios-app/DABERHA-AI/Info.plist');
  assert.match(plist, /<key>CFBundleDisplayName<\/key>\s*<string>DABERHA AI<\/string>/);
  assert.match(plist, /<key>DABERHAAppURL<\/key>\s*<string>https:\/\/daberha-ai\.ai\.studio\/<\/string>/);
  assert.match(plist, /<key>NSAllowsArbitraryLoads<\/key>\s*<false\/>/);
  assert.match(plist, /<string>daberha<\/string>/);
  assert.match(plist, /<string>ai\.daberha\.ios<\/string>/);
  assert.match(plist, /<key>NSCameraUsageDescription<\/key>/);
  assert.match(plist, /<key>NSMicrophoneUsageDescription<\/key>/);
  assert.match(plist, /<key>NSSpeechRecognitionUsageDescription<\/key>/);
  assert.match(plist, /<key>NSPhotoLibraryUsageDescription<\/key>/);
  assert.match(plist, /<key>NSPhotoLibraryAddUsageDescription<\/key>/);
  assert.match(plist, /<key>UILaunchStoryboardName<\/key>\s*<string>LaunchScreen<\/string>/);
  assert.match(plist, /<key>UISupportedInterfaceOrientations~ipad<\/key>/);
  assert.match(plist, /<string>ar<\/string>/);
  assert.match(plist, /<string>en<\/string>/);
});

// 2. Entitlements (clean default dict so standard profiles sign without unverified Associated Domains)
runCheck('DABERHA-AI.entitlements valid & free of unverified entitlements by default', () => {
  const ent = readText('ios-app/DABERHA-AI/DABERHA-AI.entitlements');
  assert.match(ent, /<plist version="1\.0">\s*<dict\/>\s*<\/plist>/);
});

// 3. project.pbxproj integrity & Swift target completeness
runCheck('Xcode project.pbxproj build settings & source registration', () => {
  const pbx = readText('ios-app/DABERHA-AI.xcodeproj/project.pbxproj');
  assert.match(pbx, /PRODUCT_BUNDLE_IDENTIFIER = ai\.daberha\.ios;/);
  assert.match(pbx, /PRODUCT_NAME = "DABERHA AI";/);
  assert.match(pbx, /MARKETING_VERSION = 1\.0\.1;/);
  assert.match(pbx, /CURRENT_PROJECT_VERSION = 2;/);
  assert.match(pbx, /IPHONEOS_DEPLOYMENT_TARGET = 15\.0;/);
  assert.match(pbx, /TARGETED_DEVICE_FAMILY = "1,2";/);

  const swiftFiles = walkFiles(appRoot, '.swift');
  assert.ok(swiftFiles.length >= 14, `Expected at least 14 Swift files, found ${swiftFiles.length}`);
  for (const file of swiftFiles) {
    const base = path.basename(file);
    assert.ok(pbx.includes(`${base} in Sources`), `Swift file missing from PBXSourcesBuildPhase: ${base}`);
  }
  assert.ok(pbx.includes('IosAuthCookieBridge.swift in Sources'), 'IosAuthCookieBridge.swift missing from PBXSourcesBuildPhase');
  assert.ok(pbx.includes('NativeQrScannerBridge.swift in Sources'), 'NativeQrScannerBridge.swift missing from PBXSourcesBuildPhase');
  assert.ok(pbx.includes('UrlSecurityPolicyTests.swift in Sources'), 'Unit tests missing from PBXSourcesBuildPhase');
});

// 4. Swift syntax delimiter check + zero hardcoded secrets scan
runCheck('All Swift sources balanced & free of hardcoded secrets/API keys', () => {
  const allSwift = [
    ...walkFiles(appRoot, '.swift'),
    ...walkFiles(path.join(iosRoot, 'DABERHA-AITests'), '.swift'),
  ];
  const forbiddenPatterns = [
    /AIza[0-9A-Za-z_-]{35}/,
    /sk-[A-Za-z0-9]{20,}/,
    /ghp_[A-Za-z0-9]{20,}/,
    /BEGIN (RSA |EC |)PRIVATE KEY/,
    /postgres(ql)?:\/\//i,
    /firebase-admin/i,
  ];
  for (const file of allSwift) {
    const src = fs.readFileSync(file, 'utf8');
    checkBalancedDelimiters(file, src);
    for (const pat of forbiddenPatterns) {
      assert.equal(pat.test(src), false, `Forbidden secret pattern matched in ${path.relative(repoRoot, file)}`);
    }
  }
});

// 5. AppIcon & LaunchLogo PNG asset validation (exact dimensions & NO alpha on AppIcon!)
runCheck('AppIcon.appiconset PNGs opaque RGB with exact pixel dimensions & LaunchLogo valid', () => {
  const iconCatalogPath = path.join(appRoot, 'Resources/Assets.xcassets/AppIcon.appiconset/Contents.json');
  const iconCatalog = JSON.parse(fs.readFileSync(iconCatalogPath, 'utf8'));
  assert.ok(Array.isArray(iconCatalog.images) && iconCatalog.images.length >= 18);

  const iconDir = path.dirname(iconCatalogPath);
  for (const img of iconCatalog.images) {
    const file = path.join(iconDir, img.filename);
    assert.ok(fs.existsSync(file), `Missing AppIcon PNG: ${img.filename}`);
    const { width, height, colorType } = readPngHeader(file);
    const baseSize = Number(img.size.split('x')[0]);
    const scale = Number(img.scale.replace('x', ''));
    const expectedPx = Math.round(baseSize * scale);
    assert.equal(width, expectedPx, `${img.filename} width expected ${expectedPx}, got ${width}`);
    assert.equal(height, expectedPx, `${img.filename} height expected ${expectedPx}, got ${height}`);
    assert.equal(colorType, 2, `${img.filename} MUST be opaque RGB (colorType 2, no alpha) for App Store submission`);
  }

  const launchDir = path.join(appRoot, 'Resources/Assets.xcassets/LaunchLogo.imageset');
  for (const [name, expected] of [['LaunchLogo@1x.png', 180], ['LaunchLogo@2x.png', 360], ['LaunchLogo@3x.png', 540]]) {
    const { width, height } = readPngHeader(path.join(launchDir, name));
    assert.equal(width, expected, `${name} width mismatch`);
    assert.equal(height, expected, `${name} height mismatch`);
  }
});

// 6. ExportOptions, macOS build script, and GitHub Actions macOS workflow
runCheck('ExportOptions plists, build-ipa.sh & GitHub Actions macos-15 workflow security', () => {
  for (const name of ['ExportOptions-AppStore.plist', 'ExportOptions-AdHoc.plist', 'ExportOptions-Enterprise.plist']) {
    const text = readText(`ios-app/ExportOptions/${name}`);
    assert.match(text, /<key>ai\.daberha\.ios<\/key>/);
    assert.match(text, /<key>signingStyle<\/key>\s*<string>manual<\/string>/);
  }
  const script = readText('ios-app/scripts/build-ipa.sh');
  assert.match(script, /DABERHA-AI\.ipa/);
  assert.match(script, /codesign --verify --deep --strict/);
  assert.match(script, /\/usr\/libexec\/PlistBuddy/);
  assert.equal(/sed\s+\\/.test(script), false, 'build-ipa.sh must use PlistBuddy instead of sed for ExportOptions.plist');

  const wf = readText('.github/workflows/build-ios-ipa.yml');
  assert.match(wf, /runs-on:\s*macos-15/);
  assert.match(wf, /IOS_CERTIFICATE_BASE64/);
  assert.match(wf, /IOS_PROVISIONING_PROFILE_BASE64/);
  assert.match(wf, /openssl rand -hex 32/);
  assert.match(wf, /::add-mask::/);
  assert.match(wf, /chmod 600/);
  assert.match(wf, /DABERHA-AI\.ipa/);
  assert.match(wf, /security delete-keychain/);
  // Ensure secrets are never echoed or logged
  assert.equal(/echo[^\n]*\$(CERT_B64|CERT_PASS|PROFILE_B64|KEYCHAIN_PASS)/.test(wf), false, 'Workflow must never echo signing secrets');

  // Also verify Unsigned IPA (KSign) script & macos-15 workflow require ZERO Apple signing secrets
  const unsignedScript = readText('ios-app/scripts/build-unsigned-ipa.sh');
  assert.match(unsignedScript, /DABERHA-AI-unsigned\.ipa/);
  assert.match(unsignedScript, /CODE_SIGNING_ALLOWED=NO/);
  assert.match(unsignedScript, /Mach-O/);
  assert.match(unsignedScript, /KSign/);

  const unsignedWf = readText('.github/workflows/build-ios-unsigned-ipa.yml');
  assert.match(unsignedWf, /runs-on:\s*macos-15/);
  assert.match(unsignedWf, /DABERHA AI iOS Unsigned Release/);
  assert.match(unsignedWf, /DABERHA-AI-unsigned\.ipa/);
  assert.match(unsignedWf, /KSign/);
  assert.equal(/IOS_CERTIFICATE_BASE64|IOS_PROVISIONING_PROFILE_BASE64|IOS_TEAM_ID/.test(unsignedWf), false, 'Unsigned workflow must not require Apple signing secrets');

  // Verify Firebase hidden /__/auth/iframe does not trigger OAuth interception + QR/OAuth hardening present
  const policy = readText('ios-app/DABERHA-AI/Security/UrlSecurityPolicy.swift');
  assert.match(policy, /hasPrefix\("\/__\/auth\/handler"\)/);
  assert.match(policy, /isMainFrame:\s*Bool/);
  assert.match(policy, /func isPopupPlaceholderURL/);
  assert.match(policy, /func parseQrApproveDeepLink/);
  assert.match(policy, /func parseQrScanPayload/);

  const authMgr = readText('ios-app/DABERHA-AI/Auth/ExternalAuthSessionManager.swift');
  assert.match(authMgr, /let started = session\.start\(\)/);

  const qrBridge = readText('ios-app/DABERHA-AI/Bridges/NativeQrScannerBridge.swift');
  assert.match(qrBridge, /AVCaptureMetadataOutput/);
  assert.match(qrBridge, /device\.hasTorch/);
  assert.match(qrBridge, /continuousAutoFocus/);
  assert.match(qrBridge, /UrlSecurityPolicy\.parseQrScanPayload/);

  const authBridge = readText('ios-app/DABERHA-AI/Bridges/IosAuthCookieBridge.swift');
  assert.match(authBridge, /WKHTTPCookieStore/);
  assert.match(authBridge, /restorePersistedSessionCookieIfNeeded/);
});

// 7. Confirm Android app untouched
runCheck('Existing Android app project remains intact', () => {
  assert.ok(fs.existsSync(path.join(repoRoot, 'android-app/app/src/main/java/ai/daberha/android/MainActivity.kt')));
  assert.ok(fs.existsSync(path.join(repoRoot, '.github/workflows/build-android-apk.yml')));
});

for (const line of checks) {
  console.log(line);
}
console.log(`\nALL ${checks.length} iOS VERIFICATION CHECKS PASSED.`);
