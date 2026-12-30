/**
 * DABERHA AI – Adsterra Monetization Policy, Sanitization & Frequency Guard
 *
 * Pure, deterministic security & policy helpers shared between server and client.
 * Zero side effects; fully unit-tested via node:test.
 */

export type AdUnitId =
  | 'native_banner'
  | 'banner_300x250'
  | 'banner_728x90'
  | 'popunder'
  | 'social_bar';

export type AdFormatKind = 'native' | 'iframe_banner' | 'popunder' | 'social_bar';

export interface AdUnitConfig {
  id: AdUnitId;
  nameEn: string;
  nameAr: string;
  format: AdFormatKind;
  enabled: boolean;
  /** Strictly validated https:// script URL (no raw HTML blobs) */
  scriptSrc: string;
  /** Hex placement key for iframe banners (300x250 / 728x90) */
  placementKey?: string;
  /** Safe DOM container ID for Native Banner */
  containerId?: string;
  width?: number;
  height?: number;
  /** Cooldown in minutes between triggers (mainly for popunder/social_bar) */
  cooldownMinutes: number;
  /** Maximum triggers/loads per browser session */
  maxPerSession: number;
  /** Whether this unit is desktop-only, mobile-only, or responsive */
  viewport: 'all' | 'desktop' | 'mobile';
}

export interface AdsterraConfig {
  masterEnabled: boolean;
  /** Optional: hide ads for active PRO/PREMIUM subscribers */
  hideForPaidPlans: boolean;
  /** Global max banner/native ad slots rendered per page view */
  maxSlotsPerPage: number;
  /** Extra admin-defined path prefixes to exclude from ads */
  extraExcludedPaths: string[];
  units: Record<AdUnitId, AdUnitConfig>;
  updatedAt: string;
  updatedBy: string | null;
}

export interface AdTelemetryEvent {
  id: string;
  eventType: 'impression' | 'load_error' | 'timeout' | 'blocked_sensitive' | 'frequency_capped';
  unitId: AdUnitId;
  routePath: string;
  message: string;
  timestamp: string;
}

export interface AdUnitHealthStats {
  impressions: number;
  errors: number;
  timeouts: number;
  frequencyCapped: number;
  lastLoadedAt: string | null;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
}

export const AD_UNIT_IDS: readonly AdUnitId[] = [
  'native_banner',
  'banner_300x250',
  'banner_728x90',
  'popunder',
  'social_bar',
] as const;

/**
 * Hard-coded non-negotiable sensitive route prefixes where ads MUST NEVER render
 * (login, registration, OTP, payment, subscriptions, account security, admin, support, API keys).
 */
export const ALWAYS_BLOCKED_SENSITIVE_PREFIXES: readonly string[] = [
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
  '/admin',
  '/admin-giveaway-draw',
  '/support',
  '/api-center',
  '/status',
] as const;

/**
 * Verified Adsterra / publisher delivery hosts (plus strict HTTPS validation).
 * Prevents arbitrary malicious script injection from unverified domains or local/private hosts.
 */
const ALLOWED_AD_HOST_SUFFIXES: readonly string[] = [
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

const PRIVATE_OR_LOCAL_HOST_REGEX =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\]|172\.(1[6-9]|2\d|3[0-1])\.)/i;

/**
 * Default verified configuration reusing ONLY the exact 5 Adsterra placement codes
 * previously supplied by the DABERHA AI administrator.
 * Popunder and Social Bar remain strictly DISABLED by default.
 */
export function createDefaultAdsterraConfig(): AdsterraConfig {
  return {
    masterEnabled: true,
    hideForPaidPlans: true,
    maxSlotsPerPage: 3,
    extraExcludedPaths: [],
    updatedAt: new Date(0).toISOString(),
    updatedBy: null,
    units: {
      native_banner: {
        id: 'native_banner',
        nameEn: 'Native Banner',
        nameAr: 'البانر الأصلي (Native Banner)',
        format: 'native',
        enabled: true,
        scriptSrc: 'https://bauval.org/21/b359a3912b2ede26e6086873e9f35e62',
        containerId: 'container-b359a3912b2ede26e6086873e9f35e62',
        cooldownMinutes: 0,
        maxPerSession: 20,
        viewport: 'all',
      },
      banner_300x250: {
        id: 'banner_300x250',
        nameEn: 'Banner 300×250',
        nameAr: 'بانر متوسط 300×250',
        format: 'iframe_banner',
        enabled: true,
        placementKey: '0a63a85dda56358656dfbfa1f3a5de0b',
        scriptSrc: 'https://bauval.org/22/0a63a85dda56358656dfbfa1f3a5de0b',
        width: 300,
        height: 250,
        cooldownMinutes: 0,
        maxPerSession: 25,
        viewport: 'all',
      },
      banner_728x90: {
        id: 'banner_728x90',
        nameEn: 'Banner 728×90',
        nameAr: 'بانر عريض 728×90',
        format: 'iframe_banner',
        enabled: true,
        placementKey: '0a59a8d5945af725382a77c76df8c85f',
        scriptSrc: 'https://bauval.org/22/0a59a8d5945af725382a77c76df8c85f',
        width: 728,
        height: 90,
        cooldownMinutes: 0,
        maxPerSession: 25,
        viewport: 'desktop',
      },
      popunder: {
        id: 'popunder',
        nameEn: 'Popunder',
        nameAr: 'إعلان Popunder (معطّل افتراضياً)',
        format: 'popunder',
        enabled: false, // STRICTLY DISABLED BY DEFAULT
        scriptSrc: 'https://abscloud.org/1/6c16409644a8053c730e316f1e284b22',
        cooldownMinutes: 60,
        maxPerSession: 1,
        viewport: 'all',
      },
      social_bar: {
        id: 'social_bar',
        nameEn: 'Social Bar',
        nameAr: 'شريط Social Bar (معطّل افتراضياً)',
        format: 'social_bar',
        enabled: false, // STRICTLY DISABLED BY DEFAULT
        scriptSrc: 'https://bauval.org/14/ea373c446039c06cd374fca3c93d9bd1',
        cooldownMinutes: 30,
        maxPerSession: 1,
        viewport: 'all',
      },
    },
  };
}

export function isValidAdUnitId(id: string): id is AdUnitId {
  return (AD_UNIT_IDS as readonly string[]).includes(id);
}

/**
 * Validates that a scriptSrc URL is strictly HTTPS, contains zero HTML/script injection chars,
 * never targets localhost/private IP ranges, and belongs to an allowlisted Adsterra host.
 * Empty string is allowed ONLY when a unit is disabled/unconfigured so admin can clear a unit.
 */
export function validateAdsterraScriptUrl(rawUrl: string): {
  valid: boolean;
  normalized: string;
  reason?: string;
} {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }
  if (trimmed.length > 512) {
    return { valid: false, normalized: '', reason: 'Script URL exceeds maximum length (512).' };
  }
  if (/[\s"'<>`;\\]/.test(trimmed)) {
    return { valid: false, normalized: '', reason: 'Script URL contains forbidden characters.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalized: '', reason: 'Script URL is not a valid URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, normalized: '', reason: 'Only HTTPS script URLs are permitted.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, normalized: '', reason: 'Credentials inside script URL are forbidden.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (PRIVATE_OR_LOCAL_HOST_REGEX.test(host)) {
    return { valid: false, normalized: '', reason: 'Private or local hostnames are forbidden.' };
  }

  const hostAllowed = ALLOWED_AD_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
  if (!hostAllowed) {
    return {
      valid: false,
      normalized: '',
      reason: `Host "${host}" is not on the verified Adsterra domain allowlist.`,
    };
  }

  return { valid: true, normalized: parsed.toString() };
}

/**
 * Validates hex placement keys for iframe banners (300x250 / 728x90).
 * Strict hex-only character class prevents any JS injection into atOptions.
 */
export function validatePlacementKey(rawKey: string | undefined): {
  valid: boolean;
  normalized: string;
  reason?: string;
} {
  const trimmed = (rawKey || '').trim();
  if (!trimmed) return { valid: true, normalized: '' };
  if (!/^[a-fA-F0-9]{16,64}$/.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      reason: 'Placement key must be a 16–64 character hexadecimal Adsterra key.',
    };
  }
  return { valid: true, normalized: trimmed };
}

/**
 * Validates DOM container IDs for Native Banner (strictly alphanumeric, underscore, hyphen).
 */
export function validateContainerId(rawId: string | undefined): {
  valid: boolean;
  normalized: string;
  reason?: string;
} {
  const trimmed = (rawId || '').trim();
  if (!trimmed) return { valid: true, normalized: '' };
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      reason: 'Container ID must contain only letters, digits, hyphens, or underscores (4–80 chars).',
    };
  }
  return { valid: true, normalized: trimmed };
}

/**
 * Checks whether a given route path or modal state is sensitive and MUST block all ads.
 */
export function isSensitiveAdBlockedRoute(
  pathname: string,
  options?: {
    authModalOpen?: boolean;
    extraExcludedPaths?: string[];
  }
): boolean {
  if (options?.authModalOpen) return true;

  const cleanPath = (pathname || '/').split('?')[0].split('#')[0].trim().toLowerCase() || '/';

  for (const prefix of ALWAYS_BLOCKED_SENSITIVE_PREFIXES) {
    if (cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)) {
      return true;
    }
  }

  for (const extra of options?.extraExcludedPaths || []) {
    const cleanExtra = extra.trim().toLowerCase();
    if (!cleanExtra || !cleanExtra.startsWith('/')) continue;
    if (cleanPath === cleanExtra || cleanPath.startsWith(`${cleanExtra}/`)) {
      return true;
    }
  }

  return false;
}

/**
 * Evaluates whether a specific ad unit is permitted to load given config, user plan,
 * route, viewport width, and frequency/session counters.
 */
export function evaluateAdUnitEligibility(params: {
  config: AdsterraConfig;
  unitId: AdUnitId;
  pathname: string;
  authModalOpen?: boolean;
  userPlanTier?: string | null;
  viewportWidth?: number;
  nowMs?: number;
  lastTriggeredMs?: number | null;
  sessionCount?: number;
}): { allowed: boolean; reason: string } {
  const { config, unitId, pathname } = params;

  if (!config.masterEnabled) {
    return { allowed: false, reason: 'master_disabled' };
  }

  if (
    isSensitiveAdBlockedRoute(pathname, {
      authModalOpen: params.authModalOpen,
      extraExcludedPaths: config.extraExcludedPaths,
    })
  ) {
    return { allowed: false, reason: 'sensitive_route_blocked' };
  }

  const tier = (params.userPlanTier || 'free').toLowerCase();
  if (config.hideForPaidPlans && (tier === 'pro' || tier === 'premium' || tier === 'enterprise')) {
    return { allowed: false, reason: 'paid_plan_ad_free' };
  }

  const unit = config.units[unitId];
  if (!unit || !unit.enabled) {
    return { allowed: false, reason: 'unit_disabled' };
  }

  const srcCheck = validateAdsterraScriptUrl(unit.scriptSrc);
  if (!srcCheck.valid || !srcCheck.normalized) {
    return { allowed: false, reason: 'missing_or_invalid_script_src' };
  }

  if (unit.format === 'iframe_banner') {
    const keyCheck = validatePlacementKey(unit.placementKey);
    if (!keyCheck.valid || !keyCheck.normalized) {
      return { allowed: false, reason: 'missing_or_invalid_placement_key' };
    }
  }

  if (unit.format === 'native') {
    const idCheck = validateContainerId(unit.containerId);
    if (!idCheck.valid || !idCheck.normalized) {
      return { allowed: false, reason: 'missing_or_invalid_container_id' };
    }
  }

  if (typeof params.viewportWidth === 'number') {
    if (unit.viewport === 'desktop' && params.viewportWidth < 768) {
      return { allowed: false, reason: 'viewport_too_narrow' };
    }
    if (unit.viewport === 'mobile' && params.viewportWidth >= 768) {
      return { allowed: false, reason: 'viewport_too_wide' };
    }
  }

  const sessionCount = params.sessionCount ?? 0;
  if (unit.maxPerSession > 0 && sessionCount >= unit.maxPerSession) {
    return { allowed: false, reason: 'session_frequency_cap' };
  }

  if (unit.cooldownMinutes > 0 && params.lastTriggeredMs) {
    const now = params.nowMs ?? Date.now();
    const elapsedMs = now - params.lastTriggeredMs;
    if (elapsedMs >= 0 && elapsedMs < unit.cooldownMinutes * 60_000) {
      return { allowed: false, reason: 'cooldown_active' };
    }
  }

  return { allowed: true, reason: 'ok' };
}

/**
 * Builds a strictly isolated, XSS-safe iframe srcDoc for 300x250 and 728x90 banners.
 * Returns null if either placementKey or scriptSrc fails strict validation.
 */
export function buildSafeIframeBannerSrcDoc(unit: AdUnitConfig): string | null {
  if (unit.format !== 'iframe_banner') return null;
  const srcCheck = validateAdsterraScriptUrl(unit.scriptSrc);
  const keyCheck = validatePlacementKey(unit.placementKey);
  if (!srcCheck.valid || !srcCheck.normalized || !keyCheck.valid || !keyCheck.normalized) {
    return null;
  }

  const width = Math.max(120, Math.min(970, Math.floor(unit.width || 300)));
  const height = Math.max(50, Math.min(600, Math.floor(unit.height || 250)));
  const safeKey = keyCheck.normalized;
  const safeSrc = srcCheck.normalized;

  return [
    '<!doctype html>',
    '<html lang="en" style="color-scheme:dark;background:transparent;"><head><meta charset="utf-8" />',
    '<meta name="color-scheme" content="dark" />',
    '<meta name="referrer" content="strict-origin-when-cross-origin" />',
    '<style>html,body{margin:0;padding:0;overflow:hidden;background:transparent;color-scheme:dark;display:flex;align-items:center;justify-content:center;width:100%;height:100%;}</style>',
    '</head><body>',
    '<script>',
    `atOptions = {'key':'${safeKey}','format':'iframe','height':${height},'width':${width},'params':{}};`,
    '</script>',
    `<script data-cfasync="false" src="${safeSrc}" onerror="window.parent&&window.parent.postMessage({type:'DABERHA_AD_ERROR',unitId:'${unit.id}'},'*')"></script>`,
    '</body></html>',
  ].join('');
}

/**
 * Sanitizes client telemetry error text (strips control chars & HTML tags, bounds length).
 */
export function sanitizeTelemetryText(input: unknown, maxLen = 180): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}
