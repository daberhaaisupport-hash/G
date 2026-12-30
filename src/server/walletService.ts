import crypto from 'crypto';
import { and, desc, eq, gte, ilike, inArray, lt, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminLogs,
  couponRedemptions,
  dailyStreakAuditLogs,
  dailyStreakRewardRequests,
  siteSettings,
  subscriptionPlans,
  userNotifications,
  users,
  userSubscriptions,
  walletDepositRequests,
  walletExchangeRates,
  walletGiftCardRedemptions,
  walletGiftCards,
  walletLedger,
  walletRewardCampaigns,
  walletRewardClaims,
  userWallets,
} from '../db/schema.ts';
import {
  lockAndValidateCouponInTx,
  recordCouponRedemptionInTx,
} from './couponService.ts';
import {
  calculateOrderPriceUsd,
  DURATION_PRESETS,
  isPaidTierKey,
  parsePlanEntitlements,
  resolveDurationSelection,
  type PaidTierKey,
  type SubscriptionDurationPreset,
} from '../utils/manualSubscriptionLogic.ts';
import { calculateSubscriptionPeriod, normalizeTierKey } from '../utils/subscriptionLogic.ts';
import {
  BASE_LEDGER_CURRENCY,
  buildGiftCardsCsv,
  buildLedgerCsv,
  convertLocalAmountToUsdCents,
  convertUsdCentsToDisplay,
  DEFAULT_WALLET_CURRENCIES,
  detectCountryAndCurrencyFromHeaders,
  formatExchangeRateString,
  formatWalletMoney,
  generateDepositReferenceCode,
  generateGiftCardCode,
  generateLedgerTxReference,
  getCurrencyDefinition,
  isValidGiftCardCodeFormat,
  normalizeCurrencyCode,
  normalizeGiftCardCode,
  normalizeWalletTikTokConfig,
  parseExchangeRateString,
  parseWalletSystemConfig,
  validateProofImageDataUrl,
  verifyLedgerEntryInvariant,
  WALLET_CONFIG_SETTING_KEY,
  type GiftCardCategory,
  type GiftCardRewardType,
  type RewardCategory,
  type WalletSystemConfig,
  type WalletTxDirection,
  type WalletTxType,
} from '../utils/walletLogic.ts';
import { invalidateUserEntitlementCaches } from './payments/subscriptionService.ts';

export class WalletServiceError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    status = 400,
    code = 'WALLET_ERROR',
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'WalletServiceError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface AdminActor {
  id: number;
  email: string;
  ipAddress?: string | null;
}

type DbExecutor = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

let ratesSeededPromise: Promise<void> | null = null;
const AUTO_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

// ============================================================
// 1. WALLET CONFIG & EXCHANGE RATES ENGINE
// ============================================================

export async function getWalletSystemConfig(): Promise<WalletSystemConfig> {
  const [row] = await db
    .select()
    .from(siteSettings)
    .where(eq(siteSettings.key, WALLET_CONFIG_SETTING_KEY))
    .limit(1);
  return parseWalletSystemConfig(row?.value);
}

export async function saveWalletSystemConfig(
  config: WalletSystemConfig,
  admin?: AdminActor
): Promise<WalletSystemConfig> {
  const normalizedTk = normalizeWalletTikTokConfig(config.tiktokHandle, config.tiktokProfileUrl);
  const next: WalletSystemConfig = {
    ...config,
    tiktokHandle: normalizedTk.tiktokHandle,
    tiktokProfileUrl: normalizedTk.tiktokProfileUrl,
    minDepositUsdCents: Math.max(100, Math.round(config.minDepositUsdCents || 100)),
    maxDepositUsdCents: Math.max(1000, Math.round(config.maxDepositUsdCents || 500_000)),
  };
  const now = new Date();
  await db
    .insert(siteSettings)
    .values({
      key: WALLET_CONFIG_SETTING_KEY,
      value: JSON.stringify(next),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: {
        value: JSON.stringify(next),
        updatedAt: now,
      },
    });

  if (admin) {
    await db.insert(adminLogs).values({
      actorUserId: admin.id,
      actorEmail: admin.email,
      action: 'WALLET_CONFIG_UPDATED',
      targetType: 'wallet_config',
      targetId: WALLET_CONFIG_SETTING_KEY,
      ipAddress: admin.ipAddress || null,
      severity: 'info',
      details: `Updated TikTok deposit config (${next.tiktokHandle}) & deposit limits.`,
    });
  }

  return next;
}

export async function ensureWalletExchangeRatesSeeded(): Promise<void> {
  if (!ratesSeededPromise) {
    ratesSeededPromise = (async () => {
      const now = new Date();
      for (const curr of DEFAULT_WALLET_CURRENCIES) {
        await db
          .insert(walletExchangeRates)
          .values({
            currencyCode: curr.code,
            currencyNameAr: curr.nameAr,
            currencyNameEn: curr.nameEn,
            symbol: curr.symbol,
            countryCodesJson: JSON.stringify(curr.countryCodes),
            ratePerUsd: formatExchangeRateString(curr.defaultRatePerUsd),
            decimals: curr.decimals,
            isEnabled: true,
            isManualOverride: false,
            source: 'default_baseline',
            lastSyncedAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing({ target: walletExchangeRates.currencyCode });
      }
    })().catch((err) => {
      ratesSeededPromise = null;
      throw err;
    });
  }
  await ratesSeededPromise;
}

export async function listWalletCurrencies(options?: { includeDisabled?: boolean }) {
  await ensureWalletExchangeRatesSeeded();
  const rows = options?.includeDisabled
    ? await db.select().from(walletExchangeRates).orderBy(walletExchangeRates.id)
    : await db
        .select()
        .from(walletExchangeRates)
        .where(eq(walletExchangeRates.isEnabled, true))
        .orderBy(walletExchangeRates.id);

  return rows.map((r) => ({
    id: r.id,
    code: r.currencyCode,
    nameAr: r.currencyNameAr,
    nameEn: r.currencyNameEn,
    symbol: r.symbol,
    decimals: r.decimals,
    ratePerUsd: parseExchangeRateString(r.ratePerUsd),
    ratePerUsdRaw: r.ratePerUsd,
    isEnabled: r.isEnabled,
    isManualOverride: r.isManualOverride,
    source: r.source,
    updatedByAdminEmail: r.updatedByAdminEmail,
    lastSyncedAt: r.lastSyncedAt,
    updatedAt: r.updatedAt,
  }));
}

export async function getCurrencyRateRecord(
  currencyCode: string,
  executor: DbExecutor = db
): Promise<{
  code: string;
  ratePerUsd: number;
  ratePerUsdRaw: string;
  decimals: number;
  symbol: string;
  nameAr: string;
  nameEn: string;
  isEnabled: boolean;
}> {
  await ensureWalletExchangeRatesSeeded();
  const code = normalizeCurrencyCode(currencyCode);
  const [row] = await executor
    .select()
    .from(walletExchangeRates)
    .where(eq(walletExchangeRates.currencyCode, code))
    .limit(1);

  if (row) {
    return {
      code: row.currencyCode,
      ratePerUsd: parseExchangeRateString(row.ratePerUsd),
      ratePerUsdRaw: row.ratePerUsd,
      decimals: row.decimals,
      symbol: row.symbol,
      nameAr: row.currencyNameAr,
      nameEn: row.currencyNameEn,
      isEnabled: row.isEnabled,
    };
  }

  const fallback = getCurrencyDefinition(code);
  return {
    code: fallback.code,
    ratePerUsd: fallback.defaultRatePerUsd,
    ratePerUsdRaw: formatExchangeRateString(fallback.defaultRatePerUsd),
    decimals: fallback.decimals,
    symbol: fallback.symbol,
    nameAr: fallback.nameAr,
    nameEn: fallback.nameEn,
    isEnabled: true,
  };
}

/**
 * Syncs live exchange rates from open.er-api.com (keyless trusted global rate feed).
 * Preserves any Admin manual overrides unless `overwriteManualOverrides` is true.
 */
export async function syncLiveExchangeRatesFromTrustedFeed(options?: {
  admin?: AdminActor;
  overwriteManualOverrides?: boolean;
}): Promise<{ syncedCount: number; skippedManualCount: number; provider: string; syncedAtIso: string }> {
  await ensureWalletExchangeRatesSeeded();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const resp = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      throw new WalletServiceError(
        `تعذّر الاتصال بمصدر أسعار الصرف الموثوق (HTTP ${resp.status}).`,
        502,
        'RATE_SYNC_FAILED'
      );
    }
    const payload = (await resp.json()) as { result?: string; rates?: Record<string, number> };
    if (!payload?.rates || typeof payload.rates !== 'object') {
      throw new WalletServiceError('استجابة مصدر أسعار الصرف غير مكتملة.', 502, 'RATE_SYNC_INVALID');
    }

    const existingRows = await db.select().from(walletExchangeRates);
    const now = new Date();
    let syncedCount = 0;
    let skippedManualCount = 0;

    for (const row of existingRows) {
      if (row.currencyCode === 'USD') continue;
      if (row.isManualOverride && !options?.overwriteManualOverrides) {
        skippedManualCount++;
        continue;
      }
      const nextRate = Number(payload.rates[row.currencyCode]);
      if (Number.isFinite(nextRate) && nextRate > 0) {
        await db
          .update(walletExchangeRates)
          .set({
            ratePerUsd: formatExchangeRateString(nextRate),
            isManualOverride: false,
            source: 'open_er_api',
            lastSyncedAt: now,
            updatedAt: now,
          })
          .where(eq(walletExchangeRates.id, row.id));
        syncedCount++;
      }
    }

    const cfg = await getWalletSystemConfig();
    await saveWalletSystemConfig({
      ...cfg,
      lastRateSyncAtIso: now.toISOString(),
    });

    if (options?.admin) {
      await db.insert(adminLogs).values({
        actorUserId: options.admin.id,
        actorEmail: options.admin.email,
        action: 'WALLET_RATES_SYNCED',
        targetType: 'wallet_exchange_rates',
        targetId: 'open_er_api',
        ipAddress: options.admin.ipAddress || null,
        severity: 'info',
        details: `Synced ${syncedCount} currencies from open.er-api.com (skipped ${skippedManualCount} manual overrides).`,
      });
    }

    return {
      syncedCount,
      skippedManualCount,
      provider: 'open.er-api.com',
      syncedAtIso: now.toISOString(),
    };
  } catch (err) {
    if (err instanceof WalletServiceError) throw err;
    throw new WalletServiceError(
      'تعذّر تحديث أسعار الصرف المباشرة حالياً؛ تستمر المنصة باستخدام آخر أسعار محفوظة.',
      502,
      'RATE_SYNC_NETWORK_ERROR'
    );
  } finally {
    clearTimeout(timer);
  }
}

async function maybeTriggerBackgroundRateSync(): Promise<void> {
  try {
    const cfg = await getWalletSystemConfig();
    if (!cfg.autoSyncRatesEnabled) return;
    const lastMs = cfg.lastRateSyncAtIso ? new Date(cfg.lastRateSyncAtIso).getTime() : 0;
    if (!lastMs || Date.now() - lastMs > AUTO_SYNC_INTERVAL_MS) {
      void syncLiveExchangeRatesFromTrustedFeed().catch(() => {
        // Non-blocking best-effort background refresh
      });
    }
  } catch {
    // Never interrupt wallet loading
  }
}

export async function adminUpdateExchangeRate(
  admin: AdminActor,
  currencyCode: string,
  updates: {
    ratePerUsd?: number;
    isEnabled?: boolean;
    isManualOverride?: boolean;
  }
) {
  await ensureWalletExchangeRatesSeeded();
  const code = normalizeCurrencyCode(currencyCode);
  const [existing] = await db
    .select()
    .from(walletExchangeRates)
    .where(eq(walletExchangeRates.currencyCode, code))
    .limit(1);

  if (!existing) {
    throw new WalletServiceError('العملة المطلوبة غير موجودة في النظام.', 404, 'CURRENCY_NOT_FOUND');
  }
  if (code === 'USD' && updates.isEnabled === false) {
    throw new WalletServiceError('لا يمكن تعطيل عملة الأساس (USD).', 400, 'CANNOT_DISABLE_BASE');
  }

  const now = new Date();
  const nextRate =
    code === 'USD'
      ? '1.000000'
      : updates.ratePerUsd !== undefined && Number.isFinite(updates.ratePerUsd) && updates.ratePerUsd > 0
        ? formatExchangeRateString(updates.ratePerUsd)
        : existing.ratePerUsd;

  const nextManualOverride =
    code === 'USD'
      ? false
      : updates.isManualOverride !== undefined
        ? updates.isManualOverride
        : updates.ratePerUsd !== undefined
          ? true
          : existing.isManualOverride;

  const [updated] = await db
    .update(walletExchangeRates)
    .set({
      ratePerUsd: nextRate,
      isEnabled: updates.isEnabled !== undefined ? updates.isEnabled : existing.isEnabled,
      isManualOverride: nextManualOverride,
      source: nextManualOverride ? 'admin_manual' : existing.source,
      updatedByAdminEmail: admin.email,
      updatedAt: now,
    })
    .where(eq(walletExchangeRates.id, existing.id))
    .returning();

  await db.insert(adminLogs).values({
    actorUserId: admin.id,
    actorEmail: admin.email,
    action: 'WALLET_CURRENCY_UPDATED',
    targetType: 'wallet_exchange_rates',
    targetId: code,
    ipAddress: admin.ipAddress || null,
    severity: 'info',
    details: `Updated ${code}: rate=${updated.ratePerUsd}, enabled=${updated.isEnabled}, manualOverride=${updated.isManualOverride}`,
  });

  return updated;
}

// ============================================================
// 2. USER WALLET CREATION & DISPLAY CURRENCY PREFERENCE
// ============================================================

export async function getOrCreateUserWallet(
  userId: number,
  requestHeaders?: Record<string, string | string[] | undefined>,
  executor: DbExecutor = db
): Promise<typeof userWallets.$inferSelect> {
  const [existing] = await executor
    .select()
    .from(userWallets)
    .where(eq(userWallets.userId, userId))
    .limit(1);

  if (existing) {
    return existing;
  }

  const detected = detectCountryAndCurrencyFromHeaders(requestHeaders || {});
  const now = new Date();

  await executor
    .insert(userWallets)
    .values({
      userId,
      balanceUsdCents: 0,
      totalDepositedUsdCents: 0,
      totalSpentUsdCents: 0,
      totalRewardsUsdCents: 0,
      totalGiftCardsUsdCents: 0,
      preferredCurrency: detected.currencyCode,
      detectedCountryCode: detected.countryCode,
      isFrozen: false,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: userWallets.userId });

  const [created] = await executor
    .select()
    .from(userWallets)
    .where(eq(userWallets.userId, userId))
    .limit(1);

  if (!created) {
    throw new WalletServiceError('تعذّر تهيئة المحفظة الذكية لهذا الحساب.', 500, 'WALLET_INIT_FAILED');
  }
  return created;
}

export async function updateUserPreferredCurrency(userId: number, rawCurrencyCode: string) {
  await ensureWalletExchangeRatesSeeded();
  const code = normalizeCurrencyCode(rawCurrencyCode);
  const [rateRow] = await db
    .select()
    .from(walletExchangeRates)
    .where(and(eq(walletExchangeRates.currencyCode, code), eq(walletExchangeRates.isEnabled, true)))
    .limit(1);

  if (!rateRow) {
    throw new WalletServiceError('العملة المختارة غير مفعّلة حالياً.', 400, 'CURRENCY_DISABLED');
  }

  const wallet = await getOrCreateUserWallet(userId);
  // STRICT INVARIANT: Only updates display currency (`preferredCurrency`) — NEVER touches balanceUsdCents!
  const [updated] = await db
    .update(userWallets)
    .set({
      preferredCurrency: code,
      updatedAt: new Date(),
    })
    .where(eq(userWallets.id, wallet.id))
    .returning();

  return {
    wallet: updated,
    currency: {
      code: rateRow.currencyCode,
      nameAr: rateRow.currencyNameAr,
      nameEn: rateRow.currencyNameEn,
      symbol: rateRow.symbol,
      decimals: rateRow.decimals,
      ratePerUsd: parseExchangeRateString(rateRow.ratePerUsd),
    },
  };
}

// ============================================================
// 3. ATOMIC CENTRAL LEDGER ENGINE (IMMUTABLE, IDEMPOTENT, NON-NEGATIVE)
// ============================================================

interface AtomicWalletMutationParams {
  userId: number;
  direction: WalletTxDirection;
  txType: WalletTxType;
  amountUsdCents: number;
  originalAmount: string;
  originalCurrency: string;
  exchangeRateUsed: string;
  source: string;
  descriptionAr: string;
  descriptionEn: string;
  idempotencyKey?: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  reversalOfLedgerId?: number | null;
  adminActor?: AdminActor | null;
  metadata?: Record<string, unknown>;
  allowWhileFrozen?: boolean;
  /** Which lifetime counter on user_wallets should be incremented */
  counterBucket?: 'deposit' | 'spent' | 'reward' | 'gift_card' | 'none';
}

export async function applyAtomicWalletMutationInTx(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  params: AtomicWalletMutationParams
): Promise<{
  wallet: typeof userWallets.$inferSelect;
  ledgerEntry: typeof walletLedger.$inferSelect;
  idempotentReplay: boolean;
}> {
  if (!Number.isInteger(params.amountUsdCents) || params.amountUsdCents <= 0) {
    throw new WalletServiceError('قيمة العملية المالية يجب أن تكون أكبر من صفر.', 400, 'INVALID_AMOUNT');
  }

  const wallet = await getOrCreateUserWallet(params.userId, undefined, tx);

  // 1. Idempotency check (prevents duplicate transactions on retries or double-clicks)
  if (params.idempotencyKey && params.idempotencyKey.trim()) {
    const [existingLedger] = await tx
      .select()
      .from(walletLedger)
      .where(eq(walletLedger.idempotencyKey, params.idempotencyKey.trim()))
      .limit(1);
    if (existingLedger) {
      return { wallet, ledgerEntry: existingLedger, idempotentReplay: true };
    }
  }

  if (wallet.isFrozen && !params.allowWhileFrozen && params.direction === 'debit') {
    throw new WalletServiceError(
      'محفظتك مجمّدة مؤقتاً من قِبل الإدارة المالية. يرجى التواصل مع الدعم الفني.',
      403,
      'WALLET_FROZEN'
    );
  }

  const now = new Date();
  const bucket = params.counterBucket ?? 'none';

  let updatedWallet: typeof userWallets.$inferSelect | undefined;
  let balanceBeforeUsdCents = 0;
  let balanceAfterUsdCents = 0;

  if (params.direction === 'credit') {
    const setFields: Record<string, unknown> = {
      balanceUsdCents: sql`${userWallets.balanceUsdCents} + ${params.amountUsdCents}`,
      updatedAt: now,
    };
    if (bucket === 'deposit') {
      setFields.totalDepositedUsdCents = sql`${userWallets.totalDepositedUsdCents} + ${params.amountUsdCents}`;
    } else if (bucket === 'reward') {
      setFields.totalRewardsUsdCents = sql`${userWallets.totalRewardsUsdCents} + ${params.amountUsdCents}`;
    } else if (bucket === 'gift_card') {
      setFields.totalGiftCardsUsdCents = sql`${userWallets.totalGiftCardsUsdCents} + ${params.amountUsdCents}`;
    }

    const [row] = await tx
      .update(userWallets)
      .set(setFields)
      .where(eq(userWallets.id, wallet.id))
      .returning();

    updatedWallet = row;
    balanceAfterUsdCents = row.balanceUsdCents;
    balanceBeforeUsdCents = row.balanceUsdCents - params.amountUsdCents;
  } else {
    // ATOMIC NON-NEGATIVE GUARD: Balance can NEVER go negative even under concurrent requests!
    const setFields: Record<string, unknown> = {
      balanceUsdCents: sql`${userWallets.balanceUsdCents} - ${params.amountUsdCents}`,
      updatedAt: now,
    };
    if (bucket === 'spent') {
      setFields.totalSpentUsdCents = sql`${userWallets.totalSpentUsdCents} + ${params.amountUsdCents}`;
    }

    const [row] = await tx
      .update(userWallets)
      .set(setFields)
      .where(
        and(
          eq(userWallets.id, wallet.id),
          gte(userWallets.balanceUsdCents, params.amountUsdCents)
        )
      )
      .returning();

    if (!row) {
      const [freshWallet] = await tx
        .select()
        .from(userWallets)
        .where(eq(userWallets.id, wallet.id))
        .limit(1);
      const currentBalance = freshWallet?.balanceUsdCents ?? 0;
      throw new WalletServiceError(
        'رصيد محفظتك الحالي غير كافٍ لإتمام هذه العملية.',
        400,
        'INSUFFICIENT_BALANCE',
        {
          currentBalanceUsdCents: currentBalance,
          requiredUsdCents: params.amountUsdCents,
          shortfallUsdCents: Math.max(0, params.amountUsdCents - currentBalance),
        }
      );
    }

    updatedWallet = row;
    balanceAfterUsdCents = row.balanceUsdCents;
    balanceBeforeUsdCents = row.balanceUsdCents + params.amountUsdCents;
  }

  const invariant = verifyLedgerEntryInvariant({
    direction: params.direction,
    amountUsdCents: params.amountUsdCents,
    balanceBeforeUsdCents,
    balanceAfterUsdCents,
  });

  if (!invariant.valid) {
    throw new WalletServiceError(
      `فشل التحقق المحاسبي للعملية: ${invariant.reason}`,
      500,
      'LEDGER_INVARIANT_VIOLATION'
    );
  }

  const txReference = generateLedgerTxReference(crypto.randomBytes(4).toString('hex'), now);

  const [ledgerEntry] = await tx
    .insert(walletLedger)
    .values({
      txReference,
      idempotencyKey: params.idempotencyKey ? params.idempotencyKey.trim() : null,
      walletId: updatedWallet.id,
      userId: params.userId,
      txType: params.txType,
      direction: params.direction,
      amountUsdCents: params.amountUsdCents,
      originalAmount: params.originalAmount,
      originalCurrency: normalizeCurrencyCode(params.originalCurrency),
      exchangeRateUsed: params.exchangeRateUsed,
      balanceBeforeUsdCents,
      balanceAfterUsdCents,
      status: 'completed',
      source: params.source,
      relatedEntityType: params.relatedEntityType ?? null,
      relatedEntityId: params.relatedEntityId ?? null,
      reversalOfLedgerId: params.reversalOfLedgerId ?? null,
      adminActorId: params.adminActor?.id ?? null,
      adminActorEmail: params.adminActor?.email ?? null,
      descriptionAr: params.descriptionAr,
      descriptionEn: params.descriptionEn,
      metadataJson: params.metadata ? JSON.stringify(params.metadata) : null,
      createdAt: now,
    })
    .returning();

  return {
    wallet: updatedWallet,
    ledgerEntry,
    idempotentReplay: false,
  };
}

// ============================================================
// 4. USER WALLET OVERVIEW (DASHBOARD DATA)
// ============================================================

export async function getWalletOverviewForUser(
  userId: number,
  requestHeaders?: Record<string, string | string[] | undefined>
) {
  await ensureWalletExchangeRatesSeeded();
  void maybeTriggerBackgroundRateSync();

  const [wallet, currencies, config] = await Promise.all([
    getOrCreateUserWallet(userId, requestHeaders),
    listWalletCurrencies({ includeDisabled: false }),
    getWalletSystemConfig(),
  ]);

  const activeCurrency =
    currencies.find((c) => c.code === wallet.preferredCurrency) ||
    currencies.find((c) => c.code === 'USD') ||
    currencies[0];

  const [
    transactions,
    depositRequests,
    giftCardRedemptions,
    purchasedSubscriptions,
    activeRewardCampaigns,
    userRewardClaims,
  ] = await Promise.all([
    db
      .select()
      .from(walletLedger)
      .where(eq(walletLedger.userId, userId))
      .orderBy(desc(walletLedger.createdAt), desc(walletLedger.id))
      .limit(100),
    db
      .select()
      .from(walletDepositRequests)
      .where(eq(walletDepositRequests.userId, userId))
      .orderBy(desc(walletDepositRequests.createdAt), desc(walletDepositRequests.id))
      .limit(50),
    db
      .select()
      .from(walletGiftCardRedemptions)
      .where(eq(walletGiftCardRedemptions.userId, userId))
      .orderBy(desc(walletGiftCardRedemptions.redeemedAt))
      .limit(50),
    db
      .select()
      .from(userSubscriptions)
      .where(
        and(
          eq(userSubscriptions.userId, userId),
          inArray(userSubscriptions.source, ['wallet', 'promo_gift_card'])
        )
      )
      .orderBy(desc(userSubscriptions.createdAt))
      .limit(30),
    db
      .select()
      .from(walletRewardCampaigns)
      .where(eq(walletRewardCampaigns.isActive, true))
      .orderBy(desc(walletRewardCampaigns.createdAt))
      .limit(30),
    db
      .select()
      .from(walletRewardClaims)
      .where(eq(walletRewardClaims.userId, userId))
      .orderBy(desc(walletRewardClaims.createdAt))
      .limit(50),
  ]);

  // Build 14-day user cashflow chart series (credits vs debits in USD cents)
  const dailyMap = new Map<string, { date: string; creditsUsdCents: number; debitsUsdCents: number }>();
  const todayUtc = new Date();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.UTC(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth(), todayUtc.getUTCDate() - i));
    const key = d.toISOString().slice(0, 10);
    dailyMap.set(key, { date: key, creditsUsdCents: 0, debitsUsdCents: 0 });
  }
  for (const tx of transactions) {
    const key = new Date(tx.createdAt).toISOString().slice(0, 10);
    const bucket = dailyMap.get(key);
    if (bucket) {
      if (tx.direction === 'credit') bucket.creditsUsdCents += tx.amountUsdCents;
      else bucket.debitsUsdCents += tx.amountUsdCents;
    }
  }

  const claimsCountByCampaign = new Map<number, number>();
  for (const claim of userRewardClaims) {
    if (claim.status !== 'rejected') {
      claimsCountByCampaign.set(claim.campaignId, (claimsCountByCampaign.get(claim.campaignId) ?? 0) + 1);
    }
  }

  const nowMs = Date.now();
  const visibleCampaigns = activeRewardCampaigns
    .filter((c) => !c.expiresAt || new Date(c.expiresAt).getTime() > nowMs)
    .map((c) => ({
      ...c,
      userClaimsCount: claimsCountByCampaign.get(c.id) ?? 0,
      remainingGlobalClaims: Math.max(0, c.maxTotalClaims - c.claimedCount),
    }));

  return {
    wallet: {
      id: wallet.id,
      userId: wallet.userId,
      balanceUsdCents: wallet.balanceUsdCents,
      totalDepositedUsdCents: wallet.totalDepositedUsdCents,
      totalSpentUsdCents: wallet.totalSpentUsdCents,
      totalRewardsUsdCents: wallet.totalRewardsUsdCents,
      totalGiftCardsUsdCents: wallet.totalGiftCardsUsdCents,
      preferredCurrency: activeCurrency.code,
      detectedCountryCode: wallet.detectedCountryCode,
      isFrozen: wallet.isFrozen,
      displayBalance: convertUsdCentsToDisplay(
        wallet.balanceUsdCents,
        activeCurrency.ratePerUsd,
        activeCurrency.decimals
      ),
      displayFormattedBalance: formatWalletMoney({
        usdCents: wallet.balanceUsdCents,
        currencyCode: activeCurrency.code,
        ratePerUsd: activeCurrency.ratePerUsd,
        decimals: activeCurrency.decimals,
        symbol: activeCurrency.symbol,
        isArabic: true,
      }),
    },
    activeCurrency,
    currencies,
    config: {
      tiktokHandle: config.tiktokHandle,
      tiktokProfileUrl: config.tiktokProfileUrl,
      depositInstructionsAr: config.depositInstructionsAr,
      depositInstructionsEn: config.depositInstructionsEn,
      minDepositUsdCents: config.minDepositUsdCents,
      maxDepositUsdCents: config.maxDepositUsdCents,
      lastRateSyncAtIso: config.lastRateSyncAtIso,
    },
    cashflow14d: Array.from(dailyMap.values()),
    transactions,
    depositRequests: depositRequests.map((d) => ({
      ...d,
      hasProofImage: Boolean(d.proofImageDataUrl),
      proofImageDataUrl: undefined,
    })),
    giftCardRedemptions,
    purchasedSubscriptions,
    rewardCampaigns: visibleCampaigns,
    rewardClaims: userRewardClaims,
  };
}

// ============================================================
// 5. TIKTOK DEPOSIT REQUESTS (NEVER CREDITS BEFORE ADMIN APPROVAL)
// ============================================================

export async function createDepositRequestForUser(
  userId: number,
  params: { amount: number; currency: string }
) {
  await ensureWalletExchangeRatesSeeded();
  const [config, rateRec] = await Promise.all([
    getWalletSystemConfig(),
    getCurrencyRateRecord(params.currency),
  ]);

  if (!rateRec.isEnabled) {
    throw new WalletServiceError('العملة المحددة غير مفعّلة للإيداع حالياً.', 400, 'CURRENCY_DISABLED');
  }

  const amountUsdCents = convertLocalAmountToUsdCents(params.amount, rateRec.ratePerUsd);
  if (amountUsdCents < config.minDepositUsdCents) {
    throw new WalletServiceError(
      `الحد الأدنى للإيداع هو $${(config.minDepositUsdCents / 100).toFixed(2)} USD.`,
      400,
      'DEPOSIT_BELOW_MIN'
    );
  }
  if (amountUsdCents > config.maxDepositUsdCents) {
    throw new WalletServiceError(
      `الحد الأقصى للطلب الواحد هو $${(config.maxDepositUsdCents / 100).toFixed(2)} USD.`,
      400,
      'DEPOSIT_ABOVE_MAX'
    );
  }

  await getOrCreateUserWallet(userId);
  const now = new Date();
  const referenceCode = generateDepositReferenceCode(crypto.randomBytes(3).toString('hex'), now);

  // IMPORTANT: Status starts as 'pending' — NEVER credits balance here!
  const [created] = await db
    .insert(walletDepositRequests)
    .values({
      referenceCode,
      userId,
      requestedAmount: Number(params.amount).toFixed(rateRec.decimals),
      currency: rateRec.code,
      exchangeRateSnapshot: rateRec.ratePerUsdRaw,
      amountUsdCents,
      tiktokHandle: config.tiktokHandle,
      tiktokProfileUrl: config.tiktokProfileUrl,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return {
    deposit: created,
    instructionsAr: config.depositInstructionsAr,
    instructionsEn: config.depositInstructionsEn,
  };
}

export async function submitDepositProofForUser(
  userId: number,
  depositId: number,
  params: {
    proofReference?: string | null;
    proofNote?: string | null;
    proofImageDataUrl?: string | null;
  }
) {
  const [existing] = await db
    .select()
    .from(walletDepositRequests)
    .where(and(eq(walletDepositRequests.id, depositId), eq(walletDepositRequests.userId, userId)))
    .limit(1);

  if (!existing) {
    throw new WalletServiceError('طلب الإيداع غير موجود أو لا يخص هذا الحساب.', 404, 'DEPOSIT_NOT_FOUND');
  }

  if (existing.status !== 'pending' && existing.status !== 'proof_submitted') {
    throw new WalletServiceError(
      'لا يمكن تعديل إثبات الدفع لطلب تمت مراجعته أو إلغاؤه مسبقاً.',
      400,
      'DEPOSIT_LOCKED'
    );
  }

  const ref = String(params.proofReference || '').trim().slice(0, 140) || null;
  const note = String(params.proofNote || '').trim().slice(0, 800) || null;
  const imgValidation = validateProofImageDataUrl(params.proofImageDataUrl);
  if (!imgValidation.valid) {
    throw new WalletServiceError(
      imgValidation.errorAr || 'صورة الإثبات غير صالحة.',
      400,
      'INVALID_PROOF_IMAGE'
    );
  }

  if (!ref && !note && !imgValidation.sanitized) {
    throw new WalletServiceError(
      'يرجى إدخال مرجع التحويل أو ملاحظة أو إرفاق صورة إثبات الدفع.',
      400,
      'PROOF_REQUIRED'
    );
  }

  const now = new Date();
  // IMPORTANT: Only transitions to 'proof_submitted' — NEVER credits balance!
  const [updated] = await db
    .update(walletDepositRequests)
    .set({
      status: 'proof_submitted',
      proofReference: ref,
      proofNote: note,
      proofImageDataUrl: imgValidation.sanitized ?? existing.proofImageDataUrl,
      proofSubmittedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(walletDepositRequests.id, existing.id),
        inArray(walletDepositRequests.status, ['pending', 'proof_submitted'])
      )
    )
    .returning();

  return {
    ...updated,
    hasProofImage: Boolean(updated.proofImageDataUrl),
    proofImageDataUrl: undefined,
  };
}

export async function cancelDepositRequestForUser(userId: number, depositId: number) {
  const [updated] = await db
    .update(walletDepositRequests)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(
      and(
        eq(walletDepositRequests.id, depositId),
        eq(walletDepositRequests.userId, userId),
        inArray(walletDepositRequests.status, ['pending', 'proof_submitted'])
      )
    )
    .returning();

  if (!updated) {
    throw new WalletServiceError('تعذّر إلغاء طلب الإيداع (قد يكون مغلقاً مسبقاً).', 400, 'DEPOSIT_CANCEL_FAILED');
  }
  return updated;
}

export async function adminReviewDepositRequest(
  admin: AdminActor,
  depositId: number,
  params: { action: 'approve' | 'reject'; rejectionReason?: string | null }
) {
  const now = new Date();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(walletDepositRequests)
      .where(eq(walletDepositRequests.id, depositId))
      .limit(1);

    if (!existing) {
      throw new WalletServiceError('طلب الإيداع غير موجود.', 404, 'DEPOSIT_NOT_FOUND');
    }

    if (existing.status === 'approved') {
      throw new WalletServiceError(
        'تمت الموافقة على طلب الإيداع هذا وإضافة الرصيد مسبقاً ولا يمكن اعتماده مرتين.',
        409,
        'DEPOSIT_ALREADY_APPROVED'
      );
    }

    if (existing.status === 'rejected' || existing.status === 'cancelled') {
      throw new WalletServiceError(
        'طلب الإيداع مغلق (مرفوض أو ملغي) ولا يمكن تغييره.',
        400,
        'DEPOSIT_CLOSED'
      );
    }

    if (params.action === 'reject') {
      const reason =
        String(params.rejectionReason || '').trim().slice(0, 500) ||
        'تعذّر التحقق من إثبات التحويل المرسل.';

      const [rejected] = await tx
        .update(walletDepositRequests)
        .set({
          status: 'rejected',
          reviewedByAdminId: admin.id,
          reviewedByAdminEmail: admin.email,
          reviewedAt: now,
          rejectionReason: reason,
          updatedAt: now,
        })
        .where(
          and(
            eq(walletDepositRequests.id, existing.id),
            inArray(walletDepositRequests.status, ['pending', 'proof_submitted'])
          )
        )
        .returning();

      if (!rejected) {
        throw new WalletServiceError('تمت معالجة هذا الطلب مسبقاً.', 409, 'DEPOSIT_CONFLICT');
      }

      await tx.insert(userNotifications).values({
        userId: existing.userId,
        type: 'wallet_deposit_rejected',
        titleAr: `تم رفض طلب الإيداع ${existing.referenceCode}`,
        bodyAr: `لم يتم اعتماد طلب إيداع بمبلغ ${existing.requestedAmount} ${existing.currency}. السبب: ${reason}`,
        metadataJson: JSON.stringify({
          depositId: existing.id,
          referenceCode: existing.referenceCode,
          reason,
        }),
        isRead: false,
        createdAt: now,
      });

      await tx.insert(adminLogs).values({
        actorUserId: admin.id,
        actorEmail: admin.email,
        action: 'WALLET_DEPOSIT_REJECTED',
        targetType: 'wallet_deposit_request',
        targetId: existing.referenceCode,
        ipAddress: admin.ipAddress || null,
        severity: 'info',
        details: `Rejected deposit ${existing.referenceCode} (${existing.requestedAmount} ${existing.currency}): ${reason}`,
      });

      return { deposit: rejected, ledgerEntry: null, wallet: null };
    }

    // APPROVE — atomic conditional lock + atomic credit + immutable ledger!
    const [claimed] = await tx
      .update(walletDepositRequests)
      .set({
        status: 'approved',
        reviewedByAdminId: admin.id,
        reviewedByAdminEmail: admin.email,
        reviewedAt: now,
        rejectionReason: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(walletDepositRequests.id, existing.id),
          inArray(walletDepositRequests.status, ['pending', 'proof_submitted']),
          sql`${walletDepositRequests.approvedLedgerId} IS NULL`
        )
      )
      .returning();

    if (!claimed) {
      throw new WalletServiceError(
        'تمت معالجة هذا الطلب مسبقاً من قِبل عملية متزامنة.',
        409,
        'DEPOSIT_ALREADY_PROCESSED'
      );
    }

    const mutation = await applyAtomicWalletMutationInTx(tx, {
      userId: existing.userId,
      direction: 'credit',
      txType: 'deposit',
      amountUsdCents: existing.amountUsdCents,
      originalAmount: existing.requestedAmount,
      originalCurrency: existing.currency,
      exchangeRateUsed: existing.exchangeRateSnapshot,
      source: 'tiktok_deposit',
      idempotencyKey: `deposit_approve_${existing.id}`,
      relatedEntityType: 'wallet_deposit_request',
      relatedEntityId: existing.referenceCode,
      adminActor: admin,
      counterBucket: 'deposit',
      descriptionAr: `إيداع رصيد معتمد عبر TikTok (${existing.referenceCode})`,
      descriptionEn: `Approved TikTok deposit (${existing.referenceCode})`,
      metadata: {
        depositId: existing.id,
        referenceCode: existing.referenceCode,
        proofReference: existing.proofReference,
      },
    });

    const [finalDeposit] = await tx
      .update(walletDepositRequests)
      .set({
        approvedLedgerId: mutation.ledgerEntry.id,
        updatedAt: now,
      })
      .where(eq(walletDepositRequests.id, existing.id))
      .returning();

    await tx.insert(userNotifications).values({
      userId: existing.userId,
      type: 'wallet_deposit_approved',
      titleAr: `تمت إضافة رصيد إلى محفظتك (${existing.referenceCode})`,
      bodyAr: `تم اعتماد طلب الإيداع بمبلغ ${existing.requestedAmount} ${existing.currency} ($${(existing.amountUsdCents / 100).toFixed(2)} USD) وإضافته إلى رصيد محفظتك بنجاح.`,
      metadataJson: JSON.stringify({
        depositId: existing.id,
        referenceCode: existing.referenceCode,
        txReference: mutation.ledgerEntry.txReference,
        amountUsdCents: existing.amountUsdCents,
      }),
      isRead: false,
      createdAt: now,
    });

    await tx.insert(adminLogs).values({
      actorUserId: admin.id,
      actorEmail: admin.email,
      action: 'WALLET_DEPOSIT_APPROVED',
      targetType: 'wallet_deposit_request',
      targetId: existing.referenceCode,
      ipAddress: admin.ipAddress || null,
      severity: 'info',
      details: `Approved deposit ${existing.referenceCode} for user #${existing.userId}: $${(existing.amountUsdCents / 100).toFixed(2)} USD (${existing.requestedAmount} ${existing.currency})`,
    });

    return {
      deposit: finalDeposit,
      ledgerEntry: mutation.ledgerEntry,
      wallet: mutation.wallet,
    };
  });
}

// ============================================================
// 6. DABERHA GIFT CARDS & PROMOTIONAL GIFT CARDS
// ============================================================

export async function adminCreateGiftCards(
  admin: AdminActor,
  params: {
    count: number;
    cardCategory: GiftCardCategory;
    rewardType: GiftCardRewardType;
    valueAmount?: number;
    currency?: string;
    subscriptionTier?: PaidTierKey | null;
    subscriptionDurationDays?: number | null;
    maxRedemptions?: number;
    expiresAt?: string | null;
    campaignLabel?: string | null;
  }
) {
  await ensureWalletExchangeRatesSeeded();

  const count = Math.max(1, Math.min(200, Math.floor(params.count || 1)));
  const maxRedemptions = Math.max(1, Math.min(10_000, Math.floor(params.maxRedemptions || 1)));
  const category: GiftCardCategory = params.cardCategory === 'promo' ? 'promo' : 'gift';
  const rewardType: GiftCardRewardType = params.rewardType === 'subscription' ? 'subscription' : 'balance';

  let valueAmountStr = '0';
  let currencyCode = 'USD';
  let valueUsdCents = 0;
  let subTier: PaidTierKey | null = null;
  let subDays: number | null = null;

  if (rewardType === 'balance') {
    const rateRec = await getCurrencyRateRecord(params.currency || 'USD');
    const numericVal = Number(params.valueAmount || 0);
    valueUsdCents = convertLocalAmountToUsdCents(numericVal, rateRec.ratePerUsd);
    if (valueUsdCents <= 0) {
      throw new WalletServiceError(
        'يرجى تحديد قيمة صالحة أكبر من صفر لبطاقة الرصيد.',
        400,
        'INVALID_CARD_VALUE'
      );
    }
    currencyCode = rateRec.code;
    valueAmountStr = numericVal.toFixed(rateRec.decimals);
  } else {
    if (!params.subscriptionTier || !isPaidTierKey(params.subscriptionTier)) {
      throw new WalletServiceError(
        'يرجى اختيار باقة اشتراك صالحة للبطاقة الترويجية (Basic أو Pro أو Ultra).',
        400,
        'INVALID_SUBSCRIPTION_TIER'
      );
    }
    subTier = params.subscriptionTier;
    subDays = Math.max(1, Math.min(3650, Math.floor(Number(params.subscriptionDurationDays) || 30)));
    currencyCode = 'USD';
    valueAmountStr = '0';
    valueUsdCents = 0;
  }

  let expiresAtDate: Date | null = null;
  if (params.expiresAt && params.expiresAt.trim()) {
    const parsed = new Date(params.expiresAt);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
      throw new WalletServiceError(
        'تاريخ انتهاء البطاقة يجب أن يكون تاريخاً مستقبلياً صالحاً.',
        400,
        'INVALID_EXPIRY'
      );
    }
    expiresAtDate = parsed;
  }

  const now = new Date();
  const batchCode = `BATCH-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const label = String(params.campaignLabel || '').trim().slice(0, 140) || null;

  const generatedCodes = new Set<string>();
  while (generatedCodes.size < count) {
    generatedCodes.add(generateGiftCardCode(category, (size) => crypto.randomBytes(size)));
  }

  const createdCards = await db.transaction(async (tx) => {
    const inserted = [];
    for (const code of generatedCodes) {
      const [row] = await tx
        .insert(walletGiftCards)
        .values({
          code,
          batchCode,
          cardCategory: category,
          rewardType,
          valueAmount: valueAmountStr,
          currency: currencyCode,
          valueUsdCents,
          subscriptionTier: subTier,
          subscriptionDurationDays: subDays,
          maxRedemptions,
          redeemedCount: 0,
          isActive: true,
          expiresAt: expiresAtDate,
          campaignLabel: label,
          createdByAdminId: admin.id,
          createdByAdminEmail: admin.email,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      inserted.push(row);
    }

    await tx.insert(adminLogs).values({
      actorUserId: admin.id,
      actorEmail: admin.email,
      action: 'WALLET_GIFT_CARDS_CREATED',
      targetType: 'wallet_gift_cards',
      targetId: batchCode,
      ipAddress: admin.ipAddress || null,
      severity: 'info',
      details: `Created ${inserted.length} ${category}/${rewardType} cards (${batchCode}) ${
        rewardType === 'balance' ? `${valueAmountStr} ${currencyCode}` : `${subTier} ${subDays}d`
      }`,
    });

    return inserted;
  });

  return { batchCode, cards: createdCards };
}

export async function adminToggleGiftCard(admin: AdminActor, cardId: number, isActive: boolean) {
  const [updated] = await db
    .update(walletGiftCards)
    .set({ isActive, updatedAt: new Date() })
    .where(eq(walletGiftCards.id, cardId))
    .returning();

  if (!updated) {
    throw new WalletServiceError('البطاقة غير موجودة.', 404, 'GIFT_CARD_NOT_FOUND');
  }

  await db.insert(adminLogs).values({
    actorUserId: admin.id,
    actorEmail: admin.email,
    action: isActive ? 'WALLET_GIFT_CARD_ENABLED' : 'WALLET_GIFT_CARD_DISABLED',
    targetType: 'wallet_gift_card',
    targetId: updated.code,
    ipAddress: admin.ipAddress || null,
    severity: 'info',
    details: `Set card ${updated.code} active=${isActive}`,
  });

  return updated;
}

export async function redeemGiftCardForUser(userId: number, rawCode: string) {
  await ensureWalletExchangeRatesSeeded();
  const normalizedCode = normalizeGiftCardCode(rawCode);
  if (!isValidGiftCardCodeFormat(normalizedCode)) {
    throw new WalletServiceError('صيغة كود بطاقة الهدية غير صالحة.', 400, 'INVALID_GIFT_CARD_FORMAT');
  }

  const now = new Date();
  let shouldInvalidateEntitlements = false;

  const result = await db.transaction(async (tx) => {
    const [card] = await tx
      .select()
      .from(walletGiftCards)
      .where(eq(walletGiftCards.code, normalizedCode))
      .limit(1);

    if (!card) {
      throw new WalletServiceError('كود بطاقة الهدية غير صحيح أو غير موجود.', 404, 'GIFT_CARD_NOT_FOUND');
    }

    if (!card.isActive) {
      throw new WalletServiceError('تم تعطيل هذه البطاقة من قِبل الإدارة.', 400, 'GIFT_CARD_DISABLED');
    }

    if (card.expiresAt && new Date(card.expiresAt).getTime() <= now.getTime()) {
      throw new WalletServiceError('انتهت صلاحية بطاقة الهدية هذه.', 400, 'GIFT_CARD_EXPIRED');
    }

    if (card.redeemedCount >= card.maxRedemptions) {
      throw new WalletServiceError(
        'تم استهلاك هذه البطاقة بالكامل مسبقاً ولا يمكن استخدامها مرة أخرى.',
        409,
        'GIFT_CARD_EXHAUSTED'
      );
    }

    // Check duplicate redemption by the same user
    const [existingRedemption] = await tx
      .select()
      .from(walletGiftCardRedemptions)
      .where(
        and(
          eq(walletGiftCardRedemptions.giftCardId, card.id),
          eq(walletGiftCardRedemptions.userId, userId)
        )
      )
      .limit(1);

    if (existingRedemption) {
      throw new WalletServiceError(
        'لقد قمت باسترداد هذه البطاقة مسبقاً على حسابك.',
        409,
        'GIFT_CARD_ALREADY_REDEEMED_BY_USER'
      );
    }

    // If this gift card was issued for a Daily Streak Reward request, enforce strict beneficiary ownership
    const [linkedStreakReq] = await tx
      .select()
      .from(dailyStreakRewardRequests)
      .where(eq(dailyStreakRewardRequests.giftCardId, card.id))
      .limit(1);

    if (linkedStreakReq && linkedStreakReq.userId !== userId) {
      throw new WalletServiceError(
        'بطاقة هدية مكافأة الدخول اليومي هذه مخصصة لصاحب الطلب الأصلي فقط ولا يمكن استردادها في حساب آخر.',
        403,
        'STREAK_GIFT_CARD_USER_MISMATCH'
      );
    }

    // ATOMIC CLAIM: ensures concurrent redemption requests can NEVER exceed maxRedemptions!
    const [claimedCard] = await tx
      .update(walletGiftCards)
      .set({
        redeemedCount: sql`${walletGiftCards.redeemedCount} + 1`,
        updatedAt: now,
      })
      .where(
        and(
          eq(walletGiftCards.id, card.id),
          eq(walletGiftCards.isActive, true),
          lt(walletGiftCards.redeemedCount, walletGiftCards.maxRedemptions)
        )
      )
      .returning();

    if (!claimedCard) {
      throw new WalletServiceError(
        'تم استهلاك هذه البطاقة للتو ولا يمكن استردادها مرة أخرى.',
        409,
        'GIFT_CARD_CONFLICT'
      );
    }

    const rateRec = await getCurrencyRateRecord(card.currency, tx);

    if (card.rewardType === 'balance') {
      const mutation = await applyAtomicWalletMutationInTx(tx, {
        userId,
        direction: 'credit',
        txType: card.cardCategory === 'promo' ? 'promo_gift' : 'gift_card',
        amountUsdCents: card.valueUsdCents,
        originalAmount: card.valueAmount,
        originalCurrency: card.currency,
        exchangeRateUsed: rateRec.ratePerUsdRaw,
        source: card.cardCategory === 'promo' ? 'promo_card' : 'gift_card',
        idempotencyKey: `gift_card_${card.id}_user_${userId}`,
        relatedEntityType: 'wallet_gift_card',
        relatedEntityId: card.code,
        counterBucket: 'gift_card',
        descriptionAr:
          card.cardCategory === 'promo'
            ? `استرداد بطاقة هدية ترويجية (${card.code})`
            : `استرداد بطاقة هدية DABERHA (${card.code})`,
        descriptionEn:
          card.cardCategory === 'promo'
            ? `Redeemed promotional gift card (${card.code})`
            : `Redeemed DABERHA gift card (${card.code})`,
        metadata: {
          giftCardId: card.id,
          code: card.code,
          campaignLabel: card.campaignLabel,
        },
      });

      const [redemption] = await tx
        .insert(walletGiftCardRedemptions)
        .values({
          giftCardId: card.id,
          userId,
          codeSnapshot: card.code,
          rewardType: 'balance',
          creditedUsdCents: card.valueUsdCents,
          originalAmount: card.valueAmount,
          originalCurrency: card.currency,
          exchangeRateUsed: rateRec.ratePerUsdRaw,
          ledgerId: mutation.ledgerEntry.id,
          redeemedAt: now,
        })
        .returning();

      await tx.insert(userNotifications).values({
        userId,
        type: 'wallet_gift_card_redeemed',
        titleAr: 'تمت إضافة رصيد بطاقة الهدية إلى محفظتك',
        bodyAr: `تم استرداد البطاقة ${card.code} بنجاح وإضافة ${card.valueAmount} ${card.currency} ($${(card.valueUsdCents / 100).toFixed(2)} USD) إلى رصيدك.`,
        metadataJson: JSON.stringify({
          code: card.code,
          txReference: mutation.ledgerEntry.txReference,
          creditedUsdCents: card.valueUsdCents,
        }),
        isRead: false,
        createdAt: now,
      });

      if (linkedStreakReq && linkedStreakReq.status === 'gift_code_issued') {
        await tx
          .update(dailyStreakRewardRequests)
          .set({
            status: 'redeemed',
            redeemedAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(dailyStreakRewardRequests.id, linkedStreakReq.id),
              eq(dailyStreakRewardRequests.status, 'gift_code_issued')
            )
          );

        const [redeemer] = await tx
          .select({ email: users.email })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);

        await tx.insert(dailyStreakAuditLogs).values({
          eventType: 'GIFT_CARD_REDEEMED',
          requestId: linkedStreakReq.id,
          targetUserId: userId,
          actorUserId: userId,
          actorEmail: redeemer?.email || null,
          actorRole: 'user',
          summary: `User redeemed Daily Streak gift card ${card.code} for request ${linkedStreakReq.referenceId} (+$${(card.valueUsdCents / 100).toFixed(2)} USD via ledger ${mutation.ledgerEntry.txReference}).`,
          metadataJson: JSON.stringify({
            referenceId: linkedStreakReq.referenceId,
            giftCardId: card.id,
            code: card.code,
            ledgerId: mutation.ledgerEntry.id,
            txReference: mutation.ledgerEntry.txReference,
            creditedUsdCents: card.valueUsdCents,
          }),
          createdAt: now,
        });
      }

      return {
        rewardType: 'balance' as const,
        redemption,
        wallet: mutation.wallet,
        ledgerEntry: mutation.ledgerEntry,
        subscription: null,
      };
    }

    // DIRECT SUBSCRIPTION PROMO CARD (e.g., Pro 1 Month)
    const targetTier = normalizeTierKey(card.subscriptionTier);
    if (targetTier === 'free') {
      throw new WalletServiceError('إعداد باقة البطاقة الترويجية غير صالح.', 400, 'INVALID_CARD_TIER');
    }
    const durationDays = Math.max(1, card.subscriptionDurationDays || 30);

    const [currentSub] = await tx
      .select()
      .from(userSubscriptions)
      .where(and(eq(userSubscriptions.userId, userId), eq(userSubscriptions.status, 'active')))
      .orderBy(desc(userSubscriptions.expiresAt))
      .limit(1);

    const period = calculateSubscriptionPeriod({
      currentPlanTier: currentSub?.planTier,
      currentExpiresAt: currentSub?.expiresAt,
      newPlanTier: targetTier,
      durationDays,
      now,
    });

    if (currentSub) {
      await tx
        .update(userSubscriptions)
        .set({ status: 'expired', updatedAt: now })
        .where(and(eq(userSubscriptions.userId, userId), eq(userSubscriptions.status, 'active')));
    }

    const [createdSub] = await tx
      .insert(userSubscriptions)
      .values({
        userId,
        planTier: targetTier,
        status: 'active',
        startsAt: period.startsAt,
        expiresAt: period.expiresAt,
        autoRenew: false,
        cancelAtPeriodEnd: false,
        source: 'promo_gift_card',
        adminNote: `Promo gift card ${card.code}${card.campaignLabel ? ` (${card.campaignLabel})` : ''}`,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await tx
      .update(users)
      .set({ planTier: targetTier, updatedAt: now })
      .where(eq(users.id, userId));

    const wallet = await getOrCreateUserWallet(userId, undefined, tx);

    const [redemption] = await tx
      .insert(walletGiftCardRedemptions)
      .values({
        giftCardId: card.id,
        userId,
        codeSnapshot: card.code,
        rewardType: 'subscription',
        creditedUsdCents: 0,
        originalAmount: '0',
        originalCurrency: 'USD',
        exchangeRateUsed: '1.000000',
        subscriptionTierGranted: targetTier,
        subscriptionDaysGranted: durationDays,
        ledgerId: null,
        redeemedAt: now,
      })
      .returning();

    await tx.insert(userNotifications).values({
      userId,
      type: 'subscription_approved',
      titleAr: `تم تفعيل باقة ${targetTier.toUpperCase()} عبر البطاقة الترويجية`,
      bodyAr: `تهانينا! تم استرداد البطاقة ${card.code} وتفعيل اشتراك ${targetTier.toUpperCase()} لمدة ${durationDays} يوماً حتى ${period.expiresAt.toISOString().slice(0, 10)}.`,
      metadataJson: JSON.stringify({
        code: card.code,
        planTier: targetTier,
        durationDays,
        subscriptionId: createdSub.id,
      }),
      isRead: false,
      createdAt: now,
    });

    shouldInvalidateEntitlements = true;
    return {
      rewardType: 'subscription' as const,
      redemption,
      wallet,
      ledgerEntry: null,
      subscription: createdSub,
    };
  });

  if (shouldInvalidateEntitlements) {
    invalidateUserEntitlementCaches(userId);
  }

  return result;
}

// ============================================================
// 7. REWARDS WALLET & ANTI-FRAUD ENGINE
// ============================================================

export async function adminCreateRewardCampaign(
  admin: AdminActor,
  params: {
    code?: string;
    titleAr: string;
    titleEn: string;
    descriptionAr: string;
    descriptionEn: string;
    category: RewardCategory;
    rewardAmount: number;
    currency: string;
    maxTotalClaims?: number;
    maxPerUser?: number;
    requiresApproval?: boolean;
    minAccountAgeHours?: number;
    expiresAt?: string | null;
  }
) {
  await ensureWalletExchangeRatesSeeded();
  const rateRec = await getCurrencyRateRecord(params.currency || 'USD');
  const rewardUsdCents = convertLocalAmountToUsdCents(params.rewardAmount, rateRec.ratePerUsd);
  if (rewardUsdCents <= 0) {
    throw new WalletServiceError('قيمة المكافأة يجب أن تكون أكبر من صفر.', 400, 'INVALID_REWARD_AMOUNT');
  }

  const now = new Date();
  const rawCode = params.code
    ? params.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')
    : `RWD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  let expiresAtDate: Date | null = null;
  if (params.expiresAt && params.expiresAt.trim()) {
    const parsed = new Date(params.expiresAt);
    if (!Number.isNaN(parsed.getTime())) {
      expiresAtDate = parsed;
    }
  }

  const [campaign] = await db
    .insert(walletRewardCampaigns)
    .values({
      code: rawCode,
      titleAr: params.titleAr.trim(),
      titleEn: params.titleEn.trim(),
      descriptionAr: params.descriptionAr.trim(),
      descriptionEn: params.descriptionEn.trim(),
      category: params.category,
      rewardAmount: Number(params.rewardAmount).toFixed(rateRec.decimals),
      currency: rateRec.code,
      rewardUsdCents,
      maxTotalClaims: Math.max(1, Math.min(1_000_000, Math.floor(params.maxTotalClaims || 100))),
      claimedCount: 0,
      maxPerUser: Math.max(1, Math.min(100, Math.floor(params.maxPerUser || 1))),
      requiresApproval: params.requiresApproval !== false,
      minAccountAgeHours: Math.max(0, Math.min(8760, Math.floor(params.minAccountAgeHours || 0))),
      isActive: true,
      expiresAt: expiresAtDate,
      createdByAdminId: admin.id,
      createdByAdminEmail: admin.email,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  await db.insert(adminLogs).values({
    actorUserId: admin.id,
    actorEmail: admin.email,
    action: 'WALLET_REWARD_CAMPAIGN_CREATED',
    targetType: 'wallet_reward_campaign',
    targetId: campaign.code,
    ipAddress: admin.ipAddress || null,
    severity: 'info',
    details: `Created reward campaign ${campaign.code} (${campaign.category}): ${campaign.rewardAmount} ${campaign.currency}`,
  });

  return campaign;
}

export async function adminToggleRewardCampaign(admin: AdminActor, campaignId: number, isActive: boolean) {
  const [updated] = await db
    .update(walletRewardCampaigns)
    .set({ isActive, updatedAt: new Date() })
    .where(eq(walletRewardCampaigns.id, campaignId))
    .returning();
  if (!updated) {
    throw new WalletServiceError('حملة المكافآت غير موجودة.', 404, 'CAMPAIGN_NOT_FOUND');
  }
  await db.insert(adminLogs).values({
    actorUserId: admin.id,
    actorEmail: admin.email,
    action: isActive ? 'WALLET_REWARD_CAMPAIGN_ENABLED' : 'WALLET_REWARD_CAMPAIGN_DISABLED',
    targetType: 'wallet_reward_campaign',
    targetId: updated.code,
    ipAddress: admin.ipAddress || null,
    severity: 'info',
    details: `Set reward campaign ${updated.code} active=${isActive}`,
  });
  return updated;
}

export async function submitRewardClaimForUser(
  user: { id: number; email: string; createdAt: Date },
  campaignId: number,
  params: { proofNote?: string | null; referralInviteeEmail?: string | null }
) {
  await ensureWalletExchangeRatesSeeded();
  const now = new Date();

  return db.transaction(async (tx) => {
    const [campaign] = await tx
      .select()
      .from(walletRewardCampaigns)
      .where(eq(walletRewardCampaigns.id, campaignId))
      .limit(1);

    if (!campaign || !campaign.isActive) {
      throw new WalletServiceError('حملة المكافآت غير متاحة حالياً.', 404, 'CAMPAIGN_INACTIVE');
    }

    if (campaign.expiresAt && new Date(campaign.expiresAt).getTime() <= now.getTime()) {
      throw new WalletServiceError('انتهت فترة حملة المكافآت هذه.', 400, 'CAMPAIGN_EXPIRED');
    }

    if (campaign.claimedCount >= campaign.maxTotalClaims) {
      throw new WalletServiceError('تم استنفاد العدد الأقصى لمطالبات هذه المكافأة.', 409, 'CAMPAIGN_FULL');
    }

    // Anti-fraud #1: Account age check
    if (campaign.minAccountAgeHours > 0) {
      const ageHours = (now.getTime() - new Date(user.createdAt).getTime()) / (3600 * 1000);
      if (ageHours < campaign.minAccountAgeHours) {
        throw new WalletServiceError(
          `تتطلب هذه المكافأة أن يكون عمر الحساب ${campaign.minAccountAgeHours} ساعة على الأقل.`,
          400,
          'ACCOUNT_TOO_NEW'
        );
      }
    }

    // Anti-fraud #2: Per-user cap (counting pending + approved claims)
    const existingUserClaims = await tx
      .select()
      .from(walletRewardClaims)
      .where(
        and(
          eq(walletRewardClaims.campaignId, campaign.id),
          eq(walletRewardClaims.userId, user.id),
          inArray(walletRewardClaims.status, ['pending', 'approved'])
        )
      );

    if (existingUserClaims.length >= campaign.maxPerUser) {
      throw new WalletServiceError(
        'لقد وصلت إلى الحد الأقصى المسموح للمطالبة بهذه المكافأة.',
        409,
        'REWARD_LIMIT_REACHED'
      );
    }

    // Anti-fraud #3: Referral validation
    let normalizedInviteeEmail: string | null = null;
    if (campaign.category === 'referral') {
      normalizedInviteeEmail = String(params.referralInviteeEmail || '').trim().toLowerCase();
      if (!normalizedInviteeEmail || !normalizedInviteeEmail.includes('@')) {
        throw new WalletServiceError(
          'يرجى إدخال البريد الإلكتروني الصحيح للمستخدم الذي قمت بدعوته.',
          400,
          'REFERRAL_EMAIL_REQUIRED'
        );
      }
      if (normalizedInviteeEmail === user.email.trim().toLowerCase()) {
        throw new WalletServiceError(
          'لا يمكنك إحالة حسابك الشخصي للحصول على مكافأة الإحالة.',
          400,
          'SELF_REFERRAL_BLOCKED'
        );
      }

      const [invitee] = await tx
        .select({ id: users.id, isActive: users.isActive })
        .from(users)
        .where(eq(users.email, normalizedInviteeEmail))
        .limit(1);

      if (!invitee || !invitee.isActive) {
        throw new WalletServiceError(
          'المستخدم المُحال غير مسجّل أو غير نشط على منصة DABERHA AI.',
          400,
          'REFERRAL_INVITEE_NOT_FOUND'
        );
      }

      const [duplicateReferral] = await tx
        .select({ id: walletRewardClaims.id })
        .from(walletRewardClaims)
        .where(
          and(
            eq(walletRewardClaims.campaignId, campaign.id),
            eq(walletRewardClaims.referralInviteeEmail, normalizedInviteeEmail),
            inArray(walletRewardClaims.status, ['pending', 'approved'])
          )
        )
        .limit(1);

      if (duplicateReferral) {
        throw new WalletServiceError(
          'تمت المطالبة بمكافأة الإحالة لهذا المستخدم مسبقاً.',
          409,
          'DUPLICATE_REFERRAL_BLOCKED'
        );
      }
    }

    // Reserve global slot atomically
    const [reservedCampaign] = await tx
      .update(walletRewardCampaigns)
      .set({
        claimedCount: sql`${walletRewardCampaigns.claimedCount} + 1`,
        updatedAt: now,
      })
      .where(
        and(
          eq(walletRewardCampaigns.id, campaign.id),
          eq(walletRewardCampaigns.isActive, true),
          lt(walletRewardCampaigns.claimedCount, walletRewardCampaigns.maxTotalClaims)
        )
      )
      .returning();

    if (!reservedCampaign) {
      throw new WalletServiceError('تم استنفاد مقاعد هذه الحملة للتو.', 409, 'CAMPAIGN_CONFLICT');
    }

    const proofNote = String(params.proofNote || '').trim().slice(0, 600) || null;

    if (campaign.requiresApproval) {
      const [claim] = await tx
        .insert(walletRewardClaims)
        .values({
          campaignId: campaign.id,
          userId: user.id,
          referralInviteeEmail: normalizedInviteeEmail,
          proofNote,
          status: 'pending',
          creditedUsdCents: 0,
          createdAt: now,
        })
        .returning();

      return { claim, wallet: null, ledgerEntry: null, autoApproved: false };
    }

    // Auto-approved campaign: create claim + atomically credit wallet
    const [claim] = await tx
      .insert(walletRewardClaims)
      .values({
        campaignId: campaign.id,
        userId: user.id,
        referralInviteeEmail: normalizedInviteeEmail,
        proofNote,
        status: 'approved',
        creditedUsdCents: campaign.rewardUsdCents,
        reviewedAt: now,
        createdAt: now,
      })
      .returning();

    const rateRec = await getCurrencyRateRecord(campaign.currency, tx);
    const mutation = await applyAtomicWalletMutationInTx(tx, {
      userId: user.id,
      direction: 'credit',
      txType: 'reward',
      amountUsdCents: campaign.rewardUsdCents,
      originalAmount: campaign.rewardAmount,
      originalCurrency: campaign.currency,
      exchangeRateUsed: rateRec.ratePerUsdRaw,
      source: campaign.category === 'referral' ? 'referral_reward' : 'reward_campaign',
      idempotencyKey: `reward_claim_${claim.id}`,
      relatedEntityType: 'wallet_reward_claim',
      relatedEntityId: String(claim.id),
      counterBucket: 'reward',
      descriptionAr: `مكافأة محفظة: ${campaign.titleAr}`,
      descriptionEn: `Wallet reward: ${campaign.titleEn}`,
      metadata: {
        campaignCode: campaign.code,
        claimId: claim.id,
        category: campaign.category,
      },
    });

    const [finalClaim] = await tx
      .update(walletRewardClaims)
      .set({ ledgerId: mutation.ledgerEntry.id })
      .where(eq(walletRewardClaims.id, claim.id))
      .returning();

    await tx.insert(userNotifications).values({
      userId: user.id,
      type: 'wallet_reward_credited',
      titleAr: `حصلت على مكافأة في محفظتك: ${campaign.titleAr}`,
      bodyAr: `تمت إضافة ${campaign.rewardAmount} ${campaign.currency} ($${(campaign.rewardUsdCents / 100).toFixed(2)} USD) إلى رصيد محفظتك ويمكنك استخدامها مباشرة في اشتراكات DABERHA AI.`,
      metadataJson: JSON.stringify({
        campaignCode: campaign.code,
        txReference: mutation.ledgerEntry.txReference,
      }),
      isRead: false,
      createdAt: now,
    });

    return {
      claim: finalClaim,
      wallet: mutation.wallet,
      ledgerEntry: mutation.ledgerEntry,
      autoApproved: true,
    };
  });
}

export async function adminReviewRewardClaim(
  admin: AdminActor,
  claimId: number,
  params: { action: 'approve' | 'reject'; rejectionReason?: string | null }
) {
  await ensureWalletExchangeRatesSeeded();
  const now = new Date();

  return db.transaction(async (tx) => {
    const [claim] = await tx
      .select()
      .from(walletRewardClaims)
      .where(eq(walletRewardClaims.id, claimId))
      .limit(1);

    if (!claim) {
      throw new WalletServiceError('طلب المكافأة غير موجود.', 404, 'REWARD_CLAIM_NOT_FOUND');
    }
    if (claim.status !== 'pending') {
      throw new WalletServiceError('تمت مراجعة طلب المكافأة هذا مسبقاً.', 409, 'REWARD_CLAIM_PROCESSED');
    }

    const [campaign] = await tx
      .select()
      .from(walletRewardCampaigns)
      .where(eq(walletRewardCampaigns.id, claim.campaignId))
      .limit(1);

    if (!campaign) {
      throw new WalletServiceError('حملة المكافأة المرتبطة غير موجودة.', 404, 'CAMPAIGN_NOT_FOUND');
    }

    if (params.action === 'reject') {
      const reason = String(params.rejectionReason || '').trim().slice(0, 400) || 'لم تستوفِ شروط المكافأة.';
      const [rejected] = await tx
        .update(walletRewardClaims)
        .set({
          status: 'rejected',
          reviewedByAdminId: admin.id,
          reviewedByAdminEmail: admin.email,
          rejectionReason: reason,
          reviewedAt: now,
        })
        .where(and(eq(walletRewardClaims.id, claim.id), eq(walletRewardClaims.status, 'pending')))
        .returning();

      if (!rejected) {
        throw new WalletServiceError('تمت معالجة هذا الطلب مسبقاً.', 409, 'REWARD_CONFLICT');
      }

      // Release global slot cleanly
      await tx
        .update(walletRewardCampaigns)
        .set({
          claimedCount: sql`GREATEST(0, ${walletRewardCampaigns.claimedCount} - 1)`,
          updatedAt: now,
        })
        .where(eq(walletRewardCampaigns.id, campaign.id));

      return { claim: rejected, wallet: null, ledgerEntry: null };
    }

    // Approve & atomically credit
    const [claimed] = await tx
      .update(walletRewardClaims)
      .set({
        status: 'approved',
        creditedUsdCents: campaign.rewardUsdCents,
        reviewedByAdminId: admin.id,
        reviewedByAdminEmail: admin.email,
        reviewedAt: now,
      })
      .where(and(eq(walletRewardClaims.id, claim.id), eq(walletRewardClaims.status, 'pending')))
      .returning();

    if (!claimed) {
      throw new WalletServiceError('تمت معالجة طلب المكافأة مسبقاً.', 409, 'REWARD_CONFLICT');
    }

    const rateRec = await getCurrencyRateRecord(campaign.currency, tx);
    const mutation = await applyAtomicWalletMutationInTx(tx, {
      userId: claim.userId,
      direction: 'credit',
      txType: 'reward',
      amountUsdCents: campaign.rewardUsdCents,
      originalAmount: campaign.rewardAmount,
      originalCurrency: campaign.currency,
      exchangeRateUsed: rateRec.ratePerUsdRaw,
      source: campaign.category === 'referral' ? 'referral_reward' : 'reward_campaign',
      idempotencyKey: `reward_claim_${claim.id}`,
      relatedEntityType: 'wallet_reward_claim',
      relatedEntityId: String(claim.id),
      adminActor: admin,
      counterBucket: 'reward',
      descriptionAr: `مكافأة معتمدة: ${campaign.titleAr}`,
      descriptionEn: `Approved wallet reward: ${campaign.titleEn}`,
      metadata: {
        campaignCode: campaign.code,
        claimId: claim.id,
      },
    });

    const [finalClaim] = await tx
      .update(walletRewardClaims)
      .set({ ledgerId: mutation.ledgerEntry.id })
      .where(eq(walletRewardClaims.id, claim.id))
      .returning();

    await tx.insert(userNotifications).values({
      userId: claim.userId,
      type: 'wallet_reward_credited',
      titleAr: `تمت الموافقة على مكافأتك: ${campaign.titleAr}`,
      bodyAr: `تمت إضافة ${campaign.rewardAmount} ${campaign.currency} ($${(campaign.rewardUsdCents / 100).toFixed(2)} USD) إلى رصيد محفظتك بنجاح.`,
      metadataJson: JSON.stringify({
        campaignCode: campaign.code,
        txReference: mutation.ledgerEntry.txReference,
      }),
      isRead: false,
      createdAt: now,
    });

    await tx.insert(adminLogs).values({
      actorUserId: admin.id,
      actorEmail: admin.email,
      action: 'WALLET_REWARD_CLAIM_APPROVED',
      targetType: 'wallet_reward_claim',
      targetId: String(claim.id),
      ipAddress: admin.ipAddress || null,
      severity: 'info',
      details: `Approved reward claim #${claim.id} (${campaign.code}) for user #${claim.userId}: $${(campaign.rewardUsdCents / 100).toFixed(2)} USD`,
    });

    return {
      claim: finalClaim,
      wallet: mutation.wallet,
      ledgerEntry: mutation.ledgerEntry,
    };
  });
}

// ============================================================
// 8. SUBSCRIPTION PURCHASE DIRECTLY FROM DABERHA WALLET
// ============================================================

export async function purchaseSubscriptionFromWallet(
  userId: number,
  params: {
    tierKey: PaidTierKey;
    durationPreset: Exclude<SubscriptionDurationPreset, 'custom'>;
    idempotencyKey?: string | null;
    couponCode?: string | null;
    ipAddress?: string | null;
  }
) {
  await ensureWalletExchangeRatesSeeded();

  if (!isPaidTierKey(params.tierKey)) {
    throw new WalletServiceError('يرجى اختيار باقة مدفوعة صالحة (Basic أو Pro أو Ultra).', 400, 'INVALID_TIER');
  }

  const presetMeta = DURATION_PRESETS.find((p) => p.id === params.durationPreset);
  if (!presetMeta) {
    throw new WalletServiceError('مدة الاشتراك المحددة غير صالحة.', 400, 'INVALID_DURATION');
  }

  const now = new Date();
  const normalizedCouponCode = params.couponCode ? params.couponCode.trim() : '';
  const ledgerIdempotencyKey = params.idempotencyKey
    ? `sub_purchase_${userId}_${params.idempotencyKey}`
    : null;
  const couponIdempotencyKey = params.idempotencyKey
    ? `coupon_sub_${userId}_${params.idempotencyKey}`
    : null;

  const txResult = await db.transaction(async (tx) => {
    // 0. IDEMPOTENCY REPLAY GUARD (checks both wallet_ledger and coupon_redemptions before locking/charging!)
    if (ledgerIdempotencyKey) {
      const [existingLedger] = await tx
        .select()
        .from(walletLedger)
        .where(eq(walletLedger.idempotencyKey, ledgerIdempotencyKey))
        .limit(1);
      if (existingLedger) {
        const wallet = await getOrCreateUserWallet(userId, undefined, tx);
        const [existingSub] = await tx
          .select()
          .from(userSubscriptions)
          .where(and(eq(userSubscriptions.userId, userId), eq(userSubscriptions.status, 'active')))
          .orderBy(desc(userSubscriptions.createdAt))
          .limit(1);
        const [existingRedemption] = couponIdempotencyKey
          ? await tx
              .select()
              .from(couponRedemptions)
              .where(eq(couponRedemptions.idempotencyKey, couponIdempotencyKey))
              .limit(1)
          : [];
        return {
          wallet,
          ledgerEntry: existingLedger,
          subscription: existingSub ?? null,
          couponRedemption: existingRedemption ?? null,
          pricing: existingRedemption
            ? {
                originalUsdCents: existingRedemption.originalUsdCents,
                discountUsdCents: existingRedemption.discountUsdCents,
                finalUsdCents: existingRedemption.finalUsdCents,
                couponCode: existingRedemption.couponCodeSnapshot,
              }
            : null,
          idempotentReplay: true,
        };
      }
    }

    if (couponIdempotencyKey) {
      const [existingRedemption] = await tx
        .select()
        .from(couponRedemptions)
        .where(eq(couponRedemptions.idempotencyKey, couponIdempotencyKey))
        .limit(1);
      if (existingRedemption) {
        const wallet = await getOrCreateUserWallet(userId, undefined, tx);
        const [existingSub] = await tx
          .select()
          .from(userSubscriptions)
          .where(and(eq(userSubscriptions.userId, userId), eq(userSubscriptions.status, 'active')))
          .orderBy(desc(userSubscriptions.createdAt))
          .limit(1);
        return {
          wallet,
          ledgerEntry: null,
          subscription: existingSub ?? null,
          couponRedemption: existingRedemption,
          pricing: {
            originalUsdCents: existingRedemption.originalUsdCents,
            discountUsdCents: existingRedemption.discountUsdCents,
            finalUsdCents: existingRedemption.finalUsdCents,
            couponCode: existingRedemption.couponCodeSnapshot,
          },
          idempotentReplay: true,
        };
      }
    }

    const [plan] = await tx
      .select()
      .from(subscriptionPlans)
      .where(and(eq(subscriptionPlans.tierKey, params.tierKey), eq(subscriptionPlans.isActive, true)))
      .limit(1);

    if (!plan) {
      throw new WalletServiceError('الباقة المختارة غير متاحة حالياً.', 404, 'PLAN_NOT_FOUND');
    }

    const [buyerUser] = await tx
      .select({ id: users.id, displayName: users.displayName, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const entitlements = parsePlanEntitlements(plan.entitlementsJson, params.tierKey);
    const priceUsd = calculateOrderPriceUsd({
      priceMonthlyUsd: plan.priceMonthlyUsd,
      preset: params.durationPreset,
      entitlements,
    });
    const originalUsdCents = Math.round(priceUsd * 100);
    if (originalUsdCents <= 0) {
      throw new WalletServiceError('سعر الباقة المحدد غير صالح للشراء من المحفظة.', 400, 'INVALID_PLAN_PRICE');
    }

    const durationInfo = resolveDurationSelection({ preset: params.durationPreset });
    const wallet = await getOrCreateUserWallet(userId, undefined, tx);
    const displayRate = await getCurrencyRateRecord(wallet.preferredCurrency, tx);

    // 1. OPTIONAL COUPON LOCK & AUTHORITATIVE VALIDATION INSIDE SAME DB TRANSACTION
    const standardBundleUsd = plan.priceMonthlyUsd * presetMeta.months;
    const hasOtherOfferDiscount = priceUsd < standardBundleUsd;

    let validatedCoupon: Awaited<ReturnType<typeof lockAndValidateCouponInTx>> | null = null;
    let discountUsdCents = 0;
    let finalUsdCents = originalUsdCents;

    if (normalizedCouponCode) {
      validatedCoupon = await lockAndValidateCouponInTx(tx, {
        userId,
        couponCode: normalizedCouponCode,
        tierKey: params.tierKey,
        durationPreset: params.durationPreset,
        originalUsdCents,
        hasOtherOfferDiscount,
        now,
      });
      discountUsdCents = validatedCoupon.computation.discountUsdCents;
      finalUsdCents = validatedCoupon.computation.finalUsdCents;
    }

    const displayFinalLocalPrice = convertUsdCentsToDisplay(
      finalUsdCents,
      displayRate.ratePerUsd,
      displayRate.decimals
    );

    // 2. ATOMIC DEBIT — throws INSUFFICIENT_BALANCE or WALLET_FROZEN and rolls back entire tx (so coupon is NEVER consumed on failed payment!)
    let debitWallet = wallet;
    let debitLedgerEntry: typeof walletLedger.$inferSelect | null = null;
    let paymentReference = '';

    if (finalUsdCents > 0) {
      const debit = await applyAtomicWalletMutationInTx(tx, {
        userId,
        direction: 'debit',
        txType: 'subscription_purchase',
        amountUsdCents: finalUsdCents,
        originalAmount: displayFinalLocalPrice.toFixed(displayRate.decimals),
        originalCurrency: displayRate.code,
        exchangeRateUsed: displayRate.ratePerUsdRaw,
        source: 'subscription_checkout',
        idempotencyKey: ledgerIdempotencyKey,
        relatedEntityType: 'subscription_plan',
        relatedEntityId: params.tierKey,
        counterBucket: 'spent',
        descriptionAr: validatedCoupon
          ? `شراء باقة ${plan.nameAr} (${durationInfo.labelAr}) من المحفظة باستخدام كود ${validatedCoupon.coupon.code}`
          : `شراء باقة ${plan.nameAr} (${durationInfo.labelAr}) من المحفظة الذكية`,
        descriptionEn: validatedCoupon
          ? `Purchased DABERHA ${plan.tierKey.toUpperCase()} (${durationInfo.days} days) via DABERHA Wallet with coupon ${validatedCoupon.coupon.code}`
          : `Purchased DABERHA ${plan.tierKey.toUpperCase()} (${durationInfo.days} days) via DABERHA Wallet`,
        metadata: {
          tierKey: params.tierKey,
          durationPreset: params.durationPreset,
          durationDays: durationInfo.days,
          originalUsdCents,
          discountUsdCents,
          finalUsdCents,
          priceUsd: finalUsdCents / 100,
          couponCode: validatedCoupon?.coupon.code ?? null,
        },
      });
      debitWallet = debit.wallet;
      debitLedgerEntry = debit.ledgerEntry;
      paymentReference = debit.ledgerEntry.txReference;
    } else {
      // 100% discount coupon ($0.00 final): still enforce frozen wallet check!
      if (wallet.isFrozen) {
        throw new WalletServiceError(
          'محفظتك مجمّدة مؤقتاً من قِبل الإدارة المالية. يرجى التواصل مع الدعم الفني.',
          403,
          'WALLET_FROZEN'
        );
      }
      paymentReference = `CPN-FREE-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    }

    // 3. ACTIVATE / EXTEND SUBSCRIPTION INSIDE THE SAME ATOMIC DB TRANSACTION
    const [currentSub] = await tx
      .select()
      .from(userSubscriptions)
      .where(and(eq(userSubscriptions.userId, userId), eq(userSubscriptions.status, 'active')))
      .orderBy(desc(userSubscriptions.expiresAt))
      .limit(1);

    const period = calculateSubscriptionPeriod({
      currentPlanTier: currentSub?.planTier,
      currentExpiresAt: currentSub?.expiresAt,
      newPlanTier: params.tierKey,
      durationDays: durationInfo.days,
      now,
    });

    if (currentSub) {
      await tx
        .update(userSubscriptions)
        .set({ status: 'expired', updatedAt: now })
        .where(and(eq(userSubscriptions.userId, userId), eq(userSubscriptions.status, 'active')));
    }

    const finalUsdLabel = (finalUsdCents / 100).toFixed(2);
    const [createdSub] = await tx
      .insert(userSubscriptions)
      .values({
        userId,
        planTier: params.tierKey,
        status: 'active',
        startsAt: period.startsAt,
        expiresAt: period.expiresAt,
        autoRenew: false,
        cancelAtPeriodEnd: false,
        source: 'wallet',
        adminNote: validatedCoupon
          ? `Wallet checkout ${paymentReference} ($${finalUsdLabel} USD; coupon ${validatedCoupon.coupon.code}, saved $${(discountUsdCents / 100).toFixed(2)} USD)`
          : `Wallet checkout ${paymentReference} ($${finalUsdLabel} USD)`,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await tx
      .update(users)
      .set({ planTier: params.tierKey, updatedAt: now })
      .where(eq(users.id, userId));

    // 4. RECORD COUPON REDEMPTION ONLY AFTER PAYMENT & SUBSCRIPTION ACTIVATION SUCCEED!
    let couponRedemption: typeof couponRedemptions.$inferSelect | null = null;
    if (validatedCoupon) {
      couponRedemption = await recordCouponRedemptionInTx(tx, {
        coupon: validatedCoupon.coupon,
        userId,
        userName: buyerUser?.displayName || `User #${userId}`,
        userEmail: buyerUser?.email || '',
        tierKey: params.tierKey,
        planName: plan.nameAr,
        durationPreset: params.durationPreset,
        originalUsdCents,
        discountUsdCents,
        finalUsdCents,
        displayRate,
        paymentReference,
        idempotencyKey: couponIdempotencyKey,
        walletLedgerId: debitLedgerEntry?.id ?? null,
        subscriptionId: createdSub.id,
        ipAddress: params.ipAddress ?? null,
      });
    }

    await tx.insert(userNotifications).values({
      userId,
      type: 'subscription_approved',
      titleAr: `تم تفعيل باقة ${plan.nameAr} بنجاح من محفظتك`,
      bodyAr: validatedCoupon
        ? `تم تطبيق كود الخصم ${validatedCoupon.coupon.code} (خصم $${(discountUsdCents / 100).toFixed(2)} USD) وخصم $${finalUsdLabel} USD من محفظتك (${paymentReference}) وتفعيل اشتراك ${plan.nameAr} لمدة ${durationInfo.labelAr} حتى ${period.expiresAt.toISOString().slice(0, 10)}.`
        : `تم خصم $${finalUsdLabel} USD من رصيد محفظتك (${paymentReference}) وتفعيل اشتراك ${plan.nameAr} لمدة ${durationInfo.labelAr} حتى ${period.expiresAt.toISOString().slice(0, 10)}.`,
      metadataJson: JSON.stringify({
        planTier: params.tierKey,
        durationDays: durationInfo.days,
        txReference: paymentReference,
        subscriptionId: createdSub.id,
        couponCode: validatedCoupon?.coupon.code ?? null,
        discountUsdCents,
        finalUsdCents,
      }),
      isRead: false,
      createdAt: now,
    });

    return {
      wallet: debitWallet,
      ledgerEntry: debitLedgerEntry,
      subscription: createdSub,
      couponRedemption,
      pricing: {
        originalUsdCents,
        discountUsdCents,
        finalUsdCents,
        couponCode: validatedCoupon?.coupon.code ?? null,
      },
      idempotentReplay: false,
    };
  });

  if (!txResult.idempotentReplay) {
    invalidateUserEntitlementCaches(userId);
  }

  return txResult;
}

// ============================================================
// 9. ADMIN FINANCIAL MANAGEMENT, MANUAL ADJUSTMENT, REVERSAL & RECONCILIATION
// ============================================================

export async function adminReconcileAllWallets() {
  const wallets = await db
    .select({
      walletId: userWallets.id,
      userId: userWallets.userId,
      balanceUsdCents: userWallets.balanceUsdCents,
      email: users.email,
    })
    .from(userWallets)
    .innerJoin(users, eq(userWallets.userId, users.id));

  const ledgerAgg = await db
    .select({
      walletId: walletLedger.walletId,
      netCents: sql<number>`COALESCE(SUM(CASE WHEN ${walletLedger.direction} = 'credit' THEN ${walletLedger.amountUsdCents} ELSE -${walletLedger.amountUsdCents} END), 0)::int`,
      entryCount: sql<number>`COUNT(*)::int`,
    })
    .from(walletLedger)
    .groupBy(walletLedger.walletId);

  const aggMap = new Map(ledgerAgg.map((r) => [r.walletId, r]));
  const discrepancies: Array<{
    walletId: number;
    userId: number;
    email: string;
    walletBalanceUsdCents: number;
    ledgerNetUsdCents: number;
    diffUsdCents: number;
  }> = [];

  let totalWalletBalanceUsdCents = 0;
  let totalLedgerNetUsdCents = 0;

  for (const w of wallets) {
    const agg = aggMap.get(w.walletId);
    const ledgerNet = agg?.netCents ?? 0;
    totalWalletBalanceUsdCents += w.balanceUsdCents;
    totalLedgerNetUsdCents += ledgerNet;
    if (w.balanceUsdCents !== ledgerNet) {
      discrepancies.push({
        walletId: w.walletId,
        userId: w.userId,
        email: w.email,
        walletBalanceUsdCents: w.balanceUsdCents,
        ledgerNetUsdCents: ledgerNet,
        diffUsdCents: w.balanceUsdCents - ledgerNet,
      });
    }
  }

  return {
    isBalanced: discrepancies.length === 0 && totalWalletBalanceUsdCents === totalLedgerNetUsdCents,
    checkedWalletsCount: wallets.length,
    totalWalletBalanceUsdCents,
    totalLedgerNetUsdCents,
    discrepanciesCount: discrepancies.length,
    discrepancies,
    checkedAtIso: new Date().toISOString(),
  };
}

export async function getAdminFinancialOverview() {
  await ensureWalletExchangeRatesSeeded();

  const [
    walletTotalsRow,
    depositCountsRows,
    giftCardsTotalsRow,
    recentLedger14d,
    reconciliation,
    config,
    currencies,
  ] = await Promise.all([
    db
      .select({
        walletsCount: sql<number>`COUNT(*)::int`,
        totalBalanceUsdCents: sql<number>`COALESCE(SUM(${userWallets.balanceUsdCents}), 0)::int`,
        totalDepositedUsdCents: sql<number>`COALESCE(SUM(${userWallets.totalDepositedUsdCents}), 0)::int`,
        totalSpentUsdCents: sql<number>`COALESCE(SUM(${userWallets.totalSpentUsdCents}), 0)::int`,
        totalRewardsUsdCents: sql<number>`COALESCE(SUM(${userWallets.totalRewardsUsdCents}), 0)::int`,
        totalGiftCardsUsdCents: sql<number>`COALESCE(SUM(${userWallets.totalGiftCardsUsdCents}), 0)::int`,
      })
      .from(userWallets),
    db
      .select({
        status: walletDepositRequests.status,
        count: sql<number>`COUNT(*)::int`,
        sumUsdCents: sql<number>`COALESCE(SUM(${walletDepositRequests.amountUsdCents}), 0)::int`,
      })
      .from(walletDepositRequests)
      .groupBy(walletDepositRequests.status),
    db
      .select({
        totalCards: sql<number>`COUNT(*)::int`,
        activeCards: sql<number>`COUNT(*) FILTER (WHERE ${walletGiftCards.isActive} = true)::int`,
        totalRedemptions: sql<number>`COALESCE(SUM(${walletGiftCards.redeemedCount}), 0)::int`,
      })
      .from(walletGiftCards),
    db
      .select({
        direction: walletLedger.direction,
        txType: walletLedger.txType,
        amountUsdCents: walletLedger.amountUsdCents,
        createdAt: walletLedger.createdAt,
      })
      .from(walletLedger)
      .where(gte(walletLedger.createdAt, new Date(Date.now() - 14 * 24 * 60 * 60 * 1000))),
    adminReconcileAllWallets(),
    getWalletSystemConfig(),
    listWalletCurrencies({ includeDisabled: true }),
  ]);

  const depositSummary = {
    pendingCount: 0,
    proofSubmittedCount: 0,
    approvedCount: 0,
    rejectedCount: 0,
    pendingUsdCents: 0,
    approvedUsdCents: 0,
  };

  for (const row of depositCountsRows) {
    if (row.status === 'pending') {
      depositSummary.pendingCount = row.count;
      depositSummary.pendingUsdCents += row.sumUsdCents;
    } else if (row.status === 'proof_submitted') {
      depositSummary.proofSubmittedCount = row.count;
      depositSummary.pendingUsdCents += row.sumUsdCents;
    } else if (row.status === 'approved') {
      depositSummary.approvedCount = row.count;
      depositSummary.approvedUsdCents = row.sumUsdCents;
    } else if (row.status === 'rejected') {
      depositSummary.rejectedCount = row.count;
    }
  }

  // 14-day platform cashflow chart series
  const dailyMap = new Map<string, { date: string; inflowsUsdCents: number; outflowsUsdCents: number }>();
  const todayUtc = new Date();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.UTC(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth(), todayUtc.getUTCDate() - i));
    const key = d.toISOString().slice(0, 10);
    dailyMap.set(key, { date: key, inflowsUsdCents: 0, outflowsUsdCents: 0 });
  }
  for (const item of recentLedger14d) {
    const key = new Date(item.createdAt).toISOString().slice(0, 10);
    const b = dailyMap.get(key);
    if (b) {
      if (item.direction === 'credit') b.inflowsUsdCents += item.amountUsdCents;
      else b.outflowsUsdCents += item.amountUsdCents;
    }
  }

  const wt = walletTotalsRow[0] || {
    walletsCount: 0,
    totalBalanceUsdCents: 0,
    totalDepositedUsdCents: 0,
    totalSpentUsdCents: 0,
    totalRewardsUsdCents: 0,
    totalGiftCardsUsdCents: 0,
  };

  return {
    kpis: wt,
    depositSummary,
    giftCardsSummary: giftCardsTotalsRow[0] || { totalCards: 0, activeCards: 0, totalRedemptions: 0 },
    cashflow14d: Array.from(dailyMap.values()),
    reconciliation,
    config,
    currencies,
  };
}

export async function adminListDeposits(statusFilter?: string) {
  const baseQuery = db
    .select({
      deposit: walletDepositRequests,
      userEmail: users.email,
      userDisplayName: users.displayName,
    })
    .from(walletDepositRequests)
    .innerJoin(users, eq(walletDepositRequests.userId, users.id));

  const rows =
    statusFilter && statusFilter !== 'all'
      ? await baseQuery
          .where(eq(walletDepositRequests.status, statusFilter))
          .orderBy(desc(walletDepositRequests.createdAt), desc(walletDepositRequests.id))
          .limit(150)
      : await baseQuery
          .orderBy(desc(walletDepositRequests.createdAt), desc(walletDepositRequests.id))
          .limit(150);

  return rows.map((r) => ({
    ...r.deposit,
    userEmail: r.userEmail,
    userDisplayName: r.userDisplayName,
    hasProofImage: Boolean(r.deposit.proofImageDataUrl),
  }));
}

export async function adminListGiftCards(filter?: { category?: string; usage?: string; search?: string }) {
  const cards = await db
    .select()
    .from(walletGiftCards)
    .orderBy(desc(walletGiftCards.createdAt), desc(walletGiftCards.id))
    .limit(300);

  const cardIds = cards.map((c) => c.id);
  const redemptions =
    cardIds.length > 0
      ? await db
          .select({
            redemption: walletGiftCardRedemptions,
            userEmail: users.email,
            userDisplayName: users.displayName,
          })
          .from(walletGiftCardRedemptions)
          .innerJoin(users, eq(walletGiftCardRedemptions.userId, users.id))
          .where(inArray(walletGiftCardRedemptions.giftCardId, cardIds))
          .orderBy(desc(walletGiftCardRedemptions.redeemedAt))
      : [];

  const redemptionsByCard = new Map<number, Array<{ userId: number; userEmail: string; userDisplayName: string; redeemedAt: Date }>>();
  for (const r of redemptions) {
    const list = redemptionsByCard.get(r.redemption.giftCardId) || [];
    list.push({
      userId: r.redemption.userId,
      userEmail: r.userEmail,
      userDisplayName: r.userDisplayName,
      redeemedAt: r.redemption.redeemedAt,
    });
    redemptionsByCard.set(r.redemption.giftCardId, list);
  }

  let filtered = cards;
  if (filter?.category && filter.category !== 'all') {
    filtered = filtered.filter((c) => c.cardCategory === filter.category);
  }
  if (filter?.usage === 'used') {
    filtered = filtered.filter((c) => c.redeemedCount > 0);
  } else if (filter?.usage === 'unused') {
    filtered = filtered.filter((c) => c.redeemedCount === 0);
  }
  if (filter?.search && filter.search.trim()) {
    const q = filter.search.trim().toUpperCase();
    filtered = filtered.filter(
      (c) =>
        c.code.toUpperCase().includes(q) ||
        (c.batchCode || '').toUpperCase().includes(q) ||
        (c.campaignLabel || '').toUpperCase().includes(q)
    );
  }

  return filtered.map((c) => ({
    ...c,
    redemptions: redemptionsByCard.get(c.id) || [],
  }));
}

export async function adminExportGiftCardsCsv(batchCode?: string): Promise<string> {
  const rows = batchCode
    ? await db
        .select()
        .from(walletGiftCards)
        .where(eq(walletGiftCards.batchCode, batchCode))
        .orderBy(desc(walletGiftCards.createdAt))
    : await db.select().from(walletGiftCards).orderBy(desc(walletGiftCards.createdAt)).limit(2000);
  return buildGiftCardsCsv(rows);
}

export async function adminListRewardCampaignsAndClaims() {
  const [campaigns, claims] = await Promise.all([
    db.select().from(walletRewardCampaigns).orderBy(desc(walletRewardCampaigns.createdAt)).limit(100),
    db
      .select({
        claim: walletRewardClaims,
        userEmail: users.email,
        userDisplayName: users.displayName,
        campaignTitleAr: walletRewardCampaigns.titleAr,
        campaignCode: walletRewardCampaigns.code,
        rewardAmount: walletRewardCampaigns.rewardAmount,
        currency: walletRewardCampaigns.currency,
      })
      .from(walletRewardClaims)
      .innerJoin(users, eq(walletRewardClaims.userId, users.id))
      .innerJoin(walletRewardCampaigns, eq(walletRewardClaims.campaignId, walletRewardCampaigns.id))
      .orderBy(desc(walletRewardClaims.createdAt))
      .limit(150),
  ]);

  return {
    campaigns,
    claims: claims.map((r) => ({
      ...r.claim,
      userEmail: r.userEmail,
      userDisplayName: r.userDisplayName,
      campaignTitleAr: r.campaignTitleAr,
      campaignCode: r.campaignCode,
      rewardAmount: r.rewardAmount,
      currency: r.currency,
    })),
  };
}

export async function adminSearchUserWallets(search?: string) {
  const q = String(search || '').trim();
  const baseQuery = db
    .select({
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      planTier: users.planTier,
      role: users.role,
      walletId: userWallets.id,
      balanceUsdCents: userWallets.balanceUsdCents,
      totalDepositedUsdCents: userWallets.totalDepositedUsdCents,
      totalSpentUsdCents: userWallets.totalSpentUsdCents,
      totalRewardsUsdCents: userWallets.totalRewardsUsdCents,
      totalGiftCardsUsdCents: userWallets.totalGiftCardsUsdCents,
      preferredCurrency: userWallets.preferredCurrency,
      isFrozen: userWallets.isFrozen,
      walletUpdatedAt: userWallets.updatedAt,
    })
    .from(users)
    .leftJoin(userWallets, eq(users.id, userWallets.userId));

  const rows = q
    ? await baseQuery
        .where(or(ilike(users.email, `%${q}%`), ilike(users.displayName, `%${q}%`)))
        .orderBy(desc(userWallets.balanceUsdCents), desc(users.id))
        .limit(80)
    : await baseQuery.orderBy(desc(userWallets.balanceUsdCents), desc(users.id)).limit(80);

  return rows.map((r) => ({
    userId: r.userId,
    email: r.email,
    displayName: r.displayName,
    planTier: r.planTier,
    role: r.role,
    hasWallet: r.walletId !== null,
    balanceUsdCents: r.balanceUsdCents ?? 0,
    totalDepositedUsdCents: r.totalDepositedUsdCents ?? 0,
    totalSpentUsdCents: r.totalSpentUsdCents ?? 0,
    totalRewardsUsdCents: r.totalRewardsUsdCents ?? 0,
    totalGiftCardsUsdCents: r.totalGiftCardsUsdCents ?? 0,
    preferredCurrency: r.preferredCurrency ?? 'USD',
    isFrozen: r.isFrozen ?? false,
    walletUpdatedAt: r.walletUpdatedAt,
  }));
}

export async function adminAdjustUserBalance(
  admin: AdminActor,
  targetUserId: number,
  params: {
    direction: WalletTxDirection;
    amount: number;
    currency: string;
    reason: string;
    idempotencyKey?: string | null;
  }
) {
  await ensureWalletExchangeRatesSeeded();
  const reason = String(params.reason || '').trim();
  if (reason.length < 4) {
    throw new WalletServiceError(
      'يجب إدخال سبب واضح وموثّق للتعديل الإداري (4 أحرف على الأقل).',
      400,
      'REASON_REQUIRED'
    );
  }

  const [targetUser] = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
  if (!targetUser) {
    throw new WalletServiceError('المستخدم المستهدف غير موجود.', 404, 'USER_NOT_FOUND');
  }

  const rateRec = await getCurrencyRateRecord(params.currency || 'USD');
  const amountUsdCents = convertLocalAmountToUsdCents(params.amount, rateRec.ratePerUsd);
  if (amountUsdCents <= 0) {
    throw new WalletServiceError('المبلغ المدخل غير صالح.', 400, 'INVALID_AMOUNT');
  }

  const now = new Date();
  return db.transaction(async (tx) => {
    const mutation = await applyAtomicWalletMutationInTx(tx, {
      userId: targetUserId,
      direction: params.direction,
      txType: params.direction === 'credit' ? 'admin_credit' : 'admin_debit',
      amountUsdCents,
      originalAmount: Number(params.amount).toFixed(rateRec.decimals),
      originalCurrency: rateRec.code,
      exchangeRateUsed: rateRec.ratePerUsdRaw,
      source: 'admin_adjustment',
      idempotencyKey: params.idempotencyKey || null,
      relatedEntityType: 'user',
      relatedEntityId: String(targetUserId),
      adminActor: admin,
      allowWhileFrozen: true,
      counterBucket: 'none',
      descriptionAr:
        params.direction === 'credit'
          ? `إضافة رصيد إدارية: ${reason}`
          : `خصم رصيد إداري: ${reason}`,
      descriptionEn:
        params.direction === 'credit'
          ? `Admin manual credit: ${reason}`
          : `Admin manual debit: ${reason}`,
      metadata: { reason, targetEmail: targetUser.email },
    });

    await tx.insert(userNotifications).values({
      userId: targetUserId,
      type: params.direction === 'credit' ? 'wallet_admin_credit' : 'wallet_admin_debit',
      titleAr:
        params.direction === 'credit'
          ? 'تمت إضافة رصيد إلى محفظتك من الإدارة'
          : 'تم خصم رصيد من محفظتك من الإدارة',
      bodyAr: `${params.direction === 'credit' ? 'تمت إضافة' : 'تم خصم'} ${Number(params.amount).toFixed(rateRec.decimals)} ${rateRec.code} ($${(amountUsdCents / 100).toFixed(2)} USD). السبب: ${reason}`,
      metadataJson: JSON.stringify({ txReference: mutation.ledgerEntry.txReference, reason }),
      isRead: false,
      createdAt: now,
    });

    await tx.insert(adminLogs).values({
      actorUserId: admin.id,
      actorEmail: admin.email,
      action: params.direction === 'credit' ? 'WALLET_ADMIN_CREDIT' : 'WALLET_ADMIN_DEBIT',
      targetType: 'user_wallet',
      targetId: String(targetUserId),
      ipAddress: admin.ipAddress || null,
      severity: 'warning',
      details: `${params.direction.toUpperCase()} $${(amountUsdCents / 100).toFixed(2)} USD on ${targetUser.email} (${mutation.ledgerEntry.txReference}): ${reason}`,
    });

    return mutation;
  });
}

export async function adminSetWalletFrozen(admin: AdminActor, targetUserId: number, isFrozen: boolean) {
  const wallet = await getOrCreateUserWallet(targetUserId);
  const [updated] = await db
    .update(userWallets)
    .set({ isFrozen, updatedAt: new Date() })
    .where(eq(userWallets.id, wallet.id))
    .returning();

  await db.insert(adminLogs).values({
    actorUserId: admin.id,
    actorEmail: admin.email,
    action: isFrozen ? 'WALLET_FROZEN' : 'WALLET_UNFROZEN',
    targetType: 'user_wallet',
    targetId: String(targetUserId),
    ipAddress: admin.ipAddress || null,
    severity: 'warning',
    details: `Set wallet freeze=${isFrozen} for user #${targetUserId}`,
  });

  return updated;
}

/**
 * IMMUTABLE LEDGER REVERSAL:
 * Never deletes a ledger row! Marks the original entry status='reversed' and appends an exact
 * counter-entry (`txType: 'reversal'`, opposite direction, `reversalOfLedgerId: original.id`).
 */
export async function adminReverseLedgerEntry(
  admin: AdminActor,
  ledgerId: number,
  reasonRaw: string
) {
  const reason = String(reasonRaw || '').trim();
  if (reason.length < 4) {
    throw new WalletServiceError('يرجى كتابة سبب واضح للقيد العكسي (4 أحرف على الأقل).', 400, 'REASON_REQUIRED');
  }

  return db.transaction(async (tx) => {
    const [original] = await tx
      .select()
      .from(walletLedger)
      .where(eq(walletLedger.id, ledgerId))
      .limit(1);

    if (!original) {
      throw new WalletServiceError('القيد المحاسبي غير موجود.', 404, 'LEDGER_NOT_FOUND');
    }
    if (original.txType === 'reversal') {
      throw new WalletServiceError('لا يمكن عكس قيد عكسي مباشرة.', 400, 'CANNOT_REVERSE_REVERSAL');
    }
    if (original.status === 'reversed') {
      throw new WalletServiceError('تم عكس هذا القيد مسبقاً ولا يمكن عكسه مرتين.', 409, 'ALREADY_REVERSED');
    }

    const [claimedOriginal] = await tx
      .update(walletLedger)
      .set({ status: 'reversed' })
      .where(and(eq(walletLedger.id, original.id), eq(walletLedger.status, 'completed')))
      .returning();

    if (!claimedOriginal) {
      throw new WalletServiceError('تم عكس هذا القيد مسبقاً.', 409, 'ALREADY_REVERSED');
    }

    const oppositeDirection: WalletTxDirection = original.direction === 'credit' ? 'debit' : 'credit';

    const reversal = await applyAtomicWalletMutationInTx(tx, {
      userId: original.userId,
      direction: oppositeDirection,
      txType: 'reversal',
      amountUsdCents: original.amountUsdCents,
      originalAmount: original.originalAmount,
      originalCurrency: original.originalCurrency,
      exchangeRateUsed: original.exchangeRateUsed,
      source: 'ledger_reversal',
      idempotencyKey: `reversal_of_${original.id}`,
      relatedEntityType: 'wallet_ledger',
      relatedEntityId: original.txReference,
      reversalOfLedgerId: original.id,
      adminActor: admin,
      allowWhileFrozen: true,
      counterBucket: 'none',
      descriptionAr: `قيد عكسي للعملية ${original.txReference}: ${reason}`,
      descriptionEn: `Documented reversal of ${original.txReference}: ${reason}`,
      metadata: {
        reversedLedgerId: original.id,
        reversedTxReference: original.txReference,
        reason,
      },
    });

    await tx.insert(adminLogs).values({
      actorUserId: admin.id,
      actorEmail: admin.email,
      action: 'WALLET_LEDGER_REVERSED',
      targetType: 'wallet_ledger',
      targetId: original.txReference,
      ipAddress: admin.ipAddress || null,
      severity: 'security',
      details: `Reversed ${original.txReference} via ${reversal.ledgerEntry.txReference} ($${(original.amountUsdCents / 100).toFixed(2)} USD): ${reason}`,
    });

    return {
      original: claimedOriginal,
      reversalEntry: reversal.ledgerEntry,
      wallet: reversal.wallet,
    };
  });
}

export async function adminListCentralLedger(filters?: { txType?: string; search?: string; limit?: number }) {
  const limit = Math.max(1, Math.min(500, filters?.limit || 150));
  const rows = await db
    .select({
      entry: walletLedger,
      userEmail: users.email,
      userDisplayName: users.displayName,
    })
    .from(walletLedger)
    .innerJoin(users, eq(walletLedger.userId, users.id))
    .orderBy(desc(walletLedger.createdAt), desc(walletLedger.id))
    .limit(limit);

  let mapped = rows.map((r) => ({
    ...r.entry,
    userEmail: r.userEmail,
    userDisplayName: r.userDisplayName,
  }));

  if (filters?.txType && filters.txType !== 'all') {
    mapped = mapped.filter((m) => m.txType === filters.txType);
  }
  if (filters?.search && filters.search.trim()) {
    const q = filters.search.trim().toLowerCase();
    mapped = mapped.filter(
      (m) =>
        m.txReference.toLowerCase().includes(q) ||
        m.userEmail.toLowerCase().includes(q) ||
        m.descriptionAr.toLowerCase().includes(q) ||
        m.descriptionEn.toLowerCase().includes(q)
    );
  }
  return mapped;
}

export async function adminExportLedgerCsv(): Promise<string> {
  const rows = await adminListCentralLedger({ limit: 500 });
  return buildLedgerCsv(rows);
}

export const WALLET_BASE_CURRENCY = BASE_LEDGER_CURRENCY;
