/**
 * DABERHA AI – Smart Link Advertising Policy, URL Validation & Frequency Guard
 *
 * Pure, deterministic security & policy helpers shared between server and client.
 * Completely independent from Adsterra monetization.
 *
 * Core security & UX invariants:
 *  - DISABLED by default (`enabled: false`) until manually activated by an administrator.
 *  - Strictly validates HTTPS URLs; blocks javascript:, data:, http:, credentials,
 *    HTML/script injection characters, localhost, and private/metadata IP ranges.
 *  - Hard-blocks AI chat, AI tools, API Center, Auth/OTP, Payments, Subscriptions,
 *    Dashboard, Settings, Support, and Admin routes.
 *  - Prevents duplicate rapid clicks and enforces session/cooldown frequency caps.
 *  - Never fabricates conversions or confirmed revenue.
 */

export const DEFAULT_SMARTLINK_URL =
  'https://asiafilm.org/4/c7c564aa2b3823609009c537c0515740';

export type SmartLinkPageKey =
  | 'home_below_fold'
  | 'guides_directory'
  | 'guide_article'
  | 'discover'
  | 'help_center'
  | 'about';

export interface SmartLinkEligiblePageMeta {
  key: SmartLinkPageKey;
  pathPattern: string;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  descriptionEn: string;
}

export const SMARTLINK_ELIGIBLE_PAGE_OPTIONS: readonly SmartLinkEligiblePageMeta[] = [
  {
    key: 'guides_directory',
    pathPattern: '/guides',
    labelAr: 'دليل المقالات والشروحات (/guides)',
    labelEn: 'Guides Directory (/guides)',
    descriptionAr: 'بطاقة ترويجية واضحة أسفل قائمة المقالات والأدلة التعليمية.',
    descriptionEn: 'Clearly labeled sponsored card below the public guides directory.',
  },
  {
    key: 'guide_article',
    pathPattern: '/guides/*',
    labelAr: 'صفحات المقالات التعليمية (/guides/*)',
    labelEn: 'Guide Articles (/guides/*)',
    descriptionAr: 'موضع غير مزعج أسفل المقال بعد انتهاء القراءة.',
    descriptionEn: 'Non-intrusive placement below guide article content.',
  },
  {
    key: 'discover',
    pathPattern: '/discover',
    labelAr: 'استكشاف الأدوات (/discover)',
    labelEn: 'Discover Tools (/discover)',
    descriptionAr: 'بطاقة شريك إعلاني أسفل دليل استكشاف أدوات المنصة.',
    descriptionEn: 'Sponsored partner card at the bottom of the Discover directory.',
  },
  {
    key: 'help_center',
    pathPattern: '/help',
    labelAr: 'مركز المساعدة والأسئلة الشائعة (/help)',
    labelEn: 'Help Center (/help)',
    descriptionAr: 'موضع اختياري أسفل الأسئلة الشائعة بعيداً عن نماذج الدعم.',
    descriptionEn: 'Optional placement below FAQ content, separate from support tickets.',
  },
  {
    key: 'about',
    pathPattern: '/about',
    labelAr: 'صفحة من نحن (/about)',
    labelEn: 'About Page (/about)',
    descriptionAr: 'موضع ترويجي اختياري أسفل الصفحة التعريفية.',
    descriptionEn: 'Optional promotional placement near the bottom of the About page.',
  },
  {
    key: 'home_below_fold',
    pathPattern: '/',
    labelAr: 'أسفل الصفحة الرئيسية (/ — خارج المحادثة فقط)',
    labelEn: 'Home Below-the-Fold (/ — Idle Hero Only)',
    descriptionAr: 'يظهر أسفل الصفحة الرئيسية فقط عندما لا تكون المحادثة نشطة، ويختفي فور بدء الدردشة.',
    descriptionEn: 'Shown below the fold on Home ONLY while chat is idle; unmounted during active conversations.',
  },
] as const;

export const SMARTLINK_ELIGIBLE_PAGE_IDS: readonly SmartLinkPageKey[] =
  SMARTLINK_ELIGIBLE_PAGE_OPTIONS.map((item) => item.key);

/**
 * Hard-coded non-negotiable protected prefixes where Smart Link MUST NEVER appear or trigger:
 * AI chat, all AI tools, Super Agent, Project Master, API Center, Auth/OTP,
 * Payments/Pricing/Subscriptions, User Dashboard/Settings, Admin Panel, Support, Status.
 */
export const SMARTLINK_HARD_BLOCKED_PREFIXES: readonly string[] = [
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

export interface SmartLinkConfig {
  /** Strictly disabled by default until manually activated by an admin */
  enabled: boolean;
  /** Independent emergency kill switch; blocks activation until explicitly cleared */
  emergencyDisabled: boolean;
  /** Validated HTTPS Smart Link destination URL */
  smartLinkUrl: string;
  /** Admin-selected non-critical pages where promotional card may appear */
  eligiblePages: SmartLinkPageKey[];
  /** Minimum minutes between allowed clicks per visitor/session (0..1440) */
  cooldownMinutes: number;
  /** Maximum outbound Smart Link clicks per browser session (1..20) */
  maxClicksPerSession: number;
  /** Hide promotional Smart Link card for paid subscribers (Pro / Premium / Enterprise) */
  hideForPaidPlans: boolean;
  /** Keep off on Android TV / TV Box browsers by default for clean TV UX */
  allowOnAndroidTv: boolean;
  /** Honest, sanitized promotional display copy (never misleading) */
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  ctaLabelAr: string;
  ctaLabelEn: string;
  updatedAt: string;
  updatedBy: string | null;
}

export interface SmartLinkPublicRuntimeConfig {
  enabled: boolean;
  emergencyDisabled: boolean;
  active: boolean;
  /** Only populated when active === true; empty when disabled */
  smartLinkUrl: string;
  eligiblePages: SmartLinkPageKey[];
  cooldownMinutes: number;
  maxClicksPerSession: number;
  hideForPaidPlans: boolean;
  allowOnAndroidTv: boolean;
  hardBlockedPrefixes: string[];
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  ctaLabelAr: string;
  ctaLabelEn: string;
  userPlanTier: string;
  updatedAt: string;
}

export interface SmartLinkInteractionRecord {
  id: string;
  pageKey: SmartLinkPageKey;
  routePath: string;
  deviceType: 'desktop' | 'tablet' | 'mobile' | 'tv';
  status: 'recorded' | 'duplicate_blocked';
  timestamp: string;
}

export interface SmartLinkAnalyticsSnapshot {
  totalLegitimateClicks: number;
  duplicateClicksBlocked: number;
  clicksByPage: Record<SmartLinkPageKey, number>;
  dailyStats: Record<string, { clicks: number; duplicatesBlocked: number }>;
  monthlyStats: Record<string, { clicks: number; duplicatesBlocked: number }>;
  recentInteractions: SmartLinkInteractionRecord[];
  lastClickAt: string | null;
  updatedAt: string;
}

export function createDefaultSmartLinkConfig(): SmartLinkConfig {
  return {
    enabled: false, // STRICTLY DISABLED BY DEFAULT
    emergencyDisabled: false,
    smartLinkUrl: DEFAULT_SMARTLINK_URL,
    eligiblePages: ['guides_directory', 'guide_article', 'discover'],
    cooldownMinutes: 30,
    maxClicksPerSession: 2,
    hideForPaidPlans: true,
    allowOnAndroidTv: false,
    titleAr: 'عرض شريك إعلاني مُختار',
    titleEn: 'Featured Partner Offer',
    descriptionAr:
      'رابط ترويجي خارجي من شريك إعلاني معتمد لدعم استمرارية الأدوات المجانية في DABERHA AI. يُفتح في تبويب جديد فقط عند نقرك.',
    descriptionEn:
      'External sponsored partner link that helps support free tools on DABERHA AI. Opens in a new tab only when you choose to click.',
    ctaLabelAr: 'زيارة الرابط الإعلاني',
    ctaLabelEn: 'Visit Sponsored Link',
    updatedAt: new Date(0).toISOString(),
    updatedBy: null,
  };
}

export function createEmptySmartLinkAnalytics(): SmartLinkAnalyticsSnapshot {
  return {
    totalLegitimateClicks: 0,
    duplicateClicksBlocked: 0,
    clicksByPage: {
      home_below_fold: 0,
      guides_directory: 0,
      guide_article: 0,
      discover: 0,
      help_center: 0,
      about: 0,
    },
    dailyStats: {},
    monthlyStats: {},
    recentInteractions: [],
    lastClickAt: null,
    updatedAt: new Date().toISOString(),
  };
}

export function isValidSmartLinkPageKey(value: unknown): value is SmartLinkPageKey {
  return (
    typeof value === 'string' &&
    (SMARTLINK_ELIGIBLE_PAGE_IDS as readonly string[]).includes(value)
  );
}

const PRIVATE_OR_LOCAL_HOST_REGEX =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\]|\[?fe80:|\[?fc00:|\[?fd|172\.(1[6-9]|2\d|3[0-1])\.)/i;

const RAW_IPV4_REGEX = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * Strictly validates an external Smart Link URL against XSS, script injection,
 * malicious schemes, credentials, and local/private/metadata SSRF/redirect targets.
 */
export function validateSmartLinkUrl(rawUrl: unknown): {
  valid: boolean;
  normalized: string;
  reason?: string;
} {
  if (typeof rawUrl !== 'string') {
    return { valid: false, normalized: '', reason: 'Smart Link URL must be a string.' };
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, normalized: '', reason: 'Smart Link URL cannot be empty.' };
  }
  if (trimmed.length > 512) {
    return { valid: false, normalized: '', reason: 'Smart Link URL exceeds maximum length (512).' };
  }
  if (/[\u0000-\u001F\u007F\s"'<>`;\\]/.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      reason: 'Smart Link URL contains forbidden control, whitespace, or script characters.',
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
    return {
      valid: false,
      normalized: '',
      reason: 'Smart Link URL contains a prohibited script or data scheme.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalized: '', reason: 'Smart Link URL is not a valid URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalized: '',
      reason: 'Only HTTPS Smart Link URLs are permitted.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalized: '',
      reason: 'Credentials embedded in the Smart Link URL are forbidden.',
    };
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
      reason: 'Smart Link URL must point to a valid public HTTPS domain (no localhost or raw IPs).',
    };
  }

  return { valid: true, normalized: parsed.toString() };
}

/**
 * Sanitizes plain promotional text labels (strips HTML tags & control characters).
 */
export function sanitizeSmartLinkText(input: unknown, maxLen = 180, fallback = ''): string {
  if (typeof input !== 'string') return fallback;
  const cleaned = input
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return cleaned || fallback;
}

/**
 * Checks whether a route path is hard-blocked from Smart Link advertising.
 */
export function isSmartLinkHardBlockedRoute(
  pathname: string,
  options?: { authModalOpen?: boolean; chatActive?: boolean }
): boolean {
  if (options?.authModalOpen || options?.chatActive) return true;
  const cleanPath = (pathname || '/').split('?')[0].split('#')[0].trim().toLowerCase() || '/';

  for (const prefix of SMARTLINK_HARD_BLOCKED_PREFIXES) {
    if (cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

/**
 * Evaluates whether the Smart Link promotional placement may render for the current
 * page, visitor plan, device, and frequency / cooldown state.
 */
export function evaluateSmartLinkEligibility(params: {
  config: Pick<
    SmartLinkConfig,
    | 'enabled'
    | 'emergencyDisabled'
    | 'smartLinkUrl'
    | 'eligiblePages'
    | 'cooldownMinutes'
    | 'maxClicksPerSession'
    | 'hideForPaidPlans'
    | 'allowOnAndroidTv'
  >;
  pageKey: SmartLinkPageKey;
  pathname: string;
  authModalOpen?: boolean;
  chatActive?: boolean;
  userPlanTier?: string | null;
  isAndroidTv?: boolean;
  sessionClicks?: number;
  lastClickMs?: number | null;
  nowMs?: number;
}): { allowed: boolean; reason: string } {
  const { config, pageKey, pathname } = params;

  if (config.emergencyDisabled) {
    return { allowed: false, reason: 'emergency_disabled' };
  }
  if (!config.enabled) {
    return { allowed: false, reason: 'provider_disabled' };
  }

  const urlCheck = validateSmartLinkUrl(config.smartLinkUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return { allowed: false, reason: 'invalid_url' };
  }

  if (
    isSmartLinkHardBlockedRoute(pathname, {
      authModalOpen: params.authModalOpen,
      chatActive: params.chatActive,
    })
  ) {
    return { allowed: false, reason: 'protected_route_blocked' };
  }

  if (!config.eligiblePages.includes(pageKey)) {
    return { allowed: false, reason: 'page_not_eligible' };
  }

  const tier = (params.userPlanTier || 'free').toLowerCase();
  if (config.hideForPaidPlans && (tier === 'pro' || tier === 'premium' || tier === 'enterprise')) {
    return { allowed: false, reason: 'paid_plan_ad_free' };
  }

  if (params.isAndroidTv && !config.allowOnAndroidTv) {
    return { allowed: false, reason: 'android_tv_disabled' };
  }

  const sessionClicks = params.sessionClicks ?? 0;
  if (config.maxClicksPerSession > 0 && sessionClicks >= config.maxClicksPerSession) {
    return { allowed: false, reason: 'session_cap_reached' };
  }

  if (config.cooldownMinutes > 0 && params.lastClickMs) {
    const now = params.nowMs ?? Date.now();
    const elapsed = now - params.lastClickMs;
    if (elapsed >= 0 && elapsed < config.cooldownMinutes * 60_000) {
      return { allowed: false, reason: 'cooldown_active' };
    }
  }

  return { allowed: true, reason: 'ok' };
}

/**
 * Pure duplicate-click window guard used on both client and server.
 */
export function isDuplicateClickWithinWindow(
  lastRecordedMs: number | null | undefined,
  nowMs: number,
  windowMs = 60_000
): boolean {
  if (!lastRecordedMs || !Number.isFinite(lastRecordedMs)) return false;
  const delta = nowMs - lastRecordedMs;
  return delta >= 0 && delta < windowMs;
}

export function getSmartLinkIntegrationStatus(
  config: Pick<SmartLinkConfig, 'enabled' | 'emergencyDisabled' | 'smartLinkUrl'>
): 'active' | 'disabled' | 'emergency_disabled' | 'invalid_url' {
  if (config.emergencyDisabled) return 'emergency_disabled';
  const urlCheck = validateSmartLinkUrl(config.smartLinkUrl);
  if (!urlCheck.valid) return 'invalid_url';
  return config.enabled ? 'active' : 'disabled';
}
