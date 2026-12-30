/**
 * DABERHA ANDROID APP DOWNLOAD CENTER — Server-Side Release Storage & Verification Service
 *
 * Storage Architecture (Zero Repo Bloat, Zero DB Schema Changes):
 * 1. Release manifest metadata is persisted in the existing PostgreSQL `site_settings` table
 *    under key `android_app_release_v1` (or overridden via server env vars).
 * 2. Recommended production storage: Direct HTTPS external storage (Cloudflare R2, Google Cloud
 *    Storage, AWS S3, or GitHub Releases) verified live by the server with strict SSRF checks.
 * 3. Optional admin-only runtime APK storage: Isolated directory outside the git repository
 *    (ANDROID_APK_STORAGE_DIR or os.tmpdir()/daberha-android-releases) with strict path confinement,
 *    ZIP/AndroidManifest.xml validation, and server-computed real SHA-256 checksums.
 */

import crypto from 'crypto';
import dns from 'dns/promises';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { siteSettings } from '../db/schema.ts';
import {
  ANDROID_APK_MAX_BYTES,
  ANDROID_APK_MIN_BYTES,
  ANDROID_RELEASE_SETTING_KEY,
  buildPublicAndroidReleasePayload,
  formatApkFileSize,
  isBlockedPrivateIp,
  isValidAppVersion,
  normalizeSha256Hex,
  sanitizeChangelogLines,
  validateApkBinaryBuffer,
  validateExternalApkUrl,
  type ArchivedAndroidReleaseSummary,
  type PublicAndroidReleasePayload,
  type StoredAndroidReleaseManifest,
} from '../utils/androidReleaseLogic.ts';

const SAFE_STORED_APK_FILENAME = 'daberha-ai-release.apk';
const EXTERNAL_CHECK_CACHE_TTL_MS = 5 * 60_000;
export const ANDROID_RELEASE_BLOB_SETTING_KEY = 'android_app_release_blob_v1';
const DB_BLOB_MAX_BYTES = 16 * 1024 * 1024; // 16 MB durable DB blob ceiling for compact WebView APKs

interface ExternalVerificationCacheEntry {
  url: string;
  verified: boolean;
  sizeBytes: number | null;
  checkedAtMs: number;
  noteAr: string;
}

let externalCheckCache: ExternalVerificationCacheEntry | null = null;

function getStorageDirectory(): string {
  const custom = process.env.ANDROID_APK_STORAGE_DIR?.trim();
  const base = custom ? path.resolve(custom) : path.resolve(os.tmpdir(), 'daberha-android-releases');
  return base;
}

function resolveConfinedApkPath(fileKey: string): string | null {
  const baseDir = getStorageDirectory();
  const safeBaseName = path.basename(fileKey);
  if (safeBaseName !== SAFE_STORED_APK_FILENAME) {
    return null;
  }
  const resolved = path.resolve(baseDir, safeBaseName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

/**
 * Resolves DNS for a target hostname and guarantees ALL returned IPs are public (SSRF defense).
 */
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
 * Live server-side verification for an external HTTPS APK URL.
 * Validates HTTPS + non-private DNS on every redirect hop (max 3), checks HTTP 200,
 * rejects HTML error pages, and enforces size safety bounds.
 */
export async function verifyExternalApkUrlLive(
  rawUrl: string,
  forceRefresh = false
): Promise<{
  verified: boolean;
  sizeBytes: number | null;
  errorAr: string | null;
  noteAr: string;
}> {
  const urlCheck = validateExternalApkUrl(rawUrl);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    return {
      verified: false,
      sizeBytes: null,
      errorAr: urlCheck.errorAr || 'رابط APK الخارجي غير صالح.',
      noteAr: 'رابط التنزيل الخارجي غير صالح.',
    };
  }

  const normalizedUrl = urlCheck.normalizedUrl;
  if (
    !forceRefresh &&
    externalCheckCache &&
    externalCheckCache.url === normalizedUrl &&
    Date.now() - externalCheckCache.checkedAtMs < EXTERNAL_CHECK_CACHE_TTL_MS
  ) {
    return {
      verified: externalCheckCache.verified,
      sizeBytes: externalCheckCache.sizeBytes,
      errorAr: externalCheckCache.verified ? null : externalCheckCache.noteAr,
      noteAr: externalCheckCache.noteAr,
    };
  }

  let currentUrl = normalizedUrl;
  const maxRedirects = 3;

  try {
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const parsed = new URL(currentUrl);
      const hopCheck = validateExternalApkUrl(parsed.toString());
      if (!hopCheck.valid) {
        const msg = 'تم رفض إعادة التوجيه إلى عنوان غير آمن أو غير مسموح به.';
        externalCheckCache = {
          url: normalizedUrl,
          verified: false,
          sizeBytes: null,
          checkedAtMs: Date.now(),
          noteAr: msg,
        };
        return { verified: false, sizeBytes: null, errorAr: msg, noteAr: msg };
      }

      const dnsPublic = await assertPublicDnsHost(parsed.hostname);
      if (!dnsPublic) {
        const msg = 'تعذّر التحقق من النطاق العام لرابط التنزيل الخارجي أو أنه يشير إلى شبكة خاصة.';
        externalCheckCache = {
          url: normalizedUrl,
          verified: false,
          sizeBytes: null,
          checkedAtMs: Date.now(),
          noteAr: msg,
        };
        return { verified: false, sizeBytes: null, errorAr: msg, noteAr: msg };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      let res: Response;
      try {
        res = await fetch(currentUrl, {
          method: 'HEAD',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'User-Agent': 'DABERHA-AI-Release-Verifier/1.0' },
        });
      } finally {
        clearTimeout(timer);
      }

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc || hop === maxRedirects) {
          const msg = 'رابط التنزيل يحتوي على إعادة توجيه غير مكتملة أو مفرطة.';
          externalCheckCache = {
            url: normalizedUrl,
            verified: false,
            sizeBytes: null,
            checkedAtMs: Date.now(),
            noteAr: msg,
          };
          return { verified: false, sizeBytes: null, errorAr: msg, noteAr: msg };
        }
        currentUrl = new URL(loc, currentUrl).toString();
        continue;
      }

      if (!res.ok) {
        const msg = `تعذّر الوصول إلى ملف APK الخارجي (HTTP ${res.status}).`;
        externalCheckCache = {
          url: normalizedUrl,
          verified: false,
          sizeBytes: null,
          checkedAtMs: Date.now(),
          noteAr: msg,
        };
        return { verified: false, sizeBytes: null, errorAr: msg, noteAr: msg };
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html') || contentType.includes('text/plain')) {
        const msg = 'الرابط الخارجي يُرجع صفحة ويب أو نصاً بدلاً من ملف APK مباشر.';
        externalCheckCache = {
          url: normalizedUrl,
          verified: false,
          sizeBytes: null,
          checkedAtMs: Date.now(),
          noteAr: msg,
        };
        return { verified: false, sizeBytes: null, errorAr: msg, noteAr: msg };
      }

      const rawLen = Number(res.headers.get('content-length') || 0);
      const sizeBytes = Number.isFinite(rawLen) && rawLen > 0 ? Math.floor(rawLen) : null;
      if (sizeBytes !== null && (sizeBytes < ANDROID_APK_MIN_BYTES || sizeBytes > ANDROID_APK_MAX_BYTES)) {
        const msg = 'حجم الملف المعلن من الرابط الخارجي خارج النطاق المسموح لملفات APK.';
        externalCheckCache = {
          url: normalizedUrl,
          verified: false,
          sizeBytes: null,
          checkedAtMs: Date.now(),
          noteAr: msg,
        };
        return { verified: false, sizeBytes: null, errorAr: msg, noteAr: msg };
      }

      const okNote =
        'تم التحقق من استجابة رابط التخزين الخارجي (HTTPS) وتوفر ملف APK. يُنصح بمطابقة بصمة SHA-256 المنشورة مع الملف بعد التنزيل.';
      externalCheckCache = {
        url: normalizedUrl,
        verified: true,
        sizeBytes,
        checkedAtMs: Date.now(),
        noteAr: okNote,
      };
      return { verified: true, sizeBytes, errorAr: null, noteAr: okNote };
    }
  } catch {
    const msg = 'تعذّر الاتصال بخادم التخزين الخارجي للتحقق من وجود ملف APK.';
    externalCheckCache = {
      url: normalizedUrl,
      verified: false,
      sizeBytes: null,
      checkedAtMs: Date.now(),
      noteAr: msg,
    };
    return { verified: false, sizeBytes: null, errorAr: msg, noteAr: msg };
  }

  return {
    verified: false,
    sizeBytes: null,
    errorAr: 'تعذّر التحقق من رابط التنزيل الخارجي.',
    noteAr: 'تعذّر التحقق من رابط التنزيل الخارجي.',
  };
}

/**
 * Reads optional environment-based release configuration (if configured in Secrets/Env).
 */
function readEnvAndroidManifest(): StoredAndroidReleaseManifest | null {
  const url = process.env.ANDROID_APK_DOWNLOAD_URL?.trim();
  const version = process.env.ANDROID_APK_VERSION?.trim();
  const sha = normalizeSha256Hex(process.env.ANDROID_APK_SHA256);
  const sizeBytes = Number(process.env.ANDROID_APK_SIZE_BYTES || 0);

  if (!url || !version || !sha || !isValidAppVersion(version)) {
    return null;
  }

  const urlCheck = validateExternalApkUrl(url);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    return null;
  }

  return {
    storageKind: 'external_https',
    version,
    fileName: `daberha-ai-v${version}.apk`,
    fileSizeBytes: Number.isFinite(sizeBytes) && sizeBytes > 0 ? Math.floor(sizeBytes) : 0,
    sha256: sha,
    updatedAtIso: process.env.ANDROID_APK_UPDATED_AT?.trim() || new Date().toISOString(),
    changelog: sanitizeChangelogLines(process.env.ANDROID_APK_CHANGELOG || ''),
    minAndroidVersion: process.env.ANDROID_APK_MIN_OS?.trim() || 'Android 8.0+',
    externalUrl: urlCheck.normalizedUrl,
    storedFileKey: null,
    verifiedAtIso: null,
    verifiedSourceNoteAr: null,
    enabled: true,
  };
}

interface BundledReleaseArtifact {
  manifest: StoredAndroidReleaseManifest;
  buffer: Buffer;
}

async function loadBundledReleaseArtifact(): Promise<BundledReleaseArtifact | null> {
  try {
    const releasesDir = path.resolve(process.cwd(), 'server-releases');
    const metaPath = path.resolve(releasesDir, 'release-manifest.json');
    const rawMeta = await fs.readFile(metaPath, 'utf-8');
    const meta = JSON.parse(rawMeta) as {
      binaryFile?: string;
      version?: string;
      versionCode?: number;
      packageName?: string;
      fileName?: string;
      sha256?: string;
      minAndroidVersion?: string;
      changelog?: string[];
      changelogEn?: string[];
      updatedAtIso?: string;
    };

    const binaryName = path.basename(String(meta.binaryFile || ''));
    if (!binaryName || binaryName !== meta.binaryFile) return null;

    const version = String(meta.version || '').trim();
    const expectedSha = normalizeSha256Hex(meta.sha256);
    if (!isValidAppVersion(version) || !expectedSha) return null;

    const binaryPath = path.resolve(releasesDir, binaryName);
    if (!binaryPath.startsWith(releasesDir + path.sep)) return null;

    const buffer = await fs.readFile(binaryPath);
    const fileName = String(meta.fileName || `daberha-ai-v${version}.apk`);
    const binaryCheck = validateApkBinaryBuffer(buffer, fileName);
    if (!binaryCheck.valid) return null;

    const actualSha = crypto.createHash('sha256').update(buffer).digest('hex');
    if (actualSha !== expectedSha) {
      console.error('Bundled Android APK SHA-256 mismatch; refusing to seed.');
      return null;
    }

    const versionCode =
      typeof meta.versionCode === 'number' && Number.isInteger(meta.versionCode) && meta.versionCode > 0
        ? meta.versionCode
        : null;

    const manifest: StoredAndroidReleaseManifest = {
      storageKind: 'server_storage',
      version,
      versionCode,
      packageName: String(meta.packageName || 'ai.daberha.android').trim() || 'ai.daberha.android',
      fileName,
      fileSizeBytes: buffer.byteLength,
      sha256: actualSha,
      updatedAtIso: String(meta.updatedAtIso || new Date().toISOString()),
      changelog: sanitizeChangelogLines(meta.changelog),
      changelogEn: sanitizeChangelogLines(meta.changelogEn),
      minAndroidVersion: String(meta.minAndroidVersion || 'Android 8.0+').slice(0, 40),
      externalUrl: null,
      storedFileKey: SAFE_STORED_APK_FILENAME,
      verifiedAtIso: new Date().toISOString(),
      verifiedSourceNoteAr:
        'تم فحص بنية حزمة APK (ترويسة ZIP ووجود AndroidManifest.xml)، وحفظ نسخة دائمة في قاعدة بيانات الخادم وحساب بصمة SHA-256 الحقيقية تلقائياً.',
      enabled: true,
    };

    return { manifest, buffer };
  } catch {
    return null;
  }
}

let pendingBundledSeed: Promise<StoredAndroidReleaseManifest | null> | null = null;

async function seedBundledReleaseIntoEmptyDb(): Promise<StoredAndroidReleaseManifest | null> {
  if (pendingBundledSeed) return pendingBundledSeed;
  pendingBundledSeed = (async () => {
    try {
      const bundled = await loadBundledReleaseArtifact();
      if (!bundled) return null;

      const resolved = resolveConfinedApkPath(SAFE_STORED_APK_FILENAME);
      if (resolved) {
        await fs.mkdir(path.dirname(resolved), { recursive: true });
        const tmpPath = `${resolved}.seed-${crypto.randomBytes(6).toString('hex')}`;
        await fs.writeFile(tmpPath, bundled.buffer);
        await fs.rename(tmpPath, resolved);
      }

      await persistApkBlobInDb(bundled.buffer);
      await persistAndroidReleaseManifest(bundled.manifest, 0);
      return bundled.manifest;
    } catch (err) {
      console.error('Failed to auto-seed bundled Android APK release:', err);
      return null;
    } finally {
      pendingBundledSeed = null;
    }
  })();
  return pendingBundledSeed;
}

function compareSemverStrings(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const da = pa[i] ?? 0;
    const dbv = pb[i] ?? 0;
    if (da > dbv) return 1;
    if (da < dbv) return -1;
  }
  return 0;
}

/**
 * Loads the persisted release manifest from PostgreSQL `site_settings`
 * (or auto-seeds / auto-upgrades the verified bundled server release on production deploys).
 */
export async function loadAndroidReleaseManifest(): Promise<StoredAndroidReleaseManifest | null> {
  try {
    const [row] = await db
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, ANDROID_RELEASE_SETTING_KEY))
      .limit(1);

    if (row?.value) {
      const parsed = JSON.parse(row.value) as Partial<StoredAndroidReleaseManifest>;
      if (parsed && typeof parsed === 'object' && parsed.storageKind) {
        const dbManifest: StoredAndroidReleaseManifest = {
          storageKind: parsed.storageKind,
          version: String(parsed.version || ''),
          versionCode:
            typeof parsed.versionCode === 'number' && Number.isInteger(parsed.versionCode) && parsed.versionCode > 0
              ? parsed.versionCode
              : null,
          packageName: parsed.packageName ? String(parsed.packageName) : 'ai.daberha.android',
          fileName: String(parsed.fileName || ''),
          fileSizeBytes: Number(parsed.fileSizeBytes || 0),
          sha256: String(parsed.sha256 || ''),
          updatedAtIso: String(parsed.updatedAtIso || new Date().toISOString()),
          changelog: sanitizeChangelogLines(parsed.changelog),
          changelogEn: sanitizeChangelogLines(parsed.changelogEn),
          minAndroidVersion: String(parsed.minAndroidVersion || 'Android 8.0+'),
          externalUrl: parsed.externalUrl ? String(parsed.externalUrl) : null,
          storedFileKey: parsed.storedFileKey ? String(parsed.storedFileKey) : null,
          verifiedAtIso: parsed.verifiedAtIso ? String(parsed.verifiedAtIso) : null,
          verifiedSourceNoteAr: parsed.verifiedSourceNoteAr ? String(parsed.verifiedSourceNoteAr) : null,
          enabled: Boolean(parsed.enabled),
        };

        // Auto-upgrade server_storage release when a strictly newer (or refreshed metadata) verified bundled release is deployed
        if (dbManifest.enabled && dbManifest.storageKind === 'server_storage') {
          const bundled = await loadBundledReleaseArtifact();
          if (bundled) {
            const cmp = compareSemverStrings(bundled.manifest.version, dbManifest.version);
            const sameVersionMetadataDiff =
              cmp === 0 &&
              (bundled.manifest.sha256 !== dbManifest.sha256 ||
                bundled.manifest.fileName !== dbManifest.fileName ||
                bundled.manifest.versionCode !== dbManifest.versionCode ||
                (bundled.manifest.changelogEn?.length ?? 0) !== (dbManifest.changelogEn?.length ?? 0));
            if (cmp > 0 || sameVersionMetadataDiff) {
              const upgraded = await seedBundledReleaseIntoEmptyDb();
              if (upgraded) return upgraded;
            }
          }
        }

        return dbManifest;
      }
    }
  } catch (err) {
    console.error('Failed to read android release manifest from DB:', err);
  }

  const envManifest = readEnvAndroidManifest();
  if (envManifest) {
    return envManifest;
  }

  return seedBundledReleaseIntoEmptyDb();
}

async function persistAndroidReleaseManifest(
  manifest: StoredAndroidReleaseManifest,
  _updatedByUserId: number
): Promise<void> {
  const serialized = JSON.stringify(manifest);
  await db
    .insert(siteSettings)
    .values({
      key: ANDROID_RELEASE_SETTING_KEY,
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

async function persistApkBlobInDb(buffer: Buffer): Promise<boolean> {
  if (buffer.byteLength > DB_BLOB_MAX_BYTES) {
    return false;
  }
  const base64 = buffer.toString('base64');
  await db
    .insert(siteSettings)
    .values({
      key: ANDROID_RELEASE_BLOB_SETTING_KEY,
      value: base64,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: {
        value: base64,
        updatedAt: new Date(),
      },
    });
  return true;
}

async function deleteApkBlobFromDb(): Promise<void> {
  await db
    .delete(siteSettings)
    .where(eq(siteSettings.key, ANDROID_RELEASE_BLOB_SETTING_KEY))
    .catch(() => {});
}

let pendingHydration: Promise<number | null> | null = null;

/**
 * Ensures the verified APK binary exists on local disk; if /tmp was wiped (e.g. Cloud Run cold boot
 * or container restart), hydrates the APK from PostgreSQL (or verified bundled release) and
 * verifies its SHA-256 against the manifest.
 */
async function ensureLocalApkFileReady(
  manifest: StoredAndroidReleaseManifest,
  resolvedPath: string
): Promise<number | null> {
  try {
    const stat = await fs.stat(resolvedPath);
    const validSize =
      stat.isFile() &&
      stat.size >= ANDROID_APK_MIN_BYTES &&
      stat.size <= ANDROID_APK_MAX_BYTES &&
      (manifest.fileSizeBytes <= 0 || stat.size === manifest.fileSizeBytes);
    if (validSize) {
      return stat.size;
    }
  } catch {
    // Missing in ephemeral /tmp — fall through to DB hydration
  }

  if (pendingHydration) {
    return pendingHydration;
  }

  pendingHydration = (async () => {
    try {
      const expectedSha = normalizeSha256Hex(manifest.sha256);
      if (!expectedSha) return null;

      let decoded: Buffer | null = null;

      const [row] = await db
        .select({ value: siteSettings.value })
        .from(siteSettings)
        .where(eq(siteSettings.key, ANDROID_RELEASE_BLOB_SETTING_KEY))
        .limit(1);

      if (row?.value) {
        decoded = Buffer.from(row.value, 'base64');
      } else {
        const bundled = await loadBundledReleaseArtifact();
        if (bundled && bundled.manifest.sha256 === expectedSha) {
          decoded = bundled.buffer;
          await persistApkBlobInDb(bundled.buffer).catch(() => {});
        }
      }

      if (
        !decoded ||
        decoded.byteLength < ANDROID_APK_MIN_BYTES ||
        decoded.byteLength > ANDROID_APK_MAX_BYTES
      ) {
        return null;
      }

      const actualSha = crypto.createHash('sha256').update(decoded).digest('hex');
      if (actualSha !== expectedSha) {
        console.error('Android APK blob SHA-256 mismatch; refusing to serve corrupted binary.');
        return null;
      }

      await fs.mkdir(path.dirname(resolvedPath), { recursive: true });
      const tmpPath = `${resolvedPath}.hydrate-${crypto.randomBytes(6).toString('hex')}`;
      await fs.writeFile(tmpPath, decoded);
      await fs.rename(tmpPath, resolvedPath);
      return decoded.byteLength;
    } catch (err) {
      console.error('Failed to hydrate Android APK:', err);
      return null;
    } finally {
      pendingHydration = null;
    }
  })();

  return pendingHydration;
}

interface ManifestPreviousReleaseEntry {
  version?: string;
  versionCode?: number;
  binaryFile?: string;
  fileName?: string;
  fileSizeBytes?: number;
  sha256?: string;
  updatedAtIso?: string;
}

async function readManifestPreviousReleases(): Promise<
  Array<{
    version: string;
    versionCode: number | null;
    binaryPath: string;
    downloadFileName: string;
    fileSizeBytes: number;
    sha256: string;
    updatedAtIso: string | null;
  }>
> {
  try {
    const releasesDir = path.resolve(process.cwd(), 'server-releases');
    const metaPath = path.resolve(releasesDir, 'release-manifest.json');
    const rawMeta = await fs.readFile(metaPath, 'utf-8');
    const meta = JSON.parse(rawMeta) as { previousReleases?: ManifestPreviousReleaseEntry[] };
    const list = Array.isArray(meta.previousReleases) ? meta.previousReleases : [];

    const verified: Array<{
      version: string;
      versionCode: number | null;
      binaryPath: string;
      downloadFileName: string;
      fileSizeBytes: number;
      sha256: string;
      updatedAtIso: string | null;
    }> = [];

    for (const entry of list) {
      const version = String(entry?.version || '').trim();
      const binaryName = path.basename(String(entry?.binaryFile || ''));
      const expectedSha = normalizeSha256Hex(entry?.sha256);
      if (
        !isValidAppVersion(version) ||
        !binaryName ||
        binaryName !== entry?.binaryFile ||
        !binaryName.endsWith('.apk.bin') ||
        !expectedSha
      ) {
        continue;
      }

      const binaryPath = path.resolve(releasesDir, binaryName);
      if (!binaryPath.startsWith(releasesDir + path.sep)) continue;

      let statSize = 0;
      try {
        const stat = await fs.stat(binaryPath);
        if (!stat.isFile() || stat.size < ANDROID_APK_MIN_BYTES || stat.size > ANDROID_APK_MAX_BYTES) {
          continue;
        }
        statSize = stat.size;
      } catch {
        continue;
      }

      const safeVersion = version.replace(/[^a-zA-Z0-9._-]/g, '');
      const candidateName = path.basename(String(entry?.fileName || '')).replace(/[^a-zA-Z0-9._-]/g, '');
      const downloadFileName =
        candidateName && /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,80}\.apk$/i.test(candidateName)
          ? candidateName
          : `DABERHA_AI_${safeVersion}.apk`;

      const versionCode =
        typeof entry?.versionCode === 'number' && Number.isInteger(entry.versionCode) && entry.versionCode > 0
          ? entry.versionCode
          : null;

      verified.push({
        version,
        versionCode,
        binaryPath,
        downloadFileName,
        fileSizeBytes: statSize,
        sha256: expectedSha,
        updatedAtIso: entry?.updatedAtIso ? String(entry.updatedAtIso) : null,
      });
    }

    return verified;
  } catch {
    return [];
  }
}

export async function loadArchivedPreviousReleases(): Promise<ArchivedAndroidReleaseSummary[]> {
  const entries = await readManifestPreviousReleases();
  return entries.map((item) => ({
    version: item.version,
    versionCode: item.versionCode,
    fileName: item.downloadFileName,
    fileSizeBytes: item.fileSizeBytes,
    fileSizeFormatted: formatApkFileSize(item.fileSizeBytes),
    sha256: item.sha256,
    updatedAtIso: item.updatedAtIso,
    downloadUrl: `/api/public/android-release/archive/${encodeURIComponent(item.version)}`,
  }));
}

export async function resolveArchivedServerApkForDownload(requestedVersion: string): Promise<{
  filePath: string;
  downloadFileName: string;
  fileSizeBytes: number;
  sha256: string;
} | null> {
  const cleanVersion = String(requestedVersion || '').trim();
  if (!isValidAppVersion(cleanVersion)) return null;

  const entries = await readManifestPreviousReleases();
  const match = entries.find((item) => item.version === cleanVersion);
  if (!match) return null;

  try {
    const buffer = await fs.readFile(match.binaryPath);
    const binaryCheck = validateApkBinaryBuffer(buffer, match.downloadFileName);
    if (!binaryCheck.valid) return null;
    const actualSha = crypto.createHash('sha256').update(buffer).digest('hex');
    if (actualSha !== match.sha256) {
      console.error(`Archived Android APK (${cleanVersion}) SHA-256 mismatch; refusing download.`);
      return null;
    }
    return {
      filePath: match.binaryPath,
      downloadFileName: match.downloadFileName,
      fileSizeBytes: buffer.byteLength,
      sha256: actualSha,
    };
  } catch {
    return null;
  }
}

/**
 * Checks live availability of the configured release and returns the public download payload.
 * Guarantees NO fake download link is ever exposed if the real APK is missing or unverified.
 */
export async function getPublicAndroidReleaseStatus(
  forceRefresh = false
): Promise<PublicAndroidReleasePayload> {
  const [manifest, previousReleases] = await Promise.all([
    loadAndroidReleaseManifest(),
    loadArchivedPreviousReleases(),
  ]);
  if (!manifest || !manifest.enabled) {
    return {
      ...buildPublicAndroidReleasePayload({ manifest: null, fileExistsAndVerified: false }),
      previousReleases,
    };
  }

  if (manifest.storageKind === 'server_storage' && manifest.storedFileKey) {
    const resolved = resolveConfinedApkPath(manifest.storedFileKey);
    if (!resolved) {
      return {
        ...buildPublicAndroidReleasePayload({ manifest, fileExistsAndVerified: false }),
        previousReleases,
      };
    }
    const readySize = await ensureLocalApkFileReady(manifest, resolved);
    if (!readySize) {
      return {
        ...buildPublicAndroidReleasePayload({ manifest, fileExistsAndVerified: false }),
        previousReleases,
      };
    }
    return {
      ...buildPublicAndroidReleasePayload({
        manifest: {
          ...manifest,
          fileSizeBytes: readySize,
        },
        fileExistsAndVerified: true,
      }),
      previousReleases,
    };
  }

  if (manifest.storageKind === 'external_https' && manifest.externalUrl) {
    const live = await verifyExternalApkUrlLive(manifest.externalUrl, forceRefresh);
    const effectiveSize = live.sizeBytes ?? manifest.fileSizeBytes;
    return {
      ...buildPublicAndroidReleasePayload({
        manifest: {
          ...manifest,
          fileSizeBytes: effectiveSize,
          verifiedAtIso: live.verified ? new Date().toISOString() : manifest.verifiedAtIso,
          verifiedSourceNoteAr: live.noteAr,
        },
        fileExistsAndVerified: live.verified && effectiveSize > 0,
      }),
      previousReleases,
    };
  }

  return {
    ...buildPublicAndroidReleasePayload({ manifest, fileExistsAndVerified: false }),
    previousReleases,
  };
}

/**
 * Resolves the verified APK file on server storage for direct streaming download.
 * Automatically hydrates from PostgreSQL if ephemeral /tmp was cleared.
 */
export async function resolveVerifiedServerApkForDownload(): Promise<{
  filePath: string;
  downloadFileName: string;
  fileSizeBytes: number;
  sha256: string;
} | null> {
  const manifest = await loadAndroidReleaseManifest();
  if (!manifest || !manifest.enabled || manifest.storageKind !== 'server_storage' || !manifest.storedFileKey) {
    return null;
  }

  const sha = normalizeSha256Hex(manifest.sha256);
  if (!sha || !isValidAppVersion(manifest.version)) {
    return null;
  }

  const resolved = resolveConfinedApkPath(manifest.storedFileKey);
  if (!resolved) return null;

  const readySize = await ensureLocalApkFileReady(manifest, resolved);
  if (!readySize) {
    return null;
  }

  const safeVersion = manifest.version.replace(/[^a-zA-Z0-9._-]/g, '');
  const candidateName = path.basename(String(manifest.fileName || '')).replace(/[^a-zA-Z0-9._-]/g, '');
  const downloadFileName =
    candidateName && /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,80}\.apk$/i.test(candidateName)
      ? candidateName
      : `daberha-ai-v${safeVersion}.apk`;

  return {
    filePath: resolved,
    downloadFileName,
    fileSizeBytes: readySize,
    sha256: sha,
  };
}

/**
 * Admin-only: Configure an external direct HTTPS APK release (Cloudflare R2, GCS, S3, GitHub Releases)
 * and verify live reachability before activating.
 */
export async function saveExternalAndroidRelease(params: {
  externalUrl: string;
  version: string;
  sha256: string;
  changelog: string[] | string;
  minAndroidVersion?: string;
  fileSizeBytes?: number;
  enabled: boolean;
  updatedByUserId: number;
}): Promise<{ ok: boolean; errorAr?: string; publicStatus?: PublicAndroidReleasePayload }> {
  if (!isValidAppVersion(params.version)) {
    return { ok: false, errorAr: 'صيغة رقم الإصدار غير صالحة (مثال صحيح: 1.0.0 أو 1.2.0-beta.1).' };
  }

  const sha = normalizeSha256Hex(params.sha256);
  if (!sha) {
    return { ok: false, errorAr: 'قيمة SHA-256 غير صالحة (يجب أن تكون 64 حرفاً سداسياً حقيقياً).' };
  }

  const urlCheck = validateExternalApkUrl(params.externalUrl);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    return { ok: false, errorAr: urlCheck.errorAr || 'رابط التنزيل الخارجي غير صالح.' };
  }

  const live = await verifyExternalApkUrlLive(urlCheck.normalizedUrl, true);
  if (!live.verified) {
    return {
      ok: false,
      errorAr: live.errorAr || 'تعذّر التحقق من وجود ملف APK على الرابط المدخل. لم يتم تفعيل رابط التنزيل.',
    };
  }

  const resolvedSize = live.sizeBytes ?? (params.fileSizeBytes && params.fileSizeBytes > 0 ? Math.floor(params.fileSizeBytes) : 0);
  if (resolvedSize < ANDROID_APK_MIN_BYTES) {
    return {
      ok: false,
      errorAr: 'لم يُرجع الخادم الخارجي حجم الملف (Content-Length). يرجى التأكد من أن الرابط مباشر أو إدخال الحجم الصحيح بالبايت.',
    };
  }

  const cleanVersion = params.version.trim();
  const manifest: StoredAndroidReleaseManifest = {
    storageKind: 'external_https',
    version: cleanVersion,
    fileName: `daberha-ai-v${cleanVersion}.apk`,
    fileSizeBytes: resolvedSize,
    sha256: sha,
    updatedAtIso: new Date().toISOString(),
    changelog: sanitizeChangelogLines(params.changelog),
    minAndroidVersion: (params.minAndroidVersion || 'Android 8.0+').trim().slice(0, 40),
    externalUrl: urlCheck.normalizedUrl,
    storedFileKey: null,
    verifiedAtIso: new Date().toISOString(),
    verifiedSourceNoteAr: live.noteAr,
    enabled: params.enabled,
  };

  await persistAndroidReleaseManifest(manifest, params.updatedByUserId);
  const publicStatus = await getPublicAndroidReleaseStatus(false);
  return { ok: true, publicStatus };
}

/**
 * Admin-only: Upload a verified binary APK file into isolated runtime storage outside the git repo,
 * compute its real SHA-256 on the server, and activate the release metadata.
 */
export async function saveUploadedApkRelease(params: {
  buffer: Buffer;
  originalFileName: string;
  version: string;
  changelog: string[] | string;
  minAndroidVersion?: string;
  enabled: boolean;
  updatedByUserId: number;
}): Promise<{ ok: boolean; errorAr?: string; publicStatus?: PublicAndroidReleasePayload }> {
  if (!isValidAppVersion(params.version)) {
    return { ok: false, errorAr: 'صيغة رقم الإصدار غير صالحة (مثال صحيح: 1.0.0).' };
  }

  const binaryCheck = validateApkBinaryBuffer(params.buffer, params.originalFileName);
  if (!binaryCheck.valid) {
    return { ok: false, errorAr: binaryCheck.errorAr || 'ملف APK غير صالح.' };
  }

  const realSha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');
  const storageDir = getStorageDirectory();
  await fs.mkdir(storageDir, { recursive: true });

  const finalPath = resolveConfinedApkPath(SAFE_STORED_APK_FILENAME);
  if (!finalPath) {
    return { ok: false, errorAr: 'تعذّر تهيئة مسار التخزين المعزول للملف.' };
  }

  const tmpPath = `${finalPath}.tmp-${crypto.randomBytes(6).toString('hex')}`;
  await fs.writeFile(tmpPath, params.buffer);
  await fs.rename(tmpPath, finalPath);

  const persistedInDb = await persistApkBlobInDb(params.buffer);

  const cleanVersion = params.version.trim();
  const manifest: StoredAndroidReleaseManifest = {
    storageKind: 'server_storage',
    version: cleanVersion,
    fileName: `daberha-ai-v${cleanVersion}.apk`,
    fileSizeBytes: params.buffer.byteLength,
    sha256: realSha256,
    updatedAtIso: new Date().toISOString(),
    changelog: sanitizeChangelogLines(params.changelog),
    minAndroidVersion: (params.minAndroidVersion || 'Android 8.0+').trim().slice(0, 40),
    externalUrl: null,
    storedFileKey: SAFE_STORED_APK_FILENAME,
    verifiedAtIso: new Date().toISOString(),
    verifiedSourceNoteAr: persistedInDb
      ? 'تم فحص بنية حزمة APK (ترويسة ZIP ووجود AndroidManifest.xml)، وحفظ نسخة دائمة في قاعدة بيانات الخادم وحساب بصمة SHA-256 الحقيقية تلقائياً.'
      : 'تم فحص بنية حزمة APK (ترويسة ZIP ووجود AndroidManifest.xml) وحساب بصمة SHA-256 الحقيقية تلقائياً على الخادم.',
    enabled: params.enabled,
  };

  await persistAndroidReleaseManifest(manifest, params.updatedByUserId);
  externalCheckCache = null;
  const publicStatus = await getPublicAndroidReleaseStatus(false);
  return { ok: true, publicStatus };
}

/**
 * Admin-only: Disable/clear the current APK release so /download returns to «التطبيق قيد التجهيز».
 */
export async function clearAndroidRelease(updatedByUserId: number): Promise<void> {
  const existing = await loadAndroidReleaseManifest();
  if (existing?.storedFileKey) {
    const resolved = resolveConfinedApkPath(existing.storedFileKey);
    if (resolved) {
      await fs.unlink(resolved).catch(() => {});
    }
  }
  await deleteApkBlobFromDb();
  externalCheckCache = null;

  const emptyManifest: StoredAndroidReleaseManifest = {
    storageKind: 'none',
    version: '',
    fileName: '',
    fileSizeBytes: 0,
    sha256: '',
    updatedAtIso: new Date().toISOString(),
    changelog: [],
    minAndroidVersion: 'Android 8.0+',
    externalUrl: null,
    storedFileKey: null,
    verifiedAtIso: null,
    verifiedSourceNoteAr: null,
    enabled: false,
  };
  await persistAndroidReleaseManifest(emptyManifest, updatedByUserId);
}
