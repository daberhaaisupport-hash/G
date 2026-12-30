/**
 * DABERHA ANDROID APP DOWNLOAD CENTER — Pure Decoupled Validation & Formatting Logic
 *
 * Covers:
 * - Strict SSRF-safe HTTPS external APK URL validation (blocks private/loopback/metadata hosts)
 * - APK binary header & size validation (ZIP/APK magic bytes + AndroidManifest.xml signature check)
 * - Real SHA-256 hex validation & formatting
 * - SemVer / version string & Arabic changelog sanitization
 * - Honest availability gating (never marks a release downloadable without verified real file + SHA-256)
 */

export const ANDROID_RELEASE_SETTING_KEY = 'android_app_release_v1';

export const ANDROID_APK_MIN_BYTES = 1024; // Minimum realistic non-empty ZIP/APK archive
export const ANDROID_APK_MAX_BYTES = 250 * 1024 * 1024; // 250 MB upper safety bound

export type AndroidStorageKind = 'none' | 'external_https' | 'server_storage';

export interface StoredAndroidReleaseManifest {
  storageKind: AndroidStorageKind;
  version: string;
  versionCode?: number | null;
  packageName?: string | null;
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  updatedAtIso: string;
  changelog: string[];
  changelogEn?: string[];
  minAndroidVersion: string;
  externalUrl: string | null;
  storedFileKey: string | null;
  verifiedAtIso: string | null;
  verifiedSourceNoteAr: string | null;
  enabled: boolean;
}

export interface ArchivedAndroidReleaseSummary {
  version: string;
  versionCode: number | null;
  fileName: string;
  fileSizeBytes: number;
  fileSizeFormatted: string | null;
  sha256: string;
  updatedAtIso: string | null;
  downloadUrl: string;
}

export interface PublicAndroidReleasePayload {
  available: boolean;
  status: 'ready' | 'preparing';
  statusMessageAr: string;
  appName: string;
  packageHint: string;
  packageName: string;
  storageKind: AndroidStorageKind;
  version: string | null;
  versionCode: number | null;
  fileName: string | null;
  fileSizeBytes: number | null;
  fileSizeFormatted: string | null;
  updatedAtIso: string | null;
  sha256: string | null;
  changelog: string[];
  changelogEn: string[];
  minAndroidVersion: string;
  downloadUrl: string | null;
  verifiedAtIso: string | null;
  integrityNoteAr: string;
  previousReleases?: ArchivedAndroidReleaseSummary[];
}

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;
const VERSION_RE = /^[0-9]+\.[0-9]+(\.[0-9]+)?(-[a-zA-Z0-9._-]+)?$/;

/**
 * Validates a 64-char hexadecimal SHA-256 checksum.
 */
export function isValidSha256Hex(value: string | null | undefined): boolean {
  if (!value) return false;
  return SHA256_HEX_RE.test(value.trim());
}

/**
 * Normalizes a SHA-256 hash to lowercase 64-hex string or null if invalid.
 */
export function normalizeSha256Hex(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value.trim().toLowerCase();
  return SHA256_HEX_RE.test(cleaned) ? cleaned : null;
}

/**
 * Validates semantic version format (e.g. 1.0.0, 2.1.4-beta.1).
 */
export function isValidAppVersion(version: string | null | undefined): boolean {
  if (!version) return false;
  const trimmed = version.trim();
  return trimmed.length >= 3 && trimmed.length <= 32 && VERSION_RE.test(trimmed);
}

/**
 * Formats file size in bytes into a clean human-readable MB/KB label.
 */
export function formatApkFileSize(bytes: number | null | undefined): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${Math.round(bytes)} B`;
}

/**
 * Checks whether an IPv4 or IPv6 address string is private, loopback, link-local, or reserved.
 */
export function isBlockedPrivateIp(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!cleaned) return true;

  // IPv6 checks
  if (cleaned.includes(':')) {
    if (cleaned === '::1' || cleaned === '::' || cleaned === '0:0:0:0:0:0:0:1') return true;
    if (cleaned.startsWith('fe80:') || cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true;
    // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1)
    if (cleaned.startsWith('::ffff:')) {
      return isBlockedPrivateIp(cleaned.slice('::ffff:'.length));
    }
    return false;
  }

  // IPv4 checks
  const parts = cleaned.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;

  const [a, b] = nums;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

/**
 * Validates an external APK download URL strictly against SSRF and unsafe schemes.
 * - Requires HTTPS only.
 * - Rejects embedded credentials, localhost, private/link-local IPs, and internal hostnames.
 */
export function validateExternalApkUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl: string | null;
  errorAr: string | null;
} {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, normalizedUrl: null, errorAr: 'يرجى إدخال رابط تنزيل مباشر بصيغة HTTPS.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalizedUrl: null, errorAr: 'صيغة رابط التنزيل غير صالحة.' };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalizedUrl: null,
      errorAr: 'يُسمح فقط بروابط HTTPS المباشرة والآمنة لتنزيل ملف APK.',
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
      errorAr: 'هذا العنوان داخلي أو غير مسموح به كرابط تنزيل خارجي.',
    };
  }

  return { valid: true, normalizedUrl: parsed.toString(), errorAr: null };
}

/**
 * Validates an uploaded APK binary buffer:
 * - Size within safe bounds (1 KB .. 250 MB)
 * - Valid ZIP/APK Local File Header magic bytes (PK\x03\x04)
 * - Presence of AndroidManifest.xml entry marker inside the APK ZIP archive
 */
export function validateApkBinaryBuffer(
  bytes: Uint8Array,
  fileName?: string
): { valid: boolean; errorAr: string | null } {
  if (fileName && !fileName.trim().toLowerCase().endsWith('.apk')) {
    return { valid: false, errorAr: 'يجب أن يكون امتداد الملف ‎.apk‎ فقط.' };
  }

  if (!bytes || bytes.byteLength < ANDROID_APK_MIN_BYTES) {
    return { valid: false, errorAr: 'حجم الملف صغير جداً ولا يمثل حزمة APK صالحة.' };
  }

  if (bytes.byteLength > ANDROID_APK_MAX_BYTES) {
    return {
      valid: false,
      errorAr: 'حجم ملف APK يتجاوز الحد الأقصى المسموح به (250 ميجابايت).',
    };
  }

  // APK files are ZIP archives starting with PK\x03\x04
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
    return {
      valid: false,
      errorAr: 'صيغة الملف غير صالحة: ملف APK الحقيقي يجب أن يبدأ بترويسة حزمة ZIP/APK الصحيحة.',
    };
  }

  // Scan bytes for ASCII "AndroidManifest.xml" entry name (every valid Android APK contains it)
  const needle = 'AndroidManifest.xml';
  const needleBytes = new Uint8Array(needle.length);
  for (let i = 0; i < needle.length; i += 1) {
    needleBytes[i] = needle.charCodeAt(i);
  }

  let foundManifest = false;
  const maxStart = bytes.byteLength - needleBytes.length;
  for (let i = 0; i <= maxStart; i += 1) {
    if (bytes[i] !== needleBytes[0]) continue;
    let match = true;
    for (let j = 1; j < needleBytes.length; j += 1) {
      if (bytes[i + j] !== needleBytes[j]) {
        match = false;
        break;
      }
    }
    if (match) {
      foundManifest = true;
      break;
    }
  }

  if (!foundManifest) {
    return {
      valid: false,
      errorAr: 'الملف المرفوع هو أرشيف ZIP لكنه لا يحتوي على AndroidManifest.xml الخاص بتطبيقات Android.',
    };
  }

  return { valid: true, errorAr: null };
}

/**
 * Sanitizes changelog lines (from multiline text or string array) safely.
 */
export function sanitizeChangelogLines(input: string | string[] | null | undefined): string[] {
  const rawList = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/\r?\n/)
      : [];

  return rawList
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter((line) => line.length > 0)
    .slice(0, 20)
    .map((line) => line.slice(0, 220));
}

/**
 * Builds the strict, honest public payload returned by GET /api/public/android-release.
 * NEVER marks `available: true` unless a verified real file exists AND has a valid SHA-256.
 */
export function buildPublicAndroidReleasePayload(params: {
  manifest: StoredAndroidReleaseManifest | null;
  fileExistsAndVerified: boolean;
  serverDownloadPath?: string;
}): PublicAndroidReleasePayload {
  const { manifest, fileExistsAndVerified, serverDownloadPath = '/api/public/android-release/file' } =
    params;

  const basePreparing: PublicAndroidReleasePayload = {
    available: false,
    status: 'preparing',
    statusMessageAr: 'التطبيق قيد التجهيز',
    appName: 'DABERHA AI',
    packageHint: 'Android APK',
    packageName: manifest?.packageName || 'ai.daberha.android',
    storageKind: 'none',
    version: null,
    versionCode: null,
    fileName: null,
    fileSizeBytes: null,
    fileSizeFormatted: null,
    updatedAtIso: null,
    sha256: null,
    changelog: [],
    changelogEn: [],
    minAndroidVersion: manifest?.minAndroidVersion || 'Android 8.0+',
    downloadUrl: null,
    verifiedAtIso: null,
    integrityNoteAr:
      'لم يُرفع ملف APK فعلي بعد. ستظهر بصمة SHA-256 الحقيقية ورابط التنزيل المباشر تلقائياً فور رفع الإصدار والتحقق من وجوده.',
  };

  if (!manifest || !manifest.enabled || !fileExistsAndVerified) {
    return basePreparing;
  }

  const sha = normalizeSha256Hex(manifest.sha256);
  if (!sha || !isValidAppVersion(manifest.version) || manifest.fileSizeBytes <= 0) {
    return basePreparing;
  }

  let downloadUrl: string | null = null;
  if (manifest.storageKind === 'external_https' && manifest.externalUrl) {
    const check = validateExternalApkUrl(manifest.externalUrl);
    if (!check.valid || !check.normalizedUrl) return basePreparing;
    downloadUrl = check.normalizedUrl;
  } else if (manifest.storageKind === 'server_storage' && manifest.storedFileKey) {
    downloadUrl = serverDownloadPath;
  } else {
    return basePreparing;
  }

  const versionCode =
    typeof manifest.versionCode === 'number' && Number.isInteger(manifest.versionCode) && manifest.versionCode > 0
      ? manifest.versionCode
      : null;

  return {
    available: true,
    status: 'ready',
    statusMessageAr: 'الإصدار متاح للتنزيل المباشر',
    appName: 'DABERHA AI',
    packageHint: 'Android APK',
    packageName: manifest.packageName?.trim() || 'ai.daberha.android',
    storageKind: manifest.storageKind,
    version: manifest.version.trim(),
    versionCode,
    fileName: manifest.fileName || `daberha-ai-v${manifest.version.trim()}.apk`,
    fileSizeBytes: manifest.fileSizeBytes,
    fileSizeFormatted: formatApkFileSize(manifest.fileSizeBytes),
    updatedAtIso: manifest.updatedAtIso,
    sha256: sha,
    changelog: sanitizeChangelogLines(manifest.changelog),
    changelogEn: sanitizeChangelogLines(manifest.changelogEn),
    minAndroidVersion: manifest.minAndroidVersion || 'Android 8.0+',
    downloadUrl,
    verifiedAtIso: manifest.verifiedAtIso,
    integrityNoteAr:
      manifest.verifiedSourceNoteAr ||
      'تم التحقق من توفر ملف APK وبصمة SHA-256 الفعلية على الخادم. يُنصح دائماً بمطابقة قيمة SHA-256 على جهازك قبل التثبيت.',
  };
}
