import express, { Router } from 'express';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  adminLogs,
  announcements,
  conversations,
  payments,
  pmProjects,
  projects,
  siteSettings,
  subscriptionPlans,
  supportReports,
  toolsConfig,
  usageLogs,
  users,
  userSubscriptions,
} from '../../db/schema.ts';
import {
  ALL_REAL_ENGINE_IDS,
  parsePlanEntitlements,
} from '../../utils/manualSubscriptionLogic.ts';
import { escapeCsvCell, normalizeTierKey } from '../../utils/subscriptionLogic.ts';
import { requireAdmin, requireAuth, type AuthRequest } from '../authMiddleware.ts';
import { ensurePlatformSeeded } from '../bootstrap.ts';
import { getAiDiagnosticsSnapshot } from '../aiMonitor.ts';
import { generateText, invalidateGeminiModelCache } from '../gemini.ts';
import { getModelCenterStatus } from '../modelCenter.ts';
import {
  getCentralModelPermissionsConfig,
  getLiveProviderAvailabilityMap,
  saveCentralModelPermissionsConfig,
} from '../modelAccessService.ts';
import { invalidateApiPlanLimitsCache } from '../apiCenterService.ts';
import {
  getAdminEngineCenterSnapshot,
  saveAdminEngineConfig,
  testLiveEngineConnection,
} from '../freeEngineHub.ts';
import type { DaberhaEngineId } from '../../utils/freeMultiEngineLogic.ts';
import { fetchQiCardPaymentStatus, getQiCardGatewayStatus } from '../payments/qicardGateway.ts';
import {
  activateSubscriptionFromConfirmedPayment,
  invalidateUserEntitlementCaches,
} from '../payments/subscriptionService.ts';
import {
  adminApproveSubscriptionOrder,
  adminGrantManualSubscription,
  adminMutateUserSubscription,
  adminRejectSubscriptionOrder,
  adminUpdateOpenOrderStatus,
  adminUpdatePlanFull,
  getAdminAmanatTransferConfig,
  getAdminLogsForUser,
  listAdminManualOrders,
  MANUAL_TRANSFER_CONFIG_SETTING_KEY,
  saveAdminAmanatTransferConfig,
  searchAdminSubscribers,
} from '../manualSubscriptionService.ts';
import { getClientIp, logSecurityEvent } from '../security.ts';
import {
  getAdminHumanVerificationOverview,
  updateHumanVerificationPolicy,
} from '../humanVerificationService.ts';
import {
  getSpeedEnforcementSnapshot,
  resetSpeedEnforcementState,
  runLiveSpeedEnforcementSuite,
} from '../speedEnforcement.ts';
import {
  getAdminOtpOverview,
  recordOtpDeliveryEvent,
  sendSmtpDiagnosticTestEmail,
  updateOtpPolicySettings,
} from '../otpEmailService.ts';
import {
  ANDROID_RELEASE_BLOB_SETTING_KEY,
  clearAndroidRelease,
  getPublicAndroidReleaseStatus,
  loadAndroidReleaseManifest,
  saveExternalAndroidRelease,
  saveUploadedApkRelease,
} from '../androidReleaseService.ts';
import {
  clearIosRelease,
  getPublicIosReleaseStatus,
  loadIosReleaseManifest,
  saveExternalIosRelease,
  saveUploadedIpaRelease,
} from '../iosReleaseService.ts';
import {
  getSelfImprovementDashboardSnapshot,
  reviewImprovementSuggestionByAdmin,
  runRegressionChecksForSuggestion,
  runSelfImprovementAnalysis,
} from '../selfImprovementService.ts';
import { invalidatePublicConfigCache } from './publicRoutes.ts';
import {
  getExportJobState,
  listSavedIssueReports,
  resolveSafeReportFilePath,
  startCompleteIssueExportJob,
} from '../issueExporterService.ts';
import { FINAL_FIX_REPORT_FILENAME, LATEST_REPORT_FILENAME } from '../../utils/issueExporterLogic.ts';
import fs from 'fs';

export const adminRouter = Router();

// Enforce TRUE server-side authentication + admin RBAC on EVERY route in this router
adminRouter.use(requireAuth, requireAdmin);

// Invalidate cached /api/public/config whenever an admin mutation succeeds
adminRouter.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        invalidatePublicConfigCache();
      }
    });
  }
  next();
});

// GET /api/admin/stats
adminRouter.get('/stats', async (_req, res) => {
  try {
    await ensurePlatformSeeded();

    const [
      totalUsersRow,
      activeUsersRow,
      totalRequestsRow,
      totalProjectsRow,
      totalConversationsRow,
      openReportsRow,
      aiByTool,
      aiByStatus,
    ] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(users),
      db.select({ count: sql<number>`count(*)::int` }).from(users).where(eq(users.isActive, true)),
      db.select({ count: sql<number>`count(*)::int` }).from(usageLogs),
      db.select({ count: sql<number>`count(*)::int` }).from(projects),
      db.select({ count: sql<number>`count(*)::int` }).from(conversations),
      db.select({ count: sql<number>`count(*)::int` }).from(supportReports).where(eq(supportReports.status, 'open')),
      db
        .select({
          toolSlug: usageLogs.toolSlug,
          requests: sql<number>`count(*)::int`,
          tokens: sql<number>`coalesce(sum(${usageLogs.tokensEstimate}), 0)::int`,
        })
        .from(usageLogs)
        .groupBy(usageLogs.toolSlug),
      db
        .select({
          status: usageLogs.status,
          count: sql<number>`count(*)::int`,
        })
        .from(usageLogs)
        .groupBy(usageLogs.status),
    ]);

    return res.json({
      overview: {
        totalUsers: totalUsersRow[0]?.count ?? 0,
        activeUsers: activeUsersRow[0]?.count ?? 0,
        totalRequests: totalRequestsRow[0]?.count ?? 0,
        totalProjects: totalProjectsRow[0]?.count ?? 0,
        totalConversations: totalConversationsRow[0]?.count ?? 0,
        openReports: openReportsRow[0]?.count ?? 0,
      },
      aiByTool,
      aiByStatus,
    });
  } catch (err) {
    console.error('Admin stats error:', err);
    return res.status(500).json({ error: 'تعذّر جلب إحصائيات الإدارة.' });
  }
});

// GET /api/admin/users
adminRouter.get('/users', async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        planTier: users.planTier,
        isActive: users.isActive,
        emailVerified: users.emailVerified,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(100);
    return res.json({ users: rows });
  } catch (err) {
    console.error('Admin get users error:', err);
    return res.status(500).json({ error: 'تعذّر جلب قائمة المستخدمين.' });
  }
});

// PATCH /api/admin/users/:id
adminRouter.patch('/users/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'معرّف المستخدم غير صالح.' });

    const schema = z.object({
      role: z.enum(['user', 'admin']).optional(),
      planTier: z.enum(['free', 'basic', 'pro', 'ultra', 'premium']).optional(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'قيم التعديل غير صالحة.' });

    if (id === req.dbUser!.id && parsed.data.isActive === false) {
      return res.status(400).json({ error: 'لا يمكنك تعطيل حساب المدير الحالي.' });
    }

    const updateFields = {
      ...parsed.data,
      ...(parsed.data.planTier ? { planTier: normalizeTierKey(parsed.data.planTier) } : {}),
    };

    const [updated] = await db
      .update(users)
      .set({
        ...updateFields,
        updatedAt: new Date(),
      })
      .where(eq(users.id, id))
      .returning();

    if (!updated) return res.status(404).json({ error: 'المستخدم غير موجود.' });
    invalidateUserEntitlementCaches(id);

    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_UPDATE_USER',
      targetType: 'user',
      targetId: String(id),
      ipAddress: getClientIp(req),
      severity: 'info',
      details: JSON.stringify(updateFields),
    });

    return res.json({ user: updated });
  } catch (err) {
    console.error('Admin patch user error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث بيانات المستخدم.' });
  }
});

// GET & PATCH /api/admin/plans — Editable subscription prices, durations, currency, limits, features & entitlements!
adminRouter.get('/plans', async (_req, res) => {
  try {
    await ensurePlatformSeeded();
    const rows = await db
      .select()
      .from(subscriptionPlans)
      .where(ne(subscriptionPlans.tierKey, 'premium'))
      .orderBy(subscriptionPlans.priorityLevel);
    return res.json({
      plans: rows.map((p) => ({
        ...p,
        features: (() => {
          try {
            return JSON.parse(p.featuresJson);
          } catch {
            return [];
          }
        })(),
        entitlements: parsePlanEntitlements(p.entitlementsJson, normalizeTierKey(p.tierKey)),
      })),
    });
  } catch (err) {
    console.error('Admin get plans error:', err);
    return res.status(500).json({ error: 'تعذّر جلب خطط الاشتراك.' });
  }
});

adminRouter.patch('/plans/:tierKey', async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const tierKey = req.params.tierKey;
    const engineEnum = z.enum(ALL_REAL_ENGINE_IDS);
    const schema = z.object({
      nameAr: z.string().min(2).max(80).optional(),
      audienceAr: z.string().min(2).max(160).optional(),
      priceMonthlyUsd: z.number().int().min(0).max(9999).optional(),
      priceIqd: z.number().int().min(0).max(50000000).optional(),
      durationDays: z.number().int().min(1).max(3650).optional(),
      currency: z.enum(['IQD', 'USD']).optional(),
      dailyRequestLimit: z.number().int().min(1).max(100000).optional(),
      imageLimitDaily: z.number().int().min(0).max(10000).optional(),
      videoLimitDaily: z.number().int().min(0).max(5000).optional(),
      maxProjects: z.number().int().min(1).max(50000).optional(),
      features: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
      entitlements: z
        .object({
          allowedEngines: z.array(engineEnum).min(1),
          allowImageGeneration: z.boolean(),
          allowProjectMaster: z.boolean(),
          allowSuperPlatform: z.boolean(),
          prioritySupport: z.boolean(),
          durationPricesUsd: z
            .object({
              '1m': z.number().int().min(0).max(99999).optional(),
              '3m': z.number().int().min(0).max(99999).optional(),
              '6m': z.number().int().min(0).max(99999).optional(),
              '1y': z.number().int().min(0).max(99999).optional(),
            })
            .optional(),
        })
        .optional(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'قيم حدود وأسعار وصلاحيات الباقة غير صالحة.' });

    const updated = await adminUpdatePlanFull({
      tierKey,
      updates: parsed.data,
      admin: { id: req.dbUser!.id, email: req.dbUser!.email },
      ipAddress: getClientIp(req),
    });

    if (!updated) return res.status(404).json({ error: 'الباقة غير موجودة.' });

    return res.json({
      plan: {
        ...updated,
        features: (() => {
          try {
            return JSON.parse(updated.featuresJson);
          } catch {
            return [];
          }
        })(),
        entitlements: parsePlanEntitlements(updated.entitlementsJson, normalizeTierKey(updated.tierKey)),
      },
    });
  } catch (err) {
    console.error('Admin patch plan error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث حدود الباقة.' });
  }
});

// GET & PATCH /api/admin/tools
adminRouter.get('/tools', async (_req, res) => {
  try {
    await ensurePlatformSeeded();
    const rows = await db.select().from(toolsConfig).orderBy(toolsConfig.id);
    return res.json({ tools: rows });
  } catch (err) {
    console.error('Admin get tools error:', err);
    return res.status(500).json({ error: 'تعذّر جلب الأدوات.' });
  }
});

adminRouter.patch('/tools/:slug', async (req: AuthRequest, res) => {
  try {
    const slug = req.params.slug;
    const schema = z.object({
      isEnabled: z.boolean().optional(),
      isFeatured: z.boolean().optional(),
      isNew: z.boolean().optional(),
      minTier: z.enum(['free', 'basic', 'pro', 'ultra', 'premium']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'بيانات غير صالحة.' });

    const [updated] = await db
      .update(toolsConfig)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(toolsConfig.slug, slug))
      .returning();

    if (!updated) return res.status(404).json({ error: 'الأداة غير موجودة.' });

    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_UPDATE_TOOL',
      targetType: 'tool',
      targetId: slug,
      ipAddress: getClientIp(req),
      severity: 'info',
      details: JSON.stringify(parsed.data),
    });

    return res.json({ tool: updated });
  } catch (err) {
    console.error('Admin patch tool error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث حالة الأداة.' });
  }
});

// Announcements / Ads CRUD
adminRouter.get('/announcements', async (_req, res) => {
  const rows = await db.select().from(announcements).orderBy(desc(announcements.createdAt));
  return res.json({ announcements: rows });
});

adminRouter.post('/announcements', async (req: AuthRequest, res) => {
  const schema = z.object({
    titleAr: z.string().min(2).max(160),
    bodyAr: z.string().min(4).max(600),
    placement: z.enum(['banner', 'dashboard', 'sidebar']).default('banner'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'يرجى إدخال عنوان ونص الإعلان.' });

  const [created] = await db
    .insert(announcements)
    .values({ ...parsed.data, isActive: true })
    .returning();

  await logSecurityEvent({
    actorUserId: req.dbUser!.id,
    actorEmail: req.dbUser!.email,
    action: 'ADMIN_CREATE_ANNOUNCEMENT',
    targetType: 'announcement',
    targetId: String(created.id),
    ipAddress: getClientIp(req),
  });

  return res.status(201).json({ announcement: created });
});

adminRouter.patch('/announcements/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const schema = z.object({ isActive: z.boolean() });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) return res.status(400).json({ error: 'بيانات غير صالحة.' });

  const [updated] = await db
    .update(announcements)
    .set({ isActive: parsed.data.isActive })
    .where(eq(announcements.id, id))
    .returning();
  return res.json({ announcement: updated });
});

adminRouter.delete('/announcements/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'معرّف غير صالح.' });
  await db.delete(announcements).where(eq(announcements.id, id));
  return res.json({ ok: true });
});

// Support Reports Management
adminRouter.get('/reports', async (_req, res) => {
  const rows = await db.select().from(supportReports).orderBy(desc(supportReports.createdAt)).limit(100);
  return res.json({ reports: rows });
});

adminRouter.patch('/reports/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const schema = z.object({ status: z.enum(['open', 'in_progress', 'resolved']) });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) return res.status(400).json({ error: 'حالة غير صالحة.' });

  const [updated] = await db
    .update(supportReports)
    .set({ status: parsed.data.status })
    .where(eq(supportReports.id, id))
    .returning();

  await logSecurityEvent({
    actorUserId: req.dbUser!.id,
    actorEmail: req.dbUser!.email,
    action: 'ADMIN_UPDATE_REPORT',
    targetType: 'support_report',
    targetId: String(id),
    ipAddress: getClientIp(req),
    details: `تغيير الحالة إلى ${parsed.data.status}`,
  });

  return res.json({ report: updated });
});

// Site Settings Management
adminRouter.get('/settings', async (_req, res) => {
  await ensurePlatformSeeded();
  const rows = await db
    .select()
    .from(siteSettings)
    .where(
      and(
        ne(siteSettings.key, ANDROID_RELEASE_BLOB_SETTING_KEY),
        ne(siteSettings.key, MANUAL_TRANSFER_CONFIG_SETTING_KEY)
      )
    );
  return res.json({
    settings: rows.filter(
      (row) =>
        !row.key.startsWith('mobile_auth_bridge:') &&
        !row.key.startsWith('qr_quick_login') &&
        !row.key.startsWith('android_signing_') &&
        !row.key.startsWith('global_promo_')
    ),
  });
});

adminRouter.patch('/settings', async (req: AuthRequest, res) => {
  const schema = z.object({
    key: z.string().min(2).max(60),
    value: z.string().max(400),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'بيانات الإعداد غير صالحة.' });
  if (
    parsed.data.key === ANDROID_RELEASE_BLOB_SETTING_KEY ||
    parsed.data.key === MANUAL_TRANSFER_CONFIG_SETTING_KEY ||
    parsed.data.key.startsWith('mobile_auth_bridge:') ||
    parsed.data.key.startsWith('qr_quick_login') ||
    parsed.data.key.startsWith('android_signing_') ||
    parsed.data.key.startsWith('global_promo_')
  ) {
    return res.status(400).json({ error: 'لا يمكن تعديل هذا الإعداد المحمي من هذا المسار.' });
  }

  const [updated] = await db
    .insert(siteSettings)
    .values({ key: parsed.data.key, value: parsed.data.value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { value: parsed.data.value, updatedAt: new Date() },
    })
    .returning();

  await logSecurityEvent({
    actorUserId: req.dbUser!.id,
    actorEmail: req.dbUser!.email,
    action: 'ADMIN_UPDATE_SETTING',
    targetType: 'site_setting',
    targetId: parsed.data.key,
    ipAddress: getClientIp(req),
    details: parsed.data.value,
  });

  if (parsed.data.key === 'gemini_text_model' || parsed.data.key === 'gemini_image_model') {
    invalidateGeminiModelCache();
  }

  return res.json({ setting: updated });
});

// Security & Admin Audit Logs
adminRouter.get('/logs', async (_req, res) => {
  const rows = await db.select().from(adminLogs).orderBy(desc(adminLogs.createdAt)).limit(100);
  return res.json({ logs: rows });
});

// Internal AI Performance & Error Diagnostics (strictly zero API keys or user content)
adminRouter.get('/diagnostics', async (req, res) => {
  const limitRaw = Number(req.query.limit);
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 250) : 100;
  return res.json(getAiDiagnosticsSnapshot(limit));
});

// ================= SUBSCRIPTIONS, PAYMENTS & REVENUE REPORTS =================

// GET /api/admin/subscriptions — View all user subscriptions
adminRouter.get('/subscriptions', async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: userSubscriptions.id,
        userId: userSubscriptions.userId,
        userEmail: users.email,
        userName: users.displayName,
        planTier: userSubscriptions.planTier,
        status: userSubscriptions.status,
        startsAt: userSubscriptions.startsAt,
        expiresAt: userSubscriptions.expiresAt,
        autoRenew: userSubscriptions.autoRenew,
        cancelAtPeriodEnd: userSubscriptions.cancelAtPeriodEnd,
        updatedAt: userSubscriptions.updatedAt,
      })
      .from(userSubscriptions)
      .leftJoin(users, eq(userSubscriptions.userId, users.id))
      .orderBy(desc(userSubscriptions.updatedAt))
      .limit(150);

    return res.json({ subscriptions: rows });
  } catch (err) {
    console.error('Admin get subscriptions error:', err);
    return res.status(500).json({ error: 'تعذّر جلب قائمة الاشتراكات.' });
  }
});

// GET /api/admin/payments — View payment transactions, pending orders, and revenue reports
adminRouter.get('/payments', async (req, res) => {
  try {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';

    const baseQuery = db
      .select({
        id: payments.id,
        referenceId: payments.referenceId,
        userId: payments.userId,
        userEmail: users.email,
        userName: users.displayName,
        planTier: payments.planTier,
        amountUsd: payments.amountUsd,
        amountIqd: payments.amountIqd,
        durationDays: payments.durationDays,
        currency: payments.currency,
        gateway: payments.gateway,
        status: payments.status,
        gatewayPaymentId: payments.gatewayPaymentId,
        failureReason: payments.failureReason,
        verifiedAt: payments.verifiedAt,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .leftJoin(users, eq(payments.userId, users.id));

    const [txRows, allPaymentsForReport, activeSubsRow] = await Promise.all([
      statusFilter && statusFilter !== 'all'
        ? baseQuery.where(eq(payments.status, statusFilter)).orderBy(desc(payments.createdAt)).limit(200)
        : baseQuery.orderBy(desc(payments.createdAt)).limit(200),
      db
        .select({
          planTier: payments.planTier,
          currency: payments.currency,
          amountUsd: payments.amountUsd,
          amountIqd: payments.amountIqd,
          status: payments.status,
        })
        .from(payments),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(userSubscriptions)
        .where(eq(userSubscriptions.status, 'active')),
    ]);

    let totalRevenueIqd = 0;
    let totalRevenueUsd = 0;
    let paidCount = 0;
    let pendingCount = 0;
    let failedCount = 0;
    let cancelledCount = 0;
    const byTier: Record<string, { count: number; totalIqd: number; totalUsd: number }> = {
      pro: { count: 0, totalIqd: 0, totalUsd: 0 },
      premium: { count: 0, totalIqd: 0, totalUsd: 0 },
    };

    for (const p of allPaymentsForReport) {
      if (p.status === 'paid') {
        paidCount += 1;
        if (p.currency === 'USD') {
          totalRevenueUsd += p.amountUsd;
        } else {
          totalRevenueIqd += p.amountIqd;
        }
        if (byTier[p.planTier]) {
          byTier[p.planTier].count += 1;
          if (p.currency === 'USD') byTier[p.planTier].totalUsd += p.amountUsd;
          else byTier[p.planTier].totalIqd += p.amountIqd;
        }
      } else if (p.status === 'pending') {
        pendingCount += 1;
      } else if (p.status === 'cancelled') {
        cancelledCount += 1;
      } else if (p.status === 'failed' || p.status === 'expired') {
        failedCount += 1;
      }
    }

    return res.json({
      payments: txRows,
      report: {
        totalRevenueIqd,
        totalRevenueUsd,
        paidCount,
        pendingCount,
        failedCount,
        cancelledCount,
        activeSubscriptions: activeSubsRow[0]?.count ?? 0,
        byTier,
      },
      gatewayStatus: getQiCardGatewayStatus(),
    });
  } catch (err) {
    console.error('Admin get payments error:', err);
    return res.status(500).json({ error: 'تعذّر جلب عمليات الدفع وتقارير الإيرادات.' });
  }
});

// POST /api/admin/payments/:referenceId/recheck — Re-verify a pending order against official Qi Card API
adminRouter.post('/payments/:referenceId/recheck', async (req: AuthRequest, res) => {
  try {
    const referenceId = String(req.params.referenceId || '').trim();
    const [payment] = await db
      .select()
      .from(payments)
      .where(eq(payments.referenceId, referenceId))
      .limit(1);

    if (!payment) return res.status(404).json({ error: 'عملية الدفع غير موجودة.' });
    if (payment.status === 'paid') {
      return res.json({ status: 'paid', message: 'هذه العملية مؤكدة ومدفوعة بالفعل.' });
    }

    const gateway = getQiCardGatewayStatus();
    if (!gateway.configured) {
      return res.status(503).json({
        error: 'بوابة Qi Card غير مهيأة في إعدادات الخادم بعد؛ لا يمكن التحقق المباشر بدون بيانات التاجر الرسمية.',
      });
    }

    const check = await fetchQiCardPaymentStatus({
      gatewayPaymentId: payment.gatewayPaymentId,
      referenceId,
    });
    if (!check.ok) {
      return res.status(check.httpStatus || 502).json({ error: check.errorAr });
    }

    if (check.status === 'paid') {
      const activated = await activateSubscriptionFromConfirmedPayment({
        referenceId,
        gatewayPaymentId: check.gatewayPaymentId,
        paidAmount: check.paidAmount,
        paidCurrency: check.paidCurrency,
        source: 'server_verify',
        actorIp: getClientIp(req),
      });
      if (!activated.ok) return res.status(409).json({ error: activated.errorAr });
      return res.json({ status: 'paid', message: 'تم تأكيد الدفع من Qi Card وتفعيل اشتراك المستخدم تلقائياً.' });
    }

    if (check.status !== 'pending' && check.status !== payment.status) {
      await db
        .update(payments)
        .set({
          status: check.status,
          failureReason: check.failureReason || `حالة البوابة: ${check.rawStatus}`,
          updatedAt: new Date(),
        })
        .where(eq(payments.id, payment.id));
    }

    return res.json({
      status: check.status,
      message: `تم فحص العملية لدى Qi Card والحالة الحالية هي: ${check.status}.`,
    });
  } catch (err) {
    console.error('Admin payment recheck error:', err);
    return res.status(500).json({ error: 'تعذّر إعادة فحص العملية حالياً.' });
  }
});

// GET /api/admin/payments/export — Safe CSV export of all payment transactions
adminRouter.get('/payments/export', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        referenceId: payments.referenceId,
        userEmail: users.email,
        userName: users.displayName,
        planTier: payments.planTier,
        amountIqd: payments.amountIqd,
        amountUsd: payments.amountUsd,
        currency: payments.currency,
        durationDays: payments.durationDays,
        gateway: payments.gateway,
        status: payments.status,
        gatewayPaymentId: payments.gatewayPaymentId,
        failureReason: payments.failureReason,
        verifiedAt: payments.verifiedAt,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .leftJoin(users, eq(payments.userId, users.id))
      .orderBy(desc(payments.createdAt))
      .limit(2000);

    const headers = [
      'Reference ID',
      'User Email',
      'User Name',
      'Plan Tier',
      'Amount IQD',
      'Amount USD',
      'Currency',
      'Duration Days',
      'Gateway',
      'Status',
      'Gateway Payment ID',
      'Failure Reason',
      'Verified At',
      'Created At',
    ];

    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) =>
        [
          r.referenceId || '',
          r.userEmail || '',
          r.userName || '',
          r.planTier,
          r.amountIqd,
          r.amountUsd,
          r.currency,
          r.durationDays,
          r.gateway,
          r.status,
          r.gatewayPaymentId || '',
          r.failureReason || '',
          r.verifiedAt ? r.verifiedAt.toISOString() : '',
          r.createdAt ? r.createdAt.toISOString() : '',
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];

    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_EXPORT_PAYMENTS_CSV',
      targetType: 'payments',
      ipAddress: getClientIp(req),
      severity: 'info',
      details: `تصدير سجل المدفوعات (${rows.length} سجل)`,
    });

    const csvContent = `\uFEFF${lines.join('\r\n')}`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="dabberha-payments-${new Date().toISOString().slice(0, 10)}.csv"`
    );
    return res.send(csvContent);
  } catch (err) {
    console.error('Admin export payments CSV error:', err);
    return res.status(500).json({ error: 'تعذّر تصدير سجل العمليات.' });
  }
});

// GET /api/admin/pm-projects — Manage Project Master 5.0 projects across the platform
adminRouter.get('/pm-projects', async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: pmProjects.id,
        title: pmProjects.title,
        projectType: pmProjects.projectType,
        status: pmProjects.status,
        progressPercent: pmProjects.progressPercent,
        createdAt: pmProjects.createdAt,
        updatedAt: pmProjects.updatedAt,
        ownerEmail: users.email,
        ownerName: users.displayName,
      })
      .from(pmProjects)
      .leftJoin(users, eq(pmProjects.userId, users.id))
      .orderBy(desc(pmProjects.updatedAt))
      .limit(100);

    return res.json({ projects: rows });
  } catch (err) {
    console.error('Admin get pm-projects error:', err);
    return res.status(500).json({ error: 'تعذّر جلب مشاريع Project Master.' });
  }
});

// DELETE /api/admin/pm-projects/:id — Admin removal of a Project Master project
adminRouter.delete('/pm-projects/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'معرّف المشروع غير صالح.' });
    const deleted = await db.delete(pmProjects).where(eq(pmProjects.id, id)).returning({ id: pmProjects.id });
    if (!deleted.length) return res.status(404).json({ error: 'المشروع غير موجود.' });
    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_DELETE_PM_PROJECT',
      targetType: 'pm_project',
      targetId: String(id),
      ipAddress: getClientIp(req),
      severity: 'warning',
      details: `حذف مشروع Project Master رقم ${id}`,
    });
    return res.json({ ok: true, id });
  } catch (err) {
    console.error('Admin delete pm-project error:', err);
    return res.status(500).json({ error: 'تعذّر حذف المشروع.' });
  }
});

// GET /api/admin/providers — Live AI Model Center (Gemini, Groq, OpenRouter) + Performance Diagnostics
adminRouter.get('/providers', async (_req, res) => {
  try {
    const [modelCenter, diagnostics] = await Promise.all([
      getModelCenterStatus(),
      Promise.resolve(getAiDiagnosticsSnapshot(100)),
    ]);
    return res.json({
      providers: modelCenter.providers,
      diagnostics: diagnostics.summary,
      recentRequests: diagnostics.entries.slice(0, 40),
    });
  } catch (err) {
    console.error('Admin get providers error:', err);
    return res.status(500).json({ error: 'تعذّر جلب حالة مزودي الذكاء الاصطناعي.' });
  }
});

// GET /api/admin/speed-enforcement — Live 5-tier SLA metrics, violations, and auto-repair log
adminRouter.get('/speed-enforcement', async (req, res) => {
  try {
    const limitRaw = Number(req.query.limit);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 150) : 50;
    return res.json(getSpeedEnforcementSnapshot(limit));
  } catch (err) {
    console.error('Admin speed-enforcement snapshot error:', err);
    return res.status(500).json({ error: 'تعذّر جلب تقرير رقابة السرعة والإصلاح التلقائي.' });
  }
});

// POST /api/admin/speed-enforcement/run-benchmark — Executes real live 5-tier speed test + auto-repair + re-test
adminRouter.post('/speed-enforcement/run-benchmark', async (req: AuthRequest, res) => {
  try {
    const report = await runLiveSpeedEnforcementSuite(async (spec) => {
      const result = await generateText({
        task: spec.task,
        prompt: spec.prompt,
        systemInstruction: spec.systemInstruction,
        jsonMode: spec.jsonMode,
      });
      return {
        text: result.text,
        model: result.model,
        provider: result.provider,
        durationMs: result.durationMs,
        cacheHit: result.cacheHit,
      };
    });

    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_RUN_SPEED_BENCHMARK',
      targetType: 'speed_enforcement',
      ipAddress: getClientIp(req),
      severity: 'info',
      details: `نجاح ${report.passedAfterRepair}/${report.totalCases} · تجاوزات قبل الإصلاح ${report.violationsBeforeRepair} · بعد الإصلاح ${report.violationsAfterRepair}`,
    });

    return res.json({
      report,
      snapshot: getSpeedEnforcementSnapshot(50),
    });
  } catch (err) {
    console.error('Admin run speed benchmark error:', err);
    return res.status(500).json({ error: 'تعذّر تشغيل اختبار السرعة الحي حالياً.' });
  }
});

// POST /api/admin/speed-enforcement/reset — Clears adaptive model demotions and response cache safely
adminRouter.post('/speed-enforcement/reset', async (req: AuthRequest, res) => {
  try {
    resetSpeedEnforcementState();
    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_RESET_SPEED_ENGINE',
      targetType: 'speed_enforcement',
      ipAddress: getClientIp(req),
      severity: 'info',
      details: 'إعادة ضبط ذاكرة السرعة المؤقتة وسياسات التكيّف التلقائي',
    });
    return res.json({ ok: true, snapshot: getSpeedEnforcementSnapshot(50) });
  } catch (err) {
    console.error('Admin reset speed engine error:', err);
    return res.status(500).json({ error: 'تعذّر إعادة ضبط محرك السرعة.' });
  }
});

// =========================================================================
// ADMIN AI ENGINE CENTER (All 6 Free Engines, Live Probes, Priority & Diagnostics)
// =========================================================================

// GET /api/admin/engine-center
adminRouter.get('/engine-center', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1';
    const snapshot = await getAdminEngineCenterSnapshot(forceRefresh);
    return res.json(snapshot);
  } catch (err) {
    console.error('Admin engine-center snapshot error:', err);
    return res.status(500).json({ error: 'تعذّر جلب حالة مركز محركات الذكاء الاصطناعي.' });
  }
});

// POST /api/admin/engine-center/refresh
adminRouter.post('/engine-center/refresh', async (req: AuthRequest, res) => {
  try {
    const snapshot = await getAdminEngineCenterSnapshot(true);
    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_REFRESH_ENGINE_CATALOGS',
      targetType: 'engine_center',
      ipAddress: getClientIp(req),
      severity: 'info',
      details: `تحديث كتالوج النماذج المجانية (${snapshot.totalVerifiedFreeModels} نموذج مُتحقَّق)`,
    });
    return res.json(snapshot);
  } catch (err) {
    console.error('Admin engine-center refresh error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث قوائم النماذج المجانية.' });
  }
});

// POST /api/admin/engine-center/test
adminRouter.post('/engine-center/test', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        engine: z.enum(['auto', 'daberha-ultra', 'gpt', 'claude', 'gemini', 'groq', 'openrouter']),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'معرّف المحرك غير صالح.' });
    }
    const result = await testLiveEngineConnection(parsed.data.engine as DaberhaEngineId);
    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_TEST_ENGINE_CONNECTION',
      targetType: 'engine_center',
      targetId: parsed.data.engine,
      ipAddress: getClientIp(req),
      severity: result.ok ? 'info' : 'warning',
      details: result.ok
        ? `نجح الاتصال (${result.actualModelId}) خلال ${result.durationMs}ms`
        : result.error || 'فشل الاتصال',
    });
    const snapshot = await getAdminEngineCenterSnapshot(false);
    return res.json({ testResult: result, snapshot });
  } catch (err) {
    console.error('Admin engine-center test error:', err);
    return res.status(500).json({ error: 'تعذّر اختبار اتصال المحرك.' });
  }
});

// PATCH /api/admin/engine-center/config
adminRouter.patch('/engine-center/config', async (req: AuthRequest, res) => {
  try {
    const engineEnum = z.enum(['daberha-ultra', 'gpt', 'claude', 'gemini', 'groq', 'openrouter']);
    const parsed = z
      .object({
        disabledEngines: z.array(engineEnum).optional(),
        priorityOrder: z.array(engineEnum).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'إعدادات أولوية أو تفعيل المحركات غير صالحة.' });
    }
    const config = await saveAdminEngineConfig({
      disabledEngines: parsed.data.disabledEngines as DaberhaEngineId[] | undefined,
      priorityOrder: parsed.data.priorityOrder as DaberhaEngineId[] | undefined,
    });
    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_UPDATE_ENGINE_CONFIG',
      targetType: 'engine_center',
      ipAddress: getClientIp(req),
      severity: 'info',
      details: JSON.stringify(config),
    });
    const snapshot = await getAdminEngineCenterSnapshot(false);
    return res.json({ config, snapshot });
  } catch (err) {
    console.error('Admin engine-center config error:', err);
    return res.status(500).json({ error: 'تعذّر حفظ إعدادات المحركات.' });
  }
});

// =========================================================================
// ADMIN EMAIL OTP & PERSISTENT SESSION SECURITY CONTROLS (Admin-Only)
// =========================================================================

// GET /api/admin/otp-settings — Policy settings, email provider status, counters, sanitized logs (NEVER OTP codes)
adminRouter.get('/otp-settings', async (_req, res) => {
  try {
    await ensurePlatformSeeded();
    const overview = await getAdminOtpOverview();
    return res.json(overview);
  } catch (err) {
    console.error('Admin get otp-settings error:', err);
    return res.status(500).json({ error: 'تعذّر جلب إعدادات التحقق عبر البريد الإلكتروني (OTP).' });
  }
});

// PATCH /api/admin/otp-settings — Update OTP toggle, expiry minutes, resend cooldown, max attempts, session lifetime
adminRouter.patch('/otp-settings', async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const schema = z.object({
      otpEnabled: z.boolean().optional(),
      expiryMinutes: z.number().int().min(1).max(30).optional(),
      resendCooldownSeconds: z.number().int().min(30).max(300).optional(),
      maxAttempts: z.number().int().min(3).max(10).optional(),
      sessionDurationDays: z.number().int().min(1).max(90).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'قيم إعدادات التحقق (OTP) غير صالحة.' });
    }

    const policy = await updateOtpPolicySettings(parsed.data);

    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_UPDATE_OTP_SETTINGS',
      targetType: 'otp_security',
      ipAddress: getClientIp(req),
      severity: 'security',
      details: `OTP=${policy.otpEnabled ? 'مفعّل' : 'معطّل'} · صلاحية=${policy.expiryMinutes}د · إعادة إرسال=${policy.resendCooldownSeconds}ث · محاولات=${policy.maxAttempts} · جلسة=${policy.sessionDurationDays}ي`,
    });

    const overview = await getAdminOtpOverview();
    return res.json(overview);
  } catch (err) {
    console.error('Admin patch otp-settings error:', err);
    return res.status(500).json({ error: 'تعذّر حفظ إعدادات التحقق عبر البريد الإلكتروني.' });
  }
});

// POST /api/admin/otp-settings/test-smtp — Verify real Gmail SMTP handshake & send test email to a recipient
adminRouter.post('/otp-settings/test-smtp', async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const schema = z.object({
      toEmail: z.string().trim().email().max(160),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال عنوان بريد إلكتروني صالح للاختبار.' });
    }

    const toEmail = parsed.data.toEmail.toLowerCase();
    const ipAddress = getClientIp(req);
    const result = await sendSmtpDiagnosticTestEmail(toEmail);

    await recordOtpDeliveryEvent({
      userId: req.dbUser!.id,
      recipientEmail: toEmail,
      eventType: result.status === 'not_configured' ? 'config_error' : 'send',
      status: result.status,
      provider: result.provider,
      errorMessage: result.sent ? `SMTP test delivered (${result.messageId || 'ok'})` : result.diagnosticError || result.errorAr,
      ipAddress,
    });

    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_TEST_GMAIL_SMTP',
      targetType: 'otp_security',
      ipAddress,
      severity: result.sent ? 'info' : 'warning',
      details: `to=${toEmail} · status=${result.status}`,
    });

    if (!result.sent) {
      return res.status(result.status === 'not_configured' ? 503 : 502).json({
        ok: false,
        status: result.status,
        error: result.errorAr || 'فشل إرسال رسالة الاختبار عبر Gmail SMTP.',
        diagnosticError: result.diagnosticError,
      });
    }

    return res.json({
      ok: true,
      status: 'sent',
      provider: result.provider,
      messageId: result.messageId,
      message: `تم التحقق من اتصال Gmail SMTP وإرسال رسالة الاختبار بنجاح إلى ${toEmail}.`,
    });
  } catch (err) {
    console.error('Admin test Gmail SMTP error:', err);
    return res.status(500).json({ error: 'حدث خطأ غير متوقع أثناء اختبار اتصال Gmail SMTP.' });
  }
});

// =========================================================================
// HUMAN VERIFICATION (CLOUDFLARE TURNSTILE & ANTI-BOT) ADMIN CONTROLS
// =========================================================================

// GET /api/admin/human-verification — Policy, runtime env readiness (no secret!), KPI stats, and bot logs
adminRouter.get('/human-verification', async (_req, res) => {
  try {
    await ensurePlatformSeeded();
    const overview = await getAdminHumanVerificationOverview();
    return res.json(overview);
  } catch (err) {
    console.error('Admin get human-verification error:', err);
    return res.status(500).json({ error: 'تعذّر جلب إعدادات وإحصائيات نظام التحقق البشري.' });
  }
});

// PATCH /api/admin/human-verification — Toggle master/page controls, public Site Key, hostnames & rate limits
adminRouter.patch('/human-verification', async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const schema = z.object({
      enabled: z.boolean().optional(),
      siteKey: z.string().trim().max(128).optional(),
      requireOnRegister: z.boolean().optional(),
      requireOnLogin: z.boolean().optional(),
      requireOnForgotPassword: z.boolean().optional(),
      requireOnSuspiciousAuth: z.boolean().optional(),
      allowedHostnames: z.array(z.string().trim().max(160)).max(20).optional(),
      maxRegisterAttemptsPer15Min: z.number().int().min(2).max(50).optional(),
      maxLoginAttemptsPer15Min: z.number().int().min(3).max(60).optional(),
      maxForgotAttemptsPer15Min: z.number().int().min(2).max(30).optional(),
      minSubmitDelayMs: z.number().int().min(0).max(5000).optional(),
      tokenMaxAgeSeconds: z.number().int().min(60).max(600).optional(),
      language: z.enum(['auto', 'ar', 'en']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'قيم إعدادات التحقق البشري غير صالحة.' });
    }

    const updatedPolicy = await updateHumanVerificationPolicy(parsed.data);
    invalidatePublicConfigCache();

    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_UPDATE_HUMAN_VERIFICATION',
      targetType: 'human_verification',
      ipAddress: getClientIp(req),
      severity: 'security',
      details: `enabled=${updatedPolicy.enabled} · register=${updatedPolicy.requireOnRegister} · login=${updatedPolicy.requireOnLogin} · forgot=${updatedPolicy.requireOnForgotPassword} · suspicious=${updatedPolicy.requireOnSuspiciousAuth}`,
    });

    const overview = await getAdminHumanVerificationOverview();
    return res.json(overview);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'تعذّر حفظ إعدادات التحقق البشري.';
    const status = msg.includes('تجريبية') ? 400 : 500;
    return res.status(status).json({ error: msg });
  }
});

// =========================================================================
// ANDROID APK DOWNLOAD CENTER MANAGEMENT (ADMIN ONLY — STRICT RBAC)
// =========================================================================

// GET /api/admin/android-release — Fetch current manifest + live verified status
adminRouter.get('/android-release', async (_req, res) => {
  try {
    await ensurePlatformSeeded();
    const [manifest, publicStatus] = await Promise.all([
      loadAndroidReleaseManifest(),
      getPublicAndroidReleaseStatus(true),
    ]);
    return res.json({ manifest, publicStatus });
  } catch (err) {
    console.error('Admin get android-release error:', err);
    return res.status(500).json({ error: 'تعذّر جلب إعدادات إصدار تطبيق Android.' });
  }
});

// PUT /api/admin/android-release — Save & live-verify external direct HTTPS APK URL (R2/GCS/S3/GitHub Releases)
adminRouter.put('/android-release', async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const schema = z.object({
      externalUrl: z.string().trim().min(12).max(1000),
      version: z.string().trim().min(3).max(32),
      sha256: z.string().trim().length(64),
      changelog: z.union([z.string().max(4000), z.array(z.string().max(220)).max(20)]).default(''),
      minAndroidVersion: z.string().trim().min(3).max(40).optional(),
      fileSizeBytes: z.number().int().positive().max(262_144_000).optional(),
      enabled: z.boolean().default(true),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'يرجى التحقق من صحة رابط HTTPS، رقم الإصدار، وبصمة SHA-256 (64 حرفاً سداسياً).',
      });
    }

    const result = await saveExternalAndroidRelease({
      ...parsed.data,
      updatedByUserId: req.dbUser!.id,
    });

    if (!result.ok) {
      return res.status(400).json({ error: result.errorAr || 'تعذّر التحقق من رابط ملف APK.' });
    }

    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_UPDATE_ANDROID_RELEASE_EXTERNAL',
      targetType: 'android_release',
      ipAddress: getClientIp(req),
      severity: 'info',
      details: `version=${parsed.data.version} · enabled=${parsed.data.enabled}`,
    });

    const manifest = await loadAndroidReleaseManifest();
    return res.json({
      ok: true,
      manifest,
      publicStatus: result.publicStatus,
      message: 'تم التحقق من رابط ملف APK وحفظ معلومات الإصدار بنجاح.',
    });
  } catch (err) {
    console.error('Admin put android-release error:', err);
    return res.status(500).json({ error: 'تعذّر حفظ إصدار تطبيق Android حالياً.' });
  }
});

// POST /api/admin/android-release/upload — Admin-only binary APK upload (isolated runtime storage, real SHA-256)
adminRouter.post(
  '/android-release/upload',
  express.raw({
    type: ['application/vnd.android.package-archive', 'application/octet-stream'],
    limit: '250mb',
  }),
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buffer.byteLength === 0) {
        return res.status(400).json({ error: 'لم يتم استلام بيانات ملف APK.' });
      }

      const rawVersion = String(req.headers['x-apk-version'] || '').trim();
      const rawFileName = decodeURIComponent(String(req.headers['x-apk-filename'] || 'daberha-ai.apk'));
      const rawMinOs = decodeURIComponent(String(req.headers['x-apk-min-android'] || 'Android 8.0+'));
      const rawChangelogB64 = String(req.headers['x-apk-changelog-b64'] || '');
      let changelogText = '';
      if (rawChangelogB64) {
        try {
          changelogText = Buffer.from(rawChangelogB64, 'base64').toString('utf8');
        } catch {
          changelogText = '';
        }
      }

      const result = await saveUploadedApkRelease({
        buffer,
        originalFileName: rawFileName,
        version: rawVersion,
        changelog: changelogText,
        minAndroidVersion: rawMinOs,
        enabled: true,
        updatedByUserId: req.dbUser!.id,
      });

      if (!result.ok) {
        return res.status(400).json({ error: result.errorAr || 'ملف APK غير صالح.' });
      }

      await logSecurityEvent({
        actorUserId: req.dbUser!.id,
        actorEmail: req.dbUser!.email,
        action: 'ADMIN_UPLOAD_ANDROID_APK',
        targetType: 'android_release',
        ipAddress: getClientIp(req),
        severity: 'info',
        details: `version=${rawVersion} · size=${buffer.byteLength} · sha256=${result.publicStatus?.sha256 || ''}`,
      });

      const manifest = await loadAndroidReleaseManifest();
      return res.json({
        ok: true,
        manifest,
        publicStatus: result.publicStatus,
        message: 'تم فحص ملف APK وحساب بصمة SHA-256 الحقيقية وتفعيل صفحة التنزيل بنجاح.',
      });
    } catch (err) {
      console.error('Admin upload android APK error:', err);
      return res.status(500).json({ error: 'تعذّر رفع ومعالجة ملف APK.' });
    }
  }
);

// DELETE /api/admin/android-release — Disable/remove active APK release (returns /download to preparing state)
adminRouter.delete('/android-release', async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    await clearAndroidRelease(req.dbUser!.id);
    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_CLEAR_ANDROID_RELEASE',
      targetType: 'android_release',
      ipAddress: getClientIp(req),
      severity: 'warning',
      details: 'Android APK release disabled/cleared',
    });
    const publicStatus = await getPublicAndroidReleaseStatus(true);
    return res.json({
      ok: true,
      publicStatus,
      message: 'تم إيقاف الإصدار الحالي وعادت صفحة /download إلى حالة «التطبيق قيد التجهيز».',
    });
  } catch (err) {
    console.error('Admin delete android-release error:', err);
    return res.status(500).json({ error: 'تعذّر إزالة الإصدار الحالي.' });
  }
});

// =========================================================================
// iOS IPA DOWNLOAD CENTER MANAGEMENT (ADMIN ONLY — STRICT RBAC)
// =========================================================================

adminRouter.get('/ios-release', async (_req, res) => {
  try {
    await ensurePlatformSeeded();
    const [manifest, publicStatus] = await Promise.all([
      loadIosReleaseManifest(),
      getPublicIosReleaseStatus(true),
    ]);
    return res.json({ manifest, publicStatus });
  } catch (err) {
    console.error('Admin get ios-release error:', err);
    return res.status(500).json({ error: 'تعذّر جلب إعدادات إصدار تطبيق iOS.' });
  }
});

adminRouter.put('/ios-release', async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const schema = z.object({
      externalUrl: z.string().trim().min(12).max(1200),
      releasePageUrl: z.string().trim().max(1200).optional().nullable(),
      signingMode: z.enum(['unsigned_ksign', 'signed']).optional(),
      version: z.string().trim().min(3).max(32).default('1.0.1'),
      buildNumber: z.coerce.number().int().min(1).max(999_999).default(2),
      sha256: z.string().trim().length(64),
      fileName: z.string().trim().min(4).max(80).optional(),
      minIosVersion: z.string().trim().min(3).max(32).optional(),
      fileSizeBytes: z.coerce.number().int().positive().max(367_001_600).optional(),
      changelog: z.union([z.string().max(4000), z.array(z.string().max(220)).max(20)]).optional(),
      changelogEn: z.union([z.string().max(4000), z.array(z.string().max(220)).max(20)]).optional(),
      enabled: z.boolean().default(true),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'يرجى التحقق من رابط IPA المباشر (HTTPS)، رقم الإصدار، رقم البناء، وبصمة SHA-256 (64 حرفاً سداسياً).',
      });
    }

    const result = await saveExternalIosRelease(parsed.data);
    if (!result.ok) {
      return res.status(400).json({ error: result.errorAr || 'تعذّر التحقق من رابط ملف IPA.' });
    }

    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_UPDATE_IOS_RELEASE_EXTERNAL',
      targetType: 'ios_release',
      ipAddress: getClientIp(req),
      severity: 'info',
      details: `version=${parsed.data.version} · build=${parsed.data.buildNumber} · enabled=${parsed.data.enabled}`,
    });

    const manifest = await loadIosReleaseManifest();
    return res.json({
      ok: true,
      manifest,
      publicStatus: result.publicStatus,
      message: 'تم التحقق الحي من رابط ملف IPA وحفظ إصدار iOS بنجاح.',
    });
  } catch (err) {
    console.error('Admin put ios-release error:', err);
    return res.status(500).json({ error: 'تعذّر حفظ إصدار تطبيق iOS حالياً.' });
  }
});

// POST /api/admin/ios-release/upload — Admin-only binary IPA upload into isolated website storage with real SHA-256
adminRouter.post(
  '/ios-release/upload',
  express.raw({
    type: ['application/octet-stream', 'application/zip', 'application/x-ios-app'],
    limit: '250mb',
  }),
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buffer.byteLength === 0) {
        return res.status(400).json({ error: 'لم يتم استلام بيانات ملف IPA.' });
      }

      const rawVersion = String(req.headers['x-ipa-version'] || '1.0.1').trim();
      const rawBuildNumber = Number(req.headers['x-ipa-build'] || 2);
      const rawFileName = decodeURIComponent(String(req.headers['x-ipa-filename'] || 'DABERHA-AI.ipa'));
      const rawMinOs = decodeURIComponent(String(req.headers['x-ipa-min-ios'] || 'iOS 15.0+'));
      const rawSigningMode = String(req.headers['x-ipa-signing-mode'] || 'unsigned_ksign').trim();
      const rawReleasePageUrl = String(req.headers['x-ipa-release-url'] || '').trim() || null;

      const result = await saveUploadedIpaRelease({
        buffer,
        originalFileName: rawFileName,
        version: rawVersion,
        buildNumber: Number.isInteger(rawBuildNumber) && rawBuildNumber > 0 ? rawBuildNumber : 2,
        signingMode: rawSigningMode === 'signed' ? 'signed' : 'unsigned_ksign',
        minIosVersion: rawMinOs,
        releasePageUrl: rawReleasePageUrl,
        enabled: true,
      });

      if (!result.ok) {
        return res.status(400).json({ error: result.errorAr || 'ملف IPA غير صالح.' });
      }

      await logSecurityEvent({
        actorUserId: req.dbUser!.id,
        actorEmail: req.dbUser!.email,
        action: 'ADMIN_UPLOAD_IOS_IPA',
        targetType: 'ios_release',
        ipAddress: getClientIp(req),
        severity: 'info',
        details: `version=${rawVersion} · build=${rawBuildNumber} · size=${buffer.byteLength} · sha256=${result.publicStatus?.sha256 || ''}`,
      });

      const manifest = await loadIosReleaseManifest();
      return res.json({
        ok: true,
        manifest,
        publicStatus: result.publicStatus,
        message: 'تم فحص ملف DABERHA-AI.ipa وحفظه في تخزين الموقع وحساب بصمة SHA-256 الحقيقية وتفعيل التنزيل بنجاح.',
      });
    } catch (err) {
      console.error('Admin upload iOS IPA error:', err);
      return res.status(500).json({ error: 'تعذّر رفع ومعالجة ملف IPA.' });
    }
  }
);

adminRouter.delete('/ios-release', async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    await clearIosRelease();
    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_CLEAR_IOS_RELEASE',
      targetType: 'ios_release',
      ipAddress: getClientIp(req),
      severity: 'warning',
      details: 'iOS IPA release disabled/cleared',
    });
    const publicStatus = await getPublicIosReleaseStatus(true);
    return res.json({
      ok: true,
      publicStatus,
      message: 'تم إيقاف رابط iOS IPA وعادت بطاقة iOS إلى حالة انتظار النشر الموقّع.',
    });
  } catch (err) {
    console.error('Admin delete ios-release error:', err);
    return res.status(500).json({ error: 'تعذّر إزالة إصدار iOS الحالي.' });
  }
});

// =========================================================================
// MANUAL SUBSCRIPTION & ADMIN CONTROL SYSTEM (STRICT ADMIN RBAC)
// =========================================================================

// GET /api/admin/subscriptions/subscribers — Search users & live subscription states
adminRouter.get('/subscriptions/subscribers', async (req, res) => {
  try {
    await ensurePlatformSeeded();
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const tierFilter = typeof req.query.tier === 'string' ? req.query.tier : 'all';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
    const subscribers = await searchAdminSubscribers({
      query,
      tierFilter,
      statusFilter,
      limit: 150,
    });
    return res.json({ subscribers });
  } catch (err) {
    console.error('Admin get subscribers error:', err);
    return res.status(500).json({ error: 'تعذّر جلب قائمة المشتركين.' });
  }
});

// GET /api/admin/subscriptions/users/:userId/logs — Per-user admin subscription audit trail
adminRouter.get('/subscriptions/users/:userId/logs', async (req, res) => {
  try {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ error: 'معرّف المستخدم غير صالح.' });
    }
    const logs = await getAdminLogsForUser(userId);
    return res.json({ logs });
  } catch (err) {
    console.error('Admin user subscription logs error:', err);
    return res.status(500).json({ error: 'تعذّر جلب سجل عمليات الإدارة لهذا المستخدم.' });
  }
});

// POST /api/admin/subscriptions/grant — Manually grant Basic / Pro / Ultra with preset, custom days, or exact dates
adminRouter.post('/subscriptions/grant', async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const schema = z.object({
      userId: z.number().int().positive(),
      planTier: z.enum(['basic', 'pro', 'ultra']),
      durationPreset: z.enum(['1m', '3m', '6m', '1y', 'custom']).optional(),
      customDays: z.number().int().min(1).max(3650).optional(),
      startsAt: z.string().optional().nullable(),
      expiresAt: z.string().optional().nullable(),
      adminNote: z.string().max(400).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات منح الاشتراك غير صالحة.' });
    }

    const result = await adminGrantManualSubscription({
      targetUserId: parsed.data.userId,
      planTier: parsed.data.planTier,
      durationPreset: parsed.data.durationPreset,
      customDays: parsed.data.customDays,
      startsAt: parsed.data.startsAt,
      expiresAt: parsed.data.expiresAt,
      adminNote: parsed.data.adminNote,
      admin: { id: req.dbUser!.id, email: req.dbUser!.email },
      ipAddress: getClientIp(req),
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }

    return res.status(201).json({
      ok: true,
      subscription: result.subscription,
      effectiveTier: result.effectiveTier,
      message: 'تم منح الاشتراك وتحديث صلاحيات المستخدم فوراً.',
    });
  } catch (err) {
    console.error('Admin grant subscription error:', err);
    return res.status(500).json({ error: 'تعذّر منح الاشتراك اليدوي حالياً.' });
  }
});

// POST /api/admin/subscriptions/users/:userId/action — Extend, shorten, suspend, reactivate, or cancel
adminRouter.post('/subscriptions/users/:userId/action', async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ error: 'معرّف المستخدم غير صالح.' });
    }

    const schema = z.object({
      action: z.enum(['extend', 'shorten', 'suspend', 'reactivate', 'cancel']),
      days: z.number().int().min(1).max(3650).optional(),
      newExpiresAt: z.string().optional().nullable(),
      adminNote: z.string().max(400).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'إجراء الاشتراك المطلوب غير صالح.' });
    }

    const result = await adminMutateUserSubscription({
      targetUserId: userId,
      action: parsed.data.action,
      days: parsed.data.days,
      newExpiresAt: parsed.data.newExpiresAt,
      adminNote: parsed.data.adminNote,
      admin: { id: req.dbUser!.id, email: req.dbUser!.email },
      ipAddress: getClientIp(req),
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }

    return res.json({
      ok: true,
      subscription: result.subscription,
      effectiveTier: result.effectiveTier,
      message: result.message,
    });
  } catch (err) {
    console.error('Admin subscription lifecycle action error:', err);
    return res.status(500).json({ error: 'تعذّر تنفيذ الإجراء على الاشتراك حالياً.' });
  }
});

// GET /api/admin/subscriptions/orders — Payment order tracking board (all 6 statuses)
adminRouter.get('/subscriptions/orders', async (req, res) => {
  try {
    await ensurePlatformSeeded();
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const search = typeof req.query.q === 'string' ? req.query.q : '';
    const data = await listAdminManualOrders({ status, search });
    return res.json(data);
  } catch (err) {
    console.error('Admin list subscription orders error:', err);
    return res.status(500).json({ error: 'تعذّر جلب طلبات الاشتراك.' });
  }
});

// PATCH /api/admin/subscriptions/orders/:orderId/status — Update open order status (never approves directly)
adminRouter.patch('/subscriptions/orders/:orderId/status', async (req: AuthRequest, res) => {
  try {
    const orderId = Number(req.params.orderId);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'معرّف الطلب غير صالح.' });
    }
    const schema = z.object({
      status: z.enum(['pending', 'awaiting_payment', 'payment_verification', 'cancelled']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'حالة الطلب غير صالحة.' });
    }

    const result = await adminUpdateOpenOrderStatus({
      orderId,
      status: parsed.data.status,
      admin: { id: req.dbUser!.id, email: req.dbUser!.email },
      ipAddress: getClientIp(req),
    });

    if (!result.ok) return res.status(result.status).json({ error: result.error });
    return res.json({ ok: true, order: result.order, message: 'تم تحديث حالة الطلب بنجاح.' });
  } catch (err) {
    console.error('Admin update order status error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث حالة الطلب.' });
  }
});

// POST /api/admin/subscriptions/orders/:orderId/approve — Confirm receipt, approve & activate subscription atomically
adminRouter.post('/subscriptions/orders/:orderId/approve', async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const orderId = Number(req.params.orderId);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'معرّف الطلب غير صالح.' });
    }
    const schema = z.object({
      customDurationDays: z.number().int().min(1).max(3650).optional().nullable(),
      startsAt: z.string().optional().nullable(),
      expiresAt: z.string().optional().nullable(),
      adminNote: z.string().max(400).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات الموافقة أو المدة المخصصة غير صالحة.' });
    }

    const result = await adminApproveSubscriptionOrder({
      orderId,
      customDurationDays: parsed.data.customDurationDays,
      startsAt: parsed.data.startsAt,
      expiresAt: parsed.data.expiresAt,
      adminNote: parsed.data.adminNote,
      admin: { id: req.dbUser!.id, email: req.dbUser!.email },
      ipAddress: getClientIp(req),
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }

    return res.json({
      ok: true,
      order: result.order,
      subscription: result.subscription,
      message: 'تم تأكيد استلام الدفع والموافقة على الطلب وتفعيل اشتراك المستخدم فوراً.',
    });
  } catch (err) {
    console.error('Admin approve subscription order error:', err);
    return res.status(500).json({ error: 'تعذّر الموافقة على الطلب وتفعيل الاشتراك.' });
  }
});

// POST /api/admin/subscriptions/orders/:orderId/reject — Reject order with mandatory reason
adminRouter.post('/subscriptions/orders/:orderId/reject', async (req: AuthRequest, res) => {
  try {
    const orderId = Number(req.params.orderId);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'معرّف الطلب غير صالح.' });
    }
    const schema = z.object({
      rejectionReason: z.string().trim().min(3).max(500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى كتابة سبب رفض واضح لا يقل عن 3 أحرف.' });
    }

    const result = await adminRejectSubscriptionOrder({
      orderId,
      rejectionReason: parsed.data.rejectionReason,
      admin: { id: req.dbUser!.id, email: req.dbUser!.email },
      ipAddress: getClientIp(req),
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }

    return res.json({
      ok: true,
      order: result.order,
      message: 'تم رفض الطلب وإرسال إشعار بالسبب إلى المستخدم.',
    });
  } catch (err) {
    console.error('Admin reject subscription order error:', err);
    return res.status(500).json({ error: 'تعذّر رفض الطلب حالياً.' });
  }
});

// GET & PUT /api/admin/subscriptions/transfer-config — Editable Amanat transfer instructions & TikTok handle
adminRouter.get('/subscriptions/transfer-config', async (_req, res) => {
  try {
    await ensurePlatformSeeded();
    const state = await getAdminAmanatTransferConfig();
    return res.json(state);
  } catch (err) {
    console.error('Admin get transfer-config error:', err);
    return res.status(500).json({ error: 'تعذّر جلب إعدادات التحويل عبر الأمانات.' });
  }
});

adminRouter.put('/subscriptions/transfer-config', async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const schema = z.object({
      enabled: z.boolean(),
      transferCode: z.string().max(120).default(''),
      recipientName: z.string().max(160).default(''),
      instructions: z.string().max(2000).default(''),
      tiktokHandle: z.string().max(80).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات معلومات التحويل غير صالحة.' });
    }

    if (
      parsed.data.enabled &&
      (parsed.data.transferCode.trim().length < 2 ||
        parsed.data.recipientName.trim().length < 2 ||
        parsed.data.instructions.trim().length < 5)
    ) {
      return res.status(400).json({
        error:
          'لا يمكن تفعيل عرض معلومات التحويل إلا بعد إدخال رقم/رمز التحويل واسم المستلم وتعليمات الدفع كاملة.',
      });
    }

    const saved = await saveAdminAmanatTransferConfig({
      enabled: parsed.data.enabled,
      transferCode: parsed.data.transferCode,
      recipientName: parsed.data.recipientName,
      instructions: parsed.data.instructions,
      tiktokHandle: parsed.data.tiktokHandle,
      admin: { id: req.dbUser!.id, email: req.dbUser!.email },
      ipAddress: getClientIp(req),
    });

    return res.json({
      ok: true,
      ...saved,
      message: saved.isCompleteAndEnabled
        ? 'تم حفظ وتفعيل معلومات التحويل عبر الأمانات بنجاح (تظهر فقط لصاحب الطلب).'
        : 'تم حفظ إعدادات التحويل (غير مفعّلة للعرض حالياً).',
    });
  } catch (err) {
    console.error('Admin put transfer-config error:', err);
    return res.status(500).json({ error: 'تعذّر حفظ إعدادات التحويل.' });
  }
});

// =========================================================================
// ADMIN SELF-IMPROVEMENT ENGINE (PRIVACY-SAFE TELEMETRY + REGRESSION GATES)
// STRICT GUARDRAIL: NEVER auto-modifies code, DB schema, keys, billing, or security
// =========================================================================

// GET /api/admin/intelligence/self-improvement
adminRouter.get('/intelligence/self-improvement', async (req, res) => {
  try {
    const windowDaysRaw = Number(req.query.windowDays);
    const windowDays =
      Number.isFinite(windowDaysRaw) && windowDaysRaw >= 1 && windowDaysRaw <= 90
        ? Math.floor(windowDaysRaw)
        : 7;
    const snapshot = await getSelfImprovementDashboardSnapshot(windowDays);
    return res.json(snapshot);
  } catch (err) {
    console.error('Admin get self-improvement error:', err);
    return res.status(500).json({ error: 'تعذّر جلب لوحة محرك التطوير الذاتي.' });
  }
});

// POST /api/admin/intelligence/self-improvement/analyze
adminRouter.post('/intelligence/self-improvement/analyze', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      windowDays: z.number().int().min(1).max(90).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'معاملات التحليل غير صالحة.' });
    }
    const result = await runSelfImprovementAnalysis({
      admin: { id: req.dbUser!.id, email: req.dbUser!.email },
      ipAddress: getClientIp(req),
      windowDays: parsed.data.windowDays ?? 7,
    });
    return res.json({
      ok: true,
      newOrUpdatedCount: result.newOrUpdatedCount,
      snapshot: result.snapshot,
      message:
        result.newOrUpdatedCount > 0
          ? `تم تحليل الأداء بنجاح ورصد/تحديث ${result.newOrUpdatedCount} اقتراح تحسين للمراجعة اليدوية.`
          : 'تم تحليل الأداء: جميع المؤشرات مستقرة حالياً ولا توجد فرص تحسين جديدة.',
    });
  } catch (err) {
    console.error('Admin run self-improvement analysis error:', err);
    return res.status(500).json({ error: 'تعذّر تشغيل تحليل التطوير الذاتي.' });
  }
});

// POST /api/admin/intelligence/self-improvement/:id/regression
adminRouter.post('/intelligence/self-improvement/:id/regression', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'معرّف الاقتراح غير صالح.' });
    }
    const result = await runRegressionChecksForSuggestion({
      suggestionId: id,
      admin: { id: req.dbUser!.id, email: req.dbUser!.email },
      ipAddress: getClientIp(req),
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    const snapshot = await getSelfImprovementDashboardSnapshot(7);
    return res.json({
      ok: true,
      passed: result.passed,
      checks: result.checks,
      snapshot,
      message: result.passed
        ? 'نجحت جميع اختبارات الانحدار (5/5) — جاهز لمراجعة المدير واتخاذ القرار يدوياً.'
        : 'فشل أحد اختبارات الانحدار — يرجى مراجعة التفاصيل قبل أي تعديل.',
    });
  } catch (err) {
    console.error('Admin self-improvement regression error:', err);
    return res.status(500).json({ error: 'تعذّر تشغيل اختبارات الانحدار.' });
  }
});

// PATCH /api/admin/intelligence/self-improvement/:id
adminRouter.patch('/intelligence/self-improvement/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'معرّف الاقتراح غير صالح.' });
    }
    const schema = z.object({
      status: z.enum(['open', 'approved_for_manual_action', 'dismissed', 'resolved']),
      adminNote: z.string().max(1000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات مراجعة الاقتراح غير صالحة.' });
    }
    const updated = await reviewImprovementSuggestionByAdmin({
      suggestionId: id,
      status: parsed.data.status,
      adminNote: parsed.data.adminNote,
      admin: { id: req.dbUser!.id, email: req.dbUser!.email },
      ipAddress: getClientIp(req),
    });
    if (!updated) {
      return res.status(404).json({ error: 'الاقتراح المطلوب غير موجود.' });
    }
    const snapshot = await getSelfImprovementDashboardSnapshot(7);
    return res.json({
      ok: true,
      suggestion: updated,
      snapshot,
      message: 'تم تسجيل قرار المراجعة البشرية بنجاح في سجل التدقيق.',
    });
  } catch (err) {
    console.error('Admin patch self-improvement error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث حالة الاقتراح.' });
  }
});

// =========================================================================
// CENTRAL AI MODEL PERMISSIONS & UNIFIED PLAN LIMITS (ADMIN ONLY — STRICT RBAC)
// =========================================================================

// GET /api/admin/model-permissions — Full registered model matrix, plan limits, and live provider availability
adminRouter.get('/model-permissions', async (_req, res) => {
  try {
    await ensurePlatformSeeded();
    const [config, providerAvailability] = await Promise.all([
      getCentralModelPermissionsConfig(true),
      Promise.resolve(getLiveProviderAvailabilityMap()),
    ]);
    return res.json({
      config,
      providerAvailability,
    });
  } catch (err) {
    console.error('Admin get model-permissions error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل إعدادات صلاحيات نماذج الذكاء الاصطناعي.' });
  }
});

// PATCH /api/admin/model-permissions — Update model plan access, enabled flags, priorities & unified usage limits
adminRouter.patch('/model-permissions', async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({ error: 'بيانات صلاحيات النماذج غير صالحة.' });
    }

    const updated = await saveCentralModelPermissionsConfig(req.body);
    invalidateApiPlanLimitsCache();

    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_UPDATE_AI_MODEL_PERMISSIONS',
      targetType: 'ai_model_permissions',
      ipAddress: getClientIp(req),
      severity: 'security',
      details: `تحديث مصفوفة صلاحيات نماذج الذكاء الاصطناعي (${updated.models.length} نموذج) وحدود الباقات الموحدة.`,
    });

    return res.json({
      ok: true,
      config: updated,
      providerAvailability: getLiveProviderAvailabilityMap(),
      message: 'تم حفظ صلاحيات نماذج الذكاء الاصطناعي وحدود الباقات بنجاح وتفعيلها فوراً.',
    });
  } catch (err) {
    console.error('Admin patch model-permissions error:', err);
    return res.status(500).json({ error: 'تعذّر حفظ إعدادات صلاحيات النماذج.' });
  }
});

// =========================================================================
// DABERHA AI – COMPLETE ERROR & ISSUE EXPORTER (ADMIN ONLY, READ-ONLY)
// =========================================================================

// GET /api/admin/issues-exporter/reports — List saved reports (previous reports are never auto-deleted)
adminRouter.get('/issues-exporter/reports', async (_req, res) => {
  try {
    const listing = listSavedIssueReports();
    res.setHeader('Cache-Control', 'no-store');
    return res.json(listing);
  } catch (err) {
    console.error('Admin issues-exporter list reports error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل قائمة التقارير المحفوظة.' });
  }
});

// POST /api/admin/issues-exporter/start — Start a live read-only 17-source diagnostic export
adminRouter.post('/issues-exporter/start', async (req: AuthRequest, res) => {
  try {
    const job = startCompleteIssueExportJob();

    await logSecurityEvent({
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      action: 'ADMIN_START_COMPLETE_ISSUES_EXPORT',
      targetType: 'issues_exporter_job',
      targetId: job.jobId,
      ipAddress: getClientIp(req),
      severity: 'info',
      details: `بدء فحص وتصدير تقرير جميع الأخطاء TXT (وضع القراءة فقط — ${job.totalSteps} مصدراً).`,
    });

    res.setHeader('Cache-Control', 'no-store');
    return res.status(202).json({
      ok: true,
      job,
    });
  } catch (err) {
    console.error('Admin issues-exporter start error:', err);
    return res.status(500).json({ error: 'تعذّر بدء عملية فحص وتصدير الأخطاء.' });
  }
});

// GET /api/admin/issues-exporter/jobs/:jobId — Poll real-time scan progress & summary
adminRouter.get('/issues-exporter/jobs/:jobId', async (req, res) => {
  const jobId = String(req.params.jobId || '').trim();
  const job = getExportJobState(jobId);
  if (!job) {
    return res.status(404).json({ error: 'عملية التصدير المطلوبة غير موجودة أو انتهت صلاحيتها في الذاكرة.' });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ ok: true, job });
});

// GET /api/admin/issues-exporter/download — Download the latest DABERHA_AI_COMPLETE_ISSUES_REPORT.txt
adminRouter.get('/issues-exporter/download', async (_req, res) => {
  try {
    const absPath = resolveSafeReportFilePath(LATEST_REPORT_FILENAME);
    if (!absPath) {
      return res.status(404).json({ error: 'لم يتم إنشاء تقرير أخطاء بعد. اضغط على زر التصدير أولاً.' });
    }
    const content = fs.readFileSync(absPath, 'utf8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${LATEST_REPORT_FILENAME}"`);
    return res.send(content);
  } catch (err) {
    console.error('Admin issues-exporter download latest error:', err);
    return res.status(500).json({ error: 'تعذّر تنزيل ملف التقرير.' });
  }
});

// GET /api/admin/issues-exporter/final-fix-report — Download DABERHA_AI_FINAL_ERROR_FIX_REPORT.txt
adminRouter.get('/issues-exporter/final-fix-report', async (_req, res) => {
  try {
    const absPath = resolveSafeReportFilePath(FINAL_FIX_REPORT_FILENAME);
    if (!absPath) {
      return res.status(404).json({ error: 'ملف تقرير الإصلاح النهائي غير متوفر بعد.' });
    }
    const content = fs.readFileSync(absPath, 'utf8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${FINAL_FIX_REPORT_FILENAME}"`);
    return res.send(content);
  } catch (err) {
    console.error('Admin issues-exporter download final fix report error:', err);
    return res.status(500).json({ error: 'تعذّر تنزيل ملف تقرير الإصلاح النهائي.' });
  }
});

// GET /api/admin/issues-exporter/download/:fileName — Download a specific archived TXT report safely
adminRouter.get('/issues-exporter/download/:fileName', async (req, res) => {
  try {
    const requested = String(req.params.fileName || '').trim();
    const absPath = resolveSafeReportFilePath(requested);
    if (!absPath) {
      return res.status(404).json({ error: 'ملف التقرير المطلوب غير موجود أو اسمه غير صالح.' });
    }
    const content = fs.readFileSync(absPath, 'utf8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${requested}"`);
    return res.send(content);
  } catch (err) {
    console.error('Admin issues-exporter download archive error:', err);
    return res.status(500).json({ error: 'تعذّر تنزيل ملف التقرير المؤرشف.' });
  }
});








