import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin, requireAuth, type AuthRequest } from '../authMiddleware.ts';
import { ensurePlatformSeeded } from '../bootstrap.ts';
import { createRateLimitMiddleware, getClientIp } from '../security.ts';
import {
  adminAdjustUserBalance,
  adminCreateGiftCards,
  adminCreateRewardCampaign,
  adminExportGiftCardsCsv,
  adminExportLedgerCsv,
  adminListCentralLedger,
  adminListDeposits,
  adminListGiftCards,
  adminListRewardCampaignsAndClaims,
  adminReconcileAllWallets,
  adminReverseLedgerEntry,
  adminReviewDepositRequest,
  adminReviewRewardClaim,
  adminSearchUserWallets,
  adminSetWalletFrozen,
  adminToggleGiftCard,
  adminToggleRewardCampaign,
  adminUpdateExchangeRate,
  cancelDepositRequestForUser,
  createDepositRequestForUser,
  getAdminFinancialOverview,
  getWalletOverviewForUser,
  getWalletSystemConfig,
  listWalletCurrencies,
  purchaseSubscriptionFromWallet,
  redeemGiftCardForUser,
  saveWalletSystemConfig,
  submitDepositProofForUser,
  submitRewardClaimForUser,
  syncLiveExchangeRatesFromTrustedFeed,
  updateUserPreferredCurrency,
  WalletServiceError,
} from '../walletService.ts';

import { CouponServiceError } from '../couponService.ts';

export const walletRouter = Router();
const walletRateLimit = createRateLimitMiddleware('api');

function handleWalletError(res: Parameters<typeof walletRouter.get>[1] extends (req: never, res: infer R, next: never) => unknown ? R : never, err: unknown, fallbackAr: string) {
  if (err instanceof WalletServiceError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code,
      ...(err.details || {}),
    });
  }
  if (err instanceof CouponServiceError) {
    return res.status(err.status).json({
      error: err.message,
      errorEn: err.messageEn,
      code: err.code,
      ...(err.details || {}),
    });
  }
  console.error('Wallet API Error:', err);
  return res.status(500).json({ error: fallbackAr, code: 'WALLET_INTERNAL_ERROR' });
}

// ============================================================
// USER WALLET ENDPOINTS (/api/wallet/*) — Strictly requireAuth
// ============================================================

// GET /api/wallet/currencies — Public read-only list of enabled currencies & rates (for pricing display)
walletRouter.get('/currencies', async (_req, res) => {
  try {
    const currencies = await listWalletCurrencies({ includeDisabled: false });
    return res.json({ currencies });
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر تحميل العملات وأسعار الصرف.');
  }
});

// GET /api/wallet/me — Full authenticated Smart Wallet overview
walletRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const overview = await getWalletOverviewForUser(req.dbUser!.id, req.headers);
    return res.json(overview);
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر تحميل بيانات المحفظة الذكية.');
  }
});

// PATCH /api/wallet/currency — Switch display currency (NEVER mutates canonical USD cents balance)
walletRouter.patch('/currency', requireAuth, walletRateLimit, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        currencyCode: z.string().trim().min(3).max(3),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى اختيار رمز عملة صالح (مثل IQD أو USD أو SAR).' });
    }
    const result = await updateUserPreferredCurrency(req.dbUser!.id, parsed.data.currencyCode);
    return res.json({
      ok: true,
      preferredCurrency: result.currency.code,
      currency: result.currency,
      balanceUsdCents: result.wallet.balanceUsdCents,
    });
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر تحديث عملة العرض.');
  }
});

// POST /api/wallet/deposits — Create a new TikTok deposit request (status='pending', NEVER adds balance)
walletRouter.post('/deposits', requireAuth, walletRateLimit, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        amount: z.coerce.number().positive(),
        currency: z.string().trim().min(3).max(3).default('USD'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال مبلغ وعملة صالحين للإيداع.' });
    }
    const result = await createDepositRequestForUser(req.dbUser!.id, parsed.data);
    return res.status(201).json({
      deposit: result.deposit,
      instructionsAr: result.instructionsAr,
      instructionsEn: result.instructionsEn,
      message:
        'تم إنشاء طلب الإيداع بنجاح. يرجى إتمام التحويل عبر حساب TikTok الرسمي ورفع إثبات الدفع لمراجعته من الإدارة.',
    });
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر إنشاء طلب الإيداع.');
  }
});

// POST /api/wallet/deposits/:id/proof — Upload payment proof for a pending deposit (NEVER adds balance)
walletRouter.post('/deposits/:id/proof', requireAuth, walletRateLimit, async (req: AuthRequest, res) => {
  try {
    const depositId = Number(req.params.id);
    if (!Number.isInteger(depositId) || depositId <= 0) {
      return res.status(400).json({ error: 'رقم طلب الإيداع غير صالح.' });
    }
    const parsed = z
      .object({
        proofReference: z.string().trim().max(140).optional().nullable(),
        proofNote: z.string().trim().max(800).optional().nullable(),
        proofImageDataUrl: z.string().max(3_200_000).optional().nullable(),
      })
      .safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات إثبات الدفع غير صالحة.' });
    }
    const deposit = await submitDepositProofForUser(req.dbUser!.id, depositId, parsed.data);
    return res.json({
      deposit,
      message: 'تم استلام إثبات الدفع بنجاح وهو الآن قيد مراجعة الإدارة المالية.',
    });
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر إرسال إثبات الدفع.');
  }
});

// POST /api/wallet/deposits/:id/cancel — Cancel own pending deposit request
walletRouter.post('/deposits/:id/cancel', requireAuth, walletRateLimit, async (req: AuthRequest, res) => {
  try {
    const depositId = Number(req.params.id);
    if (!Number.isInteger(depositId) || depositId <= 0) {
      return res.status(400).json({ error: 'رقم طلب الإيداع غير صالح.' });
    }
    const deposit = await cancelDepositRequestForUser(req.dbUser!.id, depositId);
    return res.json({ deposit, message: 'تم إلغاء طلب الإيداع.' });
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر إلغاء طلب الإيداع.');
  }
});

// POST /api/wallet/gift-cards/redeem — Atomically redeem a gift card or promotional subscription card
walletRouter.post('/gift-cards/redeem', requireAuth, walletRateLimit, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        code: z.string().trim().min(6).max(64),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال كود بطاقة هدية صالح.' });
    }
    const result = await redeemGiftCardForUser(req.dbUser!.id, parsed.data.code);
    return res.json({
      ok: true,
      ...result,
      message:
        result.rewardType === 'subscription'
          ? 'تم استرداد البطاقة الترويجية وتفعيل الاشتراك بنجاح!'
          : 'تم استرداد بطاقة الهدية وإضافة الرصيد إلى محفظتك بنجاح!',
    });
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر استرداد بطاقة الهدية.');
  }
});

// POST /api/wallet/rewards/:campaignId/claim — Submit a reward claim (with anti-fraud checks)
walletRouter.post('/rewards/:campaignId/claim', requireAuth, walletRateLimit, async (req: AuthRequest, res) => {
  try {
    const campaignId = Number(req.params.campaignId);
    if (!Number.isInteger(campaignId) || campaignId <= 0) {
      return res.status(400).json({ error: 'معرّف حملة المكافأة غير صالح.' });
    }
    const parsed = z
      .object({
        proofNote: z.string().trim().max(600).optional().nullable(),
        referralInviteeEmail: z.string().trim().email().max(180).optional().nullable().or(z.literal('')),
      })
      .safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى التحقق من صحة بيانات طلب المكافأة.' });
    }
    const result = await submitRewardClaimForUser(
      {
        id: req.dbUser!.id,
        email: req.dbUser!.email,
        createdAt: req.dbUser!.createdAt,
      },
      campaignId,
      {
        proofNote: parsed.data.proofNote,
        referralInviteeEmail: parsed.data.referralInviteeEmail || null,
      }
    );
    return res.status(201).json({
      ok: true,
      ...result,
      message: result.autoApproved
        ? 'تم اعتماد المكافأة وإضافة الرصيد إلى محفظتك فوراً!'
        : 'تم إرسال طلب المكافأة وهو الآن قيد مراجعة الإدارة.',
    });
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر إرسال طلب المكافأة.');
  }
});

// POST /api/wallet/subscriptions/purchase — Atomically buy a subscription plan from DABERHA WALLET (with optional DABERHA COUPON)
walletRouter.post('/subscriptions/purchase', requireAuth, walletRateLimit, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const parsed = z
      .object({
        tierKey: z.enum(['basic', 'pro', 'ultra']),
        durationPreset: z.enum(['1m', '3m', '6m', '1y']).default('1m'),
        idempotencyKey: z.string().trim().min(6).max(100).optional(),
        couponCode: z.string().trim().max(40).nullable().optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى اختيار باقة ومدة اشتراك صالحتين.' });
    }

    const result = await purchaseSubscriptionFromWallet(req.dbUser!.id, {
      ...parsed.data,
      ipAddress: getClientIp(req),
    });
    const appliedCode = result.pricing?.couponCode;
    return res.status(201).json({
      ok: true,
      ...result,
      message: appliedCode
        ? `تم تطبيق كود الخصم ${appliedCode} والخصم من محفظتك وتفعيل الاشتراك فوراً بنجاح!`
        : 'تم خصم المبلغ من محفظتك وتفعيل الاشتراك فوراً بنجاح!',
    });
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر إتمام شراء الاشتراك من المحفظة.');
  }
});

// ============================================================
// ADMIN FINANCIAL MANAGEMENT ENDPOINTS (/api/wallet/admin/*)
// Strictly guarded by requireAuth + requireAdmin
// ============================================================

walletRouter.get('/admin/overview', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const data = await getAdminFinancialOverview();
    return res.json(data);
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر تحميل لوحة الإدارة المالية.');
  }
});

walletRouter.get('/admin/reconcile', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const report = await adminReconcileAllWallets();
    return res.json(report);
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر تنفيذ المطابقة المحاسبية.');
  }
});

walletRouter.put('/admin/config', requireAuth, requireAdmin, walletRateLimit, async (req: AuthRequest, res) => {
  try {
    const current = await getWalletSystemConfig();
    const parsed = z
      .object({
        tiktokHandle: z.string().trim().min(2).max(80).optional(),
        tiktokProfileUrl: z.string().trim().url().max(300).optional(),
        depositInstructionsAr: z.string().trim().min(5).max(1200).optional(),
        depositInstructionsEn: z.string().trim().min(5).max(1200).optional(),
        autoSyncRatesEnabled: z.boolean().optional(),
        minDepositUsdCents: z.coerce.number().int().min(100).max(500_000).optional(),
        maxDepositUsdCents: z.coerce.number().int().min(1000).max(50_000_000).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات إعدادات المحفظة غير صالحة.' });
    }
    const saved = await saveWalletSystemConfig(
      {
        ...current,
        ...parsed.data,
      },
      { id: req.dbUser!.id, email: req.dbUser!.email, ipAddress: getClientIp(req) }
    );
    return res.json({ ok: true, config: saved });
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر حفظ إعدادات المحفظة.');
  }
});

// Deposits management
walletRouter.get('/admin/deposits', requireAuth, requireAdmin, async (req, res) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const deposits = await adminListDeposits(status);
    return res.json({ deposits });
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر جلب طلبات الإيداع.');
  }
});

walletRouter.post(
  '/admin/deposits/:id/review',
  requireAuth,
  requireAdmin,
  walletRateLimit,
  async (req: AuthRequest, res) => {
    try {
      const depositId = Number(req.params.id);
      if (!Number.isInteger(depositId) || depositId <= 0) {
        return res.status(400).json({ error: 'رقم الطلب غير صالح.' });
      }
      const parsed = z
        .object({
          action: z.enum(['approve', 'reject']),
          rejectionReason: z.string().trim().max(500).optional().nullable(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'إجراء المراجعة غير صالح.' });
      }
      const result = await adminReviewDepositRequest(
        { id: req.dbUser!.id, email: req.dbUser!.email, ipAddress: getClientIp(req) },
        depositId,
        parsed.data
      );
      return res.json({
        ok: true,
        ...result,
        message:
          parsed.data.action === 'approve'
            ? 'تم اعتماد الإيداع وإضافة الرصيد لمحفظة المستخدم بنجاح.'
            : 'تم رفض طلب الإيداع وإبلاغ المستخدم.',
      });
    } catch (err) {
      return handleWalletError(res, err, 'تعذّر تنفيذ مراجعة طلب الإيداع.');
    }
  }
);

// Gift cards & promo cards
walletRouter.get('/admin/gift-cards', requireAuth, requireAdmin, async (req, res) => {
  try {
    const cards = await adminListGiftCards({
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      usage: typeof req.query.usage === 'string' ? req.query.usage : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
    });
    return res.json({ cards });
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر جلب بطاقات الهدايا.');
  }
});

walletRouter.post(
  '/admin/gift-cards',
  requireAuth,
  requireAdmin,
  walletRateLimit,
  async (req: AuthRequest, res) => {
    try {
      const parsed = z
        .object({
          count: z.coerce.number().int().min(1).max(200).default(1),
          cardCategory: z.enum(['gift', 'promo']).default('gift'),
          rewardType: z.enum(['balance', 'subscription']).default('balance'),
          valueAmount: z.coerce.number().nonnegative().optional(),
          currency: z.string().trim().min(3).max(3).default('USD'),
          subscriptionTier: z.enum(['basic', 'pro', 'ultra']).optional().nullable(),
          subscriptionDurationDays: z.coerce.number().int().min(1).max(3650).optional().nullable(),
          maxRedemptions: z.coerce.number().int().min(1).max(10_000).default(1),
          expiresAt: z.string().trim().optional().nullable(),
          campaignLabel: z.string().trim().max(140).optional().nullable(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'بيانات إنشاء بطاقات الهدايا غير صالحة.' });
      }
      const created = await adminCreateGiftCards(
        { id: req.dbUser!.id, email: req.dbUser!.email, ipAddress: getClientIp(req) },
        parsed.data
      );
      return res.status(201).json({ ok: true, ...created });
    } catch (err) {
      return handleWalletError(res, err, 'تعذّر إنشاء بطاقات الهدايا.');
    }
  }
);

walletRouter.patch(
  '/admin/gift-cards/:id/toggle',
  requireAuth,
  requireAdmin,
  walletRateLimit,
  async (req: AuthRequest, res) => {
    try {
      const cardId = Number(req.params.id);
      const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
      if (!Number.isInteger(cardId) || cardId <= 0 || !parsed.success) {
        return res.status(400).json({ error: 'بيانات تحديث البطاقة غير صالحة.' });
      }
      const card = await adminToggleGiftCard(
        { id: req.dbUser!.id, email: req.dbUser!.email, ipAddress: getClientIp(req) },
        cardId,
        parsed.data.isActive
      );
      return res.json({ ok: true, card });
    } catch (err) {
      return handleWalletError(res, err, 'تعذّر تحديث حالة البطاقة.');
    }
  }
);

walletRouter.get('/admin/gift-cards/export.csv', requireAuth, requireAdmin, async (req, res) => {
  try {
    const batch = typeof req.query.batch === 'string' ? req.query.batch : undefined;
    const csv = await adminExportGiftCardsCsv(batch);
    res
      .status(200)
      .type('text/csv; charset=utf-8')
      .setHeader('Content-Disposition', `attachment; filename="daberha-gift-cards-${batch || 'all'}.csv"`)
      .send(`\uFEFF${csv}`);
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر تصدير ملف CSV.');
  }
});

// Rewards management
walletRouter.get('/admin/rewards', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const data = await adminListRewardCampaignsAndClaims();
    return res.json(data);
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر جلب حملات المكافآت.');
  }
});

walletRouter.post(
  '/admin/rewards/campaigns',
  requireAuth,
  requireAdmin,
  walletRateLimit,
  async (req: AuthRequest, res) => {
    try {
      const parsed = z
        .object({
          code: z.string().trim().max(40).optional(),
          titleAr: z.string().trim().min(2).max(160),
          titleEn: z.string().trim().min(2).max(160),
          descriptionAr: z.string().trim().min(4).max(600),
          descriptionEn: z.string().trim().min(4).max(600),
          category: z.enum(['contest', 'task', 'promo_campaign', 'referral']).default('contest'),
          rewardAmount: z.coerce.number().positive(),
          currency: z.string().trim().min(3).max(3).default('USD'),
          maxTotalClaims: z.coerce.number().int().min(1).max(1_000_000).default(100),
          maxPerUser: z.coerce.number().int().min(1).max(100).default(1),
          requiresApproval: z.boolean().default(true),
          minAccountAgeHours: z.coerce.number().int().min(0).max(8760).default(0),
          expiresAt: z.string().trim().optional().nullable(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'بيانات حملة المكافأة غير صالحة.' });
      }
      const campaign = await adminCreateRewardCampaign(
        { id: req.dbUser!.id, email: req.dbUser!.email, ipAddress: getClientIp(req) },
        parsed.data
      );
      return res.status(201).json({ ok: true, campaign });
    } catch (err) {
      return handleWalletError(res, err, 'تعذّر إنشاء حملة المكافآت.');
    }
  }
);

walletRouter.patch(
  '/admin/rewards/campaigns/:id/toggle',
  requireAuth,
  requireAdmin,
  walletRateLimit,
  async (req: AuthRequest, res) => {
    try {
      const campaignId = Number(req.params.id);
      const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
      if (!Number.isInteger(campaignId) || campaignId <= 0 || !parsed.success) {
        return res.status(400).json({ error: 'بيانات التحديث غير صالحة.' });
      }
      const campaign = await adminToggleRewardCampaign(
        { id: req.dbUser!.id, email: req.dbUser!.email, ipAddress: getClientIp(req) },
        campaignId,
        parsed.data.isActive
      );
      return res.json({ ok: true, campaign });
    } catch (err) {
      return handleWalletError(res, err, 'تعذّر تحديث حالة حملة المكافآت.');
    }
  }
);

walletRouter.post(
  '/admin/rewards/claims/:id/review',
  requireAuth,
  requireAdmin,
  walletRateLimit,
  async (req: AuthRequest, res) => {
    try {
      const claimId = Number(req.params.id);
      const parsed = z
        .object({
          action: z.enum(['approve', 'reject']),
          rejectionReason: z.string().trim().max(400).optional().nullable(),
        })
        .safeParse(req.body);
      if (!Number.isInteger(claimId) || claimId <= 0 || !parsed.success) {
        return res.status(400).json({ error: 'بيانات مراجعة المكافأة غير صالحة.' });
      }
      const result = await adminReviewRewardClaim(
        { id: req.dbUser!.id, email: req.dbUser!.email, ipAddress: getClientIp(req) },
        claimId,
        parsed.data
      );
      return res.json({ ok: true, ...result });
    } catch (err) {
      return handleWalletError(res, err, 'تعذّر مراجعة طلب المكافأة.');
    }
  }
);

// Exchange rates management
walletRouter.post(
  '/admin/currencies/sync',
  requireAuth,
  requireAdmin,
  walletRateLimit,
  async (req: AuthRequest, res) => {
    try {
      const overwriteManualOverrides = Boolean(req.body?.overwriteManualOverrides);
      const summary = await syncLiveExchangeRatesFromTrustedFeed({
        admin: { id: req.dbUser!.id, email: req.dbUser!.email, ipAddress: getClientIp(req) },
        overwriteManualOverrides,
      });
      const currencies = await listWalletCurrencies({ includeDisabled: true });
      return res.json({ ok: true, summary, currencies });
    } catch (err) {
      return handleWalletError(res, err, 'تعذّر مزامنة أسعار الصرف المباشرة.');
    }
  }
);

walletRouter.patch(
  '/admin/currencies/:code',
  requireAuth,
  requireAdmin,
  walletRateLimit,
  async (req: AuthRequest, res) => {
    try {
      const parsed = z
        .object({
          ratePerUsd: z.coerce.number().positive().optional(),
          isEnabled: z.boolean().optional(),
          isManualOverride: z.boolean().optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'بيانات تحديث سعر الصرف غير صالحة.' });
      }
      const updated = await adminUpdateExchangeRate(
        { id: req.dbUser!.id, email: req.dbUser!.email, ipAddress: getClientIp(req) },
        req.params.code,
        parsed.data
      );
      return res.json({ ok: true, currency: updated });
    } catch (err) {
      return handleWalletError(res, err, 'تعذّر تحديث العملة.');
    }
  }
);

// User wallets & manual adjustments
walletRouter.get('/admin/users', requireAuth, requireAdmin, async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const users = await adminSearchUserWallets(search);
    return res.json({ users });
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر البحث عن محافظ المستخدمين.');
  }
});

walletRouter.post(
  '/admin/users/:userId/adjust',
  requireAuth,
  requireAdmin,
  walletRateLimit,
  async (req: AuthRequest, res) => {
    try {
      const targetUserId = Number(req.params.userId);
      const parsed = z
        .object({
          direction: z.enum(['credit', 'debit']),
          amount: z.coerce.number().positive(),
          currency: z.string().trim().min(3).max(3).default('USD'),
          reason: z.string().trim().min(4).max(400),
          idempotencyKey: z.string().trim().max(100).optional(),
        })
        .safeParse(req.body);
      if (!Number.isInteger(targetUserId) || targetUserId <= 0 || !parsed.success) {
        return res.status(400).json({ error: 'يرجى التحقق من بيانات التعديل الإداري والسبب الإلزامي.' });
      }
      const result = await adminAdjustUserBalance(
        { id: req.dbUser!.id, email: req.dbUser!.email, ipAddress: getClientIp(req) },
        targetUserId,
        parsed.data
      );
      return res.json({ ok: true, ...result });
    } catch (err) {
      return handleWalletError(res, err, 'تعذّر تنفيذ التعديل الإداري على الرصيد.');
    }
  }
);

walletRouter.patch(
  '/admin/users/:userId/freeze',
  requireAuth,
  requireAdmin,
  walletRateLimit,
  async (req: AuthRequest, res) => {
    try {
      const targetUserId = Number(req.params.userId);
      const parsed = z.object({ isFrozen: z.boolean() }).safeParse(req.body);
      if (!Number.isInteger(targetUserId) || targetUserId <= 0 || !parsed.success) {
        return res.status(400).json({ error: 'بيانات تجميد المحفظة غير صالحة.' });
      }
      const wallet = await adminSetWalletFrozen(
        { id: req.dbUser!.id, email: req.dbUser!.email, ipAddress: getClientIp(req) },
        targetUserId,
        parsed.data.isFrozen
      );
      return res.json({ ok: true, wallet });
    } catch (err) {
      return handleWalletError(res, err, 'تعذّر تحديث حالة تجميد المحفظة.');
    }
  }
);

// Central immutable ledger & reversals
walletRouter.get('/admin/ledger', requireAuth, requireAdmin, async (req, res) => {
  try {
    const entries = await adminListCentralLedger({
      txType: typeof req.query.txType === 'string' ? req.query.txType : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 150,
    });
    return res.json({ entries });
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر جلب السجل المحاسبي المركزي.');
  }
});

walletRouter.post(
  '/admin/ledger/:ledgerId/reverse',
  requireAuth,
  requireAdmin,
  walletRateLimit,
  async (req: AuthRequest, res) => {
    try {
      const ledgerId = Number(req.params.ledgerId);
      const parsed = z.object({ reason: z.string().trim().min(4).max(400) }).safeParse(req.body);
      if (!Number.isInteger(ledgerId) || ledgerId <= 0 || !parsed.success) {
        return res.status(400).json({ error: 'يرجى كتابة سبب واضح للقيد العكسي.' });
      }
      const result = await adminReverseLedgerEntry(
        { id: req.dbUser!.id, email: req.dbUser!.email, ipAddress: getClientIp(req) },
        ledgerId,
        parsed.data.reason
      );
      return res.json({
        ok: true,
        ...result,
        message: 'تم إنشاء القيد العكسي الموثّق بنجاح دون حذف أي سجل تاريخي.',
      });
    } catch (err) {
      return handleWalletError(res, err, 'تعذّر تنفيذ القيد العكسي.');
    }
  }
);

walletRouter.get('/admin/ledger/export.csv', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const csv = await adminExportLedgerCsv();
    res
      .status(200)
      .type('text/csv; charset=utf-8')
      .setHeader('Content-Disposition', 'attachment; filename="daberha-financial-ledger.csv"')
      .send(`\uFEFF${csv}`);
  } catch (err) {
    return handleWalletError(res, err, 'تعذّر تصدير التقرير المالي.');
  }
});
