import { Router } from 'express';
import { and, desc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  announcements,
  siteSettings,
  subscriptionPlans,
  supportReports,
  toolsConfig,
} from '../../db/schema.ts';
import { optionalAuth, type AuthRequest } from '../authMiddleware.ts';
import { ensurePlatformSeeded } from '../bootstrap.ts';
import { getQiCardGatewayStatus } from '../payments/qicardGateway.ts';
import { getGtaCampaignStatus } from '../../utils/themeCampaignLogic.ts';
import { parsePlanEntitlements } from '../../utils/manualSubscriptionLogic.ts';
import { normalizeTierKey } from '../../utils/subscriptionLogic.ts';
import { MANUAL_TRANSFER_CONFIG_SETTING_KEY } from '../manualSubscriptionService.ts';
import { createRateLimitMiddleware } from '../security.ts';
import {
  ANDROID_RELEASE_BLOB_SETTING_KEY,
  getPublicAndroidReleaseStatus,
  resolveArchivedServerApkForDownload,
  resolveVerifiedServerApkForDownload,
} from '../androidReleaseService.ts';
import {
  IOS_RELEASE_BLOB_SETTING_KEY,
  getPublicIosReleaseStatus,
  resolveVerifiedServerIpaForDownload,
} from '../iosReleaseService.ts';
import {
  getPublicHumanVerificationConfig,
  HUMAN_VERIFICATION_POLICY_KEY,
  HUMAN_VERIFICATION_STATS_KEY,
} from '../humanVerificationService.ts';
import type { PublicHumanVerificationConfig } from '../../utils/humanVerificationLogic.ts';
import { CELEBRATION_SETTINGS_KEY } from '../../utils/celebrationLogic.ts';

export const publicRouter = Router();

// GET /api/public/theme-status — Authoritative server clock for GTA VI limited-time campaign (Asia/Baghdad)
publicRouter.get('/theme-status', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  return res.json(getGtaCampaignStatus(Date.now()));
});

// GET /api/public/android-release — Real-time verified Android APK release metadata (never exposes fake links)
publicRouter.get('/android-release', createRateLimitMiddleware('api'), async (_req, res) => {
  try {
    await ensurePlatformSeeded();
    const status = await getPublicAndroidReleaseStatus(false);
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    return res.json(status);
  } catch (err) {
    console.error('Public android-release error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل حالة تطبيق Android حالياً.' });
  }
});

// GET /api/public/android-release/file — Streams verified server-hosted APK file with real SHA-256 header
publicRouter.get('/android-release/file', createRateLimitMiddleware('api'), async (_req, res) => {
  try {
    await ensurePlatformSeeded();
    const resolved = await resolveVerifiedServerApkForDownload();
    if (!resolved) {
      return res.status(404).json({
        error: 'التطبيق قيد التجهيز ولا يتوفر ملف APK فعلي للتنزيل حالياً.',
      });
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${resolved.downloadFileName}"`
    );
    res.setHeader('Content-Length', String(resolved.fileSizeBytes));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Checksum-SHA256', resolved.sha256);
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(resolved.filePath);
  } catch (err) {
    console.error('Public android-release file download error:', err);
    return res.status(500).json({ error: 'تعذّر تنزيل ملف APK حالياً.' });
  }
});

// GET /api/public/android-release/archive/:version — Streams verified archived previous APK release (e.g. 1.0.4)
publicRouter.get(
  '/android-release/archive/:version',
  createRateLimitMiddleware('api'),
  async (req, res) => {
    try {
      const version = String(req.params.version || '').trim();
      const resolved = await resolveArchivedServerApkForDownload(version);
      if (!resolved) {
        return res.status(404).json({
          error: 'الإصدار المؤرشف المطلوب غير متوفر للتنزيل.',
        });
      }
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${resolved.downloadFileName}"`
      );
      res.setHeader('Content-Length', String(resolved.fileSizeBytes));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Checksum-SHA256', resolved.sha256);
      res.setHeader('Cache-Control', 'no-store');
      return res.sendFile(resolved.filePath);
    } catch (err) {
      console.error('Public android-release archive download error:', err);
      return res.status(500).json({ error: 'تعذّر تنزيل ملف APK المؤرشف حالياً.' });
    }
  }
);

// GET /api/public/ios-release — Real-time verified iOS IPA release metadata (never exposes fake links or fake sizes)
publicRouter.get('/ios-release', createRateLimitMiddleware('api'), async (_req, res) => {
  try {
    await ensurePlatformSeeded();
    const status = await getPublicIosReleaseStatus(false);
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    return res.json(status);
  } catch (err) {
    console.error('Public ios-release error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل حالة تطبيق iOS حالياً.' });
  }
});

// GET /api/public/ios-release/file — Streams verified website-hosted DABERHA-AI.ipa with real SHA-256 header
publicRouter.get('/ios-release/file', createRateLimitMiddleware('api'), async (_req, res) => {
  try {
    await ensurePlatformSeeded();
    const resolved = await resolveVerifiedServerIpaForDownload();
    if (!resolved) {
      return res.status(404).json({
        error: 'ملف DABERHA-AI.ipa غير مرفوع في تخزين الموقع حالياً.',
      });
    }
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${resolved.downloadFileName}"`
    );
    res.setHeader('Content-Length', String(resolved.fileSizeBytes));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Checksum-SHA256', resolved.sha256);
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(resolved.filePath);
  } catch (err) {
    console.error('Public ios-release file download error:', err);
    return res.status(500).json({ error: 'تعذّر تنزيل ملف IPA حالياً.' });
  }
});

interface CachedPublicConfigPayload {
  plans: unknown[];
  tools: unknown[];
  announcements: unknown[];
  settings: Record<string, string>;
  paymentGateway: {
    configured: boolean;
    webhookVerificationConfigured: boolean;
    provider: string;
    currency: string;
    missingEnvKeys: string[];
  };
  humanVerification: PublicHumanVerificationConfig;
}

const PUBLIC_CONFIG_TTL_MS = 30_000;
let cachedPublicConfig: { expiresAt: number; payload: CachedPublicConfigPayload } | null = null;

export function invalidatePublicConfigCache(): void {
  cachedPublicConfig = null;
}

// GET /api/public/config — Active tools, subscription plans, announcements, and site settings
publicRouter.get('/config', async (_req, res) => {
  try {
    const now = Date.now();
    if (cachedPublicConfig && cachedPublicConfig.expiresAt > now) {
      res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
      res.setHeader('X-Cache', 'HIT');
      return res.json({
        ...cachedPublicConfig.payload,
        themeCampaign: getGtaCampaignStatus(now),
      });
    }

    await ensurePlatformSeeded();

    const [plans, tools, activeAnnouncements, settings, humanVerification] = await Promise.all([
      db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.isActive, true))
        .orderBy(subscriptionPlans.priorityLevel),
      db.select().from(toolsConfig),
      db
        .select()
        .from(announcements)
        .where(eq(announcements.isActive, true))
        .orderBy(desc(announcements.createdAt))
        .limit(5),
      db
        .select()
        .from(siteSettings)
        .where(
          and(
            ne(siteSettings.key, ANDROID_RELEASE_BLOB_SETTING_KEY),
            ne(siteSettings.key, IOS_RELEASE_BLOB_SETTING_KEY),
            ne(siteSettings.key, MANUAL_TRANSFER_CONFIG_SETTING_KEY),
            ne(siteSettings.key, HUMAN_VERIFICATION_POLICY_KEY),
            ne(siteSettings.key, HUMAN_VERIFICATION_STATS_KEY),
            ne(siteSettings.key, CELEBRATION_SETTINGS_KEY)
          )
        ),
      getPublicHumanVerificationConfig(),
    ]);

    const settingsMap: Record<string, string> = {};
    for (const s of settings) {
      if (s.key.startsWith('monitoring_assistant_chat_')) continue;
      if (s.key.startsWith('mobile_auth_bridge:')) continue;
      if (s.key.startsWith('qr_quick_login')) continue;
      if (s.key.startsWith('android_signing_')) continue;
      if (s.key.startsWith('global_promo_')) continue;
      settingsMap[s.key] = s.value;
    }

    const qiStatus = getQiCardGatewayStatus();

    const payload: CachedPublicConfigPayload = {
      plans: plans.map((p) => ({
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
      tools,
      announcements: activeAnnouncements,
      settings: settingsMap,
      paymentGateway: {
        configured: qiStatus.configured,
        webhookVerificationConfigured: qiStatus.webhookVerificationConfigured,
        provider: qiStatus.providerName,
        currency: qiStatus.currency,
        missingEnvKeys: qiStatus.missingEnvKeys,
      },
      humanVerification,
    };

    cachedPublicConfig = {
      expiresAt: Date.now() + PUBLIC_CONFIG_TTL_MS,
      payload,
    };

    res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
    res.setHeader('X-Cache', 'MISS');
    return res.json({
      ...payload,
      themeCampaign: getGtaCampaignStatus(Date.now()),
    });
  } catch (err) {
    console.error('Public config error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل إعدادات المنصة.' });
  }
});

// POST /api/public/support — Real support ticket / report submission stored in PostgreSQL
publicRouter.post(
  '/support',
  createRateLimitMiddleware('api'),
  optionalAuth,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const schema = z.object({
        email: z.string().email(),
        subject: z.string().min(3).max(160),
        message: z.string().min(10).max(4000),
        category: z.enum(['support', 'billing', 'bug', 'abuse', 'feature']).default('support'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'يرجى إدخال بريد إلكتروني صحيح وعنوان واضح ورسالة لا تقل عن 10 أحرف.',
        });
      }

      const [created] = await db
        .insert(supportReports)
        .values({
          userId: req.dbUser?.id ?? null,
          email: parsed.data.email.trim().toLowerCase(),
          subject: parsed.data.subject.trim(),
          message: parsed.data.message.trim(),
          category: parsed.data.category,
          status: 'open',
        })
        .returning();

      return res.status(201).json({
        reportId: created.id,
        message: `تم استلام رسالتك بنجاح برقم متابعة #${created.id}. سيراجع فريق الدعم طلبك في أقرب وقت.`,
      });
    } catch (err) {
      console.error('Support report error:', err);
      return res.status(500).json({ error: 'تعذّر إرسال البلاغ حالياً. يرجى المحاولة لاحقاً.' });
    }
  }
);

