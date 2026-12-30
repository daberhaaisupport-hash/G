/**
 * DABERHA AI — Android TV, TV Box & Legacy Chromium Compatibility Logic
 *
 * Pure, side-effect-free utilities for:
 * 1. Detecting Android TV / Google TV / Fire TV / TV Box / Downloader WebView environments
 * 2. Parsing Chromium / Chrome / Android WebView major version numbers
 * 3. Deciding when to enable lightweight TV rendering (disabling heavy GPU blurs/particles)
 * 4. Spatial focus navigation for TV Remote D-Pad (ArrowUp / ArrowDown / ArrowLeft / ArrowRight)
 */

export interface TvEnvironmentSnapshot {
  isTvDevice: boolean;
  isDownloaderWebView: boolean;
  isAndroidWebView: boolean;
  chromiumMajor: number | null;
  isLegacyChromium: boolean;
  needsLiteGraphics: boolean;
  viewportClass: 'tv-720p' | 'tv-1080p' | 'tv-4k' | 'desktop' | 'mobile';
}

export interface TvEnvironmentInput {
  userAgent: string;
  viewportWidth: number;
  viewportHeight: number;
  deviceMemoryGb?: number | null;
  hardwareConcurrency?: number | null;
  hasHoverPointer?: boolean | null;
}

const TV_UA_PATTERN =
  /\b(android\s*tv|googletv|smart-?tv|smarttv|hbbtv|netcast|web0s|webos|tizen|viera|bravia|aft[a-z0-9]+|mib[o0]x|shield|chromecast|tv\s*box|mxq|x96|t95|h96|beelink|mecool|nvidia\s*shield|philips\s*tv|hisense|tcl\s*tv|xiaomi\s*tv|dtv|iptv|crkey|opera\s*tv|kodi)\b/i;

const DOWNLOADER_UA_PATTERN = /\b(downloader|aftvnews)\b/i;
const ANDROID_WEBVIEW_PATTERN = /; wv\)|\bVersion\/\d+\.\d+\s+Chrome\/\d+/i;

/**
 * Extracts Chromium / Chrome major version from a User-Agent string.
 * Returns null if not a Chromium-based UA.
 */
export function extractChromiumMajorVersion(userAgent: string): number | null {
  if (!userAgent) return null;
  const match = /(?:Chrome|Chromium|CriOS)\/(\d{2,3})\./i.exec(userAgent);
  if (!match) return null;
  const major = Number(match[1]);
  return Number.isFinite(major) && major > 0 ? major : null;
}

/**
 * Classifies viewport resolution for TV / desktop / mobile responsiveness.
 */
export function classifyViewport(
  width: number,
  height: number,
  isTv: boolean
): TvEnvironmentSnapshot['viewportClass'] {
  if (width < 768) return 'mobile';
  if (isTv) {
    if (width >= 3200 || height >= 1800) return 'tv-4k';
    if (width >= 1600 || height >= 900) return 'tv-1080p';
    return 'tv-720p';
  }
  return 'desktop';
}

/**
 * Evaluates whether the current client is an Android TV / TV Box / Downloader WebView
 * or an older Chromium version that requires compatibility & lite-graphics safeguards.
 */
export function detectAndroidTvEnvironment(input: TvEnvironmentInput): TvEnvironmentSnapshot {
  const ua = String(input.userAgent || '');
  const width = Number.isFinite(input.viewportWidth) ? input.viewportWidth : 1280;
  const height = Number.isFinite(input.viewportHeight) ? input.viewportHeight : 720;

  const isDownloaderWebView = DOWNLOADER_UA_PATTERN.test(ua);
  const isAndroidWebView = /Android/i.test(ua) && ANDROID_WEBVIEW_PATTERN.test(ua);
  const uaSaysTv = TV_UA_PATTERN.test(ua);

  // Android running on a 16:9 widescreen viewport (e.g., 1280x720 or 1920x1080) without Mobile token
  // is almost always an Android TV Box or Smart TV Chrome / WebView.
  const isAndroidNonMobileWidescreen =
    /Android/i.test(ua) &&
    !/Mobile/i.test(ua) &&
    width >= 960 &&
    height >= 540 &&
    width / Math.max(1, height) >= 1.5;

  const isTvDevice = uaSaysTv || isDownloaderWebView || isAndroidNonMobileWidescreen;
  const chromiumMajor = extractChromiumMajorVersion(ua);

  // Chrome < 111 lacks CSS color-mix(); Chrome < 99 lacks CSS @layer; Chrome < 85 lacks replaceAll.
  const isLegacyChromium = chromiumMajor !== null && chromiumMajor < 111;

  const lowMemory =
    typeof input.deviceMemoryGb === 'number' &&
    Number.isFinite(input.deviceMemoryGb) &&
    input.deviceMemoryGb <= 2;
  const lowCores =
    typeof input.hardwareConcurrency === 'number' &&
    Number.isFinite(input.hardwareConcurrency) &&
    input.hardwareConcurrency <= 4;

  const needsLiteGraphics = isTvDevice || isLegacyChromium || isAndroidWebView || (lowMemory && lowCores);

  return {
    isTvDevice,
    isDownloaderWebView,
    isAndroidWebView,
    chromiumMajor,
    isLegacyChromium,
    needsLiteGraphics,
    viewportClass: classifyViewport(width, height, isTvDevice),
  };
}

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export type SpatialDirection = 'up' | 'down' | 'left' | 'right';

export interface SpatialCandidate<T> {
  item: T;
  rect: RectLike;
}

/**
 * Pure spatial navigation selector for TV Remote D-Pad arrow keys.
 * Picks the closest focusable candidate in the requested directional cone,
 * favoring elements aligned along the primary travel axis.
 */
export function findNextSpatialFocusTarget<T>(
  origin: RectLike,
  candidates: ReadonlyArray<SpatialCandidate<T>>,
  direction: SpatialDirection
): T | null {
  if (!candidates.length) return null;

  const originCx = origin.left + origin.width / 2;
  const originCy = origin.top + origin.height / 2;

  let bestItem: T | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    const r = candidate.rect;
    if (r.width <= 0 || r.height <= 0) continue;

    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const dx = cx - originCx;
    const dy = cy - originCy;

    let primaryDist = 0;
    let secondaryDist = 0;

    if (direction === 'right') {
      if (dx <= 4) continue;
      primaryDist = dx;
      secondaryDist = Math.abs(dy);
    } else if (direction === 'left') {
      if (dx >= -4) continue;
      primaryDist = -dx;
      secondaryDist = Math.abs(dy);
    } else if (direction === 'down') {
      if (dy <= 4) continue;
      primaryDist = dy;
      secondaryDist = Math.abs(dx);
    } else {
      if (dy >= -4) continue;
      primaryDist = -dy;
      secondaryDist = Math.abs(dx);
    }

    // Weight off-axis deviation more strongly so D-pad moves intuitively along rows/columns
    const score = primaryDist + secondaryDist * 2.35;
    if (score < bestScore) {
      bestScore = score;
      bestItem = candidate.item;
    }
  }

  return bestItem;
}

/**
 * Checks whether a runtime error message indicates a dynamic import / lazy chunk loading failure
 * (common on unstable TV Wi-Fi or after a new deployment).
 */
export function isChunkLoadFailure(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : '';
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
    msg
  );
}
