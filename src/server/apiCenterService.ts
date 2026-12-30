/**
 * DABERHA AI API CENTER – Server Service
 *
 * Handles:
 * - Dynamic central plan limits & model configs seeded in PostgreSQL
 * - Single-source-of-truth binding to DABERHA AI's existing subscription system
 * - Cryptographically secure API key lifecycle (SHA-256 hash only, never plaintext)
 * - Atomic row-locked shared daily quota per account (Asia/Baghdad midnight reset)
 * - Multi-layer rate limiting (IP, Account, Key) + Brute-Force lockout protection
 * - Verified $0.00 free-only AI Gateway execution (non-streaming & SSE streaming)
 * - Metadata-only request logging (zero conversation content, zero secret keys)
 * - Full Admin API Center oversight & kill-switches
 */

import crypto from 'crypto';
import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { db, pool } from '../db/index.ts';
import {
  apiAccountControls,
  apiAuditLogs,
  apiDailyUsage,
  apiKeys,
  apiModelConfigs,
  apiPlanLimits,
  apiRequestLogs,
  users,
} from '../db/schema.ts';
import {
  API_PLAN_ORDER,
  buildMultiTurnPromptParts,
  DEFAULT_API_MODELS,
  DEFAULT_API_PLAN_LIMITS,
  estimateTextTokens,
  evaluateDailyQuota,
  evaluateKeyCreationEligibility,
  generateDaberhaApiKey,
  getBaghdadDateKey,
  getNextBaghdadResetIso,
  getRecentBaghdadDateKeys,
  hashDaberhaApiKey,
  hashIpForLog,
  isValidApiKeyFormat,
  maskApiKey,
  normalizeApiPlanTier,
  resolveApiPlanTierFromSubscription,
  sanitizeApiKeyName,
  timingSafeHashEqual,
  type ApiPlanLimitConfig,
  type ApiPlanTierKey,
  type ValidatedChatCompletionRequest,
} from '../utils/apiCenterLogic.ts';
import {
  rankFreeModelCandidates,
  verifyFreeModelCandidate,
  type DaberhaEngineId,
} from '../utils/freeMultiEngineLogic.ts';
import { SlidingWindowRateLimiter } from '../utils/platformLogic.ts';
import type { DbUser } from './authMiddleware.ts';
import {
  discoverAllVerifiedFreeCandidates,
  executeFreeMultiEngineText,
  openFreeMultiEngineStream,
} from './freeEngineHub.ts';
import { getUserEffectiveEntitlement } from './payments/subscriptionService.ts';
import { logSecurityEvent } from './security.ts';

// =========================================================================
// LAZY SEEDING & CACHING
// =========================================================================

let apiCenterSeedPromise: Promise<void> | null = null;
let planLimitsCache: { data: Record<ApiPlanTierKey, ApiPlanLimitConfig>; fetchedAt: number } | null = null;

export function invalidateApiPlanLimitsCache(): void {
  planLimitsCache = null;
}

export function ensureApiCenterSeeded(): Promise<void> {
  if (!apiCenterSeedPromise) {
    apiCenterSeedPromise = runApiCenterSeed().catch((err) => {
      apiCenterSeedPromise = null;
      console.error('Failed to seed DABERHA AI API Center:', err);
      throw err;
    });
  }
  return apiCenterSeedPromise;
}

async function runApiCenterSeed(): Promise<void> {
  for (const tier of API_PLAN_ORDER) {
    const def = DEFAULT_API_PLAN_LIMITS[tier];
    await db
      .insert(apiPlanLimits)
      .values({
        planTier: def.planTier,
        displayNameEn: def.displayNameEn,
        displayNameAr: def.displayNameAr,
        maxKeys: def.maxKeys,
        dailyRequestLimit: def.dailyRequestLimit,
        rpmLimit: def.rpmLimit,
      })
      .onConflictDoNothing({ target: apiPlanLimits.planTier });
  }

  for (const model of DEFAULT_API_MODELS) {
    await db
      .insert(apiModelConfigs)
      .values({
        modelSlug: model.modelSlug,
        displayName: model.displayName,
        provider: model.provider,
        backingEngine: model.backingEngine,
        descriptionAr: model.descriptionAr,
        descriptionEn: model.descriptionEn,
        isEnabled: model.isEnabled,
        isFreeVerified: model.isFreeVerified,
        freePolicyNoteAr: model.freePolicyNoteAr,
        freePolicyNoteEn: model.freePolicyNoteEn,
        priorityOrder: model.priorityOrder,
      })
      .onConflictDoNothing({ target: apiModelConfigs.modelSlug });
  }

  const indexes = [
    'CREATE INDEX IF NOT EXISTS idx_api_keys_user_status ON api_keys (user_id, status)',
    'CREATE INDEX IF NOT EXISTS idx_api_request_logs_user_created ON api_request_logs (user_id, created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_api_request_logs_created ON api_request_logs (created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_api_audit_logs_user_created ON api_audit_logs (user_id, created_at DESC)',
  ];
  for (const stmt of indexes) {
    try {
      await pool.query(stmt);
    } catch {
      // Non-fatal if index already exists
    }
  }
}

export async function getAllApiPlanLimits(forceRefresh = false): Promise<Record<ApiPlanTierKey, ApiPlanLimitConfig>> {
  await ensureApiCenterSeeded();
  const now = Date.now();
  if (!forceRefresh && planLimitsCache && now - planLimitsCache.fetchedAt < 15_000) {
    return planLimitsCache.data;
  }

  const rows = await db.select().from(apiPlanLimits);
  const map: Record<ApiPlanTierKey, ApiPlanLimitConfig> = {
    free: { ...DEFAULT_API_PLAN_LIMITS.free },
    basic: { ...DEFAULT_API_PLAN_LIMITS.basic },
    advanced: { ...DEFAULT_API_PLAN_LIMITS.advanced },
    pro: { ...DEFAULT_API_PLAN_LIMITS.pro },
    ultra: { ...DEFAULT_API_PLAN_LIMITS.ultra },
  };
  for (const row of rows) {
    const tier = normalizeApiPlanTier(row.planTier);
    map[tier] = {
      planTier: tier,
      displayNameEn: row.displayNameEn,
      displayNameAr: row.displayNameAr,
      maxKeys: row.maxKeys,
      dailyRequestLimit: row.dailyRequestLimit,
      rpmLimit: row.rpmLimit,
    };
  }
  planLimitsCache = { data: map, fetchedAt: now };
  return map;
}

// =========================================================================
// RATE LIMITING & BRUTE-FORCE PROTECTION
// =========================================================================

const gatewayIpLimiter = new SlidingWindowRateLimiter(120, 60_000);
const dynamicAccountWindow = new Map<string, number[]>();
const bruteForceTracker = new Map<string, { attempts: number[]; lockedUntilMs: number }>();

const BRUTE_FORCE_WINDOW_MS = 5 * 60_000; // 5 minutes
const BRUTE_FORCE_MAX_FAILS = 15;
const BRUTE_FORCE_LOCK_MS = 15 * 60_000; // 15 minutes

function checkDynamicRpmLimit(bucketKey: string, limitPerMinute: number): { allowed: boolean; retryAfterSec: number; remaining: number } {
  const safeLimit = Math.max(5, Math.min(600, Math.floor(limitPerMinute)));
  const now = Date.now();
  const cutoff = now - 60_000;
  const existing = (dynamicAccountWindow.get(bucketKey) || []).filter((ts) => ts > cutoff);
  if (existing.length >= safeLimit) {
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000));
    dynamicAccountWindow.set(bucketKey, existing);
    return { allowed: false, retryAfterSec, remaining: 0 };
  }
  existing.push(now);
  dynamicAccountWindow.set(bucketKey, existing);
  if (dynamicAccountWindow.size > 5000) {
    for (const [k, v] of dynamicAccountWindow.entries()) {
      if (v.length === 0 || v[v.length - 1] < cutoff) dynamicAccountWindow.delete(k);
    }
  }
  return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, safeLimit - existing.length) };
}

export function checkIpGatewayRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const res = gatewayIpLimiter.check(`v1ip:${ip}`);
  return { allowed: res.allowed, retryAfterSec: res.retryAfterSec };
}

export function checkAccountAndKeyRpm(params: {
  userId: number;
  apiKeyId: number;
  rpmLimit: number;
}): { allowed: boolean; retryAfterSec: number; scope: 'account' | 'key'; remaining: number } {
  const acc = checkDynamicRpmLimit(`v1acc:${params.userId}`, params.rpmLimit);
  if (!acc.allowed) {
    return { allowed: false, retryAfterSec: acc.retryAfterSec, scope: 'account', remaining: 0 };
  }
  const key = checkDynamicRpmLimit(`v1key:${params.apiKeyId}`, params.rpmLimit);
  if (!key.allowed) {
    return { allowed: false, retryAfterSec: key.retryAfterSec, scope: 'key', remaining: 0 };
  }
  return {
    allowed: true,
    retryAfterSec: 0,
    scope: 'account',
    remaining: Math.min(acc.remaining, key.remaining),
  };
}

function isIpBruteForceLocked(ip: string): { locked: boolean; retryAfterSec: number } {
  const rec = bruteForceTracker.get(ip);
  if (!rec) return { locked: false, retryAfterSec: 0 };
  const now = Date.now();
  if (rec.lockedUntilMs > now) {
    return { locked: true, retryAfterSec: Math.max(1, Math.ceil((rec.lockedUntilMs - now) / 1000)) };
  }
  return { locked: false, retryAfterSec: 0 };
}

async function recordFailedApiKeyAttempt(ip: string): Promise<boolean> {
  const now = Date.now();
  const rec = bruteForceTracker.get(ip) || { attempts: [], lockedUntilMs: 0 };
  rec.attempts = rec.attempts.filter((t) => t > now - BRUTE_FORCE_WINDOW_MS);
  rec.attempts.push(now);
  let newlyLocked = false;
  if (rec.attempts.length >= BRUTE_FORCE_MAX_FAILS) {
    rec.lockedUntilMs = now + BRUTE_FORCE_LOCK_MS;
    rec.attempts = [];
    newlyLocked = true;
  }
  bruteForceTracker.set(ip, rec);
  if (newlyLocked) {
    await logSecurityEvent({
      action: 'API_GATEWAY_BRUTE_FORCE_BLOCK',
      targetType: 'api_gateway',
      ipAddress: ip,
      severity: 'security',
      details: `IP temporarily blocked for 15 minutes after ${BRUTE_FORCE_MAX_FAILS} invalid API key attempts.`,
    });
  }
  return newlyLocked;
}

// =========================================================================
// ENTITLEMENT & SUBSCRIPTION SYNC (SINGLE SOURCE OF TRUTH)
// =========================================================================

export interface UserApiEntitlementSnapshot {
  userId: number;
  apiPlanTier: ApiPlanTierKey;
  planLimit: ApiPlanLimitConfig;
  subscriptionStatus: string;
  subscriptionExpiresAt: string | null;
  isSuspended: boolean;
  isApiSuspended: boolean;
  apiSuspendReason: string | null;
  effectiveRpmLimit: number;
  activeKeysCount: number;
  totalKeysCount: number;
  dailyQuota: {
    dateBaghdad: string;
    used: number;
    limit: number;
    remaining: number;
    percentUsed: number;
    resetAtIso: string;
  };
}

export async function resolveUserApiEntitlement(user: {
  id: number;
  planTier: string;
  isActive?: boolean;
}): Promise<UserApiEntitlementSnapshot> {
  await ensureApiCenterSeeded();
  const now = new Date();
  const dateBaghdad = getBaghdadDateKey(now);

  const [subEnt, allPlanLimits, controlRows, keyCountRows, usageRows] = await Promise.all([
    getUserEffectiveEntitlement(user.id, user.planTier),
    getAllApiPlanLimits(),
    db.select().from(apiAccountControls).where(eq(apiAccountControls.userId, user.id)).limit(1),
    db
      .select({
        activeCount: sql<number>`count(*) filter (where ${apiKeys.status} = 'active')::int`,
        totalCount: sql<number>`count(*)::int`,
      })
      .from(apiKeys)
      .where(eq(apiKeys.userId, user.id)),
    db
      .select()
      .from(apiDailyUsage)
      .where(and(eq(apiDailyUsage.userId, user.id), eq(apiDailyUsage.usageDateBaghdad, dateBaghdad)))
      .limit(1),
  ]);

  const apiPlanTier = resolveApiPlanTierFromSubscription({
    effectiveTier: subEnt.effectiveTier,
    rawSubscriptionTier: subEnt.subscription?.planTier ?? null,
    subscriptionStatus: subEnt.subscription?.status ?? null,
    subscriptionExpiresAt: subEnt.subscription?.expiresAt ?? null,
    now,
  });

  const planLimit = allPlanLimits[apiPlanTier] || DEFAULT_API_PLAN_LIMITS.free;
  const control = controlRows[0] ?? null;
  const usedToday = usageRows[0]?.usedRequests ?? 0;
  const quota = evaluateDailyQuota({
    usedRequests: usedToday,
    dailyLimit: planLimit.dailyRequestLimit,
  });

  return {
    userId: user.id,
    apiPlanTier,
    planLimit,
    subscriptionStatus: subEnt.subscription?.status ?? 'active',
    subscriptionExpiresAt: subEnt.subscription?.expiresAt
      ? subEnt.subscription.expiresAt.toISOString()
      : null,
    isSuspended: subEnt.isSuspended || user.isActive === false,
    isApiSuspended: Boolean(control?.isApiSuspended),
    apiSuspendReason: control?.suspendReason ?? null,
    effectiveRpmLimit: control?.customRpmOverride || planLimit.rpmLimit,
    activeKeysCount: keyCountRows[0]?.activeCount ?? 0,
    totalKeysCount: keyCountRows[0]?.totalCount ?? 0,
    dailyQuota: {
      dateBaghdad,
      used: quota.used,
      limit: quota.limit,
      remaining: quota.remaining,
      percentUsed: quota.percentUsed,
      resetAtIso: getNextBaghdadResetIso(now),
    },
  };
}

async function writeApiAudit(params: {
  userId?: number | null;
  actorUserId?: number | null;
  actorEmail?: string | null;
  apiKeyId?: number | null;
  action: string;
  details: string;
  ipAddress?: string | null;
}): Promise<void> {
  try {
    await db.insert(apiAuditLogs).values({
      userId: params.userId ?? null,
      actorUserId: params.actorUserId ?? null,
      actorEmail: params.actorEmail ?? null,
      apiKeyId: params.apiKeyId ?? null,
      action: params.action,
      details: params.details,
      ipAddress: params.ipAddress ?? null,
    });
  } catch (err) {
    console.error('Failed to write api_audit_logs:', err);
  }
}

// =========================================================================
// API KEY MANAGEMENT (STRICT OWNERSHIP, HASH-ONLY STORAGE)
// =========================================================================

export interface PublicApiKeyRecord {
  id: number;
  name: string;
  maskedKey: string;
  keyPrefix: string;
  keyLast4: string;
  status: 'active' | 'revoked';
  totalRequests: number;
  lastUsedAt: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  createdAt: string;
  canDelete: boolean;
}

function toPublicApiKeyRecord(row: typeof apiKeys.$inferSelect): PublicApiKeyRecord {
  return {
    id: row.id,
    name: row.name,
    maskedKey: maskApiKey(row.keyPrefix, row.keyLast4),
    keyPrefix: row.keyPrefix,
    keyLast4: row.keyLast4,
    status: row.status === 'revoked' ? 'revoked' : 'active',
    totalRequests: row.totalRequests,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    revokedBy: row.revokedBy ?? null,
    revokeReason: row.revokeReason ?? null,
    createdAt: row.createdAt.toISOString(),
    canDelete: row.totalRequests === 0 || row.status === 'revoked',
  };
}

export async function listUserApiKeys(userId: number): Promise<PublicApiKeyRecord[]> {
  await ensureApiCenterSeeded();
  const rows = await db
    .select()
    .from(apiKeys)
    .where(eq(apiKeys.userId, userId))
    .orderBy(desc(apiKeys.createdAt), desc(apiKeys.id));
  return rows.map(toPublicApiKeyRecord);
}

export async function createUserApiKey(params: {
  user: DbUser;
  name: unknown;
  ipAddress?: string;
}): Promise<
  | { ok: true; key: PublicApiKeyRecord; rawKey: string; entitlement: UserApiEntitlementSnapshot }
  | { ok: false; status: number; error: string }
> {
  await ensureApiCenterSeeded();
  const nameCheck = sanitizeApiKeyName(params.name);
  if (!nameCheck.ok) {
    return { ok: false, status: 400, error: nameCheck.error };
  }

  // Resolve real plan limits outside lock, then enforce active key count inside row lock on users
  const entitlementBefore = await resolveUserApiEntitlement(params.user);
  if (entitlementBefore.isApiSuspended) {
    return {
      ok: false,
      status: 403,
      error: 'تم تعليق صلاحية API لهذا الحساب من قِبل الإدارة. تواصل مع الدعم الفني.',
    };
  }

  const generated = generateDaberhaApiKey();

  const txRes = await db.transaction(async (tx) => {
    // Row lock prevents concurrent key creation bursts from exceeding plan maxKeys
    await tx.execute(sql`SELECT id FROM users WHERE id = ${params.user.id} FOR UPDATE`);

    const [countRow] = await tx
      .select({
        activeCount: sql<number>`count(*) filter (where ${apiKeys.status} = 'active')::int`,
      })
      .from(apiKeys)
      .where(eq(apiKeys.userId, params.user.id));

    const eligibility = evaluateKeyCreationEligibility({
      activeKeyCount: countRow?.activeCount ?? 0,
      maxKeys: entitlementBefore.planLimit.maxKeys,
      isApiSuspended: entitlementBefore.isApiSuspended,
    });

    if (!eligibility.allowed) {
      return {
        ok: false as const,
        status: 403,
        error: eligibility.reasonAr || 'تم بلوغ الحد الأقصى لعدد مفاتيح API في باقتك الحالية.',
      };
    }

    const [inserted] = await tx
      .insert(apiKeys)
      .values({
        userId: params.user.id,
        name: nameCheck.name,
        keyPrefix: generated.keyPrefix,
        keyLast4: generated.keyLast4,
        keyHash: generated.keyHash,
        status: 'active',
        totalRequests: 0,
      })
      .returning();

    return { ok: true as const, row: inserted };
  });

  if (!txRes.ok) {
    return txRes;
  }

  await writeApiAudit({
    userId: params.user.id,
    actorUserId: params.user.id,
    actorEmail: params.user.email,
    apiKeyId: txRes.row.id,
    action: 'API_KEY_CREATED',
    details: `إنشاء مفتاح API جديد "${txRes.row.name}" (${maskApiKey(txRes.row.keyPrefix, txRes.row.keyLast4)}) ضمن باقة ${entitlementBefore.apiPlanTier.toUpperCase()}`,
    ipAddress: params.ipAddress,
  });

  const updatedEntitlement = await resolveUserApiEntitlement(params.user);
  return {
    ok: true,
    key: toPublicApiKeyRecord(txRes.row),
    rawKey: generated.rawKey, // Returned ONCE only — never stored or retrievable again!
    entitlement: updatedEntitlement,
  };
}

export async function revokeUserApiKey(params: {
  user: DbUser;
  keyId: number;
  ipAddress?: string;
}): Promise<{ ok: true; key: PublicApiKeyRecord } | { ok: false; status: number; error: string }> {
  await ensureApiCenterSeeded();
  const [existing] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, params.keyId), eq(apiKeys.userId, params.user.id)))
    .limit(1);

  if (!existing) {
    return { ok: false, status: 404, error: 'مفتاح API غير موجود أو لا يتبع حسابك.' };
  }
  if (existing.status === 'revoked') {
    return { ok: true, key: toPublicApiKeyRecord(existing) };
  }

  const now = new Date();
  const [updated] = await db
    .update(apiKeys)
    .set({
      status: 'revoked',
      revokedAt: now,
      revokedBy: 'user',
      revokeReason: 'تم الإلغاء من قِبل صاحب الحساب',
    })
    .where(and(eq(apiKeys.id, existing.id), eq(apiKeys.userId, params.user.id)))
    .returning();

  await writeApiAudit({
    userId: params.user.id,
    actorUserId: params.user.id,
    actorEmail: params.user.email,
    apiKeyId: existing.id,
    action: 'API_KEY_REVOKED',
    details: `إلغاء مفتاح API "${existing.name}" (${maskApiKey(existing.keyPrefix, existing.keyLast4)})`,
    ipAddress: params.ipAddress,
  });

  return { ok: true, key: toPublicApiKeyRecord(updated) };
}

export async function deleteUnusedUserApiKey(params: {
  user: DbUser;
  keyId: number;
  ipAddress?: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  await ensureApiCenterSeeded();
  const [existing] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, params.keyId), eq(apiKeys.userId, params.user.id)))
    .limit(1);

  if (!existing) {
    return { ok: false, status: 404, error: 'مفتاح API غير موجود أو لا يتبع حسابك.' };
  }
  if (existing.status === 'active' && existing.totalRequests > 0) {
    return {
      ok: false,
      status: 400,
      error: 'يمكن حذف المفاتيح غير المستخدمة أو الملغاة فقط. يرجى إلغاء المفتاح أولاً ثم حذفه.',
    };
  }

  await db
    .delete(apiKeys)
    .where(and(eq(apiKeys.id, existing.id), eq(apiKeys.userId, params.user.id)));

  await writeApiAudit({
    userId: params.user.id,
    actorUserId: params.user.id,
    actorEmail: params.user.email,
    apiKeyId: null,
    action: 'API_KEY_DELETED',
    details: `حذف مفتاح API "${existing.name}" (${maskApiKey(existing.keyPrefix, existing.keyLast4)})`,
    ipAddress: params.ipAddress,
  });

  return { ok: true };
}

export async function revokeAllUserApiKeys(params: {
  user: DbUser;
  ipAddress?: string;
}): Promise<{ ok: true; revokedCount: number }> {
  await ensureApiCenterSeeded();
  const now = new Date();
  const updated = await db
    .update(apiKeys)
    .set({
      status: 'revoked',
      revokedAt: now,
      revokedBy: 'user',
      revokeReason: 'إلغاء جماعي طارئ من إعدادات الأمان',
    })
    .where(and(eq(apiKeys.userId, params.user.id), eq(apiKeys.status, 'active')))
    .returning({ id: apiKeys.id });

  await writeApiAudit({
    userId: params.user.id,
    actorUserId: params.user.id,
    actorEmail: params.user.email,
    action: 'API_KEYS_REVOKED_ALL',
    details: `إلغاء جماعي لعدد ${updated.length} مفتاح API نشط من إعدادات الأمان.`,
    ipAddress: params.ipAddress,
  });

  return { ok: true, revokedCount: updated.length };
}

// =========================================================================
// GATEWAY AUTHENTICATION & ATOMIC SHARED DAILY QUOTA
// =========================================================================

export type ApiKeyAuthResult =
  | {
      ok: true;
      user: DbUser;
      apiKey: typeof apiKeys.$inferSelect;
      entitlement: UserApiEntitlementSnapshot;
    }
  | {
      ok: false;
      httpStatus: number;
      errorType: 'authentication_error' | 'permission_error' | 'rate_limit_error';
      errorCode: string;
      message: string;
      retryAfterSec?: number;
    };

export async function authenticateApiKeyBearer(params: {
  authorizationHeader?: string;
  clientIp: string;
}): Promise<ApiKeyAuthResult> {
  await ensureApiCenterSeeded();

  const brute = isIpBruteForceLocked(params.clientIp);
  if (brute.locked) {
    return {
      ok: false,
      httpStatus: 429,
      errorType: 'rate_limit_error',
      errorCode: 'too_many_failed_auth_attempts',
      message: `Too many invalid API key attempts from this IP. Please retry after ${brute.retryAfterSec} seconds.`,
      retryAfterSec: brute.retryAfterSec,
    };
  }

  const header = (params.authorizationHeader || '').trim();
  if (!header || !header.toLowerCase().startsWith('bearer ')) {
    return {
      ok: false,
      httpStatus: 401,
      errorType: 'authentication_error',
      errorCode: 'missing_api_key',
      message: 'Missing Authorization header. Provide "Authorization: Bearer YOUR_DABERHA_API_KEY".',
    };
  }

  const rawKey = header.slice('bearer '.length).trim();
  if (!isValidApiKeyFormat(rawKey)) {
    await recordFailedApiKeyAttempt(params.clientIp);
    return {
      ok: false,
      httpStatus: 401,
      errorType: 'authentication_error',
      errorCode: 'invalid_api_key',
      message: 'Invalid DABERHA API key format.',
    };
  }

  const candidateHash = hashDaberhaApiKey(rawKey);
  const rows = await db
    .select({
      apiKey: apiKeys,
      user: users,
    })
    .from(apiKeys)
    .innerJoin(users, eq(apiKeys.userId, users.id))
    .where(eq(apiKeys.keyHash, candidateHash))
    .limit(1);

  if (rows.length === 0 || !timingSafeHashEqual(rows[0].apiKey.keyHash, candidateHash)) {
    await recordFailedApiKeyAttempt(params.clientIp);
    return {
      ok: false,
      httpStatus: 401,
      errorType: 'authentication_error',
      errorCode: 'invalid_api_key',
      message: 'Invalid API key provided. Please verify your key in DABERHA API CENTER.',
    };
  }

  const { apiKey, user } = rows[0];

  if (apiKey.status !== 'active') {
    return {
      ok: false,
      httpStatus: 401,
      errorType: 'authentication_error',
      errorCode: 'api_key_revoked',
      message: 'This API key has been revoked and can no longer be used.',
    };
  }

  if (!user.isActive) {
    return {
      ok: false,
      httpStatus: 403,
      errorType: 'permission_error',
      errorCode: 'account_suspended',
      message: 'This DABERHA AI account is currently suspended.',
    };
  }

  const entitlement = await resolveUserApiEntitlement(user);
  if (entitlement.isApiSuspended) {
    return {
      ok: false,
      httpStatus: 403,
      errorType: 'permission_error',
      errorCode: 'api_access_suspended',
      message: entitlement.apiSuspendReason || 'API access for this account has been suspended by administration.',
    };
  }

  return { ok: true, user, apiKey, entitlement };
}

/**
 * Concurrency-safe atomic quota reservation for an account's shared daily allowance.
 * Uses PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) on `(user_id, usage_date_baghdad)`
 * so parallel requests across multiple keys of the same account NEVER exceed `dailyLimit`.
 */
export async function reserveDailyQuotaAtomically(params: {
  userId: number;
  dailyLimit: number;
  now?: Date;
}): Promise<{
  allowed: boolean;
  dateBaghdad: string;
  used: number;
  limit: number;
  remaining: number;
  resetAtIso: string;
}> {
  const now = params.now ?? new Date();
  const dateBaghdad = getBaghdadDateKey(now);
  const resetAtIso = getNextBaghdadResetIso(now);
  const safeLimit = Math.max(0, Math.floor(params.dailyLimit));

  return db.transaction(async (tx) => {
    await tx
      .insert(apiDailyUsage)
      .values({
        userId: params.userId,
        usageDateBaghdad: dateBaghdad,
        usedRequests: 0,
        successRequests: 0,
        failedRequests: 0,
        tokensEstimate: 0,
        updatedAt: now,
      })
      .onConflictDoNothing({
        target: [apiDailyUsage.userId, apiDailyUsage.usageDateBaghdad],
      });

    const locked = await tx.execute(sql`
      SELECT id, used_requests
      FROM api_daily_usage
      WHERE user_id = ${params.userId} AND usage_date_baghdad = ${dateBaghdad}
      FOR UPDATE
    `);

    const row = (locked.rows[0] || { id: 0, used_requests: 0 }) as {
      id: number;
      used_requests: number;
    };
    const currentUsed = Number(row.used_requests) || 0;

    if (currentUsed >= safeLimit) {
      return {
        allowed: false,
        dateBaghdad,
        used: currentUsed,
        limit: safeLimit,
        remaining: 0,
        resetAtIso,
      };
    }

    const nextUsed = currentUsed + 1;
    await tx
      .update(apiDailyUsage)
      .set({
        usedRequests: nextUsed,
        updatedAt: now,
      })
      .where(eq(apiDailyUsage.id, row.id));

    return {
      allowed: true,
      dateBaghdad,
      used: nextUsed,
      limit: safeLimit,
      remaining: Math.max(0, safeLimit - nextUsed),
      resetAtIso,
    };
  });
}

export async function refundReservedQuotaSlot(userId: number, dateBaghdad: string): Promise<void> {
  try {
    await db.execute(sql`
      UPDATE api_daily_usage
      SET used_requests = GREATEST(0, used_requests - 1), updated_at = NOW()
      WHERE user_id = ${userId} AND usage_date_baghdad = ${dateBaghdad}
    `);
  } catch (err) {
    console.error('Failed to refund reserved API quota slot:', err);
  }
}

export async function recordApiGatewayLog(params: {
  requestId: string;
  userId: number;
  apiKeyId: number;
  dateBaghdad: string;
  endpoint: string;
  requestedModel: string;
  resolvedModel: string | null;
  provider: string | null;
  isStream: boolean;
  httpStatus: number;
  success: boolean;
  errorCode: string | null;
  latencyMs: number;
  promptTokensEst: number;
  completionTokensEst: number;
  clientIp: string;
}): Promise<void> {
  const ipHash = hashIpForLog(params.clientIp);
  const now = new Date();
  const totalTokens = Math.max(0, params.promptTokensEst + params.completionTokensEst);

  try {
    // Never log prompt or assistant content, never log raw API keys!
    await Promise.all([
      db.insert(apiRequestLogs).values({
        requestId: params.requestId,
        userId: params.userId,
        apiKeyId: params.apiKeyId,
        endpoint: params.endpoint,
        requestedModel: params.requestedModel,
        resolvedModel: params.resolvedModel,
        provider: params.provider,
        isStream: params.isStream,
        httpStatus: params.httpStatus,
        status: params.success ? 'success' : 'error',
        errorCode: params.errorCode,
        latencyMs: Math.max(0, Math.round(params.latencyMs)),
        promptTokensEst: params.promptTokensEst,
        completionTokensEst: params.completionTokensEst,
        ipHash,
      }),
      db.execute(sql`
        UPDATE api_keys
        SET total_requests = total_requests + 1,
            last_used_at = ${now},
            last_used_ip_hash = ${ipHash}
        WHERE id = ${params.apiKeyId}
      `),
      db.execute(sql`
        UPDATE api_daily_usage
        SET success_requests = success_requests + ${params.success ? 1 : 0},
            failed_requests = failed_requests + ${params.success ? 0 : 1},
            tokens_estimate = tokens_estimate + ${totalTokens},
            updated_at = ${now}
        WHERE user_id = ${params.userId} AND usage_date_baghdad = ${params.dateBaghdad}
      `),
    ]);
  } catch (err) {
    console.error('Failed to record API gateway log:', err);
  }
}

// =========================================================================
// VERIFIED FREE-ONLY MODELS CATALOG & GATEWAY EXECUTION
// =========================================================================

export interface PublicApiModelInfo {
  id: string;
  object: 'model';
  owned_by: 'daberha-ai';
  displayName: string;
  provider: string;
  backingEngine: string;
  descriptionAr: string;
  descriptionEn: string;
  available: boolean;
  isEnabledByAdmin: boolean;
  isFreeVerified: boolean;
  costUsd: 0;
  freePolicyNoteAr: string;
  freePolicyNoteEn: string;
  liveModelCount: number;
  sampleBackingModels: string[];
  statusLabelAr: string;
  statusLabelEn: string;
}

export async function getAvailableApiModels(forceRefresh = false): Promise<PublicApiModelInfo[]> {
  await ensureApiCenterSeeded();
  const [configRows, discovery] = await Promise.all([
    db.select().from(apiModelConfigs).orderBy(asc(apiModelConfigs.priorityOrder), asc(apiModelConfigs.id)),
    discoverAllVerifiedFreeCandidates(forceRefresh),
  ]);

  // All verified $0.00 candidates (excluding NVIDIA from general free auto pool)
  const verifiedZeroCost = discovery.candidates.filter(
    (c) => c.provider !== 'nvidia' && verifyFreeModelCandidate(c).allowed
  );

  // Determine which backing engines are enabled by API Center admin configs
  const enabledEngineSet = new Set<string>();
  for (const row of configRows) {
    if (row.isEnabled && row.isFreeVerified && row.backingEngine !== 'auto') {
      enabledEngineSet.add(row.backingEngine);
    }
  }

  return configRows.map((cfg) => {
    const engine = cfg.backingEngine as DaberhaEngineId;

    if (engine === 'auto') {
      const autoCandidates = verifiedZeroCost.filter((c) =>
        c.engineBuckets.some((b) => enabledEngineSet.has(b))
      );
      const available = cfg.isEnabled && cfg.isFreeVerified && autoCandidates.length > 0;
      return {
        id: cfg.modelSlug,
        object: 'model',
        owned_by: 'daberha-ai',
        displayName: cfg.displayName,
        provider: cfg.provider,
        backingEngine: cfg.backingEngine,
        descriptionAr: cfg.descriptionAr,
        descriptionEn: cfg.descriptionEn,
        available,
        isEnabledByAdmin: cfg.isEnabled,
        isFreeVerified: cfg.isFreeVerified,
        costUsd: 0,
        freePolicyNoteAr: cfg.freePolicyNoteAr,
        freePolicyNoteEn: cfg.freePolicyNoteEn,
        liveModelCount: autoCandidates.length,
        sampleBackingModels: autoCandidates.slice(0, 4).map((c) => c.id),
        statusLabelAr: !cfg.isEnabled
          ? 'موقوف من الإدارة'
          : available
            ? `متاح مجاناً (${autoCandidates.length} نموذج)`
            : 'لا توجد نماذج مجانية متصلة حالياً',
        statusLabelEn: !cfg.isEnabled
          ? 'Disabled by Admin'
          : available
            ? `Available Free (${autoCandidates.length} models)`
            : 'No free models currently online',
      };
    }

    if (engine === 'daberha-ultra') {
      const nv = discovery.nvidiaLive;
      const available =
        cfg.isEnabled &&
        cfg.isFreeVerified &&
        nv.connected &&
        nv.modelAvailable &&
        !nv.billingRequired;
      return {
        id: cfg.modelSlug,
        object: 'model',
        owned_by: 'daberha-ai',
        displayName: cfg.displayName,
        provider: cfg.provider,
        backingEngine: cfg.backingEngine,
        descriptionAr: cfg.descriptionAr,
        descriptionEn: cfg.descriptionEn,
        available,
        isEnabledByAdmin: cfg.isEnabled,
        isFreeVerified: cfg.isFreeVerified,
        costUsd: 0,
        freePolicyNoteAr: cfg.freePolicyNoteAr,
        freePolicyNoteEn: cfg.freePolicyNoteEn,
        liveModelCount: available ? 1 : 0,
        sampleBackingModels: available ? [nv.modelId] : [],
        statusLabelAr: !cfg.isEnabled || !cfg.isFreeVerified
          ? 'موقوف — يتطلب سياسة مجانية مثبتة'
          : available
            ? 'متاح ضمن الحصة المجانية المثبتة'
            : nv.statusLabelAr,
        statusLabelEn: !cfg.isEnabled || !cfg.isFreeVerified
          ? 'Disabled (Requires Verified Free Policy)'
          : available
            ? 'Available (Verified Free Quota)'
            : 'Unavailable',
      };
    }

    const matching = verifiedZeroCost.filter((c) => c.engineBuckets.includes(engine));
    const available = cfg.isEnabled && cfg.isFreeVerified && matching.length > 0;
    return {
      id: cfg.modelSlug,
      object: 'model',
      owned_by: 'daberha-ai',
      displayName: cfg.displayName,
      provider: cfg.provider,
      backingEngine: cfg.backingEngine,
      descriptionAr: cfg.descriptionAr,
      descriptionEn: cfg.descriptionEn,
      available,
      isEnabledByAdmin: cfg.isEnabled,
      isFreeVerified: cfg.isFreeVerified,
      costUsd: 0,
      freePolicyNoteAr: cfg.freePolicyNoteAr,
      freePolicyNoteEn: cfg.freePolicyNoteEn,
      liveModelCount: matching.length,
      sampleBackingModels: matching.slice(0, 4).map((c) => c.id),
      statusLabelAr: !cfg.isEnabled
        ? 'موقوف من الإدارة'
        : available
          ? `متاح مجاناً ($0 · ${matching.length})`
          : 'غير متصل / نفدت الحصة المجانية',
      statusLabelEn: !cfg.isEnabled
        ? 'Disabled by Admin'
        : available
          ? `Available Free ($0 · ${matching.length})`
          : 'Offline / Free Quota Exhausted',
    };
  });
}

interface ResolvedGatewayEngineTarget {
  backingEngine: DaberhaEngineId;
  allowCrossEngineFreeFallback: boolean;
  excludeModels: string[];
}

export async function resolveGatewayModelTarget(
  requestedModel: string
): Promise<
  | { ok: true; target: ResolvedGatewayEngineTarget }
  | { ok: false; httpStatus: number; errorType: 'invalid_request_error' | 'permission_error' | 'service_unavailable_error'; errorCode: string; message: string }
> {
  const models = await getAvailableApiModels(false);
  const clean = requestedModel.trim().toLowerCase();

  // Strictly block any attempt to request known paid models directly
  if (
    /^(?:gpt-4|gpt-5|o1|o3|claude-|mistral-large|deepseek-paid)/i.test(clean) &&
    !clean.includes(':free')
  ) {
    return {
      ok: false,
      httpStatus: 403,
      errorType: 'permission_error',
      errorCode: 'paid_model_not_allowed',
      message: `Model "${requestedModel}" is not an approved $0 free model on DABERHA AI API Center. Paid models are strictly prohibited. Use "auto" or GET /api/v1/models.`,
    };
  }

  // Exact match against API Center configured models
  const matched = models.find((m) => m.id.toLowerCase() === clean);
  if (!matched) {
    // Allow aliases for convenience ('gemini' -> 'daberha-gemini-free', 'groq' -> 'daberha-groq-free', etc.)
    const aliasMap: Record<string, string> = {
      'daberha-auto': 'auto',
      gemini: 'daberha-gemini-free',
      'gemini-free': 'daberha-gemini-free',
      groq: 'daberha-groq-free',
      'groq-free': 'daberha-groq-free',
      openrouter: 'daberha-openrouter-free',
      'openrouter-free': 'daberha-openrouter-free',
      gpt: 'daberha-gpt-free',
      'daberha-gpt': 'daberha-gpt-free',
    };
    const aliasSlug = aliasMap[clean];
    const aliased = aliasSlug ? models.find((m) => m.id === aliasSlug) : undefined;
    if (!aliased) {
      return {
        ok: false,
        httpStatus: 400,
        errorType: 'invalid_request_error',
        errorCode: 'model_not_found',
        message: `Unknown model "${requestedModel}". Call GET /api/v1/models to list available verified free models.`,
      };
    }
    return resolveMatchedModelTarget(aliased, models);
  }

  return resolveMatchedModelTarget(matched, models);
}

async function resolveMatchedModelTarget(
  matched: PublicApiModelInfo,
  allModels: PublicApiModelInfo[]
): Promise<
  | { ok: true; target: ResolvedGatewayEngineTarget }
  | { ok: false; httpStatus: number; errorType: 'permission_error' | 'service_unavailable_error'; errorCode: string; message: string }
> {
  if (!matched.isEnabledByAdmin) {
    return {
      ok: false,
      httpStatus: 503,
      errorType: 'service_unavailable_error',
      errorCode: 'model_disabled',
      message: `Model "${matched.id}" is currently disabled by administration. No paid fallback will be used.`,
    };
  }
  if (!matched.isFreeVerified) {
    return {
      ok: false,
      httpStatus: 403,
      errorType: 'permission_error',
      errorCode: 'free_policy_not_verified',
      message: `Model "${matched.id}" does not have a verified $0 free policy enabled for public API access.`,
    };
  }
  if (!matched.available) {
    return {
      ok: false,
      httpStatus: 503,
      errorType: 'service_unavailable_error',
      errorCode: 'no_free_model_available',
      message: `Model "${matched.id}" currently has no available verified $0 free quota. Paid fallback is strictly prohibited.`,
    };
  }

  // Exclude any candidate models belonging to disabled engines when routing in 'auto' mode
  const discovery = await discoverAllVerifiedFreeCandidates(false);
  const disabledBackingEngines = new Set(
    allModels
      .filter((m) => m.backingEngine !== 'auto' && (!m.isEnabledByAdmin || !m.isFreeVerified))
      .map((m) => m.backingEngine)
  );
  const excludeModels = discovery.candidates
    .filter((c) => {
      if (c.provider === 'nvidia' && matched.backingEngine !== 'daberha-ultra') return true;
      if (!verifyFreeModelCandidate(c).allowed) return true;
      // Exclude if ALL of its buckets are disabled in API Center
      const hasEnabledBucket = c.engineBuckets.some((b) => !disabledBackingEngines.has(b));
      return !hasEnabledBucket;
    })
    .map((c) => c.id);

  return {
    ok: true,
    target: {
      backingEngine: matched.backingEngine as DaberhaEngineId,
      allowCrossEngineFreeFallback: matched.backingEngine === 'auto',
      excludeModels,
    },
  };
}

export async function executeApiGatewayText(params: {
  request: ValidatedChatCompletionRequest;
  signal: AbortSignal;
}): Promise<
  | {
      ok: true;
      text: string;
      actualModelId: string;
      backingProvider: string;
      durationMs: number;
    }
  | {
      ok: false;
      httpStatus: number;
      errorType: 'invalid_request_error' | 'permission_error' | 'service_unavailable_error' | 'rate_limit_error';
      errorCode: string;
      message: string;
    }
> {
  const targetRes = await resolveGatewayModelTarget(params.request.model);
  if (!targetRes.ok) {
    return targetRes;
  }

  const { systemInstruction, prompt } = buildMultiTurnPromptParts(params.request.messages);

  try {
    const result = await executeFreeMultiEngineText({
      prompt,
      systemInstruction,
      mode: 'auto',
      engine: targetRes.target.backingEngine,
      toolSlug: 'api-gateway-v1',
      timeoutMs: 38_000,
      signal: params.signal,
      excludeModels: targetRes.target.excludeModels,
      allowFallbackAcrossEngines: targetRes.target.allowCrossEngineFreeFallback,
    });

    return {
      ok: true,
      text: result.text,
      actualModelId: result.actualModelId,
      backingProvider: result.backingProvider,
      durationMs: result.durationMs,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Free AI model execution failed.';
    const status = (err as { statusCode?: number })?.statusCode;
    if (params.signal.aborted) {
      return {
        ok: false,
        httpStatus: 504,
        errorType: 'service_unavailable_error',
        errorCode: 'request_timeout',
        message: 'Upstream free model request timed out or was cancelled.',
      };
    }
    if (status === 429 || /rate limit|quota/i.test(msg)) {
      return {
        ok: false,
        httpStatus: 503,
        errorType: 'service_unavailable_error',
        errorCode: 'free_provider_quota_exhausted',
        message: 'Free provider quota is temporarily exhausted and no paid fallback is permitted. Please retry shortly or use model "auto".',
      };
    }
    return {
      ok: false,
      httpStatus: 503,
      errorType: 'service_unavailable_error',
      errorCode: 'no_free_model_available',
      message: 'No verified $0 free AI model could fulfill this request right now. Paid fallback is strictly disabled.',
    };
  }
}

export async function openApiGatewayStream(params: {
  request: ValidatedChatCompletionRequest;
  signal: AbortSignal;
}): Promise<
  | {
      ok: true;
      stream: AsyncGenerator<{ text?: string; phase?: 'thinking' | 'generating' }>;
      actualModelId: string;
      backingProvider: string;
    }
  | {
      ok: false;
      httpStatus: number;
      errorType: 'invalid_request_error' | 'permission_error' | 'service_unavailable_error';
      errorCode: string;
      message: string;
    }
> {
  const targetRes = await resolveGatewayModelTarget(params.request.model);
  if (!targetRes.ok) {
    return targetRes;
  }

  // Ensure streaming honors admin-disabled engines strictly before calling openFreeMultiEngineStream
  const discovery = await discoverAllVerifiedFreeCandidates(false);
  const excludeSet = new Set(targetRes.target.excludeModels);
  const eligibleCandidates = discovery.candidates.filter(
    (c) => !excludeSet.has(c.id) && (targetRes.target.backingEngine === 'daberha-ultra' || c.provider !== 'nvidia')
  );
  const { ranked } = rankFreeModelCandidates({
    candidates: eligibleCandidates,
    mode: 'auto',
    engine: targetRes.target.backingEngine,
    taskCategory: 'general',
    providerPriorityOrder: discovery.config.priorityOrder,
    requiresStreaming: true,
  });

  if (ranked.length === 0) {
    return {
      ok: false,
      httpStatus: 503,
      errorType: 'service_unavailable_error',
      errorCode: 'no_free_model_available',
      message: 'No verified $0 free streaming model is currently available. Paid fallback is strictly disabled.',
    };
  }

  try {
    const streamRes = await openFreeMultiEngineStream({
      messages: params.request.messages,
      mode: 'auto',
      engine: targetRes.target.backingEngine,
      toolSlug: 'api-gateway-v1-stream',
      temperature: params.request.temperature,
      topP: params.request.topP,
      maxTokens: params.request.maxTokens,
      signal: params.signal,
    });
    return {
      ok: true,
      stream: streamRes.stream,
      actualModelId: streamRes.actualModelId,
      backingProvider: streamRes.backingProvider,
    };
  } catch {
    return {
      ok: false,
      httpStatus: 503,
      errorType: 'service_unavailable_error',
      errorCode: 'stream_unavailable',
      message: 'Failed to open a verified $0 free model stream. Please retry shortly.',
    };
  }
}

export function generateGatewayRequestId(): string {
  return `chatcmpl-dbr-${crypto.randomBytes(12).toString('hex')}`;
}

// =========================================================================
// DEVELOPER PORTAL DASHBOARD DATA
// =========================================================================

export async function getDeveloperPortalOverview(user: DbUser) {
  await ensureApiCenterSeeded();
  const now = new Date();
  const recentDates = getRecentBaghdadDateKeys(7, now);

  const [entitlement, keys, allPlans, models, dailyRows, aggregateRow, topModelRow, recentAudit] =
    await Promise.all([
      resolveUserApiEntitlement(user),
      listUserApiKeys(user.id),
      getAllApiPlanLimits(),
      getAvailableApiModels(false),
      db
        .select()
        .from(apiDailyUsage)
        .where(
          and(
            eq(apiDailyUsage.userId, user.id),
            inArray(apiDailyUsage.usageDateBaghdad, recentDates)
          )
        ),
      db
        .select({
          totalRequests: sql<number>`count(*)::int`,
          successRequests: sql<number>`count(*) filter (where ${apiRequestLogs.status} = 'success')::int`,
          failedRequests: sql<number>`count(*) filter (where ${apiRequestLogs.status} != 'success')::int`,
          avgLatencyMs: sql<number>`coalesce(round(avg(${apiRequestLogs.latencyMs}))::int, 0)`,
          totalTokens: sql<number>`coalesce(sum(${apiRequestLogs.promptTokensEst} + ${apiRequestLogs.completionTokensEst})::int, 0)`,
        })
        .from(apiRequestLogs)
        .where(eq(apiRequestLogs.userId, user.id)),
      db
        .select({
          model: apiRequestLogs.resolvedModel,
          count: sql<number>`count(*)::int`,
        })
        .from(apiRequestLogs)
        .where(and(eq(apiRequestLogs.userId, user.id), eq(apiRequestLogs.status, 'success')))
        .groupBy(apiRequestLogs.resolvedModel)
        .orderBy(desc(sql`count(*)`))
        .limit(1),
      db
        .select()
        .from(apiAuditLogs)
        .where(eq(apiAuditLogs.userId, user.id))
        .orderBy(desc(apiAuditLogs.createdAt))
        .limit(15),
    ]);

  const dailyMap = new Map(dailyRows.map((r) => [r.usageDateBaghdad, r]));
  const dailySeries = recentDates.map((d) => {
    const rec = dailyMap.get(d);
    return {
      date: d,
      used: rec?.usedRequests ?? 0,
      success: rec?.successRequests ?? 0,
      failed: rec?.failedRequests ?? 0,
      tokens: rec?.tokensEstimate ?? 0,
    };
  });

  const agg = aggregateRow[0] || {
    totalRequests: 0,
    successRequests: 0,
    failedRequests: 0,
    avgLatencyMs: 0,
    totalTokens: 0,
  };

  return {
    entitlement,
    stats: {
      totalRequests: agg.totalRequests,
      successRequests: agg.successRequests,
      failedRequests: agg.failedRequests,
      avgLatencyMs: agg.avgLatencyMs,
      totalTokens: agg.totalTokens,
      topModel: topModelRow[0]?.model || null,
      dailySeries,
    },
    keys,
    planLimitsTable: API_PLAN_ORDER.map((t) => allPlans[t]),
    models,
    recentAudit: recentAudit.map((a) => ({
      id: a.id,
      action: a.action,
      details: a.details,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

export async function getDeveloperRequestHistory(params: {
  userId: number;
  limit?: number;
  statusFilter?: string;
}) {
  await ensureApiCenterSeeded();
  const safeLimit = Math.max(1, Math.min(100, Math.floor(params.limit || 50)));
  const conditions = [eq(apiRequestLogs.userId, params.userId)];
  if (params.statusFilter === 'success' || params.statusFilter === 'error') {
    conditions.push(eq(apiRequestLogs.status, params.statusFilter));
  }

  const rows = await db
    .select({
      id: apiRequestLogs.id,
      requestId: apiRequestLogs.requestId,
      apiKeyId: apiRequestLogs.apiKeyId,
      keyName: apiKeys.name,
      endpoint: apiRequestLogs.endpoint,
      requestedModel: apiRequestLogs.requestedModel,
      resolvedModel: apiRequestLogs.resolvedModel,
      provider: apiRequestLogs.provider,
      isStream: apiRequestLogs.isStream,
      httpStatus: apiRequestLogs.httpStatus,
      status: apiRequestLogs.status,
      errorCode: apiRequestLogs.errorCode,
      latencyMs: apiRequestLogs.latencyMs,
      promptTokensEst: apiRequestLogs.promptTokensEst,
      completionTokensEst: apiRequestLogs.completionTokensEst,
      createdAt: apiRequestLogs.createdAt,
    })
    .from(apiRequestLogs)
    .leftJoin(apiKeys, eq(apiRequestLogs.apiKeyId, apiKeys.id))
    .where(and(...conditions))
    .orderBy(desc(apiRequestLogs.createdAt))
    .limit(safeLimit);

  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
  }));
}

// =========================================================================
// ADMIN API CENTER MANAGEMENT
// =========================================================================

export async function getAdminApiCenterOverview() {
  await ensureApiCenterSeeded();
  const todayBaghdad = getBaghdadDateKey();
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [
    planLimitsMap,
    models,
    keySummary,
    todayRequestsRow,
    totalRequestsRow,
    providerBreakdown,
    recentErrors,
    activeKeysList,
    suspendedAccounts,
    auditRows,
  ] = await Promise.all([
    getAllApiPlanLimits(true),
    getAvailableApiModels(true),
    db
      .select({
        totalApiUsers: sql<number>`count(distinct ${apiKeys.userId})::int`,
        activeKeys: sql<number>`count(*) filter (where ${apiKeys.status} = 'active')::int`,
        revokedKeys: sql<number>`count(*) filter (where ${apiKeys.status} = 'revoked')::int`,
      })
      .from(apiKeys),
    db
      .select({
        todayRequests: sql<number>`coalesce(sum(${apiDailyUsage.usedRequests})::int, 0)`,
        todaySuccess: sql<number>`coalesce(sum(${apiDailyUsage.successRequests})::int, 0)`,
        todayFailed: sql<number>`coalesce(sum(${apiDailyUsage.failedRequests})::int, 0)`,
      })
      .from(apiDailyUsage)
      .where(eq(apiDailyUsage.usageDateBaghdad, todayBaghdad)),
    db
      .select({
        totalRequests: sql<number>`count(*)::int`,
        avgLatencyMs: sql<number>`coalesce(round(avg(${apiRequestLogs.latencyMs}))::int, 0)`,
      })
      .from(apiRequestLogs),
    db
      .select({
        provider: apiRequestLogs.provider,
        requests: sql<number>`count(*)::int`,
        successes: sql<number>`count(*) filter (where ${apiRequestLogs.status} = 'success')::int`,
        errors: sql<number>`count(*) filter (where ${apiRequestLogs.status} != 'success')::int`,
        avgLatencyMs: sql<number>`coalesce(round(avg(${apiRequestLogs.latencyMs}))::int, 0)`,
      })
      .from(apiRequestLogs)
      .where(gte(apiRequestLogs.createdAt, since24h))
      .groupBy(apiRequestLogs.provider)
      .orderBy(desc(sql`count(*)`)),
    db
      .select({
        id: apiRequestLogs.id,
        requestId: apiRequestLogs.requestId,
        userId: apiRequestLogs.userId,
        userEmail: users.email,
        requestedModel: apiRequestLogs.requestedModel,
        provider: apiRequestLogs.provider,
        httpStatus: apiRequestLogs.httpStatus,
        errorCode: apiRequestLogs.errorCode,
        latencyMs: apiRequestLogs.latencyMs,
        createdAt: apiRequestLogs.createdAt,
      })
      .from(apiRequestLogs)
      .leftJoin(users, eq(apiRequestLogs.userId, users.id))
      .where(eq(apiRequestLogs.status, 'error'))
      .orderBy(desc(apiRequestLogs.createdAt))
      .limit(30),
    // Never select or return keyHash — admins only see masked prefix + last4!
    db
      .select({
        id: apiKeys.id,
        userId: apiKeys.userId,
        userEmail: users.email,
        userName: users.displayName,
        userPlanTier: users.planTier,
        name: apiKeys.name,
        keyPrefix: apiKeys.keyPrefix,
        keyLast4: apiKeys.keyLast4,
        status: apiKeys.status,
        totalRequests: apiKeys.totalRequests,
        lastUsedAt: apiKeys.lastUsedAt,
        createdAt: apiKeys.createdAt,
        isApiSuspended: apiAccountControls.isApiSuspended,
      })
      .from(apiKeys)
      .innerJoin(users, eq(apiKeys.userId, users.id))
      .leftJoin(apiAccountControls, eq(apiAccountControls.userId, users.id))
      .orderBy(desc(apiKeys.createdAt))
      .limit(100),
    db
      .select({
        userId: apiAccountControls.userId,
        email: users.email,
        displayName: users.displayName,
        isApiSuspended: apiAccountControls.isApiSuspended,
        suspendReason: apiAccountControls.suspendReason,
        suspendedByAdminEmail: apiAccountControls.suspendedByAdminEmail,
        suspendedAt: apiAccountControls.suspendedAt,
      })
      .from(apiAccountControls)
      .innerJoin(users, eq(apiAccountControls.userId, users.id))
      .where(eq(apiAccountControls.isApiSuspended, true)),
    db
      .select()
      .from(apiAuditLogs)
      .orderBy(desc(apiAuditLogs.createdAt))
      .limit(50),
  ]);

  return {
    todayBaghdad,
    summary: {
      totalApiUsers: keySummary[0]?.totalApiUsers ?? 0,
      activeKeys: keySummary[0]?.activeKeys ?? 0,
      revokedKeys: keySummary[0]?.revokedKeys ?? 0,
      todayRequests: todayRequestsRow[0]?.todayRequests ?? 0,
      todaySuccess: todayRequestsRow[0]?.todaySuccess ?? 0,
      todayFailed: todayRequestsRow[0]?.todayFailed ?? 0,
      totalRequests: totalRequestsRow[0]?.totalRequests ?? 0,
      avgLatencyMs: totalRequestsRow[0]?.avgLatencyMs ?? 0,
    },
    planLimits: API_PLAN_ORDER.map((t) => planLimitsMap[t]),
    models,
    providerBreakdown: providerBreakdown.map((p) => ({
      provider: p.provider || 'unknown',
      requests: p.requests,
      successes: p.successes,
      errors: p.errors,
      avgLatencyMs: p.avgLatencyMs,
    })),
    recentErrors: recentErrors.map((e) => ({
      ...e,
      createdAt: e.createdAt.toISOString(),
    })),
    keys: activeKeysList.map((k) => ({
      id: k.id,
      userId: k.userId,
      userEmail: k.userEmail,
      userName: k.userName,
      userPlanTier: k.userPlanTier,
      name: k.name,
      maskedKey: maskApiKey(k.keyPrefix, k.keyLast4),
      status: k.status,
      totalRequests: k.totalRequests,
      lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
      createdAt: k.createdAt.toISOString(),
      isApiSuspended: Boolean(k.isApiSuspended),
    })),
    suspendedAccounts: suspendedAccounts.map((s) => ({
      ...s,
      suspendedAt: s.suspendedAt ? s.suspendedAt.toISOString() : null,
    })),
    auditLogs: auditRows.map((a) => ({
      id: a.id,
      userId: a.userId,
      actorEmail: a.actorEmail,
      action: a.action,
      details: a.details,
      ipAddress: a.ipAddress,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

export async function adminUpdateApiPlanLimit(params: {
  admin: DbUser;
  planTier: string;
  maxKeys: number;
  dailyRequestLimit: number;
  rpmLimit?: number;
  ipAddress?: string;
}) {
  await ensureApiCenterSeeded();
  const tier = normalizeApiPlanTier(params.planTier);
  const maxKeys = Math.max(0, Math.min(200, Math.floor(params.maxKeys)));
  const dailyRequestLimit = Math.max(0, Math.min(500_000, Math.floor(params.dailyRequestLimit)));
  const rpmLimit =
    params.rpmLimit !== undefined
      ? Math.max(5, Math.min(600, Math.floor(params.rpmLimit)))
      : DEFAULT_API_PLAN_LIMITS[tier].rpmLimit;

  const now = new Date();
  await db
    .update(apiPlanLimits)
    .set({
      maxKeys,
      dailyRequestLimit,
      rpmLimit,
      updatedByAdminEmail: params.admin.email,
      updatedAt: now,
    })
    .where(eq(apiPlanLimits.planTier, tier));

  invalidateApiPlanLimitsCache();

  await writeApiAudit({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: 'ADMIN_UPDATED_API_PLAN_LIMITS',
    details: `تعديل حدود باقة ${tier.toUpperCase()}: maxKeys=${maxKeys}, dailyLimit=${dailyRequestLimit}, rpm=${rpmLimit}`,
    ipAddress: params.ipAddress,
  });

  await logSecurityEvent({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: 'ADMIN_UPDATED_API_PLAN_LIMITS',
    targetType: 'api_plan_limits',
    targetId: tier,
    ipAddress: params.ipAddress,
    severity: 'info',
    details: `tier=${tier} maxKeys=${maxKeys} dailyLimit=${dailyRequestLimit} rpm=${rpmLimit}`,
  });

  return { ok: true as const, planTier: tier, maxKeys, dailyRequestLimit, rpmLimit };
}

export async function adminUpdateApiModelConfig(params: {
  admin: DbUser;
  modelSlug: string;
  isEnabled?: boolean;
  isFreeVerified?: boolean;
  ipAddress?: string;
}) {
  await ensureApiCenterSeeded();
  const [existing] = await db
    .select()
    .from(apiModelConfigs)
    .where(eq(apiModelConfigs.modelSlug, params.modelSlug))
    .limit(1);

  if (!existing) {
    return { ok: false as const, status: 404, error: 'النموذج المطلوب غير موجود.' };
  }

  const nextEnabled = params.isEnabled !== undefined ? Boolean(params.isEnabled) : existing.isEnabled;
  const nextFreeVerified =
    params.isFreeVerified !== undefined ? Boolean(params.isFreeVerified) : existing.isFreeVerified;

  // Strictly refuse enabling a model without free policy verification
  if (nextEnabled && !nextFreeVerified) {
    return {
      ok: false as const,
      status: 400,
      error: 'ممنوع تفعيل أي نموذج في API Center ما لم تكن سياسة استخدامه المجاني ($0) مُتحقَّق منها ومثبتة صراحةً.',
    };
  }

  await db
    .update(apiModelConfigs)
    .set({
      isEnabled: nextEnabled,
      isFreeVerified: nextFreeVerified,
      updatedByAdminEmail: params.admin.email,
      updatedAt: new Date(),
    })
    .where(eq(apiModelConfigs.id, existing.id));

  await writeApiAudit({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: 'ADMIN_UPDATED_API_MODEL',
    details: `تحديث النموذج ${existing.modelSlug}: enabled=${nextEnabled}, freeVerified=${nextFreeVerified}`,
    ipAddress: params.ipAddress,
  });

  return { ok: true as const, modelSlug: existing.modelSlug, isEnabled: nextEnabled, isFreeVerified: nextFreeVerified };
}

export async function adminRevokeApiKey(params: {
  admin: DbUser;
  keyId: number;
  reason?: string;
  ipAddress?: string;
}) {
  await ensureApiCenterSeeded();
  const [existing] = await db.select().from(apiKeys).where(eq(apiKeys.id, params.keyId)).limit(1);
  if (!existing) {
    return { ok: false as const, status: 404, error: 'مفتاح API غير موجود.' };
  }

  const reason = (params.reason || 'تم الإيقاف من قِبل الإدارة').trim().slice(0, 200);
  await db
    .update(apiKeys)
    .set({
      status: 'revoked',
      revokedAt: new Date(),
      revokedBy: 'admin',
      revokeReason: reason,
    })
    .where(eq(apiKeys.id, existing.id));

  await writeApiAudit({
    userId: existing.userId,
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    apiKeyId: existing.id,
    action: 'ADMIN_REVOKED_API_KEY',
    details: `إلغاء إداري لمفتاح "${existing.name}" (${maskApiKey(existing.keyPrefix, existing.keyLast4)}) — السبب: ${reason}`,
    ipAddress: params.ipAddress,
  });

  await logSecurityEvent({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: 'ADMIN_REVOKED_API_KEY',
    targetType: 'api_key',
    targetId: String(existing.id),
    ipAddress: params.ipAddress,
    severity: 'security',
    details: `key=${maskApiKey(existing.keyPrefix, existing.keyLast4)} reason=${reason}`,
  });

  return { ok: true as const };
}

export async function adminSetUserApiSuspension(params: {
  admin: DbUser;
  targetUserId: number;
  suspended: boolean;
  reason?: string;
  ipAddress?: string;
}) {
  await ensureApiCenterSeeded();
  const [targetUser] = await db.select().from(users).where(eq(users.id, params.targetUserId)).limit(1);
  if (!targetUser) {
    return { ok: false as const, status: 404, error: 'الحساب غير موجود.' };
  }

  const now = new Date();
  const reason = params.suspended
    ? (params.reason || 'إساءة استخدام API — تم التعليق من قِبل الإدارة').trim().slice(0, 240)
    : null;

  await db
    .insert(apiAccountControls)
    .values({
      userId: targetUser.id,
      isApiSuspended: params.suspended,
      suspendReason: reason,
      suspendedByAdminEmail: params.suspended ? params.admin.email : null,
      suspendedAt: params.suspended ? now : null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: apiAccountControls.userId,
      set: {
        isApiSuspended: params.suspended,
        suspendReason: reason,
        suspendedByAdminEmail: params.suspended ? params.admin.email : null,
        suspendedAt: params.suspended ? now : null,
        updatedAt: now,
      },
    });

  await writeApiAudit({
    userId: targetUser.id,
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: params.suspended ? 'ADMIN_SUSPENDED_API_ACCOUNT' : 'ADMIN_UNSUSPENDED_API_ACCOUNT',
    details: params.suspended
      ? `تعليق صلاحية API للحساب ${targetUser.email} — السبب: ${reason}`
      : `إعادة تفعيل صلاحية API للحساب ${targetUser.email}`,
    ipAddress: params.ipAddress,
  });

  return { ok: true as const, userId: targetUser.id, isApiSuspended: params.suspended };
}
