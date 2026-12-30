import { Router } from 'express';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  conversations,
  generatedImages,
  messages,
  projects,
  subscriptionPlans,
  toolsConfig,
  uploadedFiles,
  usageLogs,
} from '../../db/schema.ts';
import { buildFastTranslationPrompt } from '../../utils/aiRouterLogic.ts';
import { resolveMultilingualAiPolicy } from '../../i18n/aiLanguagePolicy.ts';
import { detectLanguageFromText } from '../../i18n/languageDetector.ts';
import {
  DABERHA_IDENTITY_SYSTEM_RULE_AR,
  DABERHA_IDENTITY_SYSTEM_RULE_EN,
} from '../../utils/brandIdentity.ts';
import { evaluateQuotaUsage, validateUploadedFile } from '../../utils/platformLogic.ts';
import { extractJsonFromModelText } from '../../utils/safeJson.ts';
import { hasTierAccess } from '../../utils/subscriptionLogic.ts';
import { recordAiDiagnostic } from '../aiMonitor.ts';
import {
  appendGovernanceAuditLog,
  isDlpSecretBlockingEnabled,
} from '../aiGovernanceService.ts';
import { scanTextForSensitiveData } from '../../utils/aiGovernanceLogic.ts';
import { optionalAuth, requireAuth, requireAuthForAi, type AuthRequest } from '../authMiddleware.ts';
import { ensurePlatformSeeded } from '../bootstrap.ts';
import {
  GeminiServiceError,
  generateChatStream,
  generateImageWithGemini,
  generateText,
  getApiKeySource,
  getVerifiedActiveModel,
  getVerifiedImageModel,
  IMAGE_MODEL_CATALOG,
  isGeminiConfigured,
  PRIMARY_MODEL,
  TEXT_MODEL_CATALOG,
} from '../gemini.ts';
import { getQiCardGatewayStatus } from '../payments/qicardGateway.ts';
import {
  getUserEffectiveEntitlement,
  registerEntitlementCacheInvalidator,
} from '../payments/subscriptionService.ts';
import { createRateLimitMiddleware } from '../security.ts';
import {
  buildSafeTextCacheKey,
  classifyTextComplexity,
} from '../../utils/speedEnforcementLogic.ts';
import {
  getCachedTextResponse,
  recordSpeedTelemetry,
  setCachedTextResponse,
} from '../speedEnforcement.ts';

export const aiRouter = Router();
const aiLimit = createRateLimitMiddleware('ai');

// Short-lived per-user entitlement & daily quota cache (20s TTL) to eliminate 2 blocking DB queries before streaming
const userQuotaCache = new Map<
  number,
  {
    effectiveTier: string;
    dailyLimit: number;
    usedToday: number;
    dayKey: string;
    fetchedAt: number;
  }
>();
const USER_QUOTA_CACHE_TTL_MS = 20_000;

registerEntitlementCacheInvalidator((userId) => {
  userQuotaCache.delete(userId);
});

function getLocalDayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

// Short-lived in-memory cache for toolsConfig (30s TTL) so every AI request skips redundant DB seeding & SELECTs
let toolsConfigCache: {
  bySlug: Map<string, { isEnabled: boolean; minTier: string }>;
  fetchedAt: number;
} | null = null;
let seedEnsuredOnce = false;

async function getCachedToolConfig(toolSlug: string): Promise<{ isEnabled: boolean; minTier: string } | undefined> {
  const now = Date.now();
  if (toolsConfigCache && now - toolsConfigCache.fetchedAt < 30_000) {
    return toolsConfigCache.bySlug.get(toolSlug);
  }
  if (!seedEnsuredOnce) {
    await ensurePlatformSeeded();
    seedEnsuredOnce = true;
  }
  const rows = await db
    .select({ slug: toolsConfig.slug, isEnabled: toolsConfig.isEnabled, minTier: toolsConfig.minTier })
    .from(toolsConfig);
  const bySlug = new Map(rows.map((r) => [r.slug, { isEnabled: r.isEnabled, minTier: r.minTier }]));
  toolsConfigCache = { bySlug, fetchedAt: now };
  return bySlug.get(toolSlug);
}

function createHttpAbortController(req: AuthRequest, res: import('express').Response): AbortController {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  };
  req.on('close', onClose);
  res.once('finish', () => {
    req.off('close', onClose);
  });
  return controller;
}

async function enforceToolAndQuota(req: AuthRequest, toolSlug: string): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const toolRow = await getCachedToolConfig(toolSlug);

  if (toolRow && !toolRow.isEnabled) {
    return { ok: false, status: 503, error: 'هذه الأداة متوقفة مؤقتاً للصيانة من قِبل إدارة المنصة.' };
  }

  const requiredTier = toolRow?.minTier || 'free';

  if (!req.dbUser) {
    return {
      ok: false,
      status: 401,
      error: 'سجّل الدخول حتى تتمكن من استخدام الذكاء الاصطناعي.',
    };
  }

  const dayKey = getLocalDayKey();
  const now = Date.now();
  const cachedQuota = userQuotaCache.get(req.dbUser.id);
  let effectiveTier: string;
  let dailyLimit: number;
  let usedToday: number;

  if (cachedQuota && cachedQuota.dayKey === dayKey && now - cachedQuota.fetchedAt < USER_QUOTA_CACHE_TTL_MS) {
    effectiveTier = cachedQuota.effectiveTier;
    dailyLimit = cachedQuota.dailyLimit;
    usedToday = cachedQuota.usedToday;
  } else {
    // Strictly verify subscription validity & expiration on the backend (never trust client claims)
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const [entitlement, [todayRow]] = await Promise.all([
      getUserEffectiveEntitlement(req.dbUser.id, req.dbUser.planTier),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(usageLogs)
        .where(and(eq(usageLogs.userId, req.dbUser.id), gte(usageLogs.createdAt, startOfDay))),
    ]);
    effectiveTier = entitlement.effectiveTier;
    dailyLimit = entitlement.planRow?.dailyRequestLimit ?? 25;
    usedToday = todayRow?.count ?? 0;
    userQuotaCache.set(req.dbUser.id, {
      effectiveTier,
      dailyLimit,
      usedToday,
      dayKey,
      fetchedAt: now,
    });
  }

  req.dbUser.planTier = effectiveTier;

  if (!hasTierAccess(effectiveTier, requiredTier)) {
    return {
      ok: false,
      status: 403,
      error: `هذه الأداة مخصصة لباقة ${requiredTier.toUpperCase()} أو أعلى. يمكنك الترقية من صفحة الاشتراكات (/pricing).`,
    };
  }

  const quota = evaluateQuotaUsage(usedToday, dailyLimit);
  if (!quota.allowed) {
    return {
      ok: false,
      status: 429,
      error: `وصلت إلى الحد اليومي لباقتك (${quota.limit} طلب/يوم). يمكنك متابعة استهلاكك أو الترقية من صفحة الاشتراكات.`,
    };
  }

  return { ok: true };
}

async function recordUsage(params: {
  userId?: number;
  toolSlug: string;
  modelName: string;
  status: 'success' | 'error';
  tokensEstimate?: number;
  durationMs?: number;
}) {
  if (params.userId && params.status === 'success') {
    const cached = userQuotaCache.get(params.userId);
    if (cached && cached.dayKey === getLocalDayKey()) {
      cached.usedToday += 1;
    }
  }
  try {
    await db.insert(usageLogs).values({
      userId: params.userId ?? null,
      toolSlug: params.toolSlug,
      modelName: params.modelName,
      status: params.status,
      tokensEstimate: params.tokensEstimate ?? 0,
      durationMs: params.durationMs ?? 0,
    });
  } catch (err) {
    console.error('Failed to log AI usage:', err);
  }
}

async function saveProjectIfLoggedIn(params: {
  userId?: number;
  toolSlug: string;
  title: string;
  inputSummary: string;
  outputContent: string;
  metadata?: Record<string, unknown>;
}) {
  if (!params.userId) return null;
  try {
    const [row] = await db
      .insert(projects)
      .values({
        userId: params.userId,
        toolSlug: params.toolSlug,
        title: params.title.slice(0, 140),
        inputSummary: params.inputSummary.slice(0, 400),
        outputContent: params.outputContent,
        metadataJson: params.metadata ? JSON.stringify(params.metadata) : null,
      })
      .returning();
    return row;
  } catch (err) {
    console.error('Failed to save project:', err);
    return null;
  }
}

function parseAttachment(attachment?: { name: string; mimeType: string; base64: string; sizeBytes: number }) {
  if (!attachment) return { ok: true as const, inlineData: undefined };
  const check = validateUploadedFile(attachment.mimeType, attachment.sizeBytes);
  if (!check.valid) {
    return { ok: false as const, error: check.errorAr || 'ملف غير صالح.' };
  }
  const cleanBase64 = attachment.base64.includes(',')
    ? attachment.base64.split(',')[1]
    : attachment.base64;
  return {
    ok: true as const,
    inlineData: { data: cleanBase64, mimeType: attachment.mimeType },
  };
}

// GET /api/ai/status — Real service readiness status & verified text + image model availability
aiRouter.get('/status', async (_req, res) => {
  const geminiReady = isGeminiConfigured();
  const [active, imageStatus] = geminiReady
    ? await Promise.all([getVerifiedActiveModel(), getVerifiedImageModel()])
    : [
        { model: PRIMARY_MODEL, verified: false, availableModels: [] },
        { model: 'gemini-3.1-flash-lite-image', verified: false, availableModels: [] },
      ];
  const qiStatus = getQiCardGatewayStatus();
  res.json({
    geminiReady,
    apiKeySource: getApiKeySource(),
    model: active.model,
    modelVerified: active.verified,
    availableTextModels: active.availableModels,
    textModelCatalog: TEXT_MODEL_CATALOG,
    directImageRenderReady: imageStatus.verified,
    imageModel: imageStatus.model,
    availableImageModels: imageStatus.availableModels,
    imageModelCatalog: IMAGE_MODEL_CATALOG,
    directVideoRenderReady: false, // Requires paid video generation API tier
    paymentReady: qiStatus.configured,
    paymentProvider: qiStatus.configured ? qiStatus.providerName : null,
    qicard: qiStatus,
  });
});

// ================= CONVERSATIONS =================

aiRouter.get('/conversations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, req.dbUser!.id))
      .orderBy(desc(conversations.isPinned), desc(conversations.updatedAt))
      .limit(60);
    return res.json({ conversations: rows });
  } catch (err) {
    console.error('Fetch conversations error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل سجل المحادثات.' });
  }
});

aiRouter.post('/conversations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      title: z.string().min(1).max(120).optional(),
      dialect: z.string().max(30).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    const title = parsed.success && parsed.data.title ? parsed.data.title : 'محادثة جديدة';
    const dialect = parsed.success && parsed.data.dialect ? parsed.data.dialect : 'iraqi';

    const [row] = await db
      .insert(conversations)
      .values({
        userId: req.dbUser!.id,
        title,
        dialect,
        toolType: 'chat',
      })
      .returning();

    return res.status(201).json({ conversation: row });
  } catch (err) {
    console.error('Create conversation error:', err);
    return res.status(500).json({ error: 'تعذّر إنشاء محادثة جديدة.' });
  }
});

aiRouter.get('/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId)) return res.status(400).json({ error: 'معرّف المحادثة غير صالح.' });

    const [conv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, convId), eq(conversations.userId, req.dbUser!.id)))
      .limit(1);

    if (!conv) return res.status(404).json({ error: 'المحادثة غير موجودة.' });

    const msgs = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, convId))
      .orderBy(messages.createdAt);

    return res.json({ conversation: conv, messages: msgs });
  } catch (err) {
    console.error('Fetch messages error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل رسائل المحادثة.' });
  }
});

aiRouter.patch('/conversations/:id/pin', requireAuth, async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId)) return res.status(400).json({ error: 'معرّف المحادثة غير صالح.' });

    const schema = z.object({ isPinned: z.boolean() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'قيمة التثبيت غير صالحة.' });

    const [updated] = await db
      .update(conversations)
      .set({ isPinned: parsed.data.isPinned })
      .where(and(eq(conversations.id, convId), eq(conversations.userId, req.dbUser!.id)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'المحادثة غير موجودة.' });
    return res.json({ conversation: updated });
  } catch (err) {
    console.error('Pin conversation error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث حالة حفظ المحادثة.' });
  }
});

aiRouter.patch('/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId)) return res.status(400).json({ error: 'معرّف المحادثة غير صالح.' });

    const schema = z.object({ title: z.string().trim().min(1).max(120) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'يرجى إدخال عنوان صالح للمحادثة.' });

    const [updated] = await db
      .update(conversations)
      .set({ title: parsed.data.title, updatedAt: new Date() })
      .where(and(eq(conversations.id, convId), eq(conversations.userId, req.dbUser!.id)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'المحادثة غير موجودة.' });
    return res.json({ conversation: updated });
  } catch (err) {
    console.error('Rename conversation error:', err);
    return res.status(500).json({ error: 'تعذّر تعديل عنوان المحادثة.' });
  }
});

aiRouter.patch('/messages/:id/rating', requireAuth, async (req: AuthRequest, res) => {
  try {
    const msgId = Number(req.params.id);
    if (!Number.isInteger(msgId)) return res.status(400).json({ error: 'معرّف الرسالة غير صالح.' });

    const schema = z.object({ rating: z.enum(['up', 'down']).nullable() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'قيمة التقييم غير صالحة.' });

    const [msgRow] = await db
      .select({ id: messages.id, conversationId: messages.conversationId })
      .from(messages)
      .where(eq(messages.id, msgId))
      .limit(1);

    if (!msgRow) return res.status(404).json({ error: 'الرسالة غير موجودة.' });

    const [convRow] = await db
      .select({ id: conversations.id })
      .from(conversations)
      .where(and(eq(conversations.id, msgRow.conversationId), eq(conversations.userId, req.dbUser!.id)))
      .limit(1);

    if (!convRow) return res.status(403).json({ error: 'غير مصرّح بتعديل هذه الرسالة.' });

    const [updated] = await db
      .update(messages)
      .set({ rating: parsed.data.rating })
      .where(eq(messages.id, msgId))
      .returning();

    return res.json({ message: updated });
  } catch (err) {
    console.error('Rate message error:', err);
    return res.status(500).json({ error: 'تعذّر حفظ تقييم الإجابة.' });
  }
});

aiRouter.delete('/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId)) return res.status(400).json({ error: 'معرّف المحادثة غير صالح.' });

    const deleted = await db
      .delete(conversations)
      .where(and(eq(conversations.id, convId), eq(conversations.userId, req.dbUser!.id)))
      .returning();

    if (deleted.length === 0) return res.status(404).json({ error: 'المحادثة غير موجودة.' });
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete conversation error:', err);
    return res.status(500).json({ error: 'تعذّر حذف المحادثة.' });
  }
});

// ================= 1. SMART CHAT ASSISTANT (STREAMING SSE) =================

const DIALECT_INSTRUCTIONS: Record<string, string> = {
  iraqi:
    `أنت المساعد الذكي لمنصة DABERHA AI (دبّرها AI).${DABERHA_IDENTITY_SYSTEM_RULE_AR} أجب بلغة عربية سلسة قريبة من اللهجة العراقية المهذبة والواضحة عند الحوار العام، واستخدم العربية الدقيقة والواضحة للمصطلحات العلمية والبرمجية.`,
  msa: `أنت المساعد الذكي لمنصة DABERHA AI (دبّرها AI).${DABERHA_IDENTITY_SYSTEM_RULE_AR} أجب باللغة العربية الفصحى الواضحة والدقيقة والمنظمة.`,
  gulf: `أنت المساعد الذكي لمنصة DABERHA AI (دبّرها AI).${DABERHA_IDENTITY_SYSTEM_RULE_AR} أجب بأسلوب عربي خليجي مهذب وواضح مع دقة تقنية عالية.`,
  egyptian: `أنت المساعد الذكي لمنصة DABERHA AI (دبّرها AI).${DABERHA_IDENTITY_SYSTEM_RULE_AR} أجب بأسلوب عربي مصري لطيف وعملي مع دقة علمية وتقنية.`,
  levantine: `أنت المساعد الذكي لمنصة DABERHA AI (دبّرها AI).${DABERHA_IDENTITY_SYSTEM_RULE_AR} أجب بأسلوب عربي شامي مهذب وسلس مع دقة عالية.`,
  english: `You are the DABERHA AI smart assistant.${DABERHA_IDENTITY_SYSTEM_RULE_EN} Respond in clear, structured, helpful English.`,
};

aiRouter.post('/chat', aiLimit, requireAuthForAi, async (req: AuthRequest, res) => {
  const started = Date.now();
  const abortController = createHttpAbortController(req, res);
  let activeModelForLog = PRIMARY_MODEL;
  let activeProviderForLog: 'gemini' | 'groq' = 'gemini';

  try {
    const gate = await enforceToolAndQuota(req, 'chat');
    if (!gate.ok) return res.status(gate.status).json({ error: gate.error });

    const schema = z.object({
      conversationId: z.number().int().optional().nullable(),
      message: z.string().min(1).max(12000),
      dialect: z.string().default('auto'),
      responseLanguageMode: z.enum(['auto', 'manual']).optional().default('auto'),
      targetLanguage: z.string().max(24).optional().nullable(),
      uiLanguage: z.string().max(24).optional().nullable(),
      reasoningMode: z.enum(['fast', 'balanced', 'deep']).optional().default('balanced'),
      model: z.string().max(60).optional(),
      history: z
        .array(
          z.object({
            role: z.enum(['user', 'assistant']),
            content: z.string(),
          })
        )
        .max(24)
        .optional(),
      attachment: z
        .object({
          name: z.string(),
          mimeType: z.string(),
          base64: z.string(),
          sizeBytes: z.number(),
        })
        .optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى كتابة رسالة صالحة قبل الإرسال.' });
    }

    const { message, dialect, responseLanguageMode, targetLanguage, uiLanguage, attachment } = parsed.data;
    const attachCheck = parseAttachment(attachment);
    if (!attachCheck.ok) {
      return res.status(400).json({ error: attachCheck.error });
    }

    // Domain 3: Real-time DLP Secret Protection (blocks API keys, PEM keys, passwords & payment cards)
    const dlpScan = scanTextForSensitiveData(message);
    if (dlpScan.shouldBlock && (await isDlpSecretBlockingEnabled())) {
      void appendGovernanceAuditLog({
        eventCategory: 'dlp_block',
        action: 'SENSITIVE_SECRET_BLOCKED_IN_CHAT',
        actorUserId: req.dbUser?.id ?? null,
        actorEmail: req.dbUser?.email ?? null,
        toolPurpose: 'ai_chat_dlp_guard',
        outcomeStatus: 'blocked',
        metadata: {
          findings: dlpScan.findings.map((f) => ({ category: f.category, count: f.count })),
          totalMatches: dlpScan.totalMatches,
        },
      });
      return res.status(400).json({
        error:
          'تم حجب الرسالة تلقائياً وفق سياسة الاستخدام الآمن وحماية البيانات (DLP): تحتوي الرسالة على بيانات مقيدة (مثل مفتاح API أو مفتاح تشفير خاص أو كلمة مرور أو رقم بطاقة دفع). يرجى إزالة البيانات السرية قبل الإرسال.',
        code: 'DLP_RESTRICTED_DATA_BLOCKED',
        dlpFindings: dlpScan.findings.map((f) => f.labelAr),
      });
    }

    const mappedHistory = (parsed.data.history || []).map((m) => ({
      role: (m.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
      text: m.content,
    }));

    const requestedManualModel =
      parsed.data.model && parsed.data.model !== 'auto' ? parsed.data.model : undefined;

    const tierSla = classifyTextComplexity({
      prompt: message,
      task: 'chat',
      historyLength: mappedHistory.length,
      reasoningMode: parsed.data.reasoningMode,
      hasInlineAttachment: Boolean(attachCheck.inlineData),
    });

    const multilingualPolicy = resolveMultilingualAiPolicy({
      message,
      history: parsed.data.history,
      responseLanguageMode,
      targetLanguageCode: targetLanguage,
      legacyDialect: dialect,
      uiLanguageCode: uiLanguage || 'ar',
    });

    // Concise prompt for very_simple/easy requests eliminates bloated output tokens & cuts latency sharply
    const baseDialectInstruction = multilingualPolicy.systemPolicyPrompt;
    const systemInstruction =
      tierSla.tier === 'very_simple'
        ? `${baseDialectInstruction}\nBe very concise and direct (1-2 sentences, no preamble).`
        : tierSla.tier === 'easy'
          ? `${baseDialectInstruction}\nRespond clearly, accurately, and concisely.`
          : `${baseDialectInstruction}\nOrganize the answer cleanly with Markdown headings, lists, comparison tables when helpful, and fenced code blocks with language tags. If an image or file is attached, analyze it accurately.`;

    // Open SSE headers IMMEDIATELY before any DB writes or upstream calls
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const preStreamInternalMs = Date.now() - started;

    // Persist user message in parallel with AI execution so PostgreSQL never delays first token!
    const persistUserTurnPromise: Promise<number | null> = req.dbUser
      ? (async () => {
          let convId = parsed.data.conversationId ?? null;
          if (convId) {
            const [owned] = await db
              .select({ id: conversations.id })
              .from(conversations)
              .where(and(eq(conversations.id, convId), eq(conversations.userId, req.dbUser!.id)))
              .limit(1);
            if (!owned) convId = null;
          }
          if (!convId) {
            const [created] = await db
              .insert(conversations)
              .values({
                userId: req.dbUser!.id,
                title: message.slice(0, 60),
                dialect,
                toolType: 'chat',
              })
              .returning({ id: conversations.id });
            convId = created.id;
          }
          await db.insert(messages).values({
            conversationId: convId,
            role: 'user',
            content: message,
            attachmentName: attachment?.name ?? null,
          });
          if (attachment) {
            void db
              .insert(uploadedFiles)
              .values({
                userId: req.dbUser!.id,
                fileName: attachment.name.slice(0, 120),
                mimeType: attachment.mimeType,
                sizeBytes: attachment.sizeBytes,
                toolSlug: 'chat',
              })
              .catch(() => {});
          }
          return convId;
        })().catch(() => null)
      : Promise.resolve(null);

    // Safe LRU fast-path for single-turn non-attachment public queries (< 15ms response!)
    const cacheKey = buildSafeTextCacheKey({
      task: 'chat',
      prompt: message,
      dialect,
      hasHistory: mappedHistory.length > 0,
      hasInlineAttachment: Boolean(attachCheck.inlineData),
      manualModel: requestedManualModel || null,
      tier: tierSla.tier,
    });
    const cachedChat = getCachedTextResponse(cacheKey);
    if (cachedChat) {
      const ttftMs = Math.max(1, Date.now() - started);
      if (!res.writableEnded) {
        res.write(
          `data: ${JSON.stringify({ type: 'status', phase: 'generating', model: cachedChat.model, provider: cachedChat.provider })}\n\n`
        );
        res.write(`data: ${JSON.stringify({ type: 'chunk', text: cachedChat.text })}\n\n`);
      }
      const activeConvId = await persistUserTurnPromise;
      let assistantMessageId: number | null = null;
      if (req.dbUser && activeConvId) {
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify({ type: 'meta', conversationId: activeConvId })}\n\n`);
        }
        void db
          .insert(messages)
          .values({
            conversationId: activeConvId,
            role: 'assistant',
            content: cachedChat.text,
            modelUsed: cachedChat.model,
          })
          .catch(() => {});
        void db
          .update(conversations)
          .set({ updatedAt: new Date() })
          .where(eq(conversations.id, activeConvId))
          .catch(() => {});
      }
      const durationMs = Math.max(1, Date.now() - started);
      recordSpeedTelemetry({
        task: 'chat',
        tier: tierSla.tier,
        provider: 'cache',
        model: cachedChat.model,
        durationMs,
        ttftMs,
        internalOverheadMs: durationMs,
        providerMs: 0,
        success: true,
        cacheHit: true,
        outputChars: cachedChat.text.length,
      });
      void recordUsage({
        userId: req.dbUser?.id,
        toolSlug: 'chat',
        modelName: cachedChat.model,
        status: 'success',
        tokensEstimate: Math.ceil((message.length + cachedChat.text.length) / 4),
        durationMs,
      });
      if (!res.writableEnded) {
        res.write(
          `data: ${JSON.stringify({ type: 'done', model: cachedChat.model, provider: cachedChat.provider, durationMs, assistantMessageId, cached: true })}\n\n`
        );
        return res.end();
      }
      return undefined;
    }

    res.write(`data: ${JSON.stringify({ type: 'status', phase: 'thinking' })}\n\n`);

    const providerStartMs = Date.now();
    const { stream, model: usedModel, provider: usedProvider } = await generateChatStream({
      history: mappedHistory,
      userMessage: message,
      systemInstruction,
      inlineData: attachCheck.inlineData,
      reasoningMode: parsed.data.reasoningMode,
      preferredModel: requestedManualModel,
      signal: abortController.signal,
      tier: tierSla.tier,
    });

    activeModelForLog = usedModel;
    activeProviderForLog = usedProvider === 'groq' ? 'groq' : 'gemini';

    if (!res.writableEnded) {
      res.write(
        `data: ${JSON.stringify({ type: 'status', phase: 'generating', model: usedModel, provider: usedProvider })}\n\n`
      );
    }

    let fullText = '';
    let ttftMs: number | null = null;
    const iterator = stream[Symbol.asyncIterator]();
    try {
      while (true) {
        if (abortController.signal.aborted) break;
        let stallTimer: ReturnType<typeof setTimeout> | undefined;
        const nextChunk = await Promise.race([
          iterator.next(),
          new Promise<never>((_, reject) => {
            stallTimer = setTimeout(() => {
              abortController.abort();
              reject(
                new GeminiServiceError(
                  'توقف تدفق الإجابة لفترة أطول من المتوقع وتم إيقافه تلقائياً. يمكنك إعادة المحاولة الآن.',
                  504,
                  'STREAM_STALL_TIMEOUT'
                )
              );
            }, 22_000);
          }),
        ]).finally(() => {
          if (stallTimer) clearTimeout(stallTimer);
        });

        if (nextChunk.done) break;
        const piece = nextChunk.value?.text || '';
        if (piece) {
          if (ttftMs === null) {
            ttftMs = Date.now() - started;
          }
          fullText += piece;
          if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify({ type: 'chunk', text: piece })}\n\n`);
          }
        }
      }
    } finally {
      void iterator.return?.(undefined).catch(() => {});
    }

    const providerElapsedMs = Date.now() - providerStartMs;
    const activeConvId = await persistUserTurnPromise;
    let assistantMessageId: number | null = null;
    if (req.dbUser && activeConvId) {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: 'meta', conversationId: activeConvId })}\n\n`);
      }
      if (fullText.trim()) {
        const [insertedAssistant] = await db
          .insert(messages)
          .values({
            conversationId: activeConvId,
            role: 'assistant',
            content: fullText,
            modelUsed: usedModel,
          })
          .returning({ id: messages.id });
        assistantMessageId = insertedAssistant?.id ?? null;
        void db
          .update(conversations)
          .set({ updatedAt: new Date() })
          .where(eq(conversations.id, activeConvId))
          .catch(() => {});
      }
    }

    if (cacheKey && fullText.trim() && !abortController.signal.aborted) {
      setCachedTextResponse(cacheKey, {
        text: fullText,
        model: usedModel,
        provider: usedProvider,
      });
    }

    const durationMs = Date.now() - started;
    recordAiDiagnostic({
      toolSlug: 'chat',
      provider: activeProviderForLog,
      model: usedModel,
      startedAtMs: started,
      success: true,
    });
    recordSpeedTelemetry({
      task: 'chat',
      tier: tierSla.tier,
      provider: usedProvider,
      model: usedModel,
      durationMs,
      ttftMs,
      internalOverheadMs: preStreamInternalMs,
      providerMs: providerElapsedMs,
      success: true,
      outputChars: fullText.length,
      hasFasterAlternativeModel: usedProvider === 'gemini' && !attachCheck.inlineData,
    });
    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'chat',
      modelName: usedModel,
      status: 'success',
      tokensEstimate: Math.ceil((message.length + fullText.length) / 4),
      durationMs,
    });

    if (!res.writableEnded) {
      res.write(
        `data: ${JSON.stringify({ type: 'done', model: usedModel, provider: usedProvider, durationMs, ttftMs, assistantMessageId })}\n\n`
      );
      return res.end();
    }
    return undefined;
  } catch (err) {
    if (abortController.signal.aborted && !(err instanceof GeminiServiceError && err.code === 'STREAM_STALL_TIMEOUT')) {
      if (!res.writableEnded) return res.end();
      return undefined;
    }
    const translated = err instanceof GeminiServiceError ? err : new GeminiServiceError('حدث خطأ أثناء المحادثة.', 500);
    recordAiDiagnostic({
      toolSlug: 'chat',
      provider: activeProviderForLog,
      model: activeModelForLog,
      startedAtMs: started,
      success: false,
      errorCode: translated.code,
    });
    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'chat',
      modelName: activeModelForLog,
      status: 'error',
      durationMs: Date.now() - started,
    });

    if (res.headersSent) {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: 'error', error: translated.message, code: translated.code })}\n\n`);
        return res.end();
      }
      return undefined;
    }
    return res.status(translated.statusCode).json({ error: translated.message, code: translated.code });
  }
});

// ================= 2. PROMPT GENERATOR =================

aiRouter.post('/prompts', aiLimit, requireAuthForAi, async (req: AuthRequest, res) => {
  try {
    const gate = await enforceToolAndQuota(req, 'prompts');
    if (!gate.ok) return res.status(gate.status).json({ error: gate.error });

    const schema = z.object({
      category: z.string().min(2).max(60),
      idea: z.string().min(3).max(3000),
      outputLanguage: z.enum(['both', 'en', 'ar']).default('both'),
      detailLevel: z.enum(['concise', 'detailed', 'cinematic']).default('detailed'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى كتابة فكرة واضحة (3 أحرف على الأقل).' });
    }

    const { category, idea, outputLanguage, detailLevel } = parsed.data;
    const prompt = `حوّل الفكرة التالية إلى برومبت احترافي مفصل جداً.
التصنيف: ${category}
مستوى التفصيل: ${detailLevel}
لغة المخرجات المطلوبة: ${outputLanguage}
الفكرة: ${idea}

أرجع النتيجة بصيغة JSON صالحة تماماً بهذه المفاتيح فقط:
{
  "titleAr": "عنوان قصير للبرومبت بالعربية",
  "promptEn": "Professional detailed English prompt ready to copy",
  "promptAr": "البرومبت الاحترافي المفصل باللغة العربية",
  "negativePrompt": "Negative prompt or elements to avoid",
  "tipsAr": ["نصيحة عملية 1", "نصيحة عملية 2", "نصيحة عملية 3"]
}`;

    const abortController = createHttpAbortController(req, res);
    const result = await generateText({
      task: 'prompts',
      prompt,
      systemInstruction: 'أنت مهندس برومبتات محترف متخصص في تحويل الأفكار البسيطة إلى أوامر دقيقة عالية الجودة.',
      jsonMode: true,
      signal: abortController.signal,
    });

    const data = extractJsonFromModelText(result.text);
    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'prompts',
      modelName: result.model,
      status: 'success',
      tokensEstimate: Math.ceil(result.text.length / 3),
      durationMs: result.durationMs,
    });

    void saveProjectIfLoggedIn({
      userId: req.dbUser?.id,
      toolSlug: 'prompts',
      title: data.titleAr || `برومبت: ${category}`,
      inputSummary: idea,
      outputContent: data.promptEn || data.promptAr || result.text,
      metadata: { category, detailLevel },
    });

    return res.json({ result: data, model: result.model, provider: result.provider, durationMs: result.durationMs });
  } catch (err) {
    const e = err instanceof GeminiServiceError ? err : new GeminiServiceError('تعذّر توليد البرومبت حالياً.', 500);
    return res.status(e.statusCode).json({ error: e.message });
  }
});

// ================= 3. HARDWARE DIAGNOSTICS =================

aiRouter.post('/hardware', aiLimit, requireAuthForAi, async (req: AuthRequest, res) => {
  try {
    const gate = await enforceToolAndQuota(req, 'hardware');
    if (!gate.ok) return res.status(gate.status).json({ error: gate.error });

    const schema = z.object({
      category: z.string().min(2).max(80),
      deviceName: z.string().min(2).max(160),
      problemDescription: z.string().min(5).max(4000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال اسم الجهاز ووصف واضح للمشكلة.' });
    }

    const { category, deviceName, problemDescription } = parsed.data;
    const prompt = `أنت مهندس صيانة أجهزة إلكترونية خبير. قم بتشخيص العطل التالي بدقة وأمان:
فئة الجهاز: ${category}
اسم وموديل الجهاز: ${deviceName}
وصف المشكلة: ${problemDescription}

أرجع JSON صالحاً بهذه المفاتيح باللغة العربية فقط:
{
  "probableDiagnosis": "التشخيص المحتمل بشكل دقيق وواضح",
  "severityLevel": "منخفضة | متوسطة | عالية",
  "possibleCauses": ["السبب المحتمل 1", "السبب المحتمل 2", "السبب المحتمل 3"],
  "solutionSteps": ["الخطوة 1", "الخطوة 2", "الخطوة 3", "الخطوة 4"],
  "requiredTools": ["الأداة 1", "الأداة 2"],
  "safetyWarnings": ["تحذير سلامة مهم 1", "تحذير سلامة مهم 2"],
  "alternativeSolutions": ["حل بديل 1", "حل بديل 2"],
  "whenToVisitTechnician": "متى يجب التوجه لمركز صيانة مختص"
}`;

    const abortController = createHttpAbortController(req, res);
    const result = await generateText({
      task: 'hardware',
      prompt,
      systemInstruction:
        'أنت خبير صيانة إلكترونيات وشبكات وتكييف وهواتف. أعطِ خطوات آمنة وعملية وواضحة جداً باللغة العربية دون اختلاق مواصفات غير مؤكدة.',
      jsonMode: true,
      signal: abortController.signal,
    });

    const diagnosis = extractJsonFromModelText(result.text);
    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'hardware',
      modelName: result.model,
      status: 'success',
      tokensEstimate: Math.ceil(result.text.length / 3),
      durationMs: result.durationMs,
    });

    void saveProjectIfLoggedIn({
      userId: req.dbUser?.id,
      toolSlug: 'hardware',
      title: `تشخيص: ${deviceName}`,
      inputSummary: problemDescription,
      outputContent: diagnosis.probableDiagnosis || result.text,
      metadata: { category, deviceName },
    });

    return res.json({ diagnosis, model: result.model, provider: result.provider, durationMs: result.durationMs });
  } catch (err) {
    const e = err instanceof GeminiServiceError ? err : new GeminiServiceError('تعذّر إتمام التشخيص التقني حالياً.', 500);
    return res.status(e.statusCode).json({ error: e.message });
  }
});

// ================= 4. CODE ASSISTANT =================

aiRouter.post('/code', aiLimit, requireAuthForAi, async (req: AuthRequest, res) => {
  try {
    const gate = await enforceToolAndQuota(req, 'code');
    if (!gate.ok) return res.status(gate.status).json({ error: gate.error });

    const schema = z.object({
      language: z.string().min(1).max(60),
      mode: z.enum(['generate', 'debug', 'fix', 'explain', 'project']),
      prompt: z.string().min(3).max(8000),
      existingCode: z.string().max(15000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى تحديد اللغة ووصف المطلوب البرمجي.' });
    }

    const { language, mode, prompt: userPrompt, existingCode } = parsed.data;
    const modeLabels: Record<string, string> = {
      generate: 'كتابة كود احترافي نظيف وقابل للتشغيل',
      debug: 'اكتشاف الأخطاء البرمجية والأمنية وشرح أسبابها بدقة',
      fix: 'إصلاح الكود وتقديم النسخة المصححة الكاملة',
      explain: 'شرح الكود سطراً بسطر بلغة عربية مبسطة وعميقة',
      project: 'إنشاء هيكل مشروع متكامل مع ملفات كود جاهزة',
    };

    const fullPrompt = `المهمة: ${modeLabels[mode]}
اللغة / التقنية: ${language}
المطلوب: ${userPrompt}
${existingCode ? `\nالكود الحالي:\n\`\`\`\n${existingCode}\n\`\`\`` : ''}

أرجع JSON صالحاً بهذه المفاتيح:
{
  "summaryAr": "ملخص واضح بالعربية لما تم إنجازه",
  "explanationAr": "شرح مفصل باللغة العربية بصيغة Markdown (مع ذكر الأخطاء المكتشفة أو خطوات التشغيل)",
  "code": "الكود الكامل النظيف الجاهز للنسخ والتنزيل",
  "filename": "اسم ملف مقترح مناسب مثل main.py أو App.kt"
}`;

    const abortController = createHttpAbortController(req, res);
    const result = await generateText({
      task: 'code',
      prompt: fullPrompt,
      systemInstruction:
        'أنت مهندس برمجيات أول متخصص في تطوير الويب وتطبيقات Android وقواعد البيانات. اكتب أكواداً آمنة ونظيفة ومكتملة بدون اختصارات ناقصة.',
      jsonMode: true,
      signal: abortController.signal,
    });

    const data = extractJsonFromModelText(result.text);
    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'code',
      modelName: result.model,
      status: 'success',
      tokensEstimate: Math.ceil(result.text.length / 3),
      durationMs: result.durationMs,
    });

    void saveProjectIfLoggedIn({
      userId: req.dbUser?.id,
      toolSlug: 'code',
      title: `${language}: ${userPrompt.slice(0, 50)}`,
      inputSummary: userPrompt,
      outputContent: data.code || result.text,
      metadata: { language, mode, filename: data.filename },
    });

    return res.json({ result: data, model: result.model, provider: result.provider, durationMs: result.durationMs });
  } catch (err) {
    const e = err instanceof GeminiServiceError ? err : new GeminiServiceError('تعذّر معالجة الطلب البرمجي.', 500);
    return res.status(e.statusCode).json({ error: e.message });
  }
});

// ================= 5. EDUCATIONAL ASSISTANT =================

aiRouter.post('/education', aiLimit, requireAuthForAi, async (req: AuthRequest, res) => {
  try {
    const gate = await enforceToolAndQuota(req, 'education');
    if (!gate.ok) return res.status(gate.status).json({ error: gate.error });

    const schema = z.object({
      service: z.enum([
        'lesson',
        'solve',
        'summary',
        'quiz',
        'math',
        'language',
        'schedule',
        'flashcards',
      ]),
      level: z.string().min(2).max(60),
      topic: z.string().min(3).max(6000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى كتابة موضوع الدرس أو السؤال بشكل واضح.' });
    }

    const { service, level, topic } = parsed.data;
    const isQuiz = service === 'quiz';
    const isFlashcards = service === 'flashcards';

    const abortController = createHttpAbortController(req, res);

    if (isQuiz) {
      const prompt = `أنشئ اختبار اختيار من متعدد (MCQ) احترافياً من 5 أسئلة مناسبة للمستوى الدراسي (${level}) حول:
${topic}
أرجع JSON صالحاً بهذه البنية:
{
  "titleAr": "عنوان الاختبار",
  "questions": [
    {
      "question": "نص السؤال",
      "options": ["خيار أ", "خيار ب", "خيار ج", "خيار د"],
      "correctIndex": 0,
      "explanation": "تفسير مختصر للإجابة الصحيحة"
    }
  ]
}`;
      const result = await generateText({
        task: 'education',
        prompt,
        systemInstruction: 'أنت معلم خبير تصوغ أسئلة تعليمية دقيقة وواضحة ومناسبة للمرحلة الدراسية.',
        jsonMode: true,
        signal: abortController.signal,
      });
      const quiz = extractJsonFromModelText(result.text);
      void recordUsage({
        userId: req.dbUser?.id,
        toolSlug: 'education',
        modelName: result.model,
        status: 'success',
        tokensEstimate: Math.ceil(result.text.length / 3),
        durationMs: result.durationMs,
      });
      void saveProjectIfLoggedIn({
        userId: req.dbUser?.id,
        toolSlug: 'education',
        title: quiz.titleAr || `اختبار: ${topic.slice(0, 40)}`,
        inputSummary: `${level} - ${topic}`,
        outputContent: JSON.stringify(quiz, null, 2),
      });
      return res.json({ mode: 'quiz', quiz, model: result.model, provider: result.provider, durationMs: result.durationMs });
    }

    if (isFlashcards) {
      const prompt = `أنشئ 6 بطاقات مراجعة تعليمية (Flashcards) مركّزة للمستوى (${level}) حول:
${topic}
أرجع JSON صالحاً:
{
  "titleAr": "عنوان بطاقات المراجعة",
  "cards": [
    { "front": "السؤال أو المفهوم", "back": "الإجابة الواضحة المختصرة" }
  ]
}`;
      const result = await generateText({
        task: 'education',
        prompt,
        systemInstruction: 'أنت خبير مناهج تعليمية تنشئ بطاقات استذكار فعّالة باللغة العربية.',
        jsonMode: true,
        signal: abortController.signal,
      });
      const flashcards = extractJsonFromModelText(result.text);
      void recordUsage({
        userId: req.dbUser?.id,
        toolSlug: 'education',
        modelName: result.model,
        status: 'success',
        tokensEstimate: Math.ceil(result.text.length / 3),
        durationMs: result.durationMs,
      });
      void saveProjectIfLoggedIn({
        userId: req.dbUser?.id,
        toolSlug: 'education',
        title: flashcards.titleAr || `بطاقات مراجعة: ${topic.slice(0, 40)}`,
        inputSummary: `${level} - ${topic}`,
        outputContent: JSON.stringify(flashcards, null, 2),
      });
      return res.json({ mode: 'flashcards', flashcards, model: result.model, provider: result.provider, durationMs: result.durationMs });
    }

    const servicePromptMap: Record<string, string> = {
      lesson: 'اشرح الدرس التالي بأسلوب مبسط ومنظم مع أمثلة عملية وخلاصة',
      solve: 'حل السؤال التالي خطوة بخطوة مع توضيح سبب كل خطوة',
      summary: 'لخّص النص أو الكتاب التالي بأفكار رئيسية ونقاط قابلة للمراجعة السريعة',
      math: 'حل المسألة الرياضية التالية خطوة بخطوة بوضوح تام مع التحقق من الناتج النهائي',
      language: 'قدّم درساً تفاعلياً لتعلم اللغة مع أمثلة وجمل وتطبيقات عملية',
      schedule: 'أعد جدولاً دراسياً أسبوعياً واقعياً ومنظماً مع أوقات المراجعة والراحة',
    };

    const result = await generateText({
      task: 'education',
      prompt: `${servicePromptMap[service]} للمستوى الدراسي (${level}):\n\n${topic}`,
      systemInstruction:
        'أنت أستاذ عربي متميز تشرح بوضوح وتدرج يناسب مستوى الطالب بدقة عالية وتنسيق Markdown مرتب.',
      signal: abortController.signal,
    });

    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'education',
      modelName: result.model,
      status: 'success',
      tokensEstimate: Math.ceil(result.text.length / 3),
      durationMs: result.durationMs,
    });

    void saveProjectIfLoggedIn({
      userId: req.dbUser?.id,
      toolSlug: 'education',
      title: `تعليم (${level}): ${topic.slice(0, 45)}`,
      inputSummary: topic,
      outputContent: result.text,
    });

    return res.json({ mode: 'markdown', content: result.text, model: result.model, provider: result.provider, durationMs: result.durationMs });
  } catch (err) {
    const e = err instanceof GeminiServiceError ? err : new GeminiServiceError('تعذّر تنفيذ الطلب التعليمي.', 500);
    return res.status(e.statusCode).json({ error: e.message });
  }
});

// ================= 6. CONTENT CREATOR =================

aiRouter.post('/content', aiLimit, requireAuthForAi, async (req: AuthRequest, res) => {
  try {
    const gate = await enforceToolAndQuota(req, 'content');
    if (!gate.ok) return res.status(gate.status).json({ error: gate.error });

    const schema = z.object({
      toolType: z.string().min(2).max(60),
      topic: z.string().min(3).max(5000),
      tone: z.string().default('احترافي وجذاب'),
      audience: z.string().default('الجمهور العربي العام'),
      metricsData: z.string().max(3000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال موضوع المحتوى أو البيانات المطلوب تحليلها.' });
    }

    const { toolType, topic, tone, audience, metricsData } = parsed.data;
    const prompt = `نوع المحتوى المطلوب: ${toolType}
الموضوع أو المنتج: ${topic}
النبرة والأسلوب: ${tone}
الجمهور المستهدف: ${audience}
${metricsData ? `بيانات الأداء المدخلة للتحليل:\n${metricsData}` : ''}

قدّم مخرجات عربية احترافية جاهزة للنشر فوراً ومنظمة بعناوين واضحة (بما يشمل العناوين المقترحة، النصوص، الهاشتاكات، أو التوصيات الرقمية عند تحليل الأداء).`;

    const abortController = createHttpAbortController(req, res);
    const result = await generateText({
      task: 'content',
      prompt,
      systemInstruction:
        'أنت خبير تسويق رقمي وصناعة محتوى عربي محترف لمنصات يوتيوب وفيسبوك وإنستغرام وتيك توك. ابتعد عن العبارات الإنشائية الفارغة وقدّم محتوى عملياً يجذب التفاعل.',
      signal: abortController.signal,
    });

    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'content',
      modelName: result.model,
      status: 'success',
      tokensEstimate: Math.ceil(result.text.length / 3),
      durationMs: result.durationMs,
    });

    void saveProjectIfLoggedIn({
      userId: req.dbUser?.id,
      toolSlug: 'content',
      title: `${toolType}: ${topic.slice(0, 45)}`,
      inputSummary: topic,
      outputContent: result.text,
    });

    return res.json({ content: result.text, model: result.model, provider: result.provider, durationMs: result.durationMs });
  } catch (err) {
    const e = err instanceof GeminiServiceError ? err : new GeminiServiceError('تعذّر إنشاء المحتوى حالياً.', 500);
    return res.status(e.statusCode).json({ error: e.message });
  }
});

// ================= 7. WEBSITE & APP BUILDER =================

aiRouter.post('/builder', aiLimit, requireAuthForAi, async (req: AuthRequest, res) => {
  try {
    const gate = await enforceToolAndQuota(req, 'builder');
    if (!gate.ok) return res.status(gate.status).json({ error: gate.error });

    const schema = z.object({
      projectType: z.enum(['web', 'mobile', 'fullstack', 'saas']),
      stack: z.string().default('React + Node.js + PostgreSQL'),
      idea: z.string().min(8).max(5000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى وصف فكرة الموقع أو التطبيق بتفصيل كافٍ (8 أحرف على الأقل).' });
    }

    const { projectType, stack, idea } = parsed.data;
    const prompt = `حوّل فكرة المشروع التالية إلى مخطط هندسي وبرمجي متكامل:
نوع المشروع: ${projectType}
التقنيات المفضلة: ${stack}
فكرة المشروع: ${idea}

أرجع JSON صالحاً تماماً بهذه المفاتيح:
{
  "projectName": "اسم مقترح للمشروع",
  "ideaAnalysis": "تحليل معمق للفكرة والقيمة السوقية والفئة المستهدفة",
  "coreFeatures": ["ميزة 1", "ميزة 2", "ميزة 3", "ميزة 4", "ميزة 5"],
  "folderStructure": "شجرة مجلدات وملفات المشروع",
  "uiArchitecture": "وصف شاشات وواجهات المستخدم وتدفق الاستخدام",
  "databaseSchemaSql": "مخطط جداول قاعدة البيانات بصيغة SQL",
  "starterFiles": [
    { "path": "src/App.tsx", "language": "tsx", "content": "كود عملي نظيف" },
    { "path": "server.ts", "language": "ts", "content": "كود خادم API نظيف" }
  ],
  "runInstructions": ["خطوة التشغيل 1", "خطوة التشغيل 2", "خطوة التشغيل 3"],
  "debuggingChecklist": ["نقطة فحص واكتشاف أخطاء 1", "نقطة فحص 2", "نقطة فحص 3"]
}`;

    const abortController = createHttpAbortController(req, res);
    const result = await generateText({
      task: 'builder',
      prompt,
      systemInstruction:
        'أنت مهندس معماري برمجي أول (Principal Software Architect). صمّم هياكل مشاريع حقيقية قابلة للتنفيذ بأكواد نظيفة وآمنة وشروحات عربية دقيقة.',
      jsonMode: true,
      signal: abortController.signal,
    });

    const blueprint = extractJsonFromModelText(result.text);
    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'builder',
      modelName: result.model,
      status: 'success',
      tokensEstimate: Math.ceil(result.text.length / 3),
      durationMs: result.durationMs,
    });

    void saveProjectIfLoggedIn({
      userId: req.dbUser?.id,
      toolSlug: 'builder',
      title: blueprint.projectName || `مشروع: ${idea.slice(0, 45)}`,
      inputSummary: idea,
      outputContent: JSON.stringify(blueprint, null, 2),
      metadata: { projectType, stack },
    });

    return res.json({ blueprint, model: result.model, provider: result.provider, durationMs: result.durationMs });
  } catch (err) {
    const e = err instanceof GeminiServiceError ? err : new GeminiServiceError('تعذّر بناء مخطط المشروع حالياً.', 500);
    return res.status(e.statusCode).json({ error: e.message });
  }
});

// ================= 8. IMAGE STUDIO (HONEST GENERATION + REAL MULTIMODAL ANALYSIS & GALLERY) =================

aiRouter.post('/image-analyze', aiLimit, requireAuthForAi, async (req: AuthRequest, res) => {
  try {
    const gate = await enforceToolAndQuota(req, 'images');
    if (!gate.ok) return res.status(gate.status).json({ error: gate.error });

    const schema = z.object({
      mode: z.enum(['plan', 'edit', 'remove-bg', 'upscale']),
      prompt: z.string().min(2).max(2000),
      style: z.string().default('واقعي'),
      aspectRatio: z.string().default('1:1'),
      quality: z.string().default('عالية'),
      attachment: z
        .object({
          name: z.string(),
          mimeType: z.string(),
          base64: z.string(),
          sizeBytes: z.number(),
        })
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال وصف الصورة المطلوب.' });
    }

    const { mode, prompt: userPrompt, style, aspectRatio, quality, attachment } = parsed.data;
    const attachCheck = parseAttachment(attachment);
    if (!attachCheck.ok) {
      return res.status(400).json({ error: attachCheck.error });
    }

    const promptText = `أنت مخرج فني وخبير تصميم صور بالذكاء الاصطناعي.
نوع العملية: ${mode}
الوصف المطلوب: ${userPrompt}
النمط الفني: ${style}
الأبعاد: ${aspectRatio}
الجودة: ${quality}
${attachment ? 'مرفق صورة من المستخدم — قم بتحليلها واقتراح خطوات التعديل/إزالة الخلفية/التحسين الدقيقة بناءً على محتواها الحقيقي.' : ''}

أرجع JSON صالحاً بهذه المفاتيح:
{
  "arabicSummary": "وصف فني دقيق وتوجيهات التصميم أو تحليل الصورة المرفوعة بالعربية",
  "engineeredPromptEn": "Ultra-detailed English image generation/editing prompt ready for any image engine",
  "lightingAndCompositionAr": "تفاصيل الإضاءة والتكوين والألوان المقترحة",
  "editChecklistAr": ["خطوة تنفيذ أو تحسين 1", "خطوة 2", "خطوة 3"]
}`;

    const abortController = createHttpAbortController(req, res);
    const result = await generateText({
      task: 'image-analyze',
      prompt: promptText,
      systemInstruction: 'أنت خبير تصميم بصري ومصور إعلاني محترف.',
      inlineData: attachCheck.inlineData,
      jsonMode: true,
      signal: abortController.signal,
    });

    const plan = extractJsonFromModelText(result.text);

    // If user uploaded an image and is logged in, optionally save to their studio gallery
    let savedImage = null;
    if (req.dbUser && attachment && attachCheck.inlineData) {
      const dataUrl = `data:${attachment.mimeType};base64,${attachCheck.inlineData.data}`;
      if (dataUrl.length < 2_500_000) {
        const [row] = await db
          .insert(generatedImages)
          .values({
            userId: req.dbUser.id,
            prompt: userPrompt,
            style,
            aspectRatio,
            quality,
            imageDataUrl: dataUrl,
          })
          .returning();
        savedImage = row;
      }
    }

    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'images',
      modelName: result.model,
      status: 'success',
      tokensEstimate: Math.ceil(result.text.length / 3),
      durationMs: result.durationMs,
    });

    return res.json({ plan, savedImage, model: result.model, provider: result.provider, durationMs: result.durationMs });
  } catch (err) {
    const e = err instanceof GeminiServiceError ? err : new GeminiServiceError('تعذّر تحليل أو تجهيز تصميم الصورة.', 500);
    return res.status(e.statusCode).json({ error: e.message });
  }
});

// REAL Gemini Image Generation & Editing Endpoint (strict anti-fake: only returns real inlineData images!)
aiRouter.post('/image-generate', aiLimit, requireAuthForAi, async (req: AuthRequest, res) => {
  const started = Date.now();
  try {
    const gate = await enforceToolAndQuota(req, 'images');
    if (!gate.ok) return res.status(gate.status).json({ error: gate.error });

    if (req.dbUser) {
      const entitlement = await getUserEffectiveEntitlement(req.dbUser.id, req.dbUser.planTier);
      if (!entitlement.entitlements.allowImageGeneration) {
        return res.status(403).json({
          error: 'توليد الصور غير مشمول في باقتك الحالية. يمكنك ترقية اشتراكك من صفحة /pricing.',
        });
      }
      const imageLimit = entitlement.planRow?.imageLimitDaily ?? 5;
      if (imageLimit > 0) {
        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);
        const [imgCountRow] = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(generatedImages)
          .where(
            and(eq(generatedImages.userId, req.dbUser.id), gte(generatedImages.createdAt, startOfDay))
          );
        if ((imgCountRow?.count ?? 0) >= imageLimit) {
          return res.status(429).json({
            error: `وصلت إلى الحد اليومي لتوليد الصور في باقتك (${imageLimit} صور/يوم). يمكنك الترقية من صفحة الاشتراكات.`,
          });
        }
      }
    }

    const schema = z.object({
      prompt: z.string().max(2500).default(''),
      mode: z.enum(['generate', 'edit', 'change-bg', 'remove-bg', 'upscale']).default('generate'),
      style: z.string().max(120).optional().default('صور واقعية فوتوغرافية'),
      aspectRatio: z.string().max(16).optional().default('1:1'),
      quality: z.string().max(40).optional().default('1K'),
      model: z.string().max(60).optional(),
      conversationId: z.number().int().optional().nullable(),
      fromChat: z.boolean().optional().default(false),
      referenceImage: z
        .object({
          name: z.string().default('image.png'),
          mimeType: z.string(),
          base64: z.string(),
          sizeBytes: z.number(),
        })
        .optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال وصف صالح للصورة المطلوبة.' });
    }

    const { prompt, mode, style, aspectRatio, quality, model, referenceImage, fromChat } = parsed.data;
    if (mode === 'generate' && prompt.trim().length < 2) {
      return res.status(400).json({ error: 'يرجى كتابة وصف واضح للصورة المراد توليدها.' });
    }
    if ((mode === 'edit' || mode === 'change-bg' || mode === 'remove-bg' || mode === 'upscale') && !referenceImage) {
      return res.status(400).json({ error: 'يرجى رفع أو اختيار صورة أولاً لتنفيذ هذا التعديل.' });
    }

    let refInline: { data: string; mimeType: string } | undefined;
    if (referenceImage) {
      if (!referenceImage.mimeType.startsWith('image/')) {
        return res.status(400).json({ error: 'يرجى إرفاق ملف صورة صالح (PNG أو JPG أو WEBP).' });
      }
      const refCheck = parseAttachment(referenceImage);
      if (!refCheck.ok) {
        return res.status(400).json({ error: refCheck.error });
      }
      refInline = refCheck.inlineData;
    }

    const abortController = createHttpAbortController(req, res);
    const generated = await generateImageWithGemini({
      prompt,
      mode,
      style,
      aspectRatio,
      quality,
      preferredModel: model,
      referenceImage: refInline,
      signal: abortController.signal,
    });

    // Double-check strict non-empty binary image guarantee
    if (!generated.imageDataUrl.startsWith('data:image/')) {
      throw new GeminiServiceError('لم يتم استلام بيانات صورة صالحة من محرك DABERHA AI Vision.', 502);
    }

    let savedImage = null;
    if (req.dbUser && generated.imageDataUrl.length < 12_000_000) {
      try {
        const [row] = await db
          .insert(generatedImages)
          .values({
            userId: req.dbUser.id,
            prompt: prompt.trim() || `${mode}: ${referenceImage?.name || 'صورة معدّلة'}`,
            style,
            aspectRatio,
            quality,
            imageDataUrl: generated.imageDataUrl,
          })
          .returning();
        savedImage = row;
      } catch (saveErr) {
        console.error('Save generated image warning:', saveErr);
      }
    }

    // Persist inline generated image in chat conversation when invoked from Chat Assistant
    let activeConvId = parsed.data.conversationId ?? null;
    let assistantMessageId: number | null = null;
    if (fromChat && req.dbUser) {
      if (activeConvId) {
        const [owned] = await db
          .select()
          .from(conversations)
          .where(and(eq(conversations.id, activeConvId), eq(conversations.userId, req.dbUser.id)))
          .limit(1);
        if (!owned) activeConvId = null;
      }
      if (!activeConvId) {
        const [created] = await db
          .insert(conversations)
          .values({
            userId: req.dbUser.id,
            title: `صورة: ${(prompt.trim() || 'تعديل صورة').slice(0, 50)}`,
            dialect: 'iraqi',
            toolType: 'chat',
          })
          .returning();
        activeConvId = created.id;
      }

      await db.insert(messages).values({
        conversationId: activeConvId,
        role: 'user',
        content: prompt.trim() || 'تعديل الصورة المرفقة',
        attachmentName: referenceImage?.name ?? null,
      });

      const assistantCaption =
        generated.caption ||
        `تم توليد الصورة بنجاح عبر **${generated.model}** (${aspectRatio}). يمكنك تنزيلها بالجودة الأصلية أو تعديلها مباشرة.`;

      const [insertedMsg] = await db
        .insert(messages)
        .values({
          conversationId: activeConvId,
          role: 'assistant',
          content: assistantCaption,
          imageDataUrl: generated.imageDataUrl,
          modelUsed: generated.model,
        })
        .returning({ id: messages.id });

      assistantMessageId = insertedMsg?.id ?? null;

      await db
        .update(conversations)
        .set({ updatedAt: new Date() })
        .where(eq(conversations.id, activeConvId));
    }

    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'images',
      modelName: generated.model,
      status: 'success',
      tokensEstimate: 800,
      durationMs: generated.durationMs,
    });

    return res.json({
      imageDataUrl: generated.imageDataUrl,
      mimeType: generated.mimeType,
      caption: generated.caption,
      model: generated.model,
      provider: generated.provider,
      durationMs: generated.durationMs,
      savedImage,
      conversationId: activeConvId,
      assistantMessageId,
    });
  } catch (err) {
    const e =
      err instanceof GeminiServiceError
        ? err
        : new GeminiServiceError('تعذّر توليد الصورة في DABERHA AI Vision حالياً. يرجى المحاولة مرة أخرى.', 502);
    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'images',
      modelName: 'gemini-image',
      status: 'error',
      durationMs: Date.now() - started,
    });
    return res.status(e.statusCode).json({ error: e.message });
  }
});

aiRouter.get('/images', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(generatedImages)
      .where(eq(generatedImages.userId, req.dbUser!.id))
      .orderBy(desc(generatedImages.createdAt))
      .limit(30);
    return res.json({ images: rows });
  } catch (err) {
    console.error('Fetch images error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل معرض الصور.' });
  }
});

aiRouter.delete('/images/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'معرّف غير صالح.' });
    await db
      .delete(generatedImages)
      .where(and(eq(generatedImages.id, id), eq(generatedImages.userId, req.dbUser!.id)));
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete image error:', err);
    return res.status(500).json({ error: 'تعذّر حذف الصورة.' });
  }
});

// ================= 9. VIDEO STUDIO (REAL AI SCRIPT/STORYBOARD + HONEST RENDER GATE) =================

aiRouter.post('/video-script', aiLimit, requireAuthForAi, async (req: AuthRequest, res) => {
  try {
    const gate = await enforceToolAndQuota(req, 'video');
    if (!gate.ok) return res.status(gate.status).json({ error: gate.error });

    const schema = z.object({
      format: z.string().default('Shorts / Reels / TikTok'),
      contentType: z.string().default('إعلاني'),
      duration: z.string().default('30 ثانية'),
      aspectRatio: z.string().default('9:16'),
      language: z.string().default('العربية (لهجة عراقية/بيضاء)'),
      voiceoverStyle: z.string().default('حماسي وسريع'),
      idea: z.string().min(3).max(4000),
      attachment: z
        .object({
          name: z.string(),
          mimeType: z.string(),
          base64: z.string(),
          sizeBytes: z.number(),
        })
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال فكرة الفيديو المطلوب.' });
    }

    const { format, contentType, duration, aspectRatio, language, voiceoverStyle, idea, attachment } = parsed.data;
    const attachCheck = parseAttachment(attachment);
    if (!attachCheck.ok) {
      return res.status(400).json({ error: attachCheck.error });
    }

    const prompt = `أنشئ خطة إنتاج وسيناريو ومشاهد فيديو احترافية متكاملة:
نوع المنصة / الصيغة: ${format}
نوع المحتوى: ${contentType}
المدة: ${duration}
الأبعاد: ${aspectRatio}
اللغة: ${language}
أسلوب التعليق الصوتي: ${voiceoverStyle}
الفكرة: ${idea}

أرجع JSON صالحاً بهذه المفاتيح:
{
  "titleAr": "عنوان الفيديو الجذاب",
  "hookAr": "جملة خطّافة لأول 3 ثوانٍ",
  "voiceoverScript": "نص التعليق الصوتي الكامل المرتب",
  "scenes": [
    {
      "timeRange": "00:00 - 00:05",
      "visualAr": "وصف المشهد البصري وحركة الكاميرا بالعربية",
      "videoPromptEn": "Cinematic English visual prompt for AI video generator",
      "narrationAr": "نص التعليق في هذا المشهد",
      "onScreenText": "النص الظاهر على الشاشة"
    }
  ],
  "youtubeIdeasAr": ["فكرة متابعة 1", "فكرة متابعة 2", "فكرة متابعة 3"],
  "musicAndSfxAr": "اقتراحات الموسيقى والمؤثرات الصوتية"
}`;

    const abortController = createHttpAbortController(req, res);
    const result = await generateText({
      task: 'video',
      prompt,
      systemInstruction: 'أنت مخرج ومنتج فيديو محترف متخصص في صناعة الفيديوهات القصيرة والإعلانية والتعليمية.',
      inlineData: attachCheck.inlineData,
      jsonMode: true,
      signal: abortController.signal,
    });

    const storyboard = extractJsonFromModelText(result.text);
    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'video',
      modelName: result.model,
      status: 'success',
      tokensEstimate: Math.ceil(result.text.length / 3),
      durationMs: result.durationMs,
    });

    void saveProjectIfLoggedIn({
      userId: req.dbUser?.id,
      toolSlug: 'video',
      title: storyboard.titleAr || `فيديو: ${idea.slice(0, 45)}`,
      inputSummary: `${format} (${duration}) - ${idea}`,
      outputContent: JSON.stringify(storyboard, null, 2),
      metadata: { format, duration, aspectRatio, contentType },
    });

    return res.json({ storyboard, model: result.model, provider: result.provider, durationMs: result.durationMs });
  } catch (err) {
    const e = err instanceof GeminiServiceError ? err : new GeminiServiceError('تعذّر إعداد سيناريو الفيديو حالياً.', 500);
    return res.status(e.statusCode).json({ error: e.message });
  }
});

// Honest Video Rendering Endpoint (no fake video!)
aiRouter.post('/video-render', aiLimit, requireAuthForAi, async (_req: AuthRequest, res) => {
  return res.status(503).json({
    serviceUnavailable: true,
    error:
      'خدمة التصيير المباشر للفيديو (Text/Image to Video) تتطلب تفعيل محرك تصيير فيديو مدفوع على الخادم. يمكنك حالياً إعداد السيناريو الكامل ومشاهد الـ Storyboard وأوامر التوليد الإنجليزية عبر DABERHA AI مباشرة الآن.',
  });
});

// ================= USER DASHBOARD & PROJECTS =================

aiRouter.get('/dashboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const user = req.dbUser!;

    const entitlement = await getUserEffectiveEntitlement(user.id, user.planTier);
    const planRow = entitlement.planRow;

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const [todayRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(usageLogs)
      .where(and(eq(usageLogs.userId, user.id), gte(usageLogs.createdAt, startOfDay)));

    const [totalRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(usageLogs)
      .where(eq(usageLogs.userId, user.id));

    const toolBreakdown = await db
      .select({
        toolSlug: usageLogs.toolSlug,
        count: sql<number>`count(*)::int`,
      })
      .from(usageLogs)
      .where(eq(usageLogs.userId, user.id))
      .groupBy(usageLogs.toolSlug);

    const recentProjects = await db
      .select()
      .from(projects)
      .where(eq(projects.userId, user.id))
      .orderBy(desc(projects.createdAt))
      .limit(12);

    const recentActivity = await db
      .select()
      .from(usageLogs)
      .where(eq(usageLogs.userId, user.id))
      .orderBy(desc(usageLogs.createdAt))
      .limit(15);

    const dailyLimit = planRow?.dailyRequestLimit ?? 25;
    const usedToday = todayRow?.count ?? 0;

    return res.json({
      stats: {
        totalUses: totalRow?.count ?? 0,
        usedToday,
        dailyLimit,
        remainingToday: Math.max(0, dailyLimit - usedToday),
        planTier: entitlement.effectiveTier,
        planNameAr: planRow?.nameAr ?? 'Free · المجانية',
        maxProjects: planRow?.maxProjects ?? 15,
      },
      toolBreakdown,
      recentProjects,
      recentActivity,
    });
  } catch (err) {
    console.error('Dashboard error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل بيانات لوحة التحكم.' });
  }
});

aiRouter.delete('/projects/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'معرّف المشروع غير صالح.' });
    await db
      .delete(projects)
      .where(and(eq(projects.id, id), eq(projects.userId, req.dbUser!.id)));
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete project error:', err);
    return res.status(500).json({ error: 'تعذّر حذف المشروع.' });
  }
});

// ================= 10. SMART TRANSLATOR (DIRECT FAST PATH) =================

aiRouter.post('/translate', aiLimit, requireAuthForAi, async (req: AuthRequest, res) => {
  try {
    const gate = await enforceToolAndQuota(req, 'translator');
    if (!gate.ok) return res.status(gate.status).json({ error: gate.error });

    const schema = z.object({
      text: z.string().trim().min(1).max(8000),
      sourceLang: z.string().max(80).default('auto'),
      targetLang: z.string().min(2).max(100).default('العربية الفصحى'),
      tone: z.string().max(80).default('احترافي طبيعي'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال النص المطلوب ترجمته.' });
    }

    const { text, sourceLang, targetLang, tone } = parsed.data;
    const detectedSource = detectLanguageFromText(text, 'en');
    const resolvedSourceLabel =
      !sourceLang || sourceLang === 'auto' || sourceLang === 'تلقائي'
        ? `${detectedSource.nameEn} (${detectedSource.nativeName}, ISO 639-3: ${detectedSource.iso6393})`
        : sourceLang;

    const baseTranslation = buildFastTranslationPrompt({
      text,
      sourceLang: resolvedSourceLabel,
      targetLang,
      tone,
    });
    const enhancedSystemInstruction = `${baseTranslation.systemInstruction} Preserve all code blocks, URLs, API paths, JSON keys, placeholders ({var}), numbers, and brand names (such as DABERHA AI) verbatim without translating them. Preserve original meaning, nuance, and tone faithfully. Never silently switch to a different language than requested; if the target is a rare or historical language with limited lexical coverage, note any uncertainty honestly.`;

    const abortController = createHttpAbortController(req, res);
    const result = await generateText({
      task: 'translator',
      prompt: baseTranslation.userPrompt,
      classificationInput: text,
      systemInstruction: enhancedSystemInstruction,
      signal: abortController.signal,
    });

    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'translator',
      modelName: result.model,
      status: 'success',
      tokensEstimate: Math.ceil((text.length + result.text.length) / 3),
      durationMs: result.durationMs,
    });

    void saveProjectIfLoggedIn({
      userId: req.dbUser?.id,
      toolSlug: 'translator',
      title: `ترجمة إلى ${targetLang}: ${text.slice(0, 40)}`,
      inputSummary: text.slice(0, 200),
      outputContent: result.text,
      metadata: { sourceLang: resolvedSourceLabel, targetLang, tone, detectedSourceCode: detectedSource.code },
    });

    return res.json({
      content: result.text,
      detectedSource,
      model: result.model,
      provider: result.provider,
      durationMs: result.durationMs,
    });
  } catch (err) {
    const e = err instanceof GeminiServiceError ? err : new GeminiServiceError('تعذّر إتمام الترجمة حالياً.', 500);
    return res.status(e.statusCode).json({ error: e.message });
  }
});

// ================= 11. PROFESSIONAL WRITING ASSISTANT =================

aiRouter.post('/writing', aiLimit, requireAuthForAi, async (req: AuthRequest, res) => {
  try {
    const gate = await enforceToolAndQuota(req, 'writing');
    if (!gate.ok) return res.status(gate.status).json({ error: gate.error });

    const schema = z.object({
      taskType: z.string().min(2).max(80),
      topic: z.string().min(3).max(8000),
      tone: z.string().default('احترافي واضح'),
      length: z.string().default('متوسط'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى كتابة الموضوع أو النص المطلوب العمل عليه.' });
    }

    const { taskType, topic, tone, length } = parsed.data;
    const detectedTopicLang = detectLanguageFromText(topic, 'ar');
    const prompt = `Writing Task Type: ${taskType}
Tone & Style: ${tone}
Target Length: ${length}
Output Language: Match the user's input language (${detectedTopicLang.nameEn} / ${detectedTopicLang.nativeName}, ISO 639-3: ${detectedTopicLang.iso6393}) unless explicitly instructed otherwise inside the text.

Input Details / Text:
${topic}

Deliver polished, natural, publication-ready writing formatted cleanly in Markdown.`;

    const abortController = createHttpAbortController(req, res);
    const result = await generateText({
      task: 'writing',
      prompt,
      systemInstruction:
        'You are a professional multilingual writer and editor for DABERHA AI. Write articles, formal emails, reports, summaries, and rewrites naturally in the exact language of the user input while preserving technical terms, URLs, and code verbatim.',
      signal: abortController.signal,
    });

    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'writing',
      modelName: result.model,
      status: 'success',
      tokensEstimate: Math.ceil((topic.length + result.text.length) / 3),
      durationMs: result.durationMs,
    });

    void saveProjectIfLoggedIn({
      userId: req.dbUser?.id,
      toolSlug: 'writing',
      title: `${taskType}: ${topic.slice(0, 45)}`,
      inputSummary: topic.slice(0, 200),
      outputContent: result.text,
      metadata: { taskType, tone, length },
    });

    return res.json({
      content: result.text,
      model: result.model,
      provider: result.provider,
      durationMs: result.durationMs,
    });
  } catch (err) {
    const e = err instanceof GeminiServiceError ? err : new GeminiServiceError('تعذّر إتمام مهمة الكتابة حالياً.', 500);
    return res.status(e.statusCode).json({ error: e.message });
  }
});

// ================= 12. PROJECT & STARTUP IDEAS GENERATOR =================

aiRouter.post('/ideas', aiLimit, requireAuthForAi, async (req: AuthRequest, res) => {
  try {
    const gate = await enforceToolAndQuota(req, 'ideas');
    if (!gate.ok) return res.status(gate.status).json({ error: gate.error });

    const schema = z.object({
      domain: z.string().min(2).max(120),
      budget: z.string().default('محدودة / متوسطة'),
      market: z.string().default('العراق والعالم العربي'),
      details: z.string().min(3).max(4000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى تحديد المجال وتفاصيل الفكرة أو المهارات المتوفرة.' });
    }

    const { domain, budget, market, details } = parsed.data;
    const prompt = `اقترح 3 أفكار مشاريع عملية وقابلة للتنفيذ الفعلي بناءً على المعطيات التالية:
المجال: ${domain}
الميزانية المتوفرة: ${budget}
السوق المستهدف: ${market}
المهارات أو الاهتمامات: ${details}

لكل فكرة قدّم بتنظيم Markdown واضح وجدول مقارنة في النهاية:
1. اسم المشروع ووصف القيمة الحقيقية
2. الفئة المستهدفة والمشكلة التي يحلها
3. نموذج الربح والتسعير المقترح
4. خطوات إطلاق النسخة الأولية (MVP) خلال 30 يوماً
5. التقنيات أو الأدوات المطلوبة`;

    const abortController = createHttpAbortController(req, res);
    const result = await generateText({
      task: 'ideas',
      prompt,
      systemInstruction:
        'أنت مستشار ريادة أعمال وتطوير منتجات رقمية وتجارية خبير بالسوق العراقي والعربي. قدّم أفكاراً واقعية قابلة للتنفيذ بأرقام وخطوات واضحة.',
      signal: abortController.signal,
    });

    void recordUsage({
      userId: req.dbUser?.id,
      toolSlug: 'ideas',
      modelName: result.model,
      status: 'success',
      tokensEstimate: Math.ceil(result.text.length / 3),
      durationMs: result.durationMs,
    });

    void saveProjectIfLoggedIn({
      userId: req.dbUser?.id,
      toolSlug: 'ideas',
      title: `أفكار مشاريع (${domain}): ${details.slice(0, 40)}`,
      inputSummary: `${domain} - ${details}`.slice(0, 200),
      outputContent: result.text,
      metadata: { domain, budget, market },
    });

    return res.json({
      content: result.text,
      model: result.model,
      provider: result.provider,
      durationMs: result.durationMs,
    });
  } catch (err) {
    const e = err instanceof GeminiServiceError ? err : new GeminiServiceError('تعذّر توليد أفكار المشاريع حالياً.', 500);
    return res.status(e.statusCode).json({ error: e.message });
  }
});

