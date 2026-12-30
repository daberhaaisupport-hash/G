/**
 * DABERHA AI GLOBAL PROMOTION ENGINE — Express API Router (/api/promotion)
 *
 * Security model:
 * - ONLY lightweight anonymous UTM visit tracking (`/track`, `/track/heartbeat`, `/track/conversion`)
 *   is public, strictly rate-limited and Zod-validated (zero PII stored).
 * - EVERY `/admin/*` endpoint strictly enforces `requireAuth` + `requireAdmin` + rate limiting.
 * - Platform API tokens and Adsterra Publisher API key are encrypted server-side and NEVER returned.
 */

import fs from 'fs';
import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin, requireAuth, type AuthRequest } from '../authMiddleware.ts';
import { createRateLimitMiddleware, getClientIp } from '../security.ts';
import {
  GLOBAL_PROMOTION_REPORT_FILENAME,
  PROMOTION_PLATFORM_CATEGORIES,
  buildUtmTrackingUrl,
  type PromotionPlatformCategory,
} from '../../utils/globalPromotionLogic.ts';
import { OPENROUTER_CONNECTION_REPORT_FILENAME } from '../../utils/openrouterPromotionLogic.ts';
import { AUTONOMOUS_REPORT_FILENAME } from '../../utils/autonomousPromotionLogic.ts';
import {
  generateAndSaveAutonomousReport,
  getAutonomousPublisherDashboardData,
  inspectAndAddCustomAutonomousSite,
  runAutonomousDiscoveryAndInspection,
  runAutonomousPublisherCycle,
  triggerAutonomousEmergencyStop,
  updateAutonomousSchedulerControl,
} from '../autonomousPromotionService.ts';
import {
  fetchVerifiedZeroCostOpenRouterCatalog,
  getSavedOpenRouterPromotionStatus,
  isPromotionOpenRouterConfigured,
  resolveSafeOpenRouterReportPath,
  runLiveOpenRouterPromotionVerification,
} from '../openrouterPromotionService.ts';
import {
  addCustomPromotionPlatform,
  addPromotionCommunity,
  clearAdsterraApiKey,
  connectAndVerifyPlatformAccount,
  createPromotionCampaign,
  createPromotionPost,
  deletePromotionCampaign,
  deletePromotionPost,
  disconnectPlatformAccount,
  discoverCommunitiesWithAi,
  discoverPlatformsWithAi,
  generateAndSaveGlobalPromotionReport,
  generatePromotionPromoImage,
  generateTailoredPostWithAi,
  getAdsterraRevenueAnalytics,
  getGlobalPromotionOverview,
  getPromotionAuditLogs,
  getPromotionSettings,
  getRealTrafficAnalytics,
  listConnectedAccountsPublic,
  listPromotionCampaigns,
  listPromotionCommunities,
  listPromotionPlatforms,
  listPromotionPosts,
  listSavedPromotionAiReports,
  publishPromotionPostNow,
  recordRealPromotionVisit,
  resyncSavedAdsterraApiKey,
  reverifyPlatformAccount,
  runDueScheduledPromotionPosts,
  runPromotionAiGrowthAssistant,
  saveAndSyncAdsterraApiKey,
  translatePromotionCopy,
  updatePromotionCampaign,
  updatePromotionSessionEngagement,
  updatePromotionSettings,
} from '../globalPromotionService.ts';

export const globalPromotionRouter = Router();

const categoryEnum = z.enum([
  'social_media',
  'communities_forums',
  'video_sharing',
  'image_design',
  'ai_communities',
  'product_launch',
  'articles_blogs',
  'qa_sites',
  'developer_communities',
  'directories_discovery',
  'global_tech',
  'newsletters',
  'promo_portals',
]);

// =========================================================================
// PUBLIC ANONYMOUS REAL UTM TRAFFIC TRACKING (RATE LIMITED, ZERO PII)
// =========================================================================

globalPromotionRouter.post('/track', createRateLimitMiddleware('api'), async (req, res) => {
  const schema = z.object({
    sessionId: z.string().min(4).max(80),
    utmSource: z.string().min(1).max(80),
    utmMedium: z.string().max(80).optional(),
    utmCampaign: z.string().max(80).optional(),
    utmContent: z.string().max(80).optional(),
    utmTerm: z.string().max(80).optional(),
    landingPath: z.string().max(160).default('/'),
    referrer: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'بيانات تتبع UTM غير صالحة.' });
  }
  try {
    const result = await recordRealPromotionVisit({
      ...parsed.data,
      ip: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      headers: req.headers,
    });
    return res.status(201).json(result);
  } catch (err) {
    console.error('Promotion UTM track error:', err);
    return res.status(500).json({ error: 'تعذّر تسجيل زيارة UTM.' });
  }
});

globalPromotionRouter.post('/track/heartbeat', createRateLimitMiddleware('api'), async (req, res) => {
  const schema = z.object({
    sessionId: z.string().min(4).max(80),
    durationSec: z.number().min(0).max(7200).optional(),
    engaged: z.boolean().optional(),
    convertedSignup: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'بيانات الجلسة غير صالحة.' });
  }
  try {
    const updated = await updatePromotionSessionEngagement(parsed.data);
    return res.json({ ok: true, updated });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحديث الجلسة.' });
  }
});

// =========================================================================
// ADMIN-ONLY GLOBAL PROMOTION ENGINE API (/api/promotion/admin/*)
// =========================================================================

const adminPromoRouter = Router();
adminPromoRouter.use(requireAuth, requireAdmin, createRateLimitMiddleware('api'));

adminPromoRouter.get('/overview', async (_req, res) => {
  try {
    const overview = await getGlobalPromotionOverview();
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ...overview,
      categories: PROMOTION_PLATFORM_CATEGORIES,
    });
  } catch (err) {
    console.error('Promotion overview error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل لوحة الترويج العالمي.' });
  }
});

// Platforms
adminPromoRouter.get('/platforms', async (_req, res) => {
  try {
    const [platforms, accounts] = await Promise.all([
      listPromotionPlatforms(),
      listConnectedAccountsPublic(),
    ]);
    return res.json({
      categories: PROMOTION_PLATFORM_CATEGORIES,
      platforms,
      accounts,
    });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحميل قاعدة بيانات المنصات.' });
  }
});

adminPromoRouter.post('/platforms', async (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(80),
    category: categoryEnum,
    websiteUrl: z.string().url(),
    submitOrShareUrl: z.string().url().optional(),
    characterLimit: z.number().int().min(140).max(50000).optional(),
    policyNotesAr: z.string().max(600).optional(),
    policyNotesEn: z.string().max(600).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'يرجى التحقق من بيانات المنصة (رابط HTTPS صالح مطلوب).' });
  }
  try {
    const created = await addCustomPromotionPlatform({
      ...parsed.data,
      category: parsed.data.category as PromotionPlatformCategory,
    });
    return res.status(201).json({ platform: created });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'تعذّر إضافة المنصة.' });
  }
});

adminPromoRouter.post('/platforms/discover', createRateLimitMiddleware('ai'), async (req, res) => {
  const focus = typeof req.body?.focus === 'string' ? req.body.focus.slice(0, 200) : undefined;
  try {
    const result = await discoverPlatformsWithAi(focus);
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'فشل اكتشاف منصات جديدة.' });
  }
});

// Connected Accounts (Encrypted Server-Side)
adminPromoRouter.get('/accounts', async (_req, res) => {
  try {
    const [accounts, platforms] = await Promise.all([
      listConnectedAccountsPublic(),
      listPromotionPlatforms(),
    ]);
    return res.json({
      accounts,
      directApiPlatforms: platforms.filter((p) => p.supportsDirectApi),
      approvalRequiredPlatforms: platforms.filter((p) => !p.supportsDirectApi),
    });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحميل الحسابات المربوطة.' });
  }
});

adminPromoRouter.post('/accounts', async (req: AuthRequest, res) => {
  const schema = z.object({
    platformSlug: z.string().min(2).max(60),
    credentials: z.record(z.string(), z.string().max(1000)),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'بيانات الربط غير مكتملة.' });
  }
  try {
    const account = await connectAndVerifyPlatformAccount({
      platformSlug: parsed.data.platformSlug,
      credentials: parsed.data.credentials,
      actorEmail: req.dbUser!.email,
    });
    return res.status(account.status === 'connected' ? 200 : 422).json({ account });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'تعذّر ربط الحساب.' });
  }
});

adminPromoRouter.post('/accounts/:platformSlug/verify', async (req: AuthRequest, res) => {
  try {
    const account = await reverifyPlatformAccount(req.params.platformSlug, req.dbUser!.email);
    return res.status(account.status === 'connected' ? 200 : 422).json({ account });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'فشل فحص الاتصال.' });
  }
});

adminPromoRouter.delete('/accounts/:platformSlug', async (req: AuthRequest, res) => {
  try {
    await disconnectPlatformAccount(req.params.platformSlug, req.dbUser!.email);
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'تعذّر فصل الحساب.' });
  }
});

// Campaigns
adminPromoRouter.get('/campaigns', async (_req, res) => {
  try {
    const [campaigns, posts, traffic, settings] = await Promise.all([
      listPromotionCampaigns(),
      listPromotionPosts(),
      getRealTrafficAnalytics(),
      getPromotionSettings(),
    ]);
    const enriched = campaigns.map((c) => {
      const campPosts = posts.filter((p) => p.campaignId === c.id);
      const trf = traffic.summary.byCampaign.find((t) => t.campaign === c.utmCampaign);
      return {
        ...c,
        postCount: campPosts.length,
        publishedCount: campPosts.filter((p) => p.status === 'published').length,
        realVisits: trf?.visits || 0,
        realConversions: trf?.conversions || 0,
        sampleUtmUrl: buildUtmTrackingUrl(settings.baseSiteUrl, {
          landingPath: c.landingPath,
          source: c.targetPlatforms[0] || 'social',
          medium: 'organic_promo',
          campaign: c.utmCampaign,
        }),
      };
    });
    return res.json({ campaigns: enriched });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحميل الحملات التسويقية.' });
  }
});

adminPromoRouter.post('/campaigns', async (req, res) => {
  const schema = z.object({
    name: z.string().min(3).max(120),
    templateType: z
      .enum([
        'platform_intro',
        'visual_identity',
        'android_app',
        'free_ai_tools',
        'user_acquisition',
        'educational_content',
        'custom',
      ])
      .optional(),
    objective: z.string().min(5).max(600),
    status: z.enum(['draft', 'active', 'paused', 'completed']).optional(),
    startDate: z.string().min(8).max(20),
    endDate: z.string().min(8).max(20),
    targetPlatforms: z.array(z.string().min(1).max(60)).min(1),
    targetCountries: z.array(z.string().min(2).max(20)).default(['GLOBAL']),
    targetLanguages: z.array(z.string().min(2).max(10)).default(['ar', 'en']),
    landingPath: z.string().max(120).optional(),
    notes: z.string().max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'يرجى تعبئة حقول الحملة المطلوبة بشكل صحيح.' });
  }
  try {
    const campaign = await createPromotionCampaign(parsed.data);
    return res.status(201).json({ campaign });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'تعذّر إنشاء الحملة.' });
  }
});

adminPromoRouter.patch('/campaigns/:id', async (req, res) => {
  const schema = z.object({
    name: z.string().min(3).max(120).optional(),
    objective: z.string().min(5).max(600).optional(),
    status: z.enum(['draft', 'active', 'paused', 'completed']).optional(),
    startDate: z.string().min(8).max(20).optional(),
    endDate: z.string().min(8).max(20).optional(),
    targetPlatforms: z.array(z.string()).optional(),
    targetCountries: z.array(z.string()).optional(),
    targetLanguages: z.array(z.string()).optional(),
    landingPath: z.string().max(120).optional(),
    notes: z.string().max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'بيانات تحديث الحملة غير صالحة.' });
  try {
    const campaign = await updatePromotionCampaign(req.params.id, parsed.data);
    return res.json({ campaign });
  } catch (err) {
    return res.status(404).json({ error: err instanceof Error ? err.message : 'الحملة غير موجودة.' });
  }
});

adminPromoRouter.delete('/campaigns/:id', async (req, res) => {
  try {
    await deletePromotionCampaign(req.params.id);
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'تعذّر حذف الحملة.' });
  }
});

// Content Generation ($0 Free AI + Free Promo Image)
adminPromoRouter.post('/content/generate', createRateLimitMiddleware('ai'), async (req, res) => {
  const schema = z.object({
    platformSlug: z.string().min(1).max(60),
    campaignId: z.string().nullable().optional(),
    topicOrBrief: z.string().min(3).max(1200),
    language: z.string().min(2).max(12).default('ar'),
    targetCountry: z.string().min(2).max(20).default('GLOBAL'),
    includeVideoStoryboard: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'يرجى إدخال وصف المحتوى والمنصة المستهدفة.' });
  }
  try {
    const draft = await generateTailoredPostWithAi(parsed.data);
    return res.json(draft);
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'تعذّر توليد المحتوى.' });
  }
});

adminPromoRouter.post('/content/translate', createRateLimitMiddleware('ai'), async (req, res) => {
  const schema = z.object({
    title: z.string().min(1).max(300),
    body: z.string().min(1).max(12000),
    targetLanguage: z.string().min(2).max(24),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'بيانات الترجمة غير صالحة.' });
  try {
    const translated = await translatePromotionCopy(parsed.data);
    return res.json(translated);
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'تعذّرت الترجمة.' });
  }
});

adminPromoRouter.post('/content/generate-image', createRateLimitMiddleware('ai'), async (req, res) => {
  const schema = z.object({
    englishPrompt: z.string().min(5).max(500),
    aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3']).default('16:9'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'وصف الصورة الإنجليزي مطلوب.' });
  try {
    const img = await generatePromotionPromoImage(parsed.data);
    return res.json(img);
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'تعذّر توليد الصورة الترويجية المجانية حالياً.',
    });
  }
});

// Posts & Publishing Scheduler
adminPromoRouter.get('/posts', async (_req, res) => {
  try {
    const posts = await listPromotionPosts();
    return res.json({ posts });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحميل المنشورات.' });
  }
});

adminPromoRouter.post('/posts', async (req: AuthRequest, res) => {
  const schema = z.object({
    campaignId: z.string().nullable().optional(),
    platformSlug: z.string().min(1).max(60),
    communityId: z.string().nullable().optional(),
    language: z.string().min(2).max(12).default('ar'),
    targetCountry: z.string().min(2).max(20).default('GLOBAL'),
    title: z.string().min(2).max(300),
    body: z.string().min(5).max(15000),
    hashtags: z.array(z.string().max(40)).default([]),
    utmUrl: z.string().url().optional(),
    imageDataUrl: z.string().nullable().optional(),
    imagePrompt: z.string().nullable().optional(),
    videoSpec: z.any().nullable().optional(),
    scheduledAt: z.string().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'بيانات المنشور غير صالحة.' });
  try {
    const post = await createPromotionPost({
      ...parsed.data,
      actorEmail: req.dbUser!.email,
    });
    return res.status(201).json({ post });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'تعذّر حفظ المنشور.';
    const status = msg.startsWith('COMMUNITY_PROMO_PROHIBITED')
      ? 403
      : msg.startsWith('DUPLICATE_POST_BLOCKED')
        ? 409
        : 400;
    return res.status(status).json({ error: msg });
  }
});

adminPromoRouter.post('/posts/:id/publish', async (req: AuthRequest, res) => {
  const markManualCompleted = Boolean(req.body?.markManualCompleted);
  try {
    const post = await publishPromotionPostNow(req.params.id, req.dbUser!.email, {
      markManualCompleted,
    });
    return res.json({ post });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'تعذّر تنفيذ النشر.';
    const status = msg.startsWith('COMMUNITY_PROMO_PROHIBITED')
      ? 403
      : msg.startsWith('DAILY_LIMIT_EXCEEDED')
        ? 429
        : 400;
    return res.status(status).json({ error: msg });
  }
});

adminPromoRouter.post('/scheduler/run-due', async (_req, res) => {
  try {
    const result = await runDueScheduledPromotionPosts();
    return res.json(result);
  } catch {
    return res.status(500).json({ error: 'تعذّر تشغيل دورة الجدولة.' });
  }
});

adminPromoRouter.delete('/posts/:id', async (req, res) => {
  try {
    await deletePromotionPost(req.params.id);
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'تعذّر حذف المنشور.' });
  }
});

// Active Communities Discovery
adminPromoRouter.get('/communities', async (_req, res) => {
  try {
    const communities = await listPromotionCommunities();
    return res.json({ communities });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحميل المجتمعات النشطة.' });
  }
});

adminPromoRouter.post('/communities', async (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    platformSlug: z.string().min(1).max(60),
    url: z.string().url(),
    topic: z.string().min(2).max(140),
    activityLevel: z.enum(['very_high', 'high', 'moderate']).default('high'),
    promotionPolicy: z.enum(['allowed', 'restricted', 'prohibited']).default('restricted'),
    postingRulesAr: z.string().min(3).max(600),
    postingRulesEn: z.string().max(600).optional(),
    recommendedMethodAr: z.string().min(3).max(400),
    recommendedMethodEn: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'بيانات المجتمع غير صالحة.' });
  try {
    const community = await addPromotionCommunity(parsed.data);
    return res.status(201).json({ community });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'تعذّر إضافة المجتمع.' });
  }
});

adminPromoRouter.post('/communities/discover', createRateLimitMiddleware('ai'), async (req, res) => {
  const focus = typeof req.body?.focus === 'string' ? req.body.focus.slice(0, 200) : undefined;
  try {
    const result = await discoverCommunitiesWithAi(focus);
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'تعذّر اكتشاف المجتمعات.' });
  }
});

// Traffic & UTM Builder
adminPromoRouter.get('/traffic', async (_req, res) => {
  try {
    const data = await getRealTrafficAnalytics();
    res.setHeader('Cache-Control', 'no-store');
    return res.json(data);
  } catch {
    return res.status(500).json({ error: 'تعذّر تحميل إحصاءات الزيارات الحقيقية.' });
  }
});

adminPromoRouter.post('/utm/build', async (req, res) => {
  const schema = z.object({
    landingPath: z.string().max(120).default('/'),
    source: z.string().min(1).max(64),
    medium: z.string().max(64).default('organic_promo'),
    campaign: z.string().min(1).max(64),
    content: z.string().max(64).optional(),
    term: z.string().max(64).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'معاملات UTM غير صالحة.' });
  const settings = await getPromotionSettings();
  const url = buildUtmTrackingUrl(settings.baseSiteUrl, parsed.data);
  return res.json({ url });
});

// Adsterra Revenue Analytics (Read-only existing units + Optional Official API)
adminPromoRouter.get('/revenue', async (_req, res) => {
  try {
    const data = await getAdsterraRevenueAnalytics();
    res.setHeader('Cache-Control', 'no-store');
    return res.json(data);
  } catch (err) {
    console.error('Promotion revenue error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل تحليلات أرباح Adsterra.' });
  }
});

adminPromoRouter.post('/revenue/adsterra-key', async (req: AuthRequest, res) => {
  const schema = z.object({ apiKey: z.string().min(10).max(256) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'مفتاح Adsterra Publisher API غير صالح.' });
  try {
    const revenue = await saveAndSyncAdsterraApiKey(parsed.data.apiKey, req.dbUser!.email);
    return res.status(revenue.apiConnected ? 200 : 422).json({ revenue });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'فشل مزامنة Adsterra.' });
  }
});

adminPromoRouter.post('/revenue/adsterra-sync', async (req: AuthRequest, res) => {
  try {
    const revenue = await resyncSavedAdsterraApiKey(req.dbUser!.email);
    return res.status(revenue.apiConnected ? 200 : 422).json({ revenue });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'فشل مزامنة Adsterra.' });
  }
});

adminPromoRouter.delete('/revenue/adsterra-key', async (req: AuthRequest, res) => {
  try {
    await clearAdsterraApiKey(req.dbUser!.email);
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'تعذّر إزالة مفتاح Adsterra.' });
  }
});

// AI Growth Assistant & Official Downloadable Report
adminPromoRouter.get('/reports', async (_req, res) => {
  try {
    const reports = await listSavedPromotionAiReports();
    return res.json({ reports });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحميل التقارير.' });
  }
});

adminPromoRouter.post('/assistant/analyze', createRateLimitMiddleware('ai'), async (req, res) => {
  const schema = z.object({
    period: z.enum(['daily', 'weekly', 'ad_hoc']).default('ad_hoc'),
    question: z.string().max(600).optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'معاملات التحليل غير صالحة.' });
  try {
    const report = await runPromotionAiGrowthAssistant(parsed.data);
    return res.json({ report });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'فشل تشغيل مساعد النمو الذكي.' });
  }
});

adminPromoRouter.post('/report/generate', async (req: AuthRequest, res) => {
  try {
    const generated = await generateAndSaveGlobalPromotionReport(req.dbUser!.email);
    return res.json({
      fileName: generated.fileName,
      sizeBytes: generated.sizeBytes,
      sha256: generated.sha256,
      generatedAt: generated.generatedAt,
      preview: generated.content.slice(0, 3500),
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'تعذّر توليد التقرير.' });
  }
});

adminPromoRouter.get('/report/download', async (req: AuthRequest, res) => {
  try {
    const generated = await generateAndSaveGlobalPromotionReport(req.dbUser!.email);
    if (!fs.existsSync(generated.filePath)) {
      return res.status(404).json({ error: 'ملف التقرير غير متوفر.' });
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${GLOBAL_PROMOTION_REPORT_FILENAME}"`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Checksum-SHA256', generated.sha256);
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(generated.filePath);
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'تعذّر تنزيل التقرير.' });
  }
});

// Settings & Audit Logs
adminPromoRouter.get('/settings', async (_req, res) => {
  try {
    const [settings, logs] = await Promise.all([getPromotionSettings(), getPromotionAuditLogs()]);
    return res.json({ settings, logs: logs.slice(0, 80) });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحميل الإعدادات.' });
  }
});

adminPromoRouter.put('/settings', async (req, res) => {
  const schema = z.object({
    baseSiteUrl: z.string().url().optional(),
    schedulerEnabled: z.boolean().optional(),
    globalDailyPostLimit: z.number().int().min(1).max(100).optional(),
    perPlatformDailyPostLimit: z.number().int().min(1).max(20).optional(),
    duplicateCooldownHours: z.number().int().min(1).max(720).optional(),
    strictCommunityPolicyEnforcement: z.boolean().optional(),
    autoFallbackToManualHandoff: z.boolean().optional(),
    defaultLanguage: z.string().min(2).max(8).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'بيانات الإعدادات غير صالحة.' });
  try {
    const settings = await updatePromotionSettings(parsed.data);
    return res.json({ settings });
  } catch {
    return res.status(500).json({ error: 'تعذّر حفظ الإعدادات.' });
  }
});

adminPromoRouter.get('/logs', async (_req, res) => {
  try {
    const logs = await getPromotionAuditLogs();
    return res.json({ logs });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحميل سجل النشر.' });
  }
});

// OpenRouter Strictly-$0.00 Connection Status, Dry-Run Verification & Report Download
adminPromoRouter.get('/openrouter/status', async (_req, res) => {
  try {
    const [saved, liveCatalog] = await Promise.all([
      getSavedOpenRouterPromotionStatus(),
      fetchVerifiedZeroCostOpenRouterCatalog(false),
    ]);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      configured: isPromotionOpenRouterConfigured(),
      keyValid: liveCatalog.keyValid,
      verifiedZeroCostModelsCount: liveCatalog.verifiedZeroCostModels.length,
      shortlistedPromotionModels: liveCatalog.shortlistedPromotionModels,
      lastAudit: saved,
    });
  } catch {
    return res.status(500).json({ error: 'تعذّر فحص حالة OpenRouter المجانية.' });
  }
});

adminPromoRouter.post('/openrouter/verify', createRateLimitMiddleware('ai'), async (_req, res) => {
  try {
    const result = await runLiveOpenRouterPromotionVerification();
    return res.json({
      snapshot: result.snapshot,
      reportFileName: OPENROUTER_CONNECTION_REPORT_FILENAME,
      reportSizeBytes: result.reportSizeBytes,
      reportSha256: result.reportSha256,
    });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'تعذّر تنفيذ فحص OpenRouter الحي.',
    });
  }
});

adminPromoRouter.get('/openrouter/report/download', async (_req, res) => {
  try {
    let reportPath = resolveSafeOpenRouterReportPath();
    if (!fs.existsSync(reportPath)) {
      const generated = await runLiveOpenRouterPromotionVerification();
      reportPath = generated.reportPath;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${OPENROUTER_CONNECTION_REPORT_FILENAME}"`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(reportPath);
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'تعذّر تنزيل تقرير OpenRouter.',
    });
  }
});

// =========================================================================
// AUTONOMOUS NO-LOGIN PUBLISHER (/api/promotion/admin/autonomous/*)
// =========================================================================

adminPromoRouter.get('/autonomous/status', async (_req, res) => {
  try {
    const data = await getAutonomousPublisherDashboardData();
    res.setHeader('Cache-Control', 'no-store');
    return res.json(data);
  } catch (err) {
    console.error('Autonomous publisher status error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل حالة الناشر المستقل.' });
  }
});

adminPromoRouter.post('/autonomous/control', async (req, res) => {
  const schema = z.object({
    schedulerEnabled: z.boolean().optional(),
    mode: z.enum(['dry_run', 'live']).optional(),
    clearEmergencyStop: z.boolean().optional(),
    clearAutoPause: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'إعدادات التحكم غير صالحة.' });
  }
  try {
    const state = await updateAutonomousSchedulerControl(parsed.data);
    return res.json({ state });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'تعذّر تحديث حالة الجدولة المستقلة.',
    });
  }
});

adminPromoRouter.post('/autonomous/emergency-stop', async (req: AuthRequest, res) => {
  try {
    const state = await triggerAutonomousEmergencyStop(req.dbUser?.email || 'admin');
    return res.json({ state, message: 'تم تفعيل الإيقاف الفوري لجميع عمليات النشر المستقل بنجاح.' });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'تعذّر تفعيل الإيقاف الفوري.',
    });
  }
});

adminPromoRouter.post('/autonomous/discover', async (req, res) => {
  const schema = z.object({
    includeAiDiscovery: z.boolean().optional(),
    recheckAll: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'معاملات الفحص غير صالحة.' });
  }
  try {
    const result = await runAutonomousDiscoveryAndInspection({
      includeAiDiscovery: Boolean(parsed.data.includeAiDiscovery),
      recheckAll: parsed.data.recheckAll !== false,
    });
    const dashboard = await getAutonomousPublisherDashboardData();
    return res.json({
      ...result,
      dashboard,
    });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'تعذّر تشغيل فحص المواقع الحي.',
    });
  }
});

adminPromoRouter.post('/autonomous/inspect-url', async (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(80),
    submitUrl: z.string().url(),
    category: z
      .enum([
        'ai_tools_directory',
        'website_directory',
        'product_submission',
        'guest_content_public_api',
        'web_indexing_archive',
      ])
      .optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'يرجى إدخال اسم الموقع ورابط HTTPS صالح لصفحة الإرسال.' });
  }
  try {
    const site = await inspectAndAddCustomAutonomousSite(parsed.data);
    return res.status(201).json({ site });
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'تعذّر فحص الرابط المدخل.',
    });
  }
});

adminPromoRouter.post('/autonomous/run-cycle', createRateLimitMiddleware('ai'), async (req, res) => {
  const schema = z.object({
    mode: z.enum(['dry_run', 'live']).optional(),
    runDiscoveryFirst: z.boolean().optional(),
    includeAiDiscovery: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'معاملات تشغيل الدورة غير صالحة.' });
  }
  try {
    const effectiveMode = parsed.data.mode;
    const result = await runAutonomousPublisherCycle({
      trigger: effectiveMode === 'live' ? 'manual_live' : 'manual_dry_run',
      overrideMode: effectiveMode,
      runDiscoveryFirst: parsed.data.runDiscoveryFirst,
      includeAiDiscovery: parsed.data.includeAiDiscovery,
    });
    const dashboard = await getAutonomousPublisherDashboardData();
    return res.json({ ...result, dashboard });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'تعذّر تنفيذ دورة الناشر المستقل.',
    });
  }
});

adminPromoRouter.post('/autonomous/report/generate', async (_req, res) => {
  try {
    const report = await generateAndSaveAutonomousReport();
    return res.json({
      fileName: report.fileName,
      sizeBytes: report.sizeBytes,
      sha256: report.sha256,
      generatedAt: report.generatedAt,
      preview: report.content.slice(0, 3500),
    });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'تعذّر توليد تقرير الناشر المستقل.',
    });
  }
});

adminPromoRouter.get('/autonomous/report/download', async (_req, res) => {
  try {
    const report = await generateAndSaveAutonomousReport();
    if (!fs.existsSync(report.filePath)) {
      return res.status(404).json({ error: 'ملف تقرير الناشر المستقل غير متوفر.' });
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${AUTONOMOUS_REPORT_FILENAME}"`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Checksum-SHA256', report.sha256);
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(report.filePath);
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'تعذّر تنزيل تقرير الناشر المستقل.',
    });
  }
});

globalPromotionRouter.use('/admin', adminPromoRouter);
