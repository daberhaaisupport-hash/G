/**
 * DABERHA AI iOS IPA RELEASE — Pure Domain Logic & Security Validation
 *
 * Independent from Android APK release logic (androidReleaseLogic.ts remains 100% untouched).
 * Enforces strict SSRF-safe HTTPS URL checks, real 64-hex SHA-256 verification, and honest
 * availability gating so /download NEVER renders a fake IPA size, fake SHA-256, or dead link.
 */

import {
  formatApkFileSize,
  isBlockedPrivateIp,
  isValidAppVersion,
  normalizeSha256Hex,
  sanitizeChangelogLines,
} from './androidReleaseLogic.ts';

export const IOS_RELEASE_SETTING_KEY = 'ios_app_release_v1';
export const IOS_DEFAULT_APP_NAME = 'DABERHA AI';
export const IOS_DEFAULT_BUNDLE_ID = 'ai.daberha.ios';
export const IOS_DEFAULT_VERSION = '1.0.1';
export const IOS_DEFAULT_BUILD_NUMBER = 2;
export const IOS_DEFAULT_MIN_OS = 'iOS 15.0+';

export const IOS_IPA_MIN_BYTES = 10 * 1024; // 10 KB realistic lower bound for a signed IPA
export const IOS_IPA_MAX_BYTES = 350 * 1024 * 1024; // 350 MB upper safety bound

export type IosStorageKind = 'none' | 'external_https';
export type IosSigningMode = 'unsigned_ksign' | 'signed';

export interface StoredIosReleaseManifest {
  storageKind: IosStorageKind;
  signingMode?: IosSigningMode;
  version: string;
  buildNumber: number;
  bundleId: string;
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  updatedAtIso: string;
  minIosVersion: string;
  externalUrl: string | null;
  releasePageUrl: string | null;
  changelog: string[];
  changelogEn: string[];
  verifiedAtIso: string | null;
  verifiedSourceNoteAr: string | null;
  enabled: boolean;
}

export interface PublicIosReleasePayload {
  available: boolean;
  status: 'ready' | 'awaiting_signed_ipa';
  signingMode: IosSigningMode;
  statusMessageAr: string;
  statusMessageEn: string;
  appName: string;
  bundleId: string;
  targetVersion: string;
  targetBuildNumber: number;
  version: string | null;
  buildNumber: number | null;
  fileName: string | null;
  fileSizeBytes: number | null;
  fileSizeFormatted: string | null;
  updatedAtIso: string | null;
  sha256: string | null;
  minIosVersion: string;
  downloadUrl: string | null;
  releasePageUrl: string | null;
  changelog: string[];
  changelogEn: string[];
  verifiedAtIso: string | null;
  integrityNoteAr: string;
  integrityNoteEn: string;
}

export const formatIosFileSize = formatApkFileSize;

export function isValidIosBuildNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 999_999;
}

export function normalizeIosSigningMode(
  value: unknown,
  hintText?: string | null
): IosSigningMode {
  if (value === 'unsigned_ksign' || value === 'signed') {
    return value;
  }
  if (hintText && /unsigned|ksign/i.test(hintText)) {
    return 'unsigned_ksign';
  }
  return 'signed';
}

/**
 * Validates an external HTTPS IPA download URL strictly against SSRF & unsafe schemes.
 * Allows direct public HTTPS hosts such as GitHub Releases, Cloudflare R2, GCS, or S3.
 */
export function validateExternalIpaUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl: string | null;
  errorAr: string | null;
} {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, normalizedUrl: null, errorAr: 'يرجى إدخال رابط تنزيل IPA مباشر بصيغة HTTPS.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalizedUrl: null, errorAr: 'صيغة رابط ملف IPA غير صالحة.' };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalizedUrl: null,
      errorAr: 'يُسمح فقط بروابط HTTPS المباشرة والآمنة لتنزيل ملف IPA.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalizedUrl: null,
      errorAr: 'لا يُسمح بتضمين بيانات دخول داخل رابط التنزيل.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    isBlockedPrivateIp(host)
  ) {
    return {
      valid: false,
      normalizedUrl: null,
      errorAr: 'هذا العنوان داخلي أو غير مسموح به كرابط تنزيل عام.',
    };
  }

  return { valid: true, normalizedUrl: parsed.toString(), errorAr: null };
}

/**
 * Validates an optional public GitHub Release page URL (HTTPS public URL only).
 */
export function validateIosReleasePageUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const check = validateExternalIpaUrl(rawUrl);
  return check.valid ? check.normalizedUrl : null;
}

/**
 * Builds the strict, honest public payload returned by GET /api/public/ios-release.
 * NEVER exposes `available: true`, fake size, fake SHA-256, or a dead download link unless
 * a real signed IPA URL has been live-verified with real size (>0) and 64-hex SHA-256.
 */
export function buildPublicIosReleasePayload(params: {
  manifest: StoredIosReleaseManifest | null;
  fileExistsAndVerified: boolean;
}): PublicIosReleasePayload {
  const { manifest, fileExistsAndVerified } = params;

  const defaultChangelogAr = [
    'تسجيل دخول Google آمن عبر Apple ASWebAuthenticationSession مع عودة سلسة للتطبيق وحفظ الجلسة.',
    'ماسح QR أصلي بكاميرا AVFoundation مع التركيز التلقائي وزر الفلاش والربط الفوري مع Android وAndroid TV.',
    'دعم كامل لمحفظة DABERHA WALLET، ومكافآت Daily Streak، ورفع الصور والملفات، والمحادثات الصوتية.',
  ];
  const defaultChangelogEn = [
    'Native Google OAuth via Apple ASWebAuthenticationSession with persistent session cookies across cold restarts.',
    'Native AVFoundation QR scanner with continuous autofocus, tap-to-focus, torch toggle, and seamless iPhone-to-Android/TV pairing.',
    'Full support for DABERHA WALLET, Daily Streak Rewards, camera/file uploads, and Arabic & English voice conversations.',
  ];

  const targetVersion =
    manifest?.version && isValidAppVersion(manifest.version)
      ? manifest.version.trim()
      : IOS_DEFAULT_VERSION;
  const targetBuildNumber = isValidIosBuildNumber(manifest?.buildNumber)
    ? manifest.buildNumber
    : IOS_DEFAULT_BUILD_NUMBER;
  const bundleId = manifest?.bundleId?.trim() || IOS_DEFAULT_BUNDLE_ID;
  const minIosVersion = manifest?.minIosVersion?.trim() || IOS_DEFAULT_MIN_OS;
  const releasePageUrl = validateIosReleasePageUrl(manifest?.releasePageUrl);
  const resolvedSigningMode: IosSigningMode = manifest
    ? normalizeIosSigningMode(
        manifest.signingMode,
        `${manifest.fileName || ''} ${manifest.externalUrl || ''}`
      )
    : 'unsigned_ksign';

  const defaultFileName =
    resolvedSigningMode === 'unsigned_ksign' ? 'DABERHA-AI-unsigned.ipa' : 'DABERHA-AI.ipa';

  const awaitingPayload: PublicIosReleasePayload = {
    available: false,
    status: 'awaiting_signed_ipa',
    signingMode: resolvedSigningMode,
    statusMessageAr:
      resolvedSigningMode === 'unsigned_ksign'
        ? 'بانتظار رفع حزمة IPA غير الموقّعة عبر GitHub Actions (macOS 15) للتوقيع لاحقاً عبر KSign'
        : 'بانتظار نشر ملف IPA الموقّع عبر GitHub Actions (macOS 15)',
    statusMessageEn:
      resolvedSigningMode === 'unsigned_ksign'
        ? 'Awaiting Unsigned IPA build from GitHub Actions (macOS 15) — requires KSign signing'
        : 'Awaiting signed IPA publication from GitHub Actions (macOS 15)',
    appName: IOS_DEFAULT_APP_NAME,
    bundleId,
    targetVersion,
    targetBuildNumber,
    version: targetVersion,
    buildNumber: targetBuildNumber,
    fileName: defaultFileName,
    fileSizeBytes: null,
    fileSizeFormatted: null,
    updatedAtIso: null,
    sha256: null,
    minIosVersion,
    downloadUrl: null,
    releasePageUrl,
    changelog: manifest?.changelog?.length ? sanitizeChangelogLines(manifest.changelog) : defaultChangelogAr,
    changelogEn: manifest?.changelogEn?.length
      ? sanitizeChangelogLines(manifest.changelogEn)
      : defaultChangelogEn,
    verifiedAtIso: null,
    integrityNoteAr:
      resolvedSigningMode === 'unsigned_ksign'
        ? 'لا نعرض أي رابط IPA غير حقيقي أو حجم تقديري. فور إتمام بناء DABERHA-AI-unsigned.ipa على GitHub Actions (macOS 15) ورفعه إلى GitHub Release وربطه هنا، يُفعّل زر التنزيل مع الحجم الحقيقي وبصمة SHA-256. ملاحظة: الحزمة غير موقّعة ولا تُثبّت مباشرة من Safari، وتحتاج توقيعاً لاحقاً عبر KSign.'
        : 'لا نعرض أي رابط IPA غير حقيقي أو حجم تقديري. فور إتمام التوقيع والنشر على GitHub Release وتوثيق الرابط هنا، يُفعّل زر التنزيل المباشر مع الحجم الحقيقي وبصمة SHA-256 تلقائياً.',
    integrityNoteEn:
      resolvedSigningMode === 'unsigned_ksign'
        ? 'We never display placeholder IPA links, estimated sizes, or fake checksums. Once DABERHA-AI-unsigned.ipa is built on GitHub Actions (macOS 15), published to GitHub Release, and linked, download activates with verified size and SHA-256. Note: this IPA is unsigned, not directly installable from Safari, and requires subsequent signing via KSign.'
        : 'We never display placeholder IPA links, estimated sizes, or fake checksums. As soon as the signed IPA is published to GitHub Release and linked, direct download with verified size and SHA-256 activates automatically.',
  };

  if (!manifest || !manifest.enabled || !fileExistsAndVerified) {
    return awaitingPayload;
  }

  const sha = normalizeSha256Hex(manifest.sha256);
  if (
    !sha ||
    !isValidAppVersion(manifest.version) ||
    !isValidIosBuildNumber(manifest.buildNumber) ||
    manifest.fileSizeBytes < IOS_IPA_MIN_BYTES ||
    manifest.fileSizeBytes > IOS_IPA_MAX_BYTES
  ) {
    return awaitingPayload;
  }

  if (manifest.storageKind !== 'external_https' || !manifest.externalUrl) {
    return awaitingPayload;
  }

  const urlCheck = validateExternalIpaUrl(manifest.externalUrl);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    return awaitingPayload;
  }

  const isUnsigned = resolvedSigningMode === 'unsigned_ksign';

  return {
    available: true,
    status: 'ready',
    signingMode: resolvedSigningMode,
    statusMessageAr: isUnsigned
      ? 'حزمة IPA غير موقّعة متاحة للتنزيل — تتطلب التوقيع لاحقاً عبر KSign'
      : 'الإصدار الرسمي الموقّع متاح للتنزيل المباشر',
    statusMessageEn: isUnsigned
      ? 'Unsigned IPA available for download — requires signing via KSign'
      : 'Verified signed iOS release ready for direct download',
    appName: IOS_DEFAULT_APP_NAME,
    bundleId,
    targetVersion: manifest.version.trim(),
    targetBuildNumber: manifest.buildNumber,
    version: manifest.version.trim(),
    buildNumber: manifest.buildNumber,
    fileName: manifest.fileName?.trim() || defaultFileName,
    fileSizeBytes: manifest.fileSizeBytes,
    fileSizeFormatted: formatIosFileSize(manifest.fileSizeBytes),
    updatedAtIso: manifest.updatedAtIso || null,
    sha256: sha,
    minIosVersion,
    downloadUrl: urlCheck.normalizedUrl,
    releasePageUrl,
    changelog: manifest.changelog?.length ? sanitizeChangelogLines(manifest.changelog) : defaultChangelogAr,
    changelogEn: manifest.changelogEn?.length
      ? sanitizeChangelogLines(manifest.changelogEn)
      : defaultChangelogEn,
    verifiedAtIso: manifest.verifiedAtIso || null,
    integrityNoteAr: isUnsigned
      ? 'تنبيه مهم: هذه حزمة IPA غير موقّعة (Unsigned IPA) وليست موقّعة بشهادة Apple ولا تُثبّت مباشرة من Safari. يجب توقيعها لاحقاً عبر KSign قبل التثبيت على iPhone أو iPad.'
      : manifest.verifiedSourceNoteAr ||
        'تم التحقق الحقيقي من رابط تنزيل IPA المباشر (HTTPS) وحجمه وبصمة SHA-256 من الخادم.',
    integrityNoteEn: isUnsigned
      ? 'Important: This is an Unsigned IPA — it is NOT Apple-signed and cannot be installed directly from Safari. Sign it using KSign before installing on iPhone or iPad.'
      : 'Direct HTTPS IPA download reachability, real byte size, and SHA-256 checksum are verified server-side.',
  };
}
