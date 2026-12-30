/**
 * DABERHA AI – Extended Advertising Network & Ad Units Policy
 *
 * Pure, deterministic security, isolation, validation, and eligibility helpers
 * for the 4 new independent advertising entries:
 *  1. `smartlink_araplhn` — Separate Smart Link (https://araplhn.org/4/a8db65c09ad54fb7833ac54a49d4968e)
 *  2. `banner_160x300`    — Isolated Iframe Banner 160×300 (bauval.org)
 *  3. `banner_468x60`     — Isolated Iframe Banner 468×60 (bauval.org)
 *  4. `banner_320x50`     — Isolated Iframe Banner 320×50 (bauval.org)
 *
 * Completely independent from:
 *  - Existing Smart Link #1 (https://asiafilm.org/4/c7c564aa2b3823609009c537c0515740)
 *  - Existing Adsterra monetization configuration
 *
 * Security invariants:
 *  - ALL 4 entries are DISABLED by default (`enabled: false`).
 *  - Zero arbitrary admin HTML/script execution: iframe banners accept ONLY
 *    strictly validated hex placement keys and HTTPS URLs on explicitly configured ad domains.
 *  - Each iframe banner is isolated inside its own `srcDoc` sandbox WITHOUT `allow-same-origin`,
 *    preventing global `atOptions` conflicts and blocking access to app cookies, tokens, or DOM.
 *  - Hard-blocked on login/register, password recovery, OTP, checkout/payments, subscriptions,
 *    account security, API Center, admin screens, and active AI chat/tools.
 */

export type ExtendedAdEntryId =
  | 'smartlink_araplhn'
  | 'banner_160x300'
  | 'banner_468x60'
  | 'banner_320x50';

export type ExtendedAdEntryKind = 'smartlink' | 'iframe_banner';

export type ExtendedAdPlacementKey =
  | 'guides_sidebar'
  | 'guides_directory'
  | 'guide_article'
  | 'discover'
  | 'help_center'
  | 'about'
  | 'home_below_fold';

export interface ExtendedAdPlacementMeta {
  key: ExtendedAdPlacementKey;
  pathPattern: string;
  labelAr: string;
  labelEn: string;
  recommendedFor: ExtendedAdEntryId[];
}

export const EXTENDED_AD_ENTRY_IDS: readonly ExtendedAdEntryId[] = [
  'smartlink_araplhn',
  'banner_160x300',
  'banner_468x60',
  'banner_320x50',
] as const;

export const EXTENDED_AD_PLACEMENT_OPTIONS: readonly ExtendedAdPlacementMeta[] = [
  {
    key: 'guides_sidebar',
    pathPattern: '/guides*',
    labelAr: 'الشريط الجانبي المخصص لصفحات الأدلة (/guides — 160×300)',
    labelEn: 'Dedicated Guides Sidebar Area (/guides — 160×300)',
    recommendedFor: ['banner_160x300'],
  },
  {
    key: 'guides_directory',
    pathPattern: '/guides',
    labelAr: 'دليل المقالات والشروحات (/guides)',
    labelEn: 'Guides Directory (/guides)',
    recommendedFor: ['smartlink_araplhn', 'banner_468x60', 'banner_320x50'],
  },
  {
    key: 'guide_article',
    pathPattern: '/guides/*',
    labelAr: 'أسفل صفحات المقالات التعليمية (/guides/*)',
    labelEn: 'Guide Article Footer (/guides/*)',
    recommendedFor: ['smartlink_araplhn', 'banner_468x60', 'banner_320x50'],
  },
  {
    key: 'discover',
    pathPattern: '/discover',
    labelAr: 'استكشاف الأدوات (/discover)',
    labelEn: 'Discover Tools (/discover)',
    recommendedFor: ['smartlink_araplhn', 'banner_468x60', 'banner_320x50', 'banner_160x300'],
  },
  {
    key: 'help_center',
    pathPattern: '/help',
    labelAr: 'مركز المساعدة والأسئلة الشائعة (/help)',
    labelEn: 'Help Center (/help)',
    recommendedFor: ['smartlink_araplhn', 'banner_468x60', 'banner_320x50'],
  },
  {
    key: 'about',
    pathPattern: '/about',
    labelAr: 'صفحة من نحن (/about)',
    labelEn: 'About DABERHA AI (/about)',
    recommendedFor: ['smartlink_araplhn', 'banner_468x60', 'banner_320x50'],
  },
  {
    key: 'home_below_fold',
    pathPattern: '/',
    labelAr: 'أسفل الصفحة الرئيسية (/ — خارج المحادثة فقط)',
    labelEn: 'Home Below-the-Fold (/ — Idle Hero Only)',
    recommendedFor: ['smartlink_araplhn', 'banner_468x60', 'banner_320x50'],
  },
] as const;

export const EXTENDED_AD_PLACEMENT_IDS: readonly ExtendedAdPlacementKey[] =
  EXTENDED_AD_PLACEMENT_OPTIONS.map((p) => p.key);

/**
 * Hard-coded protected prefixes where extended ad units and Smart Links MUST NEVER render.
 */
export const EXTENDED_AD_HARD_BLOCKED_PREFIXES: readonly string[] = [
  '/tools',
  '/free-ai',
  '/super',
  '/project-master',
  '/agents',
  '/workspace',
  '/history',
  '/favorites',
  '/api-center',
  '/login',
  '/register',
  '/auth',
  '/verify-otp',
  '/reset-password',
  '/pricing',
  '/subscription',
  '/checkout',
  '/payment',
  '/dashboard',
  '/settings',
  '/admin',
  '/admin-giveaway-draw',
  '/support',
  '/status',
  '/download',
  '/privacy',
  '/terms',
  '/contact',
  '/certifications',
] as const;

/**
 * Explicitly configured external advertising domains allowed for banner scripts.
 * Blocks arbitrary third-party script execution even by misconfigured admin input.
 */
export const ALLOWED_EXTENDED_BANNER_SCRIPT_HOSTS: readonly string[] = [
  'bauval.org',
  'abscloud.org',
  'highperformanceformat.com',
  'topcreativeformat.com',
  'effectivegatecpm.com',
  'profitablegatecpm.com',
  'profitabledisplaynetwork.com',
  'adsterra.com',
  'adsterratools.com',
] as const;

/**
 * Explicitly configured domains allowed for Smart Link #2 (araplhn.org) and verified partners.
 */
export const ALLOWED_EXTENDED_SMARTLINK_HOSTS: readonly string[] = [
  'araplhn.org',
  'asiafilm.org',
  'bauval.org',
  'abscloud.org',
] as const;

export const DEFAULT_NEW_SMARTLINK_URL =
  'https://araplhn.org/4/a8db65c09ad54fb7833ac54a49d4968e';

export interface ExtendedAdEntryConfig {
  id: ExtendedAdEntryId;
  kind: ExtendedAdEntryKind;
  nameAr: string;
  nameEn: string;
  /** Strictly disabled by default until manually activated by an administrator */
  enabled: boolean;
  /** Per-entry emergency kill switch */
  emergencyDisabled: boolean;
  /** Admin-selected non-critical placement keys */
  placements: ExtendedAdPlacementKey[];
  /** Target viewport rule */
  viewport: 'all' | 'desktop' | 'mobile';
  /** Respect paid ad-free plans */
  hideForPaidPlans: boolean;
  /** Respect Android TV clean layout by default */
  allowOnAndroidTv: boolean;
  /** Cooldown in minutes (Smart Link clicks / impression pacing) */
  cooldownMinutes: number;
  /** Max interactions/loads per session */
  maxPerSession: number;
  // Smart Link specific fields
  smartLinkUrl?: string;
  titleAr?: string;
  titleEn?: string;
  descriptionAr?: string;
  descriptionEn?: string;
  ctaLabelAr?: string;
  ctaLabelEn?: string;
  // Isolated Iframe Banner specific fields
  placementKey?: string;
  scriptSrc?: string;
  width?: number;
  height?: number;
  updatedAt: string;
  updatedBy: string | null;
}

export interface ExtendedAdNetworkConfig {
  entries: Record<ExtendedAdEntryId, ExtendedAdEntryConfig>;
  updatedAt: string;
  updatedBy: string | null;
}

export interface ExtendedAdPublicEntry {
  id: ExtendedAdEntryId;
  kind: ExtendedAdEntryKind;
  nameAr: string;
  nameEn: string;
  enabled: boolean;
  emergencyDisabled: boolean;
  active: boolean;
  placements: ExtendedAdPlacementKey[];
  viewport: 'all' | 'desktop' | 'mobile';
  hideForPaidPlans: boolean;
  allowOnAndroidTv: boolean;
  cooldownMinutes: number;
  maxPerSession: number;
  /** Populated ONLY when active === true */
  smartLinkUrl?: string;
  titleAr?: string;
  titleEn?: string;
  descriptionAr?: string;
  descriptionEn?: string;
  ctaLabelAr?: string;
  ctaLabelEn?: string;
  /** Populated ONLY when active === true */
  placementKey?: string;
  scriptSrc?: string;
  width?: number;
  height?: number;
}

export interface ExtendedAdPublicRuntimeConfig {
  entries: Record<ExtendedAdEntryId, ExtendedAdPublicEntry>;
  hardBlockedPrefixes: string[];
  userPlanTier: string;
  updatedAt: string;
}

export interface ExtendedAdEntryStats {
  impressions: number;
  legitimateClicks: number;
  duplicatesBlocked: number;
  byPlacement: Record<ExtendedAdPlacementKey, { impressions: number; clicks: number }>;
  lastEventAt: string | null;
}

export interface ExtendedAdEventRecord {
  id: string;
  entryId: ExtendedAdEntryId;
  eventType: 'impression' | 'click';
  placementKey: ExtendedAdPlacementKey;
  routePath: string;
  deviceType: 'desktop' | 'tablet' | 'mobile' | 'tv';
  status: 'recorded' | 'duplicate_blocked';
  timestamp: string;
}

export interface ExtendedAdAnalyticsSnapshot {
  byEntry: Record<ExtendedAdEntryId, ExtendedAdEntryStats>;
  dailyStats: Record<string, { impressions: number; clicks: number; duplicatesBlocked: number }>;
  monthlyStats: Record<string, { impressions: number; clicks: number; duplicatesBlocked: number }>;
  recentEvents: ExtendedAdEventRecord[];
  updatedAt: string;
}

export function createEmptyPlacementStats(): Record<
  ExtendedAdPlacementKey,
  { impressions: number; clicks: number }
> {
  return {
    guides_sidebar: { impressions: 0, clicks: 0 },
    guides_directory: { impressions: 0, clicks: 0 },
    guide_article: { impressions: 0, clicks: 0 },
    discover: { impressions: 0, clicks: 0 },
    help_center: { impressions: 0, clicks: 0 },
    about: { impressions: 0, clicks: 0 },
    home_below_fold: { impressions: 0, clicks: 0 },
  };
}

export function createEmptyEntryStats(): ExtendedAdEntryStats {
  return {
    impressions: 0,
    legitimateClicks: 0,
    duplicatesBlocked: 0,
    byPlacement: createEmptyPlacementStats(),
    lastEventAt: null,
  };
}

export function createEmptyExtendedAdAnalytics(): ExtendedAdAnalyticsSnapshot {
  return {
    byEntry: {
      smartlink_araplhn: createEmptyEntryStats(),
      banner_160x300: createEmptyEntryStats(),
      banner_468x60: createEmptyEntryStats(),
      banner_320x50: createEmptyEntryStats(),
    },
    dailyStats: {},
    monthlyStats: {},
    recentEvents: [],
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultExtendedAdNetworkConfig(): ExtendedAdNetworkConfig {
  const epoch = new Date(0).toISOString();
  return {
    updatedAt: epoch,
    updatedBy: null,
    entries: {
      smartlink_araplhn: {
        id: 'smartlink_araplhn',
        kind: 'smartlink',
        nameAr: 'رابط Smart Link الجديد (araplhn.org)',
        nameEn: 'New Smart Link (araplhn.org)',
        enabled: false, // STRICTLY DISABLED BY DEFAULT
        emergencyDisabled: false,
        placements: ['discover', 'guide_article'],
        viewport: 'all',
        hideForPaidPlans: true,
        allowOnAndroidTv: false,
        cooldownMinutes: 30,
        maxPerSession: 2,
        smartLinkUrl: DEFAULT_NEW_SMARTLINK_URL,
        titleAr: 'عرض شريك إعلاني إضافي',
        titleEn: 'Featured Advertising Partner',
        descriptionAr:
          'رابط ترويجي خارجي مستقل وموسوم بوضوح لدعم الخدمات المجانية في DABERHA AI. يُفتح في تبويب جديد فقط عند نقرك المتعمّد.',
        descriptionEn:
          'Independent clearly labeled sponsored partner link supporting free DABERHA AI resources. Opens in a new tab only when you click.',
        ctaLabelAr: 'استكشاف العرض الإعلاني',
        ctaLabelEn: 'Explore Sponsored Offer',
        updatedAt: epoch,
        updatedBy: null,
      },
      banner_160x300: {
        id: 'banner_160x300',
        kind: 'iframe_banner',
        nameAr: 'بانر جانبي 160×300',
        nameEn: 'Banner 160×300',
        enabled: false, // STRICTLY DISABLED BY DEFAULT
        emergencyDisabled: false,
        placements: ['guides_sidebar'],
        viewport: 'desktop',
        hideForPaidPlans: true,
        allowOnAndroidTv: false,
        cooldownMinutes: 0,
        maxPerSession: 20,
        placementKey: '86be170ee1a9205198101460900a9a75',
        scriptSrc: 'https://bauval.org/22/86be170ee1a9205198101460900a9a75',
        width: 160,
        height: 300,
        updatedAt: epoch,
        updatedBy: null,
      },
      banner_468x60: {
        id: 'banner_468x60',
        kind: 'iframe_banner',
        nameAr: 'بانر سطح المكتب 468×60',
        nameEn: 'Banner 468×60',
        enabled: false, // STRICTLY DISABLED BY DEFAULT
        emergencyDisabled: false,
        placements: ['guides_directory', 'guide_article'],
        viewport: 'desktop',
        hideForPaidPlans: true,
        allowOnAndroidTv: false,
        cooldownMinutes: 0,
        maxPerSession: 25,
        placementKey: 'af860d1e81a59dcb1fa09075327d9802',
        scriptSrc: 'https://bauval.org/22/af860d1e81a59dcb1fa09075327d9802',
        width: 468,
        height: 60,
        updatedAt: epoch,
        updatedBy: null,
      },
      banner_320x50: {
        id: 'banner_320x50',
        kind: 'iframe_banner',
        nameAr: 'بانر الموبايل 320×50',
        nameEn: 'Banner 320×50',
        enabled: false, // STRICTLY DISABLED BY DEFAULT
        emergencyDisabled: false,
        placements: ['guides_directory', 'guide_article', 'discover'],
        viewport: 'mobile',
        hideForPaidPlans: true,
        allowOnAndroidTv: false,
        cooldownMinutes: 0,
        maxPerSession: 25,
        placementKey: '0036ec0407048e8db98ea2954f239136',
        scriptSrc: 'https://bauval.org/22/0036ec0407048e8db98ea2954f239136',
        width: 320,
        height: 50,
        updatedAt: epoch,
        updatedBy: null,
      },
    },
  };
}

export function isValidExtendedAdEntryId(value: unknown): value is ExtendedAdEntryId {
  return (
    typeof value === 'string' &&
    (EXTENDED_AD_ENTRY_IDS as readonly string[]).includes(value)
  );
}

export function isValidExtendedAdPlacementKey(value: unknown): value is ExtendedAdPlacementKey {
  return (
    typeof value === 'string' &&
    (EXTENDED_AD_PLACEMENT_IDS as readonly string[]).includes(value)
  );
}

const PRIVATE_OR_LOCAL_HOST_REGEX =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\]|\[?fe80:|\[?fc00:|\[?fd|172\.(1[6-9]|2\d|3[0-1])\.)/i;
const RAW_IPV4_REGEX = /^\d{1,3}(\.\d{1,3}){3}$/;

function validateStrictHttpsUrlWithHostAllowlist(
  rawUrl: unknown,
  allowedHostSuffixes: readonly string[],
  label: string
): { valid: boolean; normalized: string; reason?: string } {
  if (typeof rawUrl !== 'string') {
    return { valid: false, normalized: '', reason: `${label} must be a string.` };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, normalized: '', reason: `${label} cannot be empty.` };
  }
  if (trimmed.length > 512) {
    return { valid: false, normalized: '', reason: `${label} exceeds max length (512).` };
  }
  if (/[\u0000-\u001F\u007F\s"'<>`;\\]/.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      reason: `${label} contains forbidden whitespace, control, or script characters.`,
    };
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('javascript:') ||
    lower.includes('vbscript:') ||
    lower.includes('data:') ||
    lower.includes('<script') ||
    lower.includes('%3cscript')
  ) {
    return { valid: false, normalized: '', reason: `${label} contains a prohibited scheme.` };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalized: '', reason: `${label} is not a valid URL.` };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, normalized: '', reason: `Only HTTPS URLs are allowed for ${label}.` };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, normalized: '', reason: `Embedded credentials are forbidden in ${label}.` };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    !host.includes('.') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    PRIVATE_OR_LOCAL_HOST_REGEX.test(host) ||
    RAW_IPV4_REGEX.test(host) ||
    host.startsWith('[')
  ) {
    return {
      valid: false,
      normalized: '',
      reason: `${label} must use a public HTTPS domain (no localhost or IP addresses).`,
    };
  }

  const hostAllowed = allowedHostSuffixes.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
  if (!hostAllowed) {
    return {
      valid: false,
      normalized: '',
      reason: `Host "${host}" is not on the configured advertising domain allowlist.`,
    };
  }

  return { valid: true, normalized: parsed.toString() };
}

export function validateExtendedBannerScriptUrl(rawUrl: unknown) {
  return validateStrictHttpsUrlWithHostAllowlist(
    rawUrl,
    ALLOWED_EXTENDED_BANNER_SCRIPT_HOSTS,
    'Banner script URL'
  );
}

export function validateExtendedSmartLinkUrl(rawUrl: unknown) {
  return validateStrictHttpsUrlWithHostAllowlist(
    rawUrl,
    ALLOWED_EXTENDED_SMARTLINK_HOSTS,
    'Smart Link URL'
  );
}

export function validateHexAdKey(rawKey: unknown): {
  valid: boolean;
  normalized: string;
  reason?: string;
} {
  if (typeof rawKey !== 'string') {
    return { valid: false, normalized: '', reason: 'Placement key must be a string.' };
  }
  const trimmed = rawKey.trim();
  if (!/^[a-fA-F0-9]{16,64}$/.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      reason: 'Placement key must be a 16–64 character hexadecimal string.',
    };
  }
  return { valid: true, normalized: trimmed };
}

export function sanitizeExtendedAdText(input: unknown, maxLen = 180, fallback = ''): string {
  if (typeof input !== 'string') return fallback;
  const cleaned = input
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return cleaned || fallback;
}

export function isExtendedAdHardBlockedRoute(
  pathname: string,
  options?: { authModalOpen?: boolean; chatActive?: boolean }
): boolean {
  if (options?.authModalOpen || options?.chatActive) return true;
  const cleanPath = (pathname || '/').split('?')[0].split('#')[0].trim().toLowerCase() || '/';
  for (const prefix of EXTENDED_AD_HARD_BLOCKED_PREFIXES) {
    if (cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

export function getExtendedAdEntryStatus(
  entry: ExtendedAdEntryConfig
): 'active' | 'disabled' | 'emergency_disabled' | 'invalid_config' {
  if (entry.emergencyDisabled) return 'emergency_disabled';
  if (entry.kind === 'smartlink') {
    const check = validateExtendedSmartLinkUrl(entry.smartLinkUrl);
    if (!check.valid) return 'invalid_config';
  } else {
    const srcCheck = validateExtendedBannerScriptUrl(entry.scriptSrc);
    const keyCheck = validateHexAdKey(entry.placementKey);
    if (!srcCheck.valid || !keyCheck.valid) return 'invalid_config';
  }
  return entry.enabled ? 'active' : 'disabled';
}

/**
 * Evaluates whether a specific extended ad entry may render in a given placement & viewport.
 */
export function evaluateExtendedAdEligibility(params: {
  entry: Pick<
    ExtendedAdEntryConfig,
    | 'id'
    | 'kind'
    | 'enabled'
    | 'emergencyDisabled'
    | 'placements'
    | 'viewport'
    | 'hideForPaidPlans'
    | 'allowOnAndroidTv'
    | 'cooldownMinutes'
    | 'maxPerSession'
    | 'smartLinkUrl'
    | 'scriptSrc'
    | 'placementKey'
    | 'width'
    | 'height'
  >;
  placementKey: ExtendedAdPlacementKey;
  pathname: string;
  viewportWidth?: number;
  authModalOpen?: boolean;
  chatActive?: boolean;
  userPlanTier?: string | null;
  isAndroidTv?: boolean;
  sessionCount?: number;
  lastEventMs?: number | null;
  nowMs?: number;
}): { allowed: boolean; reason: string } {
  const { entry, placementKey, pathname } = params;

  if (entry.emergencyDisabled) {
    return { allowed: false, reason: 'emergency_disabled' };
  }
  if (!entry.enabled) {
    return { allowed: false, reason: 'entry_disabled' };
  }

  if (
    isExtendedAdHardBlockedRoute(pathname, {
      authModalOpen: params.authModalOpen,
      chatActive: params.chatActive,
    })
  ) {
    return { allowed: false, reason: 'protected_route_blocked' };
  }

  if (!entry.placements.includes(placementKey)) {
    return { allowed: false, reason: 'placement_not_selected' };
  }

  if (entry.kind === 'smartlink') {
    const urlCheck = validateExtendedSmartLinkUrl(entry.smartLinkUrl);
    if (!urlCheck.valid) return { allowed: false, reason: 'invalid_smartlink_url' };
  } else {
    const srcCheck = validateExtendedBannerScriptUrl(entry.scriptSrc);
    const keyCheck = validateHexAdKey(entry.placementKey);
    if (!srcCheck.valid || !keyCheck.valid) {
      return { allowed: false, reason: 'invalid_banner_config' };
    }
  }

  const tier = (params.userPlanTier || 'free').toLowerCase();
  if (entry.hideForPaidPlans && (tier === 'pro' || tier === 'premium' || tier === 'enterprise')) {
    return { allowed: false, reason: 'paid_plan_ad_free' };
  }

  if (params.isAndroidTv && !entry.allowOnAndroidTv) {
    return { allowed: false, reason: 'android_tv_disabled' };
  }

  if (typeof params.viewportWidth === 'number') {
    // Enforce responsive fit so banners NEVER cause horizontal scrolling or overlap
    if (entry.viewport === 'desktop') {
      const minWidth = entry.id === 'banner_160x300' ? 1024 : 640;
      if (params.viewportWidth < minWidth) {
        return { allowed: false, reason: 'viewport_too_narrow' };
      }
    }
    if (entry.viewport === 'mobile' && params.viewportWidth >= 768) {
      return { allowed: false, reason: 'viewport_too_wide' };
    }
    if (entry.kind === 'iframe_banner' && entry.width && params.viewportWidth < entry.width + 24) {
      return { allowed: false, reason: 'container_narrower_than_banner' };
    }
  }

  const sessionCount = params.sessionCount ?? 0;
  if (entry.maxPerSession > 0 && sessionCount >= entry.maxPerSession) {
    return { allowed: false, reason: 'session_cap_reached' };
  }

  if (entry.cooldownMinutes > 0 && params.lastEventMs) {
    const now = params.nowMs ?? Date.now();
    const elapsed = now - params.lastEventMs;
    if (elapsed >= 0 && elapsed < entry.cooldownMinutes * 60_000) {
      return { allowed: false, reason: 'cooldown_active' };
    }
  }

  return { allowed: true, reason: 'ok' };
}

/**
 * Builds a strictly isolated, XSS-safe iframe `srcDoc` for a single banner ad unit.
 * Because each banner lives inside its own sandboxed iframe document (WITHOUT `allow-same-origin`),
 * its `atOptions` global is 100% isolated from every other ad unit AND the third-party script
 * has zero access to DABERHA AI cookies, tokens, localStorage, or parent DOM.
 */
export function buildIsolatedBannerSrcDoc(entry: {
  id: ExtendedAdEntryId;
  kind: ExtendedAdEntryKind;
  placementKey?: string;
  scriptSrc?: string;
  width?: number;
  height?: number;
}): string | null {
  if (entry.kind !== 'iframe_banner') return null;

  const keyCheck = validateHexAdKey(entry.placementKey);
  const srcCheck = validateExtendedBannerScriptUrl(entry.scriptSrc);
  if (!keyCheck.valid || !srcCheck.valid) return null;

  const width = Math.max(120, Math.min(728, Math.floor(entry.width || 320)));
  const height = Math.max(50, Math.min(600, Math.floor(entry.height || 50)));
  const safeKey = keyCheck.normalized;
  const safeSrc = srcCheck.normalized;

  return [
    '<!doctype html>',
    '<html lang="en" style="color-scheme:dark;background:transparent;"><head><meta charset="utf-8" />',
    '<meta name="referrer" content="no-referrer" />',
    '<style>html,body{margin:0;padding:0;overflow:hidden;background:transparent;width:100%;height:100%;display:flex;align-items:center;justify-content:center;}</style>',
    '</head><body>',
    '<script>',
    `var atOptions = {'key':'${safeKey}','format':'iframe','height':${height},'width':${width},'params':{}};`,
    '</script>',
    `<script data-cfasync="false" src="${safeSrc}"></script>`,
    '</body></html>',
  ].join('');
}

export function isDuplicateExtendedEvent(
  lastRecordedMs: number | null | undefined,
  nowMs: number,
  windowMs = 60_000
): boolean {
  if (!lastRecordedMs || !Number.isFinite(lastRecordedMs)) return false;
  const delta = nowMs - lastRecordedMs;
  return delta >= 0 && delta < windowMs;
}
