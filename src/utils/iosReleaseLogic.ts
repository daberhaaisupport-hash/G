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

export const IOS_IPA_MIN_BYTES = 10 * 1024; // 10 KB realistic lower bound for an IPA
export const IOS_IPA_MAX_BYTES = 250 * 1024 * 1024; // 250 MB upper safety bound

export type IosStorageKind = 'none' | 'server_storage' | 'external_https';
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
  storedFileKey?: string | null;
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
  storageKind: IosStorageKind;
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
 * Validates an uploaded iOS IPA binary buffer:
 * - Requires .ipa extension and realistic file size bounds
 * - Requires ZIP Local File Header (PK\x03\x04) and End-of-Central-Directory (PK\x05\x06)
 * - Requires Payload/ and .app/Info.plist entries inside the archive
 * Rejects corrupted, truncated, empty, or non-IPA files.
 */
export function validateIpaBinaryBuffer(
  buffer: Uint8Array,
  originalFileName: string
): { valid: boolean; errorAr: string | null } {
  const cleanName = (originalFileName || '').trim().toLowerCase();
  if (!cleanName.endsWith('.ipa')) {
    return { valid: false, errorAr: 'يُسمح فقط برفع ملفات تطبيقات iOS بصيغة .ipa.' };
  }
  if (!buffer || buffer.byteLength < IOS_IPA_MIN_BYTES) {
    return {
      valid: false,
      errorAr: 'حجم ملف IPA صغير جداً ولا يمثل حزمة تطبيق iOS حقيقية ومكتملة.',
    };
  }
  if (buffer.byteLength > IOS_IPA_MAX_BYTES) {
    return {
      valid: false,
      errorAr: 'حجم ملف IPA يتجاوز الحد الأقصى المسموح به (250 MB).',
    };
  }

  // Verify ZIP Local File Header signature: PK\x03\x04
  if (
    buffer[0] !== 0x50 ||
    buffer[1] !== 0x4b ||
    buffer[2] !== 0x03 ||
    buffer[3] !== 0x04
  ) {
    return {
      valid: false,
      errorAr: 'الملف المرفوع ليس أرشيف IPA صالحاً (ترويسة ZIP مفقودة أو تالفة).',
    };
  }

  // Verify ZIP End of Central Directory (PK\x05\x06) in tail 66KB (detects truncated/corrupt uploads)
  const tailStart = Math.max(0, buffer.byteLength - 66_000);
  let hasEocd = false;
  for (let i = buffer.byteLength - 22; i >= tailStart; i -= 1) {
    if (
      buffer[i] === 0x50 &&
      buffer[i + 1] === 0x4b &&
      buffer[i + 2] === 0x05 &&
      buffer[i + 3] === 0x06
    ) {
      hasEocd = true;
      break;
    }
  }
  if (!hasEocd) {
    return {
      valid: false,
      errorAr: 'أرشيف IPA غير مكتمل أو تالف (سجل نهاية ZIP غير موجود).',
    };
  }

  // Verify Payload/ and .app/Info.plist entries exist in the IPA archive
  const latin1 = Buffer.from(buffer).toString('latin1');
  const hasPayloadApp = /Payload\/[^/\x00-\x1f]+\.app\//.test(latin1);
  const hasInfoPlist = /Payload\/[^/\x00-\x1f]+\.app\/Info\.plist/.test(latin1);
  if (!hasPayloadApp || !hasInfoPlist) {
    return {
      valid: false,
      errorAr:
        'حزمة IPA غير مكتملة: يجب أن تحتوي على مجلد Payload/*.app وملف Info.plist داخل الأرشيف.',
    };
  }

  return { valid: true, errorAr: null };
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

  const defaultFileName = 'DABERHA-AI.ipa';

  const awaitingPayload: PublicIosReleasePayload = {
    available: false,
    status: 'awaiting_signed_ipa',
    storageKind: 'none',
    signingMode: resolvedSigningMode,
    statusMessageAr:
      resolvedSigningMode === 'unsigned_ksign'
        ? 'بانتظار بناء ورفع حزمة DABERHA-AI.ipa غير الموقّعة (تتطلب التوقيع لاحقاً عبر KSign)'
        : 'بانتظار نشر ملف IPA الموقّع عبر GitHub Actions',
    statusMessageEn:
      resolvedSigningMode === 'unsigned_ksign'
        ? 'Awaiting Unsigned DABERHA-AI.ipa build & upload — requires KSign signing before install'
        : 'Awaiting signed IPA publication from GitHub Actions',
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
        ? 'لا نعرض أي رابط IPA غير حقيقي أو حجم تقديري. فور إتمام بناء DABERHA-AI.ipa على macOS ورفعه إلى تخزين الموقع أو GitHub Release، يُفعّل زر التنزيل المباشر مع الحجم الحقيقي وبصمة SHA-256. ملاحظة: الحزمة غير موقّعة ولا تُثبّت مباشرة من Safari، وتحتاج توقيعاً لاحقاً عبر KSign أو أداة توقيع متوافقة.'
        : 'لا نعرض أي رابط IPA غير حقيقي أو حجم تقديري. فور إتمام التوقيع والنشر وتوثيق الرابط هنا، يُفعّل زر التنزيل المباشر مع الحجم الحقيقي وبصمة SHA-256 تلقائياً.',
    integrityNoteEn:
      resolvedSigningMode === 'unsigned_ksign'
        ? 'We never display placeholder IPA links, estimated sizes, or fake checksums. Once DABERHA-AI.ipa is built on macOS and uploaded to website storage or linked via GitHub Release, direct download activates with verified size and SHA-256. Note: this IPA is unsigned, not directly installable from Safari, and requires subsequent signing via KSign or another compatible signing method.'
        : 'We never display placeholder IPA links, estimated sizes, or fake checksums. As soon as the signed IPA is published and linked, direct download with verified size and SHA-256 activates automatically.',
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

  let resolvedDownloadUrl: string | null = null;
  if (manifest.storageKind === 'server_storage') {
    resolvedDownloadUrl = '/api/public/ios-release/file';
  } else if (manifest.storageKind === 'external_https' && manifest.externalUrl) {
    const urlCheck = validateExternalIpaUrl(manifest.externalUrl);
    if (urlCheck.valid && urlCheck.normalizedUrl) {
      resolvedDownloadUrl = urlCheck.normalizedUrl;
    }
  }

  if (!resolvedDownloadUrl) {
    return awaitingPayload;
  }

  const isUnsigned = resolvedSigningMode === 'unsigned_ksign';

  return {
    available: true,
    status: 'ready',
    storageKind: manifest.storageKind,
    signingMode: resolvedSigningMode,
    statusMessageAr: isUnsigned
      ? 'حزمة DABERHA-AI.ipa غير الموقّعة متاحة للتنزيل — تتطلب التوقيع لاحقاً عبر KSign'
      : 'الإصدار الرسمي الموقّع متاح للتنزيل المباشر',
    statusMessageEn: isUnsigned
      ? 'Unsigned DABERHA-AI.ipa ready for download — requires signing via KSign'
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
    downloadUrl: resolvedDownloadUrl,
    releasePageUrl,
    changelog: manifest.changelog?.length ? sanitizeChangelogLines(manifest.changelog) : defaultChangelogAr,
    changelogEn: manifest.changelogEn?.length
      ? sanitizeChangelogLines(manifest.changelogEn)
      : defaultChangelogEn,
    verifiedAtIso: manifest.verifiedAtIso || null,
    integrityNoteAr: isUnsigned
      ? 'تنبيه مهم: هذه حزمة IPA غير موقّعة (Unsigned IPA) وليست موقّعة بشهادة Apple ولا تُثبّت مباشرة من Safari. يجب توقيعها لاحقاً عبر KSign أو أداة توقيع متوافقة قبل التثبيت على iPhone أو iPad.'
      : manifest.verifiedSourceNoteAr ||
        'تم التحقق الحقيقي من ملف IPA وحجمه وبصمة SHA-256 من الخادم.',
    integrityNoteEn: isUnsigned
      ? 'Important: This is an Unsigned IPA — it is NOT Apple-signed and cannot be installed directly from Safari. Sign it using KSign or another compatible signing method before installing on iPhone or iPad.'
      : 'Direct IPA availability, real byte size, and SHA-256 checksum are verified server-side.',
  };
}
