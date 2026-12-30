import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPublicAndroidReleasePayload,
  formatApkFileSize,
  isBlockedPrivateIp,
  isValidAppVersion,
  isValidSha256Hex,
  sanitizeChangelogLines,
  validateApkBinaryBuffer,
  validateExternalApkUrl,
  type StoredAndroidReleaseManifest,
} from './androidReleaseLogic.ts';

function buildMinimalSyntheticApkBytes(totalBytes = 2048): Uint8Array {
  const buf = new Uint8Array(totalBytes);
  // ZIP Local File Header magic PK\x03\x04
  buf[0] = 0x50;
  buf[1] = 0x4b;
  buf[2] = 0x03;
  buf[3] = 0x04;
  // Embed AndroidManifest.xml entry name inside the archive bytes
  const marker = 'AndroidManifest.xml';
  for (let i = 0; i < marker.length; i += 1) {
    buf[30 + i] = marker.charCodeAt(i);
  }
  return buf;
}

test('External APK URL validator strictly allows HTTPS public URLs and blocks SSRF/private targets', () => {
  const ok = validateExternalApkUrl('https://github.com/daberha/releases/download/v1.0.0/daberha.apk');
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedUrl, 'https://github.com/daberha/releases/download/v1.0.0/daberha.apk');

  const blockedCases = [
    'http://example.com/app.apk',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'https://localhost/app.apk',
    'https://127.0.0.1/app.apk',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.5/app.apk',
    'https://192.168.1.10/app.apk',
    'https://172.16.5.2/app.apk',
    'https://[::1]/app.apk',
    'https://user:pass@cdn.example.com/app.apk',
  ];

  for (const url of blockedCases) {
    const res = validateExternalApkUrl(url);
    assert.equal(res.valid, false, `Expected URL to be rejected: ${url}`);
  }

  assert.equal(isBlockedPrivateIp('169.254.169.254'), true);
  assert.equal(isBlockedPrivateIp('8.8.8.8'), false);
});

test('APK binary validation verifies extension, ZIP magic bytes, AndroidManifest.xml, and size limits', () => {
  const validApk = buildMinimalSyntheticApkBytes(4096);
  assert.equal(validateApkBinaryBuffer(validApk, 'daberha-ai-v1.0.0.apk').valid, true);

  // Reject wrong extension
  assert.equal(validateApkBinaryBuffer(validApk, 'malware.exe').valid, false);

  // Reject plain text masquerading as .apk
  const fakeText = new TextEncoder().encode('This is not an APK file'.repeat(80));
  assert.equal(validateApkBinaryBuffer(fakeText, 'fake.apk').valid, false);

  // Reject ZIP without AndroidManifest.xml
  const zipWithoutManifest = new Uint8Array(2048);
  zipWithoutManifest[0] = 0x50;
  zipWithoutManifest[1] = 0x4b;
  zipWithoutManifest[2] = 0x03;
  zipWithoutManifest[3] = 0x04;
  assert.equal(validateApkBinaryBuffer(zipWithoutManifest, 'not-android.apk').valid, false);

  // Reject tiny file
  assert.equal(validateApkBinaryBuffer(new Uint8Array(100), 'tiny.apk').valid, false);
});

test('Public release payload stays strictly in preparing state when unverified or missing SHA-256', () => {
  const emptyPayload = buildPublicAndroidReleasePayload({
    manifest: null,
    fileExistsAndVerified: false,
  });
  assert.equal(emptyPayload.available, false);
  assert.equal(emptyPayload.status, 'preparing');
  assert.equal(emptyPayload.statusMessageAr, 'التطبيق قيد التجهيز');
  assert.equal(emptyPayload.downloadUrl, null);

  const validSha = 'a'.repeat(64);
  const manifest: StoredAndroidReleaseManifest = {
    storageKind: 'external_https',
    version: '1.2.0',
    fileName: 'daberha-ai-v1.2.0.apk',
    fileSizeBytes: 24_500_000,
    sha256: validSha,
    updatedAtIso: '2026-12-08T12:00:00.000Z',
    changelog: ['دعم محرك DABERHA ULTRA', 'تحسين سرعة البث على Android'],
    minAndroidVersion: 'Android 8.0+',
    externalUrl: 'https://releases.example.com/daberha-ai-v1.2.0.apk',
    storedFileKey: null,
    verifiedAtIso: '2026-12-08T12:00:00.000Z',
    verifiedSourceNoteAr: null,
    enabled: true,
  };

  // Must NOT be downloadable if live verification returned false
  const unverified = buildPublicAndroidReleasePayload({
    manifest,
    fileExistsAndVerified: false,
  });
  assert.equal(unverified.available, false);
  assert.equal(unverified.downloadUrl, null);

  // Must NOT be downloadable if SHA-256 is missing/invalid
  const badSha = buildPublicAndroidReleasePayload({
    manifest: { ...manifest, sha256: 'not-a-valid-sha' },
    fileExistsAndVerified: true,
  });
  assert.equal(badSha.available, false);

  // Downloadable ONLY when enabled + verified + valid SHA-256 + valid HTTPS URL
  const ready = buildPublicAndroidReleasePayload({
    manifest,
    fileExistsAndVerified: true,
  });
  assert.equal(ready.available, true);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.version, '1.2.0');
  assert.equal(ready.sha256, validSha);
  assert.equal(ready.fileSizeFormatted, '23.37 MB');
  assert.equal(ready.downloadUrl, 'https://releases.example.com/daberha-ai-v1.2.0.apk');
});

test('Version, SHA-256, size formatter, and changelog sanitizer work accurately', () => {
  assert.equal(isValidAppVersion('1.0.0'), true);
  assert.equal(isValidAppVersion('2.3.1-beta.1'), true);
  assert.equal(isValidAppVersion('bad version!'), false);

  assert.equal(isValidSha256Hex('0123456789abcdef'.repeat(4)), true);
  assert.equal(isValidSha256Hex('xyz123'), false);

  assert.equal(formatApkFileSize(15_728_640), '15.00 MB');
  assert.equal(formatApkFileSize(512_000), '500.0 KB');
  assert.equal(formatApkFileSize(0), null);

  assert.deepEqual(
    sanitizeChangelogLines('- تحسين الأداء\n• دعم النسخ الذكي\n\n* إصلاحات عامة'),
    ['تحسين الأداء', 'دعم النسخ الذكي', 'إصلاحات عامة']
  );
});

test('DABERHA AI Android 1.0.4 server_storage payload preserves exact filename, versionCode, packageName, and bilingual changelog', () => {
  const sha = 'b4b95b6da5dbfda44f869766e3e23fbda0fd45b8571b96685d1b83b013e1c6fc';
  const manifest: StoredAndroidReleaseManifest = {
    storageKind: 'server_storage',
    version: '1.0.4',
    versionCode: 5,
    packageName: 'ai.daberha.android',
    fileName: 'DABERHA_AI_1.0.4.apk',
    fileSizeBytes: 886713,
    sha256: sha,
    updatedAtIso: '2026-12-22T16:16:00.000Z',
    changelog: ['إصلاح الكاميرا وتحسين دعم QR Login'],
    changelogEn: ['Fixed camera permissions and improved QR Login scanning'],
    minAndroidVersion: 'Android 8.0+',
    externalUrl: null,
    storedFileKey: 'daberha-ai-release.apk',
    verifiedAtIso: '2026-12-22T16:16:00.000Z',
    verifiedSourceNoteAr: null,
    enabled: true,
  };

  const payload = buildPublicAndroidReleasePayload({
    manifest,
    fileExistsAndVerified: true,
  });

  assert.equal(payload.available, true);
  assert.equal(payload.version, '1.0.4');
  assert.equal(payload.versionCode, 5);
  assert.equal(payload.packageName, 'ai.daberha.android');
  assert.equal(payload.fileName, 'DABERHA_AI_1.0.4.apk');
  assert.equal(payload.fileSizeBytes, 886713);
  assert.equal(payload.fileSizeFormatted, '865.9 KB');
  assert.equal(payload.sha256, sha);
  assert.equal(payload.downloadUrl, '/api/public/android-release/file');
  assert.deepEqual(payload.changelog, ['إصلاح الكاميرا وتحسين دعم QR Login']);
  assert.deepEqual(payload.changelogEn, ['Fixed camera permissions and improved QR Login scanning']);
});

