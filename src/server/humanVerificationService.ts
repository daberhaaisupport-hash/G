import crypto from 'crypto';
import type { Request } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { adminLogs, siteSettings } from '../db/schema.ts';
import {
  DEFAULT_HUMAN_VERIFICATION_POLICY,
  DEFAULT_HUMAN_VERIFICATION_STATS,
  buildExpectedHostnames,
  buildPublicHumanVerificationConfig,
  evaluateAdditionalBotSignals,
  evaluateTurnstileSiteverifyResponse,
  isCloudflareTestKey,
  isLikelyTurnstileSecretKey,
  isTurnstileRequiredForAction,
  resolveTurnstileCredentialsStatus,
  sanitizeHumanVerificationPolicy,
  type HumanVerificationAction,
  type HumanVerificationFailureCode,
  type HumanVerificationPolicy,
  type HumanVerificationStats,
  type PublicHumanVerificationConfig,
  type TurnstileSiteverifyApiResponse,
} from '../utils/humanVerificationLogic.ts';
import { getClientIp, hashToken, logSecurityEvent } from './security.ts';

export const HUMAN_VERIFICATION_POLICY_KEY = 'human_verification_policy_v1';
export const HUMAN_VERIFICATION_STATS_KEY = 'human_verification_stats_v1';

const CLOUDFLARE_SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SITEVERIFY_TIMEOUT_MS = 6_000;
const CONSUMED_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes replay protection window
const AUTH_WINDOW_MS = 15 * 60 * 1000; // 15-minute auth attempt window
const RAPID_SUBMIT_COOLDOWN_MS = 1_200; // 1.2s burst guard against rapid automated scripts
const SUSPICION_WINDOW_MS = 15 * 60 * 1000;
const SUSPICION_FAILURE_THRESHOLD = 3;

export interface HumanVerificationInput {
  action: HumanVerificationAction;
  turnstileToken?: string | null;
  honeypot?: string | null;
  formRenderedAtMs?: number | null;
  ipAddress: string;
  requestHost?: string | null;
  actorEmail?: string | null;
  forceSuspicious?: boolean;
}

export interface HumanVerificationDecision {
  ok: boolean;
  enforced: boolean;
  verifiedByTurnstile: boolean;
  suspiciousEscalated: boolean;
  code: 'ok' | 'bypassed_unconfigured' | 'bypassed_disabled' | HumanVerificationFailureCode;
  httpStatus: number;
  retryable: boolean;
  retryAfterSec?: number;
  errorAr: string;
  diagnosticReason: string;
}

export interface VerifyDeps {
  fetchImpl?: typeof fetch;
  policyOverride?: HumanVerificationPolicy;
  envOverride?: {
    siteKey?: string;
    secretKey?: string;
    appUrl?: string;
    isProduction?: boolean;
  };
  nowMs?: number;
  skipDbPersistence?: boolean;
  replayStore?: Map<string, number>;
  attemptStore?: Map<string, number[]>;
  rapidSubmitStore?: Map<string, number>;
  suspicionStore?: Map<string, number[]>;
}

// In-memory runtime security guards (swept automatically to stay bounded)
const globalReplayStore = new Map<string, number>();
const globalAttemptStore = new Map<string, number[]>();
const globalRapidSubmitStore = new Map<string, number>();
const globalSuspicionStore = new Map<string, number[]>();

let cachedPolicy: { expiresAt: number; policy: HumanVerificationPolicy } | null = null;
const POLICY_CACHE_TTL_MS = 15_000;

function isProductionEnv(): boolean {
  return (process.env.NODE_ENV || '').trim().toLowerCase() === 'production';
}

function getEnvSiteKey(): string {
  return (process.env.TURNSTILE_SITE_KEY || process.env.VITE_TURNSTILE_SITE_KEY || '').trim();
}

function getEnvSecretKey(): string {
  // Server-side ONLY. NEVER read from VITE_* and NEVER return to browser.
  return (process.env.TURNSTILE_SECRET_KEY || '').trim();
}

function sweepExpiredReplayTokens(store: Map<string, number>, nowMs: number): void {
  if (store.size < 200) return;
  for (const [key, exp] of store.entries()) {
    if (exp <= nowMs) store.delete(key);
  }
}

function recordSlidingAttempt(
  store: Map<string, number[]>,
  key: string,
  limit: number,
  windowMs: number,
  nowMs: number
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const cutoff = nowMs - windowMs;
  const existing = (store.get(key) || []).filter((ts) => ts > cutoff);
  if (existing.length >= limit) {
    const oldest = existing[0] ?? nowMs;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    store.set(key, existing);
    return { allowed: false, remaining: 0, retryAfterSec };
  }
  existing.push(nowMs);
  store.set(key, existing);
  return { allowed: true, remaining: Math.max(0, limit - existing.length), retryAfterSec: 0 };
}

function refundLastSlidingAttempt(store: Map<string, number[]>, key: string): void {
  const existing = store.get(key);
  if (!existing || existing.length === 0) return;
  existing.pop();
  if (existing.length === 0) {
    store.delete(key);
  } else {
    store.set(key, existing);
  }
}

export function isIpCurrentlySuspicious(
  ipAddress: string,
  nowMs = Date.now(),
  store = globalSuspicionStore
): boolean {
  const cutoff = nowMs - SUSPICION_WINDOW_MS;
  const timestamps = (store.get(ipAddress) || []).filter((ts) => ts > cutoff);
  if (timestamps.length === 0) {
    store.delete(ipAddress);
    return false;
  }
  store.set(ipAddress, timestamps);
  return timestamps.length >= SUSPICION_FAILURE_THRESHOLD;
}

export function recordAuthFailureForSuspicion(
  ipAddress: string,
  nowMs = Date.now(),
  store = globalSuspicionStore
): number {
  const cutoff = nowMs - SUSPICION_WINDOW_MS;
  const timestamps = (store.get(ipAddress) || []).filter((ts) => ts > cutoff);
  timestamps.push(nowMs);
  store.set(ipAddress, timestamps);
  return timestamps.length;
}

export function clearSuspicionForIp(ipAddress: string, store = globalSuspicionStore): void {
  store.delete(ipAddress);
}

export function invalidateHumanVerificationPolicyCache(): void {
  cachedPolicy = null;
}

export async function getHumanVerificationPolicy(): Promise<HumanVerificationPolicy> {
  const now = Date.now();
  if (cachedPolicy && cachedPolicy.expiresAt > now) {
    return cachedPolicy.policy;
  }
  try {
    const [row] = await db
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, HUMAN_VERIFICATION_POLICY_KEY))
      .limit(1);
    const parsed = row?.value ? (JSON.parse(row.value) as Partial<HumanVerificationPolicy>) : null;
    const policy = sanitizeHumanVerificationPolicy(parsed);
    cachedPolicy = { expiresAt: now + POLICY_CACHE_TTL_MS, policy };
    return policy;
  } catch (err) {
    console.error('Failed to load human verification policy:', err);
    return { ...DEFAULT_HUMAN_VERIFICATION_POLICY };
  }
}

export async function updateHumanVerificationPolicy(
  patch: Partial<HumanVerificationPolicy>
): Promise<HumanVerificationPolicy> {
  const current = await getHumanVerificationPolicy();
  const merged = sanitizeHumanVerificationPolicy({ ...current, ...patch });

  if (merged.siteKey && isLikelyTurnstileSecretKey(merged.siteKey)) {
    throw new Error(
      'المفتاح المُدخل بطول مفتاح سري (Secret Key — 35 حرفاً). لا يجوز حفظ Secret Key في خانة Site Key العامة؛ أضِفه في Secrets على الخادم فقط، وأدخل Site Key العام المكوّن من 24 حرفاً هنا.'
    );
  }

  if (isProductionEnv() && merged.siteKey && isCloudflareTestKey(merged.siteKey)) {
    throw new Error('لا يُسمح بحفظ مفاتيح Cloudflare Turnstile التجريبية في بيئة الإنتاج.');
  }

  const serialized = JSON.stringify(merged);
  await db
    .insert(siteSettings)
    .values({
      key: HUMAN_VERIFICATION_POLICY_KEY,
      value: serialized,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { value: serialized, updatedAt: new Date() },
    });

  invalidateHumanVerificationPolicyCache();
  return merged;
}

export async function getHumanVerificationStats(): Promise<HumanVerificationStats> {
  try {
    const [row] = await db
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, HUMAN_VERIFICATION_STATS_KEY))
      .limit(1);
    if (!row?.value) {
      return { ...DEFAULT_HUMAN_VERIFICATION_STATS };
    }
    const parsed = JSON.parse(row.value) as Partial<HumanVerificationStats>;
    return {
      totalPassed: Number(parsed.totalPassed) || 0,
      totalFailed: Number(parsed.totalFailed) || 0,
      botSuspectedCount: Number(parsed.botSuspectedCount) || 0,
      honeypotBlockedCount: Number(parsed.honeypotBlockedCount) || 0,
      replayBlockedCount: Number(parsed.replayBlockedCount) || 0,
      expiredBlockedCount: Number(parsed.expiredBlockedCount) || 0,
      rateLimitedCount: Number(parsed.rateLimitedCount) || 0,
      providerErrorCount: Number(parsed.providerErrorCount) || 0,
      lastEventAt: typeof parsed.lastEventAt === 'string' ? parsed.lastEventAt : null,
    };
  } catch {
    return { ...DEFAULT_HUMAN_VERIFICATION_STATS };
  }
}

async function incrementHumanVerificationStats(
  deltas: Partial<Omit<HumanVerificationStats, 'lastEventAt'>>
): Promise<void> {
  try {
    const current = await getHumanVerificationStats();
    const next: HumanVerificationStats = {
      totalPassed: current.totalPassed + (deltas.totalPassed || 0),
      totalFailed: current.totalFailed + (deltas.totalFailed || 0),
      botSuspectedCount: current.botSuspectedCount + (deltas.botSuspectedCount || 0),
      honeypotBlockedCount: current.honeypotBlockedCount + (deltas.honeypotBlockedCount || 0),
      replayBlockedCount: current.replayBlockedCount + (deltas.replayBlockedCount || 0),
      expiredBlockedCount: current.expiredBlockedCount + (deltas.expiredBlockedCount || 0),
      rateLimitedCount: current.rateLimitedCount + (deltas.rateLimitedCount || 0),
      providerErrorCount: current.providerErrorCount + (deltas.providerErrorCount || 0),
      lastEventAt: new Date().toISOString(),
    };
    const serialized = JSON.stringify(next);
    await db
      .insert(siteSettings)
      .values({
        key: HUMAN_VERIFICATION_STATS_KEY,
        value: serialized,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: { value: serialized, updatedAt: new Date() },
      });
  } catch (err) {
    console.error('Failed to update human verification stats:', err);
  }
}

export async function getPublicHumanVerificationConfig(): Promise<PublicHumanVerificationConfig> {
  const policy = await getHumanVerificationPolicy();
  return buildPublicHumanVerificationConfig({
    policy,
    envSiteKey: getEnvSiteKey(),
    envSecretKey: getEnvSecretKey(),
    isProduction: isProductionEnv(),
  });
}

export async function getAdminHumanVerificationOverview() {
  const [policy, stats, recentRows] = await Promise.all([
    getHumanVerificationPolicy(),
    getHumanVerificationStats(),
    db
      .select()
      .from(adminLogs)
      .where(eq(adminLogs.targetType, 'human_verification'))
      .orderBy(desc(adminLogs.createdAt))
      .limit(30),
  ]);

  const isProd = isProductionEnv();
  const envSiteKey = getEnvSiteKey();
  const envSecretKey = getEnvSecretKey();
  const creds = resolveTurnstileCredentialsStatus({
    policySiteKey: policy.siteKey,
    envSiteKey,
    envSecretKey,
    isProduction: isProd,
  });

  const activeSuspiciousIps = Array.from(globalSuspicionStore.keys()).filter((ip) =>
    isIpCurrentlySuspicious(ip)
  ).length;

  return {
    policy,
    stats,
    runtime: {
      isProduction: isProd,
      active: policy.enabled && creds.configured,
      configured: creds.configured,
      hasSiteKey: creds.hasSiteKey,
      hasSecretKey: creds.hasSecretKey,
      siteKeySource: policy.siteKey.trim()
        ? 'admin_settings'
        : envSiteKey
          ? 'environment'
          : 'none',
      effectiveSiteKeyPreview: creds.siteKey
        ? `${creds.siteKey.slice(0, 8)}…${creds.siteKey.slice(-4)}`
        : null,
      testKeyDetected: creds.testKeyDetected,
      productionBlockedTestKey: creds.productionBlockedTestKey,
      activeSuspiciousIps,
      secretEnvVarName: 'TURNSTILE_SECRET_KEY',
      siteEnvVarName: 'TURNSTILE_SITE_KEY',
    },
    recentEvents: recentRows.map((row) => ({
      id: row.id,
      action: row.action,
      actorEmail: row.actorEmail,
      targetId: row.targetId,
      ipAddress: row.ipAddress,
      severity: row.severity,
      details: row.details,
      createdAt: row.createdAt,
    })),
  };
}

function getActionRateLimit(policy: HumanVerificationPolicy, action: HumanVerificationAction): number {
  switch (action) {
    case 'register':
      return policy.maxRegisterAttemptsPer15Min;
    case 'login':
      return policy.maxLoginAttemptsPer15Min;
    case 'forgot_password':
      return policy.maxForgotAttemptsPer15Min;
    case 'suspicious_auth':
      return policy.maxLoginAttemptsPer15Min;
    default:
      return 10;
  }
}

export async function verifyHumanRequestWithDeps(
  input: HumanVerificationInput,
  deps: VerifyDeps = {}
): Promise<HumanVerificationDecision> {
  const nowMs = deps.nowMs ?? Date.now();
  const policy = deps.policyOverride ?? (await getHumanVerificationPolicy());
  const isProd = deps.envOverride?.isProduction ?? isProductionEnv();
  const envSiteKey = deps.envOverride?.siteKey ?? getEnvSiteKey();
  const envSecretKey = deps.envOverride?.secretKey ?? getEnvSecretKey();
  const appUrl = deps.envOverride?.appUrl ?? process.env.APP_URL ?? '';
  const fetchImpl = deps.fetchImpl ?? fetch;
  const replayStore = deps.replayStore ?? globalReplayStore;
  const attemptStore = deps.attemptStore ?? globalAttemptStore;
  const rapidSubmitStore = deps.rapidSubmitStore ?? globalRapidSubmitStore;
  const suspicionStore = deps.suspicionStore ?? globalSuspicionStore;
  const persist = !deps.skipDbPersistence;

  const isSuspicious =
    Boolean(input.forceSuspicious) || isIpCurrentlySuspicious(input.ipAddress, nowMs, suspicionStore);

  // 1. Additional protection: Hidden Honeypot + instant automated bot submission check (ALWAYS active)
  const botSignal = evaluateAdditionalBotSignals({
    honeypotValue: input.honeypot,
    formRenderedAtMs: input.formRenderedAtMs,
    nowMs,
    minSubmitDelayMs: policy.minSubmitDelayMs,
  });

  if (!botSignal.ok && botSignal.code) {
    recordAuthFailureForSuspicion(input.ipAddress, nowMs, suspicionStore);
    if (persist) {
      await Promise.all([
        incrementHumanVerificationStats({
          totalFailed: 1,
          botSuspectedCount: 1,
          honeypotBlockedCount: botSignal.code === 'honeypot_triggered' ? 1 : 0,
        }),
        logSecurityEvent({
          actorEmail: input.actorEmail || null,
          action:
            botSignal.code === 'honeypot_triggered'
              ? 'BOT_HONEYPOT_BLOCKED'
              : 'BOT_FAST_SUBMIT_BLOCKED',
          targetType: 'human_verification',
          targetId: input.action,
          ipAddress: input.ipAddress,
          severity: 'security',
          details: `[${input.action}] ${botSignal.diagnosticReason || botSignal.code}`,
        }),
      ]);
    }
    return {
      ok: false,
      enforced: true,
      verifiedByTurnstile: false,
      suspiciousEscalated: isSuspicious,
      code: botSignal.code,
      httpStatus: 403,
      retryable: botSignal.code === 'automated_submission_detected',
      errorAr: botSignal.errorAr || 'تم رفض الطلب بسبب نشاط آلي مشبوه.',
      diagnosticReason: botSignal.diagnosticReason || botSignal.code,
    };
  }

  // 2. Prevent automated duplicate rapid-fire submissions from same IP + action
  const rapidKey = `${input.action}:${input.ipAddress}`;
  const lastSubmitMs = rapidSubmitStore.get(rapidKey);
  if (typeof lastSubmitMs === 'number' && nowMs - lastSubmitMs < RAPID_SUBMIT_COOLDOWN_MS) {
    if (persist) {
      await Promise.all([
        incrementHumanVerificationStats({
          totalFailed: 1,
          botSuspectedCount: 1,
          rateLimitedCount: 1,
        }),
        logSecurityEvent({
          actorEmail: input.actorEmail || null,
          action: 'BOT_RAPID_REPEAT_BLOCKED',
          targetType: 'human_verification',
          targetId: input.action,
          ipAddress: input.ipAddress,
          severity: 'warning',
          details: `[${input.action}] محاولة إرسال آلي متكرر خلال ${nowMs - lastSubmitMs}ms`,
        }),
      ]);
    }
    return {
      ok: false,
      enforced: true,
      verifiedByTurnstile: false,
      suspiciousEscalated: isSuspicious,
      code: 'rate_limited',
      httpStatus: 429,
      retryable: true,
      retryAfterSec: 2,
      errorAr: 'يرجى التمهّل ثانية واحدة قبل إعادة إرسال الطلب.',
      diagnosticReason: `Duplicate rapid submit within ${nowMs - lastSubmitMs}ms.`,
    };
  }
  rapidSubmitStore.set(rapidKey, nowMs);

  // 3. Per-action sliding window rate limit (register / login / forgot_password)
  const actionLimitKey = `hv:${input.action}:${input.ipAddress}`;
  const maxAttempts = getActionRateLimit(policy, input.action);
  const rateCheck = recordSlidingAttempt(
    attemptStore,
    actionLimitKey,
    maxAttempts,
    AUTH_WINDOW_MS,
    nowMs
  );
  if (!rateCheck.allowed) {
    recordAuthFailureForSuspicion(input.ipAddress, nowMs, suspicionStore);
    if (persist) {
      await Promise.all([
        incrementHumanVerificationStats({
          totalFailed: 1,
          botSuspectedCount: 1,
          rateLimitedCount: 1,
        }),
        logSecurityEvent({
          actorEmail: input.actorEmail || null,
          action: 'BOT_RATE_LIMITED',
          targetType: 'human_verification',
          targetId: input.action,
          ipAddress: input.ipAddress,
          severity: 'security',
          details: `[${input.action}] تجاوز حد المحاولات (${maxAttempts}/15د) — إعادة المحاولة بعد ${rateCheck.retryAfterSec}ث`,
        }),
      ]);
    }
    return {
      ok: false,
      enforced: true,
      verifiedByTurnstile: false,
      suspiciousEscalated: true,
      code: 'rate_limited',
      httpStatus: 429,
      retryable: true,
      retryAfterSec: rateCheck.retryAfterSec,
      errorAr: `تم تجاوز الحد المسموح للمحاولات مؤقتاً لحماية المنصة. يرجى المحاولة بعد ${rateCheck.retryAfterSec} ثانية.`,
      diagnosticReason: `Rate limit exceeded for ${input.action} (${maxAttempts}/15m).`,
    };
  }

  // 4. Determine whether Cloudflare Turnstile verification is required & configured
  const creds = resolveTurnstileCredentialsStatus({
    policySiteKey: policy.siteKey,
    envSiteKey,
    envSecretKey,
    isProduction: isProd,
  });

  if (!policy.enabled) {
    return {
      ok: true,
      enforced: false,
      verifiedByTurnstile: false,
      suspiciousEscalated: isSuspicious,
      code: 'bypassed_disabled',
      httpStatus: 200,
      retryable: false,
      errorAr: '',
      diagnosticReason: 'Turnstile disabled by admin policy.',
    };
  }

  if (creds.productionBlockedTestKey) {
    // Refund attempt so genuine user is not penalized for an operator misconfiguration
    refundLastSlidingAttempt(attemptStore, actionLimitKey);
    if (persist) {
      await logSecurityEvent({
        actorEmail: input.actorEmail || null,
        action: 'TURNSTILE_PROD_TEST_KEY_BLOCKED',
        targetType: 'human_verification',
        targetId: input.action,
        ipAddress: input.ipAddress,
        severity: 'security',
        details: 'تم اكتشاف مفتاح Cloudflare Turnstile تجريبي في بيئة الإنتاج وتم تعطيله لحماية المنصة.',
      });
    }
    return {
      ok: true,
      enforced: false,
      verifiedByTurnstile: false,
      suspiciousEscalated: isSuspicious,
      code: 'bypassed_unconfigured',
      httpStatus: 200,
      retryable: false,
      errorAr: '',
      diagnosticReason: 'Production test key rejected; awaiting live Turnstile keys.',
    };
  }

  if (!creds.configured) {
    // Do NOT break real users before operator sets TURNSTILE_SITE_KEY + TURNSTILE_SECRET_KEY
    return {
      ok: true,
      enforced: false,
      verifiedByTurnstile: false,
      suspiciousEscalated: isSuspicious,
      code: 'bypassed_unconfigured',
      httpStatus: 200,
      retryable: false,
      errorAr: '',
      diagnosticReason: 'Turnstile keys not yet configured; honeypot & rate limits applied.',
    };
  }

  const required = isTurnstileRequiredForAction({
    policy,
    action: input.action,
    isSuspicious,
    configured: creds.configured,
  });

  if (!required) {
    return {
      ok: true,
      enforced: false,
      verifiedByTurnstile: false,
      suspiciousEscalated: isSuspicious,
      code: 'bypassed_disabled',
      httpStatus: 200,
      retryable: false,
      errorAr: '',
      diagnosticReason: `Turnstile not required for action=${input.action}.`,
    };
  }

  // 5. Strict Server-Side Cloudflare Turnstile Token Validation
  const rawToken = (input.turnstileToken || '').trim();
  if (!rawToken || rawToken.length < 10 || rawToken.length > 2048) {
    if (persist) {
      await Promise.all([
        incrementHumanVerificationStats({
          totalFailed: 1,
          botSuspectedCount: 1,
        }),
        logSecurityEvent({
          actorEmail: input.actorEmail || null,
          action: isSuspicious ? 'BOT_SUSPICIOUS_AUTH_NO_TOKEN' : 'HUMAN_VERIFY_MISSING_TOKEN',
          targetType: 'human_verification',
          targetId: input.action,
          ipAddress: input.ipAddress,
          severity: 'warning',
          details: `[${input.action}] طلب بدون رمز تحقق Turnstile صالح`,
        }),
      ]);
    }
    return {
      ok: false,
      enforced: true,
      verifiedByTurnstile: false,
      suspiciousEscalated: isSuspicious,
      code: 'turnstile_token_required',
      httpStatus: 400,
      retryable: true,
      errorAr: isSuspicious
        ? 'تم رصد محاولات متعددة من جهازك. يرجى إكمال التحقق البشري للمتابعة بأمان.'
        : 'يرجى إكمال التحقق البشري قبل المتابعة.',
      diagnosticReason: 'Missing or malformed Turnstile response token.',
    };
  }

  // 6. Single-Use Replay Protection (rejects reusing an already-consumed token immediately)
  sweepExpiredReplayTokens(replayStore, nowMs);
  const tokenHash = hashToken(rawToken);
  const previousExp = replayStore.get(tokenHash);
  if (typeof previousExp === 'number' && previousExp > nowMs) {
    recordAuthFailureForSuspicion(input.ipAddress, nowMs, suspicionStore);
    if (persist) {
      await Promise.all([
        incrementHumanVerificationStats({
          totalFailed: 1,
          botSuspectedCount: 1,
          replayBlockedCount: 1,
        }),
        logSecurityEvent({
          actorEmail: input.actorEmail || null,
          action: 'BOT_REPLAY_BLOCKED',
          targetType: 'human_verification',
          targetId: input.action,
          ipAddress: input.ipAddress,
          severity: 'security',
          details: `[${input.action}] محاولة إعادة استخدام رمز تحقق مستهلك سابقاً (${tokenHash.slice(0, 10)})`,
        }),
      ]);
    }
    return {
      ok: false,
      enforced: true,
      verifiedByTurnstile: false,
      suspiciousEscalated: true,
      code: 'turnstile_token_reused',
      httpStatus: 403,
      retryable: true,
      errorAr: 'تم استخدام رمز التحقق هذا مسبقاً ولا يمكن تكراره. يرجى تحديث التحقق والمحاولة مجدداً.',
      diagnosticReason: `Replay attack blocked for token hash ${tokenHash.slice(0, 10)}.`,
    };
  }

  // 7. Call Cloudflare Turnstile Siteverify API (server-side only with Secret Key)
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), SITEVERIFY_TIMEOUT_MS);

  let siteverifyJson: TurnstileSiteverifyApiResponse;
  try {
    const formData = new URLSearchParams();
    formData.set('secret', envSecretKey);
    formData.set('response', rawToken);
    if (input.ipAddress && input.ipAddress !== 'unknown') {
      formData.set('remoteip', input.ipAddress);
    }
    formData.set('idempotency_key', crypto.randomUUID());

    const verifyRes = await fetchImpl(CLOUDFLARE_SITEVERIFY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: formData.toString(),
      signal: controller.signal,
    });

    if (!verifyRes.ok) {
      throw new Error(`Cloudflare siteverify HTTP ${verifyRes.status}`);
    }

    siteverifyJson = (await verifyRes.json()) as TurnstileSiteverifyApiResponse;
  } catch (err) {
    // Temporary Cloudflare outage / network failure:
    // Refund the rate-limit attempt so a real human user is NEVER banned or locked out due to provider downtime!
    refundLastSlidingAttempt(attemptStore, actionLimitKey);
    rapidSubmitStore.delete(rapidKey);

    const errMsg = err instanceof Error ? err.message : 'Network error';
    if (persist) {
      await Promise.all([
        incrementHumanVerificationStats({
          providerErrorCount: 1,
        }),
        logSecurityEvent({
          actorEmail: input.actorEmail || null,
          action: 'TURNSTILE_PROVIDER_ERROR',
          targetType: 'human_verification',
          targetId: input.action,
          ipAddress: input.ipAddress,
          severity: 'warning',
          details: `[${input.action}] تعذّر الاتصال بخدمة التحقق Cloudflare Siteverify: ${errMsg.slice(0, 140)}`,
        }),
      ]);
    }
    return {
      ok: false,
      enforced: true,
      verifiedByTurnstile: false,
      suspiciousEscalated: isSuspicious,
      code: 'verification_service_unavailable',
      httpStatus: 503,
      retryable: true,
      errorAr:
        'تعذّر الاتصال بخدمة التحقق البشري مؤقتاً. لم يتم حظر حسابك — يرجى الضغط على «إعادة المحاولة» بعد لحظات.',
      diagnosticReason: `Turnstile siteverify unreachable: ${errMsg}`,
    };
  } finally {
    clearTimeout(timeoutHandle);
  }

  // 8. Evaluate Siteverify JSON (success, challenge_ts expiry, hostname, action)
  const expectedHostnames = buildExpectedHostnames({
    policyAllowedHostnames: policy.allowedHostnames,
    requestHost: input.requestHost,
    appUrl,
  });

  const evaluation = evaluateTurnstileSiteverifyResponse({
    response: siteverifyJson,
    expectedAction: input.action,
    expectedHostnames,
    tokenMaxAgeSeconds: policy.tokenMaxAgeSeconds,
    nowMs,
    allowTestDummyHostname: !isProd && creds.testKeyDetected,
  });

  if (!evaluation.ok) {
    // If Cloudflare reported internal-error, do NOT penalize the user's rate limit
    if (evaluation.code === 'verification_service_unavailable') {
      refundLastSlidingAttempt(attemptStore, actionLimitKey);
      rapidSubmitStore.delete(rapidKey);
    } else if (evaluation.botSuspected) {
      recordAuthFailureForSuspicion(input.ipAddress, nowMs, suspicionStore);
    }

    if (persist) {
      const actionLogName =
        evaluation.code === 'turnstile_token_expired'
          ? 'BOT_EXPIRED_TOKEN'
          : evaluation.code === 'verification_service_unavailable'
            ? 'TURNSTILE_PROVIDER_ERROR'
            : evaluation.code === 'turnstile_hostname_mismatch'
              ? 'BOT_HOSTNAME_MISMATCH'
              : evaluation.code === 'turnstile_action_mismatch'
                ? 'BOT_ACTION_MISMATCH'
                : 'HUMAN_VERIFY_FAILED';

      await Promise.all([
        incrementHumanVerificationStats({
          totalFailed: evaluation.code === 'verification_service_unavailable' ? 0 : 1,
          botSuspectedCount: evaluation.botSuspected ? 1 : 0,
          expiredBlockedCount: evaluation.code === 'turnstile_token_expired' ? 1 : 0,
          providerErrorCount: evaluation.code === 'verification_service_unavailable' ? 1 : 0,
        }),
        logSecurityEvent({
          actorEmail: input.actorEmail || null,
          action: actionLogName,
          targetType: 'human_verification',
          targetId: input.action,
          ipAddress: input.ipAddress,
          severity: evaluation.botSuspected ? 'security' : 'warning',
          details: `[${input.action}] ${evaluation.diagnosticReason}`,
        }),
      ]);
    }

    return {
      ok: false,
      enforced: true,
      verifiedByTurnstile: false,
      suspiciousEscalated: isSuspicious,
      code: evaluation.code as HumanVerificationFailureCode,
      httpStatus: evaluation.httpStatus,
      retryable: evaluation.retryable,
      errorAr: evaluation.errorAr,
      diagnosticReason: evaluation.diagnosticReason,
    };
  }

  // 9. Mark token single-use consumed in replay registry
  replayStore.set(tokenHash, nowMs + CONSUMED_TOKEN_TTL_MS);

  if (persist) {
    await Promise.all([
      incrementHumanVerificationStats({
        totalPassed: 1,
      }),
      logSecurityEvent({
        actorEmail: input.actorEmail || null,
        action: 'HUMAN_VERIFY_PASSED',
        targetType: 'human_verification',
        targetId: input.action,
        ipAddress: input.ipAddress,
        severity: 'info',
        details: `[${input.action}] ${evaluation.diagnosticReason}`,
      }),
    ]);
  }

  return {
    ok: true,
    enforced: true,
    verifiedByTurnstile: true,
    suspiciousEscalated: isSuspicious,
    code: 'ok',
    httpStatus: 200,
    retryable: false,
    errorAr: '',
    diagnosticReason: evaluation.diagnosticReason,
  };
}

/**
 * Convenience Express helper to verify any authentication request (register, login, forgot_password, suspicious_auth).
 */
export async function verifyExpressAuthHumanRequest(params: {
  req: Request;
  action: HumanVerificationAction;
  turnstileToken?: string | null;
  honeypot?: string | null;
  formRenderedAtMs?: number | null;
  actorEmail?: string | null;
  forceSuspicious?: boolean;
}): Promise<HumanVerificationDecision> {
  const ipAddress = getClientIp(params.req);
  const requestHost = params.req.get('x-forwarded-host') || params.req.get('host') || '';
  return verifyHumanRequestWithDeps({
    action: params.action,
    turnstileToken: params.turnstileToken,
    honeypot: params.honeypot,
    formRenderedAtMs: params.formRenderedAtMs,
    ipAddress,
    requestHost,
    actorEmail: params.actorEmail,
    forceSuspicious: params.forceSuspicious,
  });
}
