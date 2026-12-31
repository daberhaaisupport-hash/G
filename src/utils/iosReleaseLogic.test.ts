import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IOS_DEFAULT_BUILD_NUMBER,
  IOS_DEFAULT_BUNDLE_ID,
  IOS_DEFAULT_MIN_OS,
  IOS_DEFAULT_VERSION,
  buildPublicIosReleasePayload,
  validateExternalIpaUrl,
  validateIosReleasePageUrl,
  validateIpaBinaryBuffer,
} from './iosReleaseLogic';

const VALID_SHA = 'b1c2d3e4f5061728394a5b6c7d8e9f01b1c2d3e4f5061728394a5b6c7d8e9f01';

test('validateExternalIpaUrl accepts public HTTPS GitHub Release IPA URLs and blocks unsafe/private hosts', () => {
  const ok = validateExternalIpaUrl(
    'https://github.com/daberha/daberha-ai/releases/download/ios-v1.0.1-b2/DABERHA-AI.ipa'
  );
  assert.equal(ok.valid, true);
  assert.equal(
    ok.normalizedUrl,
    'https://github.com/daberha/daberha-ai/releases/download/ios-v1.0.1-b2/DABERHA-AI.ipa'
  );

  assert.equal(validateExternalIpaUrl('http://github.com/daberha/DABERHA-AI.ipa').valid, false);
  assert.equal(validateExternalIpaUrl('https://localhost/DABERHA-AI.ipa').valid, false);
  assert.equal(validateExternalIpaUrl('https://127.0.0.1/DABERHA-AI.ipa').valid, false);
  assert.equal(validateExternalIpaUrl('https://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validateExternalIpaUrl('https://user:pass@github.com/a.ipa').valid, false);
  assert.equal(validateExternalIpaUrl('javascript:alert(1)').valid, false);

  assert.equal(
    validateIosReleasePageUrl('https://github.com/daberha/daberha-ai/releases/tag/ios-v1.0.1-b2'),
    'https://github.com/daberha/daberha-ai/releases/tag/ios-v1.0.1-b2'
  );
  assert.equal(validateIosReleasePageUrl('http://evil.example'), null);
});

test('buildPublicIosReleasePayload enforces strict honesty gate (never exposes fake size, SHA-256, or link)', () => {
  const awaiting = buildPublicIosReleasePayload({ manifest: null, fileExistsAndVerified: false });
  assert.equal(awaiting.available, false);
  assert.equal(awaiting.status, 'awaiting_signed_ipa');
  assert.equal(awaiting.version, IOS_DEFAULT_VERSION);
  assert.equal(awaiting.buildNumber, IOS_DEFAULT_BUILD_NUMBER);
  assert.equal(awaiting.bundleId, IOS_DEFAULT_BUNDLE_ID);
  assert.equal(awaiting.minIosVersion, IOS_DEFAULT_MIN_OS);
  assert.equal(awaiting.fileSizeBytes, null);
  assert.equal(awaiting.sha256, null);
  assert.equal(awaiting.downloadUrl, null);

  // Even if manifest exists, if fileExistsAndVerified is false, NEVER mark available
  const unverified = buildPublicIosReleasePayload({
    manifest: {
      storageKind: 'external_https',
      version: '1.0.1',
      buildNumber: 2,
      bundleId: 'ai.daberha.ios',
      fileName: 'DABERHA-AI.ipa',
      fileSizeBytes: 5_242_880,
      sha256: VALID_SHA,
      updatedAtIso: '2026-12-30T11:00:00.000Z',
      minIosVersion: 'iOS 15.0+',
      externalUrl: 'https://github.com/daberha/daberha-ai/releases/download/ios-v1.0.1-b2/DABERHA-AI.ipa',
      releasePageUrl: 'https://github.com/daberha/daberha-ai/releases/tag/ios-v1.0.1-b2',
      changelog: [],
      changelogEn: [],
      verifiedAtIso: null,
      verifiedSourceNoteAr: null,
      enabled: true,
    },
    fileExistsAndVerified: false,
  });
  assert.equal(unverified.available, false);
  assert.equal(unverified.downloadUrl, null);

  // Once live-verified with real size & SHA-256, exposes direct HTTPS link + GitHub Release page
  const ready = buildPublicIosReleasePayload({
    manifest: {
      storageKind: 'external_https',
      version: '1.0.1',
      buildNumber: 2,
      bundleId: 'ai.daberha.ios',
      fileName: 'DABERHA-AI.ipa',
      fileSizeBytes: 5_242_880,
      sha256: VALID_SHA,
      updatedAtIso: '2026-12-30T11:00:00.000Z',
      minIosVersion: 'iOS 15.0+',
      externalUrl: 'https://github.com/daberha/daberha-ai/releases/download/ios-v1.0.1-b2/DABERHA-AI.ipa',
      releasePageUrl: 'https://github.com/daberha/daberha-ai/releases/tag/ios-v1.0.1-b2',
      changelog: [],
      changelogEn: [],
      verifiedAtIso: '2026-12-30T11:05:00.000Z',
      verifiedSourceNoteAr: null,
      enabled: true,
    },
    fileExistsAndVerified: true,
  });
  assert.equal(ready.available, true);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.version, '1.0.1');
  assert.equal(ready.buildNumber, 2);
  assert.equal(ready.fileSizeFormatted, '5.00 MB');
  assert.equal(ready.sha256, VALID_SHA);
  assert.equal(
    ready.downloadUrl,
    'https://github.com/daberha/daberha-ai/releases/download/ios-v1.0.1-b2/DABERHA-AI.ipa'
  );
  assert.equal(
    ready.releasePageUrl,
    'https://github.com/daberha/daberha-ai/releases/tag/ios-v1.0.1-b2'
  );
  assert.equal(ready.signingMode, 'signed');
});

test('buildPublicIosReleasePayload handles unsigned_ksign IPA honestly with KSign & non-Safari notice', () => {
  const unsignedReady = buildPublicIosReleasePayload({
    manifest: {
      storageKind: 'external_https',
      signingMode: 'unsigned_ksign',
      version: '1.0.1',
      buildNumber: 2,
      bundleId: 'ai.daberha.ios',
      fileName: 'DABERHA-AI-unsigned.ipa',
      fileSizeBytes: 4_194_304,
      sha256: VALID_SHA,
      updatedAtIso: '2026-12-30T11:30:00.000Z',
      minIosVersion: 'iOS 15.0+',
      externalUrl:
        'https://github.com/daberha/daberha-ai/releases/download/ios-v1.0.1-b2-unsigned/DABERHA-AI-unsigned.ipa',
      releasePageUrl:
        'https://github.com/daberha/daberha-ai/releases/tag/ios-v1.0.1-b2-unsigned',
      changelog: [],
      changelogEn: [],
      verifiedAtIso: '2026-12-30T11:31:00.000Z',
      verifiedSourceNoteAr: null,
      enabled: true,
    },
    fileExistsAndVerified: true,
  });

  assert.equal(unsignedReady.available, true);
  assert.equal(unsignedReady.signingMode, 'unsigned_ksign');
  assert.equal(unsignedReady.fileName, 'DABERHA-AI-unsigned.ipa');
  assert.equal(unsignedReady.fileSizeFormatted, '4.00 MB');
  assert.match(unsignedReady.statusMessageAr, /KSign/);
  assert.match(unsignedReady.statusMessageEn, /KSign/);
  assert.match(unsignedReady.integrityNoteAr, /Safari/);
  assert.match(unsignedReady.integrityNoteEn, /Safari/);
});

test('validateIpaBinaryBuffer accepts valid IPA ZIP with Payload/*.app/Info.plist and rejects corrupt/incomplete files', () => {
  // Build a realistic 12 KB mock ZIP buffer with Local File Header, Payload/*.app/Info.plist, and EOCD
  const validBuf = Buffer.alloc(12_288, 0x41);
  // PK\x03\x04 local header
  validBuf[0] = 0x50;
  validBuf[1] = 0x4b;
  validBuf[2] = 0x03;
  validBuf[3] = 0x04;
  validBuf.write('Payload/DABERHA AI.app/Info.plist', 64, 'latin1');
  // PK\x05\x06 EOCD at end
  const eocdPos = validBuf.length - 22;
  validBuf[eocdPos] = 0x50;
  validBuf[eocdPos + 1] = 0x4b;
  validBuf[eocdPos + 2] = 0x05;
  validBuf[eocdPos + 3] = 0x06;

  assert.equal(validateIpaBinaryBuffer(validBuf, 'DABERHA-AI.ipa').valid, true);
  // Wrong extension
  assert.equal(validateIpaBinaryBuffer(validBuf, 'DABERHA-AI.apk').valid, false);
  // Too small
  assert.equal(validateIpaBinaryBuffer(Buffer.from('PK\x03\x04'), 'DABERHA-AI.ipa').valid, false);
  // Corrupt magic header
  const badHeader = Buffer.from(validBuf);
  badHeader[0] = 0x00;
  assert.equal(validateIpaBinaryBuffer(badHeader, 'DABERHA-AI.ipa').valid, false);
  // Missing EOCD (truncated upload)
  const truncated = Buffer.from(validBuf);
  truncated[eocdPos] = 0x00;
  assert.equal(validateIpaBinaryBuffer(truncated, 'DABERHA-AI.ipa').valid, false);
  // Missing Payload/*.app/Info.plist
  const noPayload = Buffer.from(validBuf);
  noPayload.write('AndroidManifest.xml              ', 64, 'latin1');
  assert.equal(validateIpaBinaryBuffer(noPayload, 'DABERHA-AI.ipa').valid, false);
});

test('buildPublicIosReleasePayload exposes /api/public/ios-release/file for verified server_storage DABERHA-AI.ipa', () => {
  const hosted = buildPublicIosReleasePayload({
    manifest: {
      storageKind: 'server_storage',
      signingMode: 'unsigned_ksign',
      version: '1.0.1',
      buildNumber: 2,
      bundleId: 'ai.daberha.ios',
      fileName: 'DABERHA-AI.ipa',
      fileSizeBytes: 3_145_728,
      sha256: VALID_SHA,
      updatedAtIso: '2026-12-30T18:10:00.000Z',
      minIosVersion: 'iOS 15.0+',
      externalUrl: null,
      storedFileKey: 'daberha-ai-ios.ipa.bin',
      releasePageUrl: null,
      changelog: [],
      changelogEn: [],
      verifiedAtIso: '2026-12-30T18:10:00.000Z',
      verifiedSourceNoteAr: null,
      enabled: true,
    },
    fileExistsAndVerified: true,
  });

  assert.equal(hosted.available, true);
  assert.equal(hosted.storageKind, 'server_storage');
  assert.equal(hosted.downloadUrl, '/api/public/ios-release/file');
  assert.equal(hosted.fileName, 'DABERHA-AI.ipa');
  assert.equal(hosted.fileSizeFormatted, '3.00 MB');
  assert.equal(hosted.sha256, VALID_SHA);
});


