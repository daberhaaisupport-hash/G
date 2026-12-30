/**
 * Pure, unit-testable domain logic for DABERHA AI Human Verification (Cloudflare Turnstile)
 * and anti-bot protection across registration, login, password reset, and suspicious auth flows.
 *
 * Security guarantees:
 * - Never handles or returns Secret Keys to the browser.
 * - Strictly validates Cloudflare Siteverify response: success, hostname, action, and freshness (challenge_ts).
 * - Blocks Cloudflare dummy/test keys in production environments.
 * - Evaluates Honeypot, automated submission speed, and suspicious activity escalation signals.
 */

export type HumanVerificationAction =
  | 'register'
  | 'login'
  | 'forgot_password'
  | 'suspicious_auth';

export interface HumanVerificationPolicy {
  enabled: boolean;
  /** Optional public Site Key saved via Admin UI (falls back to server env TURNSTILE_SITE_KEY). NEVER a secret key. */
  siteKey: string;
  requireOnRegister: boolean;
  requireOnLogin: boolean;
  requireOnForgotPassword: boolean;
  requireOnSuspiciousAuth: boolean;
  /** Optional explicit hostname allowlist. If empty, automatically validates against request host & APP_URL host. */
  allowedHostnames: string[];
  maxRegisterAttemptsPer15Min: number;
  maxLoginAttemptsPer15Min: number;
  maxForgotAttemptsPer15Min: number;
  minSubmitDelayMs: number;
  tokenMaxAgeSeconds: number;
  language: 'auto' | 'ar' | 'en';
}

export interface HumanVerificationStats {
  totalPassed: number;
  totalFailed: number;
  botSuspectedCount: number;
  honeypotBlockedCount: number;
  replayBlockedCount: number;
  expiredBlockedCount: number;
  rateLimitedCount: number;
  providerErrorCount: number;
  lastEventAt: string | null;
}

export interface PublicHumanVerificationConfig {
  enabled: boolean;
  active: boolean;
  configured: boolean;
  widgetReady: boolean;
  siteKey: string | null;
  language: 'auto' | 'ar' | 'en';
  pages: {
    register: boolean;
    login: boolean;
    forgotPassword: boolean;
    suspiciousAuth: boolean;
  };
}

export interface TurnstileSiteverifyApiResponse {
  success: boolean;
  challenge_ts?: string;
  hostname?: string;
  'error-codes'?: string[];
  action?: string;
  cdata?: string;
}

export type HumanVerificationFailureCode =
  | 'turnstile_token_required'
  | 'turnstile_invalid_token'
  | 'turnstile_token_expired'
  | 'turnstile_token_reused'
  | 'turnstile_hostname_mismatch'
  | 'turnstile_action_mismatch'
  | 'verification_service_unavailable'
  | 'honeypot_triggered'
  | 'automated_submission_detected'
  | 'rate_limited'
  | 'production_test_key_blocked';

export interface TurnstileEvaluationResult {
  ok: boolean;
  code: 'ok' | HumanVerificationFailureCode;
  httpStatus: number;
  retryable: boolean;
  botSuspected: boolean;
  errorAr: string;
  diagnosticReason: string;
}

export const DEFAULT_HUMAN_VERIFICATION_POLICY: HumanVerificationPolicy = {
  enabled: true,
  siteKey: '',
  requireOnRegister: true,
  requireOnLogin: true,
  requireOnForgotPassword: true,
  requireOnSuspiciousAuth: true,
  allowedHostnames: [],
  maxRegisterAttemptsPer15Min: 5,
  maxLoginAttemptsPer15Min: 10,
  maxForgotAttemptsPer15Min: 5,
  minSubmitDelayMs: 700,
  tokenMaxAgeSeconds: 300,
  language: 'ar',
};

export const DEFAULT_HUMAN_VERIFICATION_STATS: HumanVerificationStats = {
  totalPassed: 0,
  totalFailed: 0,
  botSuspectedCount: 0,
  honeypotBlockedCount: 0,
  replayBlockedCount: 0,
  expiredBlockedCount: 0,
  rateLimitedCount: 0,
  providerErrorCount: 0,
  lastEventAt: null,
};

/**
 * Official Cloudflare Turnstile dummy/testing Site Keys & Secret Keys.
 * These MUST NEVER be accepted or deployed as live protection in production.
 */
const CLOUDFLARE_DUMMY_SITE_KEYS = new Set([
  '1x00000000000000000000AA',
  '2x00000000000000000000AB',
  '1x00000000000000000000BB',
  '2x00000000000000000000BB',
  '3x00000000000000000000FF',
]);

const CLOUDFLARE_DUMMY_SECRET_KEYS = new Set([
  '1x0000000000000000000000000000000AA',
  '2x0000000000000000000000000000000AA',
  '3x0000000000000000000000000000000AA',
]);

export function isCloudflareTestKey(key: string | null | undefined): boolean {
  const trimmed = (key || '').trim();
  if (!trimmed) return false;
  if (CLOUDFLARE_DUMMY_SITE_KEYS.has(trimmed) || CLOUDFLARE_DUMMY_SECRET_KEYS.has(trimmed)) {
    return true;
  }
  // Pattern match official dummy prefixes (e.g. 1x00000000000000000000...)
  return /^[123]x0{15,}/i.test(trimmed);
}

/**
 * Cloudflare Turnstile public Site Keys are ~24 characters, whereas server-only
 * Secret Keys are 35 characters. Detect likely Secret Keys placed in the Site Key
 * slot so they are NEVER saved or leaked to browser clients.
 */
export function isLikelyTurnstileSecretKey(key: string | null | undefined): boolean {
  const trimmed = (key || '').trim();
  if (!trimmed) return false;
  if (CLOUDFLARE_DUMMY_SECRET_KEYS.has(trimmed)) return true;
  if (/^0x4[A-Za-z0-9_-]{29,}$/.test(trimmed)) return true;
  return false;
}

export function normalizeHostname(raw: string | null | undefined): string {
  const input = (raw || '').trim().toLowerCase();
  if (!input) return '';
  try {
    if (input.includes('://')) {
      return new URL(input).hostname.toLowerCase();
    }
    return input.replace(/:\d+$/, '').replace(/\/.*$/, '').trim();
  } catch {
    return input.replace(/:\d+$/, '').replace(/\/.*$/, '').trim();
  }
}

export function sanitizeHumanVerificationPolicy(
  raw: Partial<HumanVerificationPolicy> | null | undefined
): HumanVerificationPolicy {
  const src = raw || {};
  const clampInt = (val: unknown, fallback: number, min: number, max: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };

  const allowedHostnames = Array.isArray(src.allowedHostnames)
    ? Array.from(
        new Set(
          src.allowedHostnames
            .map((h) => normalizeHostname(String(h || '')))
            .filter((h) => h.length > 0 && h.length <= 160)
        )
      ).slice(0, 20)
    : [];

  const lang = src.language === 'en' || src.language === 'auto' ? src.language : 'ar';

  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_HUMAN_VERIFICATION_POLICY.enabled,
    siteKey: typeof src.siteKey === 'string' ? src.siteKey.trim().slice(0, 128) : '',
    requireOnRegister:
      typeof src.requireOnRegister === 'boolean'
        ? src.requireOnRegister
        : DEFAULT_HUMAN_VERIFICATION_POLICY.requireOnRegister,
    requireOnLogin:
      typeof src.requireOnLogin === 'boolean'
        ? src.requireOnLogin
        : DEFAULT_HUMAN_VERIFICATION_POLICY.requireOnLogin,
    requireOnForgotPassword:
      typeof src.requireOnForgotPassword === 'boolean'
        ? src.requireOnForgotPassword
        : DEFAULT_HUMAN_VERIFICATION_POLICY.requireOnForgotPassword,
    requireOnSuspiciousAuth:
      typeof src.requireOnSuspiciousAuth === 'boolean'
        ? src.requireOnSuspiciousAuth
        : DEFAULT_HUMAN_VERIFICATION_POLICY.requireOnSuspiciousAuth,
    allowedHostnames,
    maxRegisterAttemptsPer15Min: clampInt(
      src.maxRegisterAttemptsPer15Min,
      DEFAULT_HUMAN_VERIFICATION_POLICY.maxRegisterAttemptsPer15Min,
      2,
      50
    ),
    maxLoginAttemptsPer15Min: clampInt(
      src.maxLoginAttemptsPer15Min,
      DEFAULT_HUMAN_VERIFICATION_POLICY.maxLoginAttemptsPer15Min,
      3,
      60
    ),
    maxForgotAttemptsPer15Min: clampInt(
      src.maxForgotAttemptsPer15Min,
      DEFAULT_HUMAN_VERIFICATION_POLICY.maxForgotAttemptsPer15Min,
      2,
      30
    ),
    minSubmitDelayMs: clampInt(
      src.minSubmitDelayMs,
      DEFAULT_HUMAN_VERIFICATION_POLICY.minSubmitDelayMs,
      0,
      5000
    ),
    tokenMaxAgeSeconds: clampInt(
      src.tokenMaxAgeSeconds,
      DEFAULT_HUMAN_VERIFICATION_POLICY.tokenMaxAgeSeconds,
      60,
      600
    ),
    language: lang,
  };
}

export function resolveTurnstileCredentialsStatus(params: {
  policySiteKey?: string | null;
  envSiteKey?: string | null;
  envSecretKey?: string | null;
  isProduction: boolean;
}): {
  siteKey: string | null;
  hasSiteKey: boolean;
  hasSecretKey: boolean;
  configured: boolean;
  testKeyDetected: boolean;
  productionBlockedTestKey: boolean;
  secretKeyRejectedInSiteSlot: boolean;
} {
  const rawSiteKey = (params.policySiteKey || '').trim() || (params.envSiteKey || '').trim();
  const rawSecretKey = (params.envSecretKey || '').trim();

  const secretKeyRejectedInSiteSlot = isLikelyTurnstileSecretKey(rawSiteKey);
  const siteIsTest = isCloudflareTestKey(rawSiteKey);
  const secretIsTest = isCloudflareTestKey(rawSecretKey);
  const testKeyDetected = siteIsTest || secretIsTest;
  const productionBlockedTestKey = params.isProduction && testKeyDetected;

  const usableSiteKey =
    rawSiteKey && !secretKeyRejectedInSiteSlot && !(params.isProduction && siteIsTest)
      ? rawSiteKey
      : null;
  const usableSecretKey = rawSecretKey && !(params.isProduction && secretIsTest);

  return {
    siteKey: usableSiteKey,
    hasSiteKey: Boolean(usableSiteKey),
    hasSecretKey: Boolean(usableSecretKey),
    configured: Boolean(usableSiteKey && usableSecretKey),
    testKeyDetected,
    productionBlockedTestKey,
    secretKeyRejectedInSiteSlot,
  };
}

export function buildPublicHumanVerificationConfig(params: {
  policy: HumanVerificationPolicy;
  envSiteKey?: string | null;
  envSecretKey?: string | null;
  isProduction: boolean;
}): PublicHumanVerificationConfig {
  const creds = resolveTurnstileCredentialsStatus({
    policySiteKey: params.policy.siteKey,
    envSiteKey: params.envSiteKey,
    envSecretKey: params.envSecretKey,
    isProduction: params.isProduction,
  });
  const active = params.policy.enabled && creds.configured;
  const widgetReady = params.policy.enabled && creds.hasSiteKey;

  return {
    enabled: params.policy.enabled,
    active,
    configured: creds.configured,
    widgetReady,
    siteKey: widgetReady ? creds.siteKey : null,
    language: params.policy.language,
    pages: {
      register: params.policy.requireOnRegister,
      login: params.policy.requireOnLogin,
      forgotPassword: params.policy.requireOnForgotPassword,
      suspiciousAuth: params.policy.requireOnSuspiciousAuth,
    },
  };
}

export function isTurnstileRequiredForAction(params: {
  policy: HumanVerificationPolicy;
  action: HumanVerificationAction;
  isSuspicious: boolean;
  configured: boolean;
}): boolean {
  if (!params.policy.enabled || !params.configured) {
    return false;
  }
  if (params.isSuspicious && params.policy.requireOnSuspiciousAuth) {
    return true;
  }
  switch (params.action) {
    case 'register':
      return params.policy.requireOnRegister;
    case 'login':
      return params.policy.requireOnLogin;
    case 'forgot_password':
      return params.policy.requireOnForgotPassword;
    case 'suspicious_auth':
      return params.policy.requireOnSuspiciousAuth;
    default:
      return false;
  }
}

export function buildExpectedHostnames(params: {
  policyAllowedHostnames?: string[];
  requestHost?: string | null;
  appUrl?: string | null;
}): string[] {
  const set = new Set<string>();
  for (const h of params.policyAllowedHostnames || []) {
    const n = normalizeHostname(h);
    if (n) set.add(n);
  }
  // If admin configured an explicit allowlist, strictly enforce that allowlist.
  if (set.size > 0) {
    return Array.from(set);
  }
  const reqHost = normalizeHostname(params.requestHost);
  if (reqHost) set.add(reqHost);
  const appHost = normalizeHostname(params.appUrl);
  if (appHost) set.add(appHost);
  return Array.from(set);
}

export function isHostnameAllowed(
  verifiedHostname: string | undefined,
  expectedHostnames: string[]
): boolean {
  const normalizedVerified = normalizeHostname(verifiedHostname);
  if (!normalizedVerified) {
    return false;
  }
  if (expectedHostnames.length === 0) {
    return true;
  }
  return expectedHostnames.some((allowed) => {
    if (allowed === normalizedVerified) return true;
    // Allow wildcard subdomains like *.daberha.ai
    if (allowed.startsWith('*.')) {
      const suffix = allowed.slice(1); // '.daberha.ai'
      return normalizedVerified.endsWith(suffix) && normalizedVerified.length > suffix.length;
    }
    return false;
  });
}

export function evaluateAdditionalBotSignals(params: {
  honeypotValue?: string | null;
  formRenderedAtMs?: number | null;
  nowMs: number;
  minSubmitDelayMs: number;
}): {
  ok: boolean;
  code?: 'honeypot_triggered' | 'automated_submission_detected';
  errorAr?: string;
  diagnosticReason?: string;
} {
  if (typeof params.honeypotValue === 'string' && params.honeypotValue.trim().length > 0) {
    return {
      ok: false,
      code: 'honeypot_triggered',
      errorAr: 'تم رفض الطلب بسبب اشتباه بنشاط آلي غير مصرح به.',
      diagnosticReason: 'Hidden honeypot input was populated by an automated client.',
    };
  }

  if (
    params.minSubmitDelayMs > 0 &&
    typeof params.formRenderedAtMs === 'number' &&
    Number.isFinite(params.formRenderedAtMs) &&
    params.formRenderedAtMs > 0
  ) {
    const elapsedMs = params.nowMs - params.formRenderedAtMs;
    // Only flag when elapsed time is strictly non-negative (avoid false positives from client clock skew ahead of server)
    if (elapsedMs >= 0 && elapsedMs < params.minSubmitDelayMs) {
      return {
        ok: false,
        code: 'automated_submission_detected',
        errorAr: 'تم إرسال النموذج بسرعة غير معتادة. يرجى الانتظار لحظة ثم المحاولة مجدداً.',
        diagnosticReason: `Form submitted in ${elapsedMs}ms (< ${params.minSubmitDelayMs}ms threshold).`,
      };
    }
  }

  return { ok: true };
}

export function evaluateTurnstileSiteverifyResponse(params: {
  response: TurnstileSiteverifyApiResponse;
  expectedAction: HumanVerificationAction;
  expectedHostnames: string[];
  tokenMaxAgeSeconds: number;
  nowMs: number;
  allowTestDummyHostname?: boolean;
}): TurnstileEvaluationResult {
  const errorCodes = Array.isArray(params.response['error-codes'])
    ? params.response['error-codes']
    : [];

  if (!params.response.success) {
    if (errorCodes.includes('timeout-or-duplicate')) {
      return {
        ok: false,
        code: 'turnstile_token_expired',
        httpStatus: 400,
        retryable: true,
        botSuspected: true,
        errorAr: 'انتهت صلاحية التحقق البشري أو تم استخدام الرمز مسبقاً. يرجى إعادة التحقق والمحاولة مجدداً.',
        diagnosticReason: `Cloudflare siteverify failed: ${errorCodes.join(', ')}`,
      };
    }

    if (errorCodes.includes('internal-error')) {
      return {
        ok: false,
        code: 'verification_service_unavailable',
        httpStatus: 503,
        retryable: true,
        botSuspected: false,
        errorAr:
          'حدث خلل مؤقت في خدمة التحقق البشري. لم يتم حظر حسابك — يرجى الضغط على إعادة المحاولة بعد لحظات.',
        diagnosticReason: `Cloudflare internal-error: ${errorCodes.join(', ')}`,
      };
    }

    if (errorCodes.includes('missing-input-response')) {
      return {
        ok: false,
        code: 'turnstile_token_required',
        httpStatus: 400,
        retryable: true,
        botSuspected: true,
        errorAr: 'يرجى إكمال التحقق البشري أولاً قبل المتابعة.',
        diagnosticReason: 'Cloudflare siteverify reported missing-input-response.',
      };
    }

    return {
      ok: false,
      code: 'turnstile_invalid_token',
      httpStatus: 403,
      retryable: true,
      botSuspected: true,
      errorAr: 'فشل التحقق البشري (الرمز غير صالح أو مزور). يرجى تحديث التحقق والمحاولة مجدداً.',
      diagnosticReason: `Cloudflare siteverify rejected token: ${errorCodes.join(', ') || 'unknown'}`,
    };
  }

  // 1. Validate challenge_ts freshness (reject stale/expired tokens)
  if (params.response.challenge_ts) {
    const challengeMs = Date.parse(params.response.challenge_ts);
    if (Number.isFinite(challengeMs)) {
      const ageSec = (params.nowMs - challengeMs) / 1000;
      if (ageSec > params.tokenMaxAgeSeconds) {
        return {
          ok: false,
          code: 'turnstile_token_expired',
          httpStatus: 400,
          retryable: true,
          botSuspected: true,
          errorAr: 'انتهت صلاحية رمز التحقق البشري. يرجى إعادة التحقق والمحاولة مرة أخرى.',
          diagnosticReason: `Turnstile challenge_ts expired (${Math.round(ageSec)}s > ${params.tokenMaxAgeSeconds}s).`,
        };
      }
    }
  }

  // 2. Validate hostname matches expected domain (prevents cross-site token harvesting)
  const verifiedHost = normalizeHostname(params.response.hostname);
  const isDummyTestHost =
    Boolean(params.allowTestDummyHostname) && verifiedHost === 'example.com';

  if (!isDummyTestHost && !isHostnameAllowed(verifiedHost, params.expectedHostnames)) {
    return {
      ok: false,
      code: 'turnstile_hostname_mismatch',
      httpStatus: 403,
      retryable: true,
      botSuspected: true,
      errorAr: 'فشل التحقق من نطاق الطلب. يرجى تحديث الصفحة والمحاولة مجدداً.',
      diagnosticReason: `Hostname mismatch: got "${verifiedHost || 'empty'}", expected one of [${params.expectedHostnames.join(', ')}].`,
    };
  }

  // 3. Validate action matches expected flow (prevents token reuse across different forms)
  const verifiedAction = (params.response.action || '').trim().toLowerCase();
  if (verifiedAction && verifiedAction !== params.expectedAction) {
    return {
      ok: false,
      code: 'turnstile_action_mismatch',
      httpStatus: 403,
      retryable: true,
      botSuspected: true,
      errorAr: 'رمز التحقق غير مطابق لهذا الإجراء. يرجى إعادة التحقق والمحاولة مجدداً.',
      diagnosticReason: `Action mismatch: got "${verifiedAction}", expected "${params.expectedAction}".`,
    };
  }

  return {
    ok: true,
    code: 'ok',
    httpStatus: 200,
    retryable: false,
    botSuspected: false,
    errorAr: '',
    diagnosticReason: `Verified via Cloudflare Turnstile (${verifiedHost || 'ok'})`,
  };
}
