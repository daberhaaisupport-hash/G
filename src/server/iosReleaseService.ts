/**
 * DABERHA AI iOS IPA RELEASE — Server-Side Storage & Live HTTPS Verification Service
 *
 * Completely independent from Android APK release management (androidReleaseService.ts untouched).
 * Persists manifest in PostgreSQL `site_settings` under key `ios_app_release_v1` (or reads optional
 * server env vars IOS_IPA_DOWNLOAD_URL / IOS_IPA_SHA256 / IOS_IPA_VERSION / IOS_IPA_BUILD_NUMBER).
 * Supports GitHub Releases multi-hop redirects (github.com -> objects.githubusercontent.com)
 * with strict SSRF defense on every hop.
 */

import dns from 'dns/promises';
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
  type IosSigningMode,
  type PublicIosReleasePayload,
  type StoredIosReleaseManifest,
} from '../utils/iosReleaseLogic.ts';

const EXTERNAL_CHECK_CACHE_TTL_MS = 5 * 60_000;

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
        return {
          storageKind: parsed.storageKind === 'external_https' ? 'external_https' : 'none',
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

export async function getPublicIosReleaseStatus(
  forceRefresh = false
): Promise<PublicIosReleasePayload> {
  const manifest = await loadIosReleaseManifest();
  if (!manifest || !manifest.enabled || manifest.storageKind !== 'external_https' || !manifest.externalUrl) {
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
  const defaultFileName =
    resolvedSigningMode === 'unsigned_ksign' ? 'DABERHA-AI-unsigned.ipa' : 'DABERHA-AI.ipa';

  const manifest: StoredIosReleaseManifest = {
    storageKind: 'external_https',
    signingMode: resolvedSigningMode,
    version: params.version.trim(),
    buildNumber: params.buildNumber,
    bundleId: IOS_DEFAULT_BUNDLE_ID,
    fileName: (params.fileName || defaultFileName).trim().slice(0, 80) || defaultFileName,
    fileSizeBytes: resolvedSize,
    sha256: sha,
    updatedAtIso: new Date().toISOString(),
    minIosVersion: (params.minIosVersion || IOS_DEFAULT_MIN_OS).trim().slice(0, 32),
    externalUrl: urlCheck.normalizedUrl,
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
  externalIosCheckCache = null;
  const emptyManifest: StoredIosReleaseManifest = {
    storageKind: 'none',
    version: IOS_DEFAULT_VERSION,
    buildNumber: IOS_DEFAULT_BUILD_NUMBER,
    bundleId: IOS_DEFAULT_BUNDLE_ID,
    fileName: 'DABERHA-AI.ipa',
    fileSizeBytes: 0,
    sha256: '',
    updatedAtIso: new Date().toISOString(),
    minIosVersion: IOS_DEFAULT_MIN_OS,
    externalUrl: null,
    releasePageUrl: null,
    changelog: [],
    changelogEn: [],
    verifiedAtIso: null,
    verifiedSourceNoteAr: null,
    enabled: false,
  };
  await persistIosReleaseManifest(emptyManifest);
}
