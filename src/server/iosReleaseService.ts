/**
 * DABERHA AI iOS IPA RELEASE — Server-Side Storage & Live HTTPS Verification Service
 *
 * Completely independent from Android APK release management (androidReleaseService.ts untouched).
 * Persists manifest in PostgreSQL `site_settings` under key `ios_app_release_v1` (or reads optional
 * server env vars IOS_IPA_DOWNLOAD_URL / IOS_IPA_SHA256 / IOS_IPA_VERSION / IOS_IPA_BUILD_NUMBER).
 * Supports GitHub Releases multi-hop redirects (github.com -> objects.githubusercontent.com)
 * with strict SSRF defense on every hop.
 */

import crypto from 'crypto';
import dns from 'dns/promises';
import fs from 'fs/promises';
import path from 'path';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { siteSettings } from '../db/schema.ts';
import {
  isBlockedPrivateIp,
  isValidAppVersion,
  normalizeSha256Hex,
  sanitizeChangelogLines,
} from '../utils/androidReleaseLogic.ts';
import {
  IOS_DEFAULT_BUILD_NUMBER,
  IOS_DEFAULT_BUNDLE_ID,
  IOS_DEFAULT_MIN_OS,
  IOS_DEFAULT_VERSION,
  IOS_IPA_MAX_BYTES,
  IOS_IPA_MIN_BYTES,
  IOS_RELEASE_SETTING_KEY,
  buildPublicIosReleasePayload,
  isValidIosBuildNumber,
  normalizeIosSigningMode,
  validateExternalIpaUrl,
  validateIosReleasePageUrl,
  validateIpaBinaryBuffer,
  type IosSigningMode,
  type PublicIosReleasePayload,
  type StoredIosReleaseManifest,
} from '../utils/iosReleaseLogic.ts';

export const IOS_RELEASE_BLOB_SETTING_KEY = 'ios_app_release_blob_v1';
const SAFE_STORED_IPA_FILENAME = 'daberha-ai-ios.ipa.bin';
const MAX_DB_BLOB_BACKUP_BYTES = 25 * 1024 * 1024; // Persist DB backup cleanly for IPAs up to 25 MB
const EXTERNAL_CHECK_CACHE_TTL_MS = 5 * 60_000;

function getIosStorageDirectory(): string {
  const configured = (process.env.APK_STORAGE_DIR || '').trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), 'server-releases');
}

function resolveConfinedIpaPath(fileKey: string): string | null {
  if (!fileKey || !/^[a-zA-Z0-9._-]+$/.test(fileKey)) {
    return null;
  }
  const baseDir = getIosStorageDirectory();
  const resolved = path.resolve(baseDir, fileKey);
  if (!resolved.startsWith(`${baseDir}${path.sep}`)) {
    return null;
  }
  return resolved;
}

async function computeFileSha256(filePath: string): Promise<string> {
  const buf = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function persistIpaBlobInDb(buffer: Buffer): Promise<boolean> {
  if (buffer.byteLength > MAX_DB_BLOB_BACKUP_BYTES) {
    return false;
  }
  try {
    const b64 = buffer.toString('base64');
    await db
      .insert(siteSettings)
      .values({
        key: IOS_RELEASE_BLOB_SETTING_KEY,
        value: b64,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: {
          value: b64,
          updatedAt: new Date(),
        },
      });
    return true;
  } catch (err) {
    console.error('Failed to persist iOS IPA blob backup in DB:', err);
    return false;
  }
}

async function restoreIpaBlobFromDbIfMissing(targetPath: string): Promise<boolean> {
  try {
    const [row] = await db
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, IOS_RELEASE_BLOB_SETTING_KEY))
      .limit(1);
    if (!row?.value) return false;
    const buf = Buffer.from(row.value, 'base64');
    if (buf.byteLength < IOS_IPA_MIN_BYTES) return false;
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.restore-${crypto.randomBytes(6).toString('hex')}`;
    await fs.writeFile(tmpPath, buf);
    await fs.rename(tmpPath, targetPath);
    return true;
  } catch (err) {
    console.error('Failed to restore iOS IPA blob from DB:', err);
    return false;
  }
}

async function deleteIpaBlobFromDb(): Promise<void> {
  try {
    await db.delete(siteSettings).where(eq(siteSettings.key, IOS_RELEASE_BLOB_SETTING_KEY));
  } catch {
    // Non-fatal cleanup
  }
}

interface ExternalIosCheckCacheEntry {
  url: string;
  verified: boolean;
  sizeBytes: number | null;
  checkedAtMs: number;
  noteAr: string;
}

let externalIosCheckCache: ExternalIosCheckCacheEntry | null = null;

async function assertPublicDnsHost(hostname: string): Promise<boolean> {
  try {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    if (!records || records.length === 0) return false;
    return records.every((rec) => !isBlockedPrivateIp(rec.address));
  } catch {
    return false;
  }
}

/**
 * Verifies an external direct HTTPS IPA URL live (supports up to 5 HTTPS redirects for GitHub Releases CDN).
 * Rejects private/loopback IPs on every hop, rejects HTML login pages, and validates Content-Length bounds.
 */
export async function verifyExternalIpaUrlLive(
  rawUrl: string,
  forceRefresh = false
): Promise<{
  verified: boolean;
  sizeBytes: number | null;
  errorAr: string | null;
  noteAr: string;
}> {
  const urlCheck = validateExternalIpaUrl(rawUrl);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    return {
      verified: false,
      sizeBytes: null,
      errorAr: urlCheck.errorAr || 'رابط ملف IPA الخارجي غير صالح.',
      noteAr: 'رابط تنزيل IPA غير صالح.',
    };
  }

  const normalizedUrl = urlCheck.normalizedUrl;
  if (
    !forceRefresh &&
    externalIosCheckCache &&
    externalIosCheckCache.url === normalizedUrl &&
    Date.now() - externalIosCheckCache.checkedAtMs < EXTERNAL_CHECK_CACHE_TTL_MS
  ) {
    return {
      verified: externalIosCheckCache.verified,
      sizeBytes: externalIosCheckCache.sizeBytes,
      errorAr: externalIosCheckCache.verified ? null : externalIosCheckCache.noteAr,
      noteAr: externalIosCheckCache.noteAr,
    };
  }

  let currentUrl = normalizedUrl;
  const maxRedirects = 5;

  const cacheFail = (msg: string) => {
    externalIosCheckCache = {
      url: normalizedUrl,
      verified: false,
      sizeBytes: null,
      checkedAtMs: Date.now(),
      noteAr: msg,
    };
    return { verified: false, sizeBytes: null, errorAr: msg, noteAr: msg };
  };

  try {
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const parsed = new URL(currentUrl);
      const hopCheck = validateExternalIpaUrl(parsed.toString());
      if (!hopCheck.valid) {
        return cacheFail('تم رفض إعادة التوجيه إلى عنوان غير آمن أو غير مسموح به.');
      }

      const dnsPublic = await assertPublicDnsHost(parsed.hostname);
      if (!dnsPublic) {
        return cacheFail('تعذّر التحقق من النطاق العام لرابط ملف IPA أو أنه يشير إلى شبكة خاصة.');
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      let res: Response;
      try {
        res = await fetch(currentUrl, {
          method: 'HEAD',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'User-Agent': 'DABERHA-AI-iOS-Release-Verifier/1.0' },
        });
      } finally {
        clearTimeout(timer);
      }

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc || hop === maxRedirects) {
          return cacheFail('رابط التنزيل يحتوي على إعادة توجيه غير مكتملة أو مفرطة.');
        }
        currentUrl = new URL(loc, currentUrl).toString();
        continue;
      }

      if (!res.ok) {
        return cacheFail(`تعذّر الوصول العام إلى ملف IPA دون تسجيل دخول (HTTP ${res.status}).`);
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html') || contentType.includes('text/plain')) {
        return cacheFail('الرابط يُرجع صفحة ويب أو صفحة تسجيل دخول بدلاً من ملف IPA مباشر.');
      }

      const rawLen = Number(res.headers.get('content-length') || 0);
      const sizeBytes = Number.isFinite(rawLen) && rawLen > 0 ? Math.floor(rawLen) : null;
      if (sizeBytes !== null && (sizeBytes < IOS_IPA_MIN_BYTES || sizeBytes > IOS_IPA_MAX_BYTES)) {
        return cacheFail('حجم ملف IPA المعلن من الخادم خارج النطاق الطبيعي لملفات iOS IPA.');
      }

      const okNote =
        'تم التحقق الحقيقي من توفر رابط ملف IPA العام المباشر (HTTPS) واستجابته دون الحاجة لتسجيل دخول.';
      externalIosCheckCache = {
        url: normalizedUrl,
        verified: true,
        sizeBytes,
        checkedAtMs: Date.now(),
        noteAr: okNote,
      };
      return { verified: true, sizeBytes, errorAr: null, noteAr: okNote };
    }
  } catch {
    return cacheFail('تعذّر الاتصال بخادم الاستضافة للتحقق من وجود ملف IPA.');
  }

  return cacheFail('تعذّر التحقق من رابط تنزيل IPA.');
}

function readEnvIosManifest(): StoredIosReleaseManifest | null {
  const url = process.env.IOS_IPA_DOWNLOAD_URL?.trim();
  const sha = normalizeSha256Hex(process.env.IOS_IPA_SHA256);
  const version = (process.env.IOS_IPA_VERSION || IOS_DEFAULT_VERSION).trim();
  const buildNumber = Number(process.env.IOS_IPA_BUILD_NUMBER || IOS_DEFAULT_BUILD_NUMBER);
  const sizeBytes = Number(process.env.IOS_IPA_SIZE_BYTES || 0);

  if (!url || !sha || !isValidAppVersion(version) || !isValidIosBuildNumber(buildNumber)) {
    return null;
  }

  const urlCheck = validateExternalIpaUrl(url);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    return null;
  }

  return {
    storageKind: 'external_https',
    signingMode: normalizeIosSigningMode(
      process.env.IOS_IPA_SIGNING_MODE,
      `${process.env.IOS_IPA_FILENAME || ''} ${urlCheck.normalizedUrl}`
    ),
    version,
    buildNumber,
    bundleId: (process.env.IOS_IPA_BUNDLE_ID || IOS_DEFAULT_BUNDLE_ID).trim(),
    fileName: (process.env.IOS_IPA_FILENAME || 'DABERHA-AI.ipa').trim(),
    fileSizeBytes: Number.isFinite(sizeBytes) && sizeBytes > 0 ? Math.floor(sizeBytes) : 0,
    sha256: sha,
    updatedAtIso: process.env.IOS_IPA_UPDATED_AT?.trim() || new Date().toISOString(),
    minIosVersion: (process.env.IOS_IPA_MIN_OS || IOS_DEFAULT_MIN_OS).trim(),
    externalUrl: urlCheck.normalizedUrl,
    releasePageUrl: validateIosReleasePageUrl(process.env.IOS_IPA_RELEASE_PAGE_URL),
    changelog: sanitizeChangelogLines(process.env.IOS_IPA_CHANGELOG || ''),
    changelogEn: sanitizeChangelogLines(process.env.IOS_IPA_CHANGELOG_EN || ''),
    verifiedAtIso: null,
    verifiedSourceNoteAr: null,
    enabled: true,
  };
}

export async function loadIosReleaseManifest(): Promise<StoredIosReleaseManifest | null> {
  try {
    const [row] = await db
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, IOS_RELEASE_SETTING_KEY))
      .limit(1);

    if (row?.value) {
      const parsed = JSON.parse(row.value) as Partial<StoredIosReleaseManifest>;
      if (parsed && typeof parsed === 'object' && parsed.storageKind) {
        const storageKind =
          parsed.storageKind === 'server_storage'
            ? 'server_storage'
            : parsed.storageKind === 'external_https'
              ? 'external_https'
              : 'none';
        return {
          storageKind,
          signingMode: normalizeIosSigningMode(
            parsed.signingMode,
            `${parsed.fileName || ''} ${parsed.externalUrl || ''}`
          ),
          version: String(parsed.version || IOS_DEFAULT_VERSION),
          buildNumber: isValidIosBuildNumber(parsed.buildNumber)
            ? parsed.buildNumber
            : IOS_DEFAULT_BUILD_NUMBER,
          bundleId: String(parsed.bundleId || IOS_DEFAULT_BUNDLE_ID),
          fileName: String(parsed.fileName || 'DABERHA-AI.ipa'),
          fileSizeBytes: Number(parsed.fileSizeBytes || 0),
          sha256: String(parsed.sha256 || ''),
          updatedAtIso: String(parsed.updatedAtIso || new Date().toISOString()),
          minIosVersion: String(parsed.minIosVersion || IOS_DEFAULT_MIN_OS),
          externalUrl: parsed.externalUrl ? String(parsed.externalUrl) : null,
          storedFileKey: parsed.storedFileKey ? String(parsed.storedFileKey) : null,
          releasePageUrl: parsed.releasePageUrl ? String(parsed.releasePageUrl) : null,
          changelog: sanitizeChangelogLines(parsed.changelog),
          changelogEn: sanitizeChangelogLines(parsed.changelogEn),
          verifiedAtIso: parsed.verifiedAtIso ? String(parsed.verifiedAtIso) : null,
          verifiedSourceNoteAr: parsed.verifiedSourceNoteAr ? String(parsed.verifiedSourceNoteAr) : null,
          enabled: Boolean(parsed.enabled),
        };
      }
    }
  } catch (err) {
    console.error('Failed to read iOS release manifest from DB:', err);
  }

  return readEnvIosManifest();
}

async function persistIosReleaseManifest(manifest: StoredIosReleaseManifest): Promise<void> {
  const serialized = JSON.stringify(manifest);
  await db
    .insert(siteSettings)
    .values({
      key: IOS_RELEASE_SETTING_KEY,
      value: serialized,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: {
        value: serialized,
        updatedAt: new Date(),
      },
    });
}

export async function resolveVerifiedServerIpaForDownload(): Promise<{
  filePath: string;
  downloadFileName: string;
  fileSizeBytes: number;
  sha256: string;
} | null> {
  const manifest = await loadIosReleaseManifest();
  if (!manifest || !manifest.enabled || manifest.storageKind !== 'server_storage') {
    return null;
  }
  const fileKey = manifest.storedFileKey || SAFE_STORED_IPA_FILENAME;
  const resolved = resolveConfinedIpaPath(fileKey);
  if (!resolved) {
    return null;
  }

  let stat = await fs.stat(resolved).catch(() => null);
  if (!stat || !stat.isFile() || stat.size < IOS_IPA_MIN_BYTES) {
    const restored = await restoreIpaBlobFromDbIfMissing(resolved);
    if (!restored) return null;
    stat = await fs.stat(resolved).catch(() => null);
  }
  if (!stat || !stat.isFile() || stat.size < IOS_IPA_MIN_BYTES || stat.size > IOS_IPA_MAX_BYTES) {
    return null;
  }

  const realSha = await computeFileSha256(resolved).catch(() => '');
  const expectedSha = normalizeSha256Hex(manifest.sha256);
  if (!realSha || (expectedSha && realSha !== expectedSha)) {
    return null;
  }

  const safeDownloadName =
    (manifest.fileName || 'DABERHA-AI.ipa')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 80) || 'DABERHA-AI.ipa';

  return {
    filePath: resolved,
    downloadFileName: safeDownloadName.toLowerCase().endsWith('.ipa')
      ? safeDownloadName
      : `${safeDownloadName}.ipa`,
    fileSizeBytes: stat.size,
    sha256: realSha,
  };
}

export async function getPublicIosReleaseStatus(
  forceRefresh = false
): Promise<PublicIosReleasePayload> {
  const manifest = await loadIosReleaseManifest();
  if (!manifest || !manifest.enabled) {
    return buildPublicIosReleasePayload({ manifest, fileExistsAndVerified: false });
  }

  if (manifest.storageKind === 'server_storage') {
    const resolved = await resolveVerifiedServerIpaForDownload();
    if (!resolved) {
      return buildPublicIosReleasePayload({ manifest, fileExistsAndVerified: false });
    }
    return buildPublicIosReleasePayload({
      manifest: {
        ...manifest,
        fileSizeBytes: resolved.fileSizeBytes,
        sha256: resolved.sha256,
      },
      fileExistsAndVerified: true,
    });
  }

  if (manifest.storageKind !== 'external_https' || !manifest.externalUrl) {
    return buildPublicIosReleasePayload({ manifest, fileExistsAndVerified: false });
  }

  const live = await verifyExternalIpaUrlLive(manifest.externalUrl, forceRefresh);
  const effectiveSize = live.sizeBytes ?? manifest.fileSizeBytes;

  return buildPublicIosReleasePayload({
    manifest: {
      ...manifest,
      fileSizeBytes: effectiveSize,
      verifiedAtIso: live.verified ? new Date().toISOString() : manifest.verifiedAtIso,
      verifiedSourceNoteAr: live.noteAr,
    },
    fileExistsAndVerified: live.verified && effectiveSize >= IOS_IPA_MIN_BYTES,
  });
}

export async function saveUploadedIpaRelease(params: {
  buffer: Buffer;
  originalFileName: string;
  version: string;
  buildNumber: number;
  signingMode?: IosSigningMode;
  minIosVersion?: string;
  releasePageUrl?: string | null;
  changelog?: string[] | string;
  changelogEn?: string[] | string;
  enabled: boolean;
}): Promise<{ ok: boolean; errorAr?: string; publicStatus?: PublicIosReleasePayload }> {
  if (!isValidAppVersion(params.version)) {
    return { ok: false, errorAr: 'صيغة رقم إصدار iOS غير صالحة (مثال صحيح: 1.0.1).' };
  }
  if (!isValidIosBuildNumber(params.buildNumber)) {
    return { ok: false, errorAr: 'رقم البناء (Build Number) يجب أن يكون عدداً صحيحاً موجباً.' };
  }

  const binaryCheck = validateIpaBinaryBuffer(params.buffer, params.originalFileName);
  if (!binaryCheck.valid) {
    return { ok: false, errorAr: binaryCheck.errorAr || 'ملف IPA غير صالح أو تالف.' };
  }

  const realSha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');
  const storageDir = getIosStorageDirectory();
  await fs.mkdir(storageDir, { recursive: true });

  const finalPath = resolveConfinedIpaPath(SAFE_STORED_IPA_FILENAME);
  if (!finalPath) {
    return { ok: false, errorAr: 'تعذّر تهيئة مسار التخزين المعزول لملف IPA.' };
  }

  const tmpPath = `${finalPath}.tmp-${crypto.randomBytes(6).toString('hex')}`;
  await fs.writeFile(tmpPath, params.buffer);
  await fs.rename(tmpPath, finalPath);

  const persistedInDb = await persistIpaBlobInDb(params.buffer);
  const resolvedSigningMode: IosSigningMode =
    params.signingMode === 'signed' ? 'signed' : 'unsigned_ksign';

  const manifest: StoredIosReleaseManifest = {
    storageKind: 'server_storage',
    signingMode: resolvedSigningMode,
    version: params.version.trim(),
    buildNumber: params.buildNumber,
    bundleId: IOS_DEFAULT_BUNDLE_ID,
    fileName: 'DABERHA-AI.ipa',
    fileSizeBytes: params.buffer.byteLength,
    sha256: realSha256,
    updatedAtIso: new Date().toISOString(),
    minIosVersion: (params.minIosVersion || IOS_DEFAULT_MIN_OS).trim().slice(0, 32),
    externalUrl: null,
    storedFileKey: SAFE_STORED_IPA_FILENAME,
    releasePageUrl: validateIosReleasePageUrl(params.releasePageUrl),
    changelog: sanitizeChangelogLines(params.changelog),
    changelogEn: sanitizeChangelogLines(params.changelogEn),
    verifiedAtIso: new Date().toISOString(),
    verifiedSourceNoteAr: persistedInDb
      ? 'تم فحص بنية حزمة IPA (ترويسة ZIP ووجود Payload/*.app/Info.plist)، وحفظ نسخة في تخزين الموقع وحساب بصمة SHA-256 الحقيقية تلقائياً.'
      : 'تم فحص بنية حزمة IPA (ترويسة ZIP ووجود Payload/*.app/Info.plist) وحفظها في تخزين الموقع وحساب بصمة SHA-256 الحقيقية تلقائياً.',
    enabled: params.enabled,
  };

  await persistIosReleaseManifest(manifest);
  externalIosCheckCache = null;
  const publicStatus = await getPublicIosReleaseStatus(false);
  return { ok: true, publicStatus };
}

export async function saveExternalIosRelease(params: {
  externalUrl: string;
  releasePageUrl?: string | null;
  signingMode?: IosSigningMode;
  version: string;
  buildNumber: number;
  sha256: string;
  fileName?: string;
  minIosVersion?: string;
  fileSizeBytes?: number;
  changelog?: string[] | string;
  changelogEn?: string[] | string;
  enabled: boolean;
}): Promise<{ ok: boolean; errorAr?: string; publicStatus?: PublicIosReleasePayload }> {
  if (!isValidAppVersion(params.version)) {
    return { ok: false, errorAr: 'صيغة رقم إصدار iOS غير صالحة (مثال صحيح: 1.0.1).' };
  }
  if (!isValidIosBuildNumber(params.buildNumber)) {
    return { ok: false, errorAr: 'رقم البناء (Build Number) يجب أن يكون عدداً صحيحاً موجباً.' };
  }
  const sha = normalizeSha256Hex(params.sha256);
  if (!sha) {
    return { ok: false, errorAr: 'قيمة SHA-256 غير صالحة (يجب أن تكون 64 حرفاً سداسياً حقيقياً).' };
  }

  const urlCheck = validateExternalIpaUrl(params.externalUrl);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    return { ok: false, errorAr: urlCheck.errorAr || 'رابط تنزيل IPA المباشر غير صالح.' };
  }

  const live = await verifyExternalIpaUrlLive(urlCheck.normalizedUrl, true);
  if (!live.verified) {
    return {
      ok: false,
      errorAr: live.errorAr || 'تعذّر التحقق من توفر ملف IPA المباشر. لم يتم تفعيل رابط التنزيل.',
    };
  }

  const resolvedSize =
    live.sizeBytes ??
    (params.fileSizeBytes && params.fileSizeBytes > 0 ? Math.floor(params.fileSizeBytes) : 0);
  if (resolvedSize < IOS_IPA_MIN_BYTES) {
    return {
      ok: false,
      errorAr:
        'لم يُرجع الخادم حجم ملف IPA (Content-Length). تأكد من أن الرابط يشير لملف IPA مباشر أو أدخل الحجم الصحيح بالبايت.',
    };
  }

  const resolvedSigningMode = normalizeIosSigningMode(
    params.signingMode,
    `${params.fileName || ''} ${urlCheck.normalizedUrl}`
  );

  const manifest: StoredIosReleaseManifest = {
    storageKind: 'external_https',
    signingMode: resolvedSigningMode,
    version: params.version.trim(),
    buildNumber: params.buildNumber,
    bundleId: IOS_DEFAULT_BUNDLE_ID,
    fileName: (params.fileName || 'DABERHA-AI.ipa').trim().slice(0, 80) || 'DABERHA-AI.ipa',
    fileSizeBytes: resolvedSize,
    sha256: sha,
    updatedAtIso: new Date().toISOString(),
    minIosVersion: (params.minIosVersion || IOS_DEFAULT_MIN_OS).trim().slice(0, 32),
    externalUrl: urlCheck.normalizedUrl,
    storedFileKey: null,
    releasePageUrl: validateIosReleasePageUrl(params.releasePageUrl),
    changelog: sanitizeChangelogLines(params.changelog),
    changelogEn: sanitizeChangelogLines(params.changelogEn),
    verifiedAtIso: new Date().toISOString(),
    verifiedSourceNoteAr: live.noteAr,
    enabled: params.enabled,
  };

  await persistIosReleaseManifest(manifest);
  const publicStatus = await getPublicIosReleaseStatus(false);
  return { ok: true, publicStatus };
}

export async function clearIosRelease(): Promise<void> {
  const existing = await loadIosReleaseManifest();
  if (existing?.storedFileKey) {
    const resolved = resolveConfinedIpaPath(existing.storedFileKey);
    if (resolved) {
      await fs.unlink(resolved).catch(() => {});
    }
  }
  await deleteIpaBlobFromDb();
  externalIosCheckCache = null;
  const emptyManifest: StoredIosReleaseManifest = {
    storageKind: 'none',
    signingMode: 'unsigned_ksign',
    version: IOS_DEFAULT_VERSION,
    buildNumber: IOS_DEFAULT_BUILD_NUMBER,
    bundleId: IOS_DEFAULT_BUNDLE_ID,
    fileName: 'DABERHA-AI.ipa',
    fileSizeBytes: 0,
    sha256: '',
    updatedAtIso: new Date().toISOString(),
    minIosVersion: IOS_DEFAULT_MIN_OS,
    externalUrl: null,
    storedFileKey: null,
    releasePageUrl: null,
    changelog: [],
    changelogEn: [],
    verifiedAtIso: null,
    verifiedSourceNoteAr: null,
    enabled: false,
  };
  await persistIosReleaseManifest(emptyManifest);
}
