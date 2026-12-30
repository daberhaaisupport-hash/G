/**
 * DABERHA AI – Multi-Engine Free Intelligence Routes (/api/engines/*)
 *
 * Exposes:
 * - GET /api/engines/selector : Live 5-Mode & 6-Engine status for the redesigned selector UI
 * - POST /api/engines/chat    : Unified Streaming Chat across all verified $0.00 engines with Auto Fallback
 * - POST /api/engines/verify  : Live verification gate check (proves paid models are blocked)
 */

import { Router } from 'express';
import { and, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { conversations, messages, usageLogs } from '../../db/schema.ts';
import { resolveMultilingualAiPolicy } from '../../i18n/aiLanguagePolicy.ts';
import {
  DABERHA_ENGINES,
  DABERHA_MODES,
  verifyFreeModelCandidate,
  type DaberhaEngineId,
  type DaberhaModeId,
} from '../../utils/freeMultiEngineLogic.ts';
import { canUseEngineForEntitlements } from '../../utils/manualSubscriptionLogic.ts';
import { optionalAuth, requireAuthForAi, type AuthRequest } from '../authMiddleware.ts';
import {
  getPublicIntelligenceSelectorState,
  openFreeMultiEngineStream,
} from '../freeEngineHub.ts';
import {
  enforceUnifiedAiAccess,
  getUserModelCatalogSnapshot,
} from '../modelAccessService.ts';
import { getNvidiaUltraStatus, NvidiaUltraServiceError } from '../nvidia.ts';
import {
  buildPersonalContextForRequest,
  maybeAutoSaveMemoryFromTurn,
} from '../personalIntelligenceService.ts';
import { reviewAnswerQuality } from '../../utils/personalIntelligenceLogic.ts';
import { createRateLimitMiddleware } from '../security.ts';

export const engineRouter = Router();
const aiLimit = createRateLimitMiddleware('ai');

// Multilingual policy is now handled uniformly via resolveMultilingualAiPolicy() across all world languages & dialects.

// GET /api/engines/selector
engineRouter.get('/selector', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1';
    const snapshot = await getPublicIntelligenceSelectorState(forceRefresh);
    return res.json(snapshot);
  } catch (err) {
    console.error('[Engines Selector] error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل حالة محركات وأوضاع DABERHA AI حالياً.' });
  }
});

// GET /api/engines/model-catalog — Unified plan-aware model permissions, quota, and expiry snapshot (Website + APK)
engineRouter.get('/model-catalog', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const snapshot = await getUserModelCatalogSnapshot({
      userId: req.dbUser?.id ?? null,
      fallbackPlanTier: req.dbUser?.planTier ?? 'free',
    });
    return res.json(snapshot);
  } catch (err) {
    console.error('[Engines Model Catalog] error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل صلاحيات النماذج حالياً.' });
  }
});

// GET /api/engines/nvidia/status — Safe live status for DABERHA ULTRA (NEVER exposes API key)
engineRouter.get('/nvidia/status', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1';
    const status = await getNvidiaUltraStatus(forceRefresh);
    return res.json(status);
  } catch (err) {
    console.error('[NVIDIA Ultra Status] error:', err);
    return res.status(500).json({ error: 'تعذّر فحص حالة محرك DABERHA ULTRA حالياً.' });
  }
});

// POST /api/engines/verify — Deterministic verification probe for zero-cost enforcement
engineRouter.post('/verify', async (req, res) => {
  const schema = z.object({
    modelId: z.string().min(1).max(160),
    provider: z.enum(['gemini', 'groq', 'openrouter', 'anthropic', 'nvidia']),
    inputPerTokenUsd: z.number().nullable().optional(),
    outputPerTokenUsd: z.number().nullable().optional(),
    extraFeeUsd: z.number().nullable().optional(),
    requiresCreditPurchase: z.boolean().optional(),
    pricingVerified: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'بيانات التحقق غير صالحة.' });
  }
  const d = parsed.data;
  const result = verifyFreeModelCandidate({
    id: d.modelId,
    provider: d.provider,
    engineBuckets: ['auto'],
    displayLabel: d.modelId,
    pricing: {
      inputPerTokenUsd: d.inputPerTokenUsd,
      outputPerTokenUsd: d.outputPerTokenUsd,
      requestFeeUsd: d.extraFeeUsd ?? 0,
      requiresCreditPurchase: d.requiresCreditPurchase ?? false,
      pricingVerified: d.pricingVerified ?? false,
      verifiedAtMs: Date.now(),
    },
    hasValidApiKey: true,
    providerEnabled: true,
    quotaAvailable: true,
    supportsText: true,
    qualityScore: 80,
    speedScore: 80,
  });
  return res.json(result);
});

const streamChatSchema = z.object({
  conversationId: z.number().int().positive().optional().nullable(),
  message: z.string().trim().min(1, 'يرجى كتابة رسالة قبل الإرسال.').max(15000),
  mode: z.enum(['flash', 'smart', 'pro', 'ultra', 'auto']).optional().default('auto'),
  engine: z
    .enum(['auto', 'daberha-ultra', 'gpt', 'claude', 'gemini', 'groq', 'openrouter'])
    .optional()
    .default('auto'),
  dialect: z.string().trim().max(32).optional().default('auto'),
  responseLanguageMode: z.enum(['auto', 'manual']).optional().default('auto'),
  targetLanguage: z.string().trim().max(24).optional().nullable(),
  uiLanguage: z.string().trim().max(24).optional().nullable(),
  customLanguageMeta: z
    .object({
      code: z.string().max(24),
      iso6393: z.string().max(12),
      nameEn: z.string().max(100),
      nativeName: z.string().max(100),
      supportTier: z.string().max(32).optional(),
    })
    .optional()
    .nullable(),
  toolType: z.enum(['chat', 'free-ai']).optional().default('chat'),
  temperature: z.number().min(0).max(1.5).optional(),
  topP: z.number().min(0.05).max(1).optional(),
  maxTokens: z.number().int().min(64).max(16384).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(12000),
      })
    )
    .max(24)
    .optional(),
  attachment: z
    .object({
      name: z.string().max(200),
      mimeType: z.string().max(120),
      base64: z.string().max(8_000_000),
    })
    .optional()
    .nullable(),
  activeProjectId: z.number().int().positive().optional().nullable(),
});

// POST /api/engines/chat — Authenticated Multi-Engine Chat with Central Model Permissions & Auto Fallback
engineRouter.post('/chat', aiLimit, requireAuthForAi, async (req: AuthRequest, res) => {
  const started = Date.now();
  const abortController = new AbortController();
  let releaseConcurrency: (() => void) | null = null;
  res.on('close', () => {
    if (!res.writableEnded) abortController.abort();
  });

  try {
    const parsed = streamChatSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات المحادثة غير صالحة.' });
    }

    const {
      message,
      mode,
      engine,
      dialect,
      responseLanguageMode,
      targetLanguage,
      uiLanguage,
      customLanguageMeta,
      history,
      attachment,
      toolType,
      temperature,
      topP,
      maxTokens,
      activeProjectId,
    } = parsed.data;

    // Unified server-side authentication, subscription expiry, model/mode permissions, RPM, daily/monthly & concurrency guard
    const modelIdsToCheck: string[] = [engine];
    if (mode !== 'auto') {
      modelIdsToCheck.push(`mode:${mode}`);
    }
    const guard = await enforceUnifiedAiAccess({
      req,
      modelIds: modelIdsToCheck,
      checkProviderAvailability: engine !== 'auto',
    });
    if (!guard.ok) {
      if (guard.retryAfterSec) res.setHeader('Retry-After', String(guard.retryAfterSec));
      return res.status(guard.httpStatus).json({
        error: guard.error,
        code: guard.code,
        upgradeRequired: guard.upgradeRequired,
        requiredMinTier: guard.requiredMinTier,
        isExpired: guard.isExpired,
      });
    }
    releaseConcurrency = guard.releaseConcurrency;

    const effectiveTier = guard.effectiveTier;
    if (!canUseEngineForEntitlements(engine, guard.entitlement.entitlements)) {
      return res.status(403).json({
        error: 'هذا النموذج غير متاح ضمن اشتراكك الحالي. يرجى ترقية اشتراكك للوصول إليه.',
        code: 'PLAN_ENGINE_RESTRICTED',
        upgradeRequired: true,
      });
    }

    // Load per-user Personal Intelligence context (isolated memory, saved projects, advanced intent analysis)
    const personalContext = await buildPersonalContextForRequest({
      userId: req.dbUser!.id,
      message,
      historyCount: history?.length ?? 0,
      activeProjectId: activeProjectId ?? null,
      requestedDialect: dialect,
    });

    // Strict Free Mode guard: NEVER silently switch to paid/NVIDIA engine when strict free mode is active or on Free tier
    const strictFreeEnforced = Boolean(personalContext.settings.strictFreeMode || effectiveTier === 'free');
    if (strictFreeEnforced && (engine === 'daberha-ultra' || mode === 'ultra')) {
      return res.status(403).json({
        error: 'هذا النموذج غير متاح ضمن اشتراكك الحالي. يرجى ترقية اشتراكك للوصول إليه.',
        code: 'STRICT_FREE_MODE_BLOCKED',
        upgradeRequired: true,
      });
    }

    const modeMeta = DABERHA_MODES.find((m) => m.id === mode);
    const multilingualPolicy = resolveMultilingualAiPolicy({
      message,
      history,
      responseLanguageMode,
      targetLanguageCode: targetLanguage,
      legacyDialect: dialect,
      uiLanguageCode: uiLanguage || 'ar',
      customLanguageMeta: customLanguageMeta || null,
    });
    const systemPrompt = personalContext.injectedSystemBlock
      ? `${multilingualPolicy.systemPolicyPrompt}\n\n${personalContext.injectedSystemBlock}`
      : multilingualPolicy.systemPolicyPrompt;

    const chatMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: systemPrompt },
      ...(history || []).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: message },
    ];

    const inlineData =
      attachment && attachment.base64
        ? { data: attachment.base64, mimeType: attachment.mimeType }
        : undefined;

    const dedupeKey = `${req.dbUser?.id || req.ip || 'guest'}:${engine}:${message.slice(0, 120)}`;

    // Open verified stream BEFORE sending SSE headers so config/availability/quota errors return clean JSON HTTP status
    const upstream = await openFreeMultiEngineStream({
      messages: chatMessages,
      mode: mode as DaberhaModeId,
      engine: engine as DaberhaEngineId,
      inlineData,
      toolSlug: toolType,
      temperature,
      topP,
      maxTokens,
      dedupeKey,
      signal: abortController.signal,
    });

    const resolvedEngineMeta = DABERHA_ENGINES.find((e) => e.id === upstream.engineUsed);
    const displayModeLabel = modeMeta?.name || 'DABERHA AI Auto';
    const displayEngineLabel = resolvedEngineMeta?.name || 'DABERHA AI Auto';

    // Persist user turn in parallel for logged-in users
    const persistConvPromise: Promise<number | null> = req.dbUser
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
                toolType,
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
          return convId;
        })().catch(() => null)
      : Promise.resolve(null);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write(
      `data: ${JSON.stringify({
        type: 'meta',
        mode: upstream.modeUsed,
        modeLabel: displayModeLabel,
        engine: upstream.engineUsed,
        engineLabel: displayEngineLabel,
        modelId: upstream.actualModelId,
        taskCategory: upstream.taskCategory,
        fallbackUsed: upstream.fallbackUsed,
        verifiedZeroCost: upstream.backingProvider !== 'nvidia',
        intentGoal: personalContext.intent.primaryGoal,
        detectedLanguage: multilingualPolicy.detected.code,
        detectedLanguageIso6393: multilingualPolicy.detected.iso6393,
        detectedLanguageName: multilingualPolicy.detected.nativeName,
        resolvedLanguageCode: multilingualPolicy.resolvedLanguage.code,
        resolvedLanguageName: multilingualPolicy.resolvedLanguage.nativeName,
        resolvedLanguageDir: multilingualPolicy.resolvedLanguage.dir,
        languagePolicyMode: multilingualPolicy.effectiveMode,
        isMixedLanguage: multilingualPolicy.detected.isMixedLanguage,
        memoriesUsedCount: personalContext.memoriesUsedCount,
        projectContextsUsedCount: personalContext.projectContextsUsedCount,
        strictFreeEnforced,
      })}\n\n`
    );

    const keepaliveTimer = setInterval(() => {
      if (!res.writableEnded && !abortController.signal.aborted) {
        res.write(': keepalive\n\n');
      }
    }, 8_000);

    let fullText = '';
    let ttftMs: number | null = null;

    try {
      for await (const chunk of upstream.stream) {
        if (abortController.signal.aborted) break;
        if (chunk.phase && !res.writableEnded) {
          res.write(`data: ${JSON.stringify({ type: 'status', phase: chunk.phase })}\n\n`);
        }
        if (chunk.text) {
          if (ttftMs === null) ttftMs = Date.now() - started;
          fullText += chunk.text;
          if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify({ type: 'chunk', text: chunk.text })}\n\n`);
          }
        }
      }
    } finally {
      clearInterval(keepaliveTimer);
    }

    const durationMs = Date.now() - started;
    const activeConvId = req.dbUser ? await persistConvPromise : null;

    const qualityReport = fullText.trim()
      ? reviewAnswerQuality({
          userMessage: message,
          answer: fullText,
          intent: personalContext.intent,
          hadAttachment: Boolean(inlineData),
          hadLiveSearch: false,
          hadToolExecution: false,
        })
      : null;

    if (fullText.trim()) {
      void db
        .insert(usageLogs)
        .values({
          userId: req.dbUser?.id ?? null,
          toolSlug: toolType,
          modelName: upstream.actualModelId.slice(0, 96),
          status: 'success',
          tokensEstimate: Math.ceil((message.length + fullText.length) / 4),
          durationMs,
        })
        .catch(() => {});

      if (activeConvId) {
        void db
          .insert(messages)
          .values({
            conversationId: activeConvId,
            role: 'assistant',
            content: fullText,
            modelUsed: `${displayModeLabel} · ${displayEngineLabel}`,
          })
          .then(() =>
            db.update(conversations).set({ updatedAt: new Date() }).where(eq(conversations.id, activeConvId))
          )
          .catch(() => {});
      }

      if (req.dbUser) {
        void maybeAutoSaveMemoryFromTurn({
          userId: req.dbUser.id,
          userMessage: message,
          activeProjectId: activeProjectId ?? null,
          conversationId: activeConvId,
        }).catch(() => {});
      }
    }

    if (!res.writableEnded) {
      res.write(
        `data: ${JSON.stringify({
          type: 'done',
          conversationId: activeConvId,
          mode: upstream.modeUsed,
          modeLabel: displayModeLabel,
          engine: upstream.engineUsed,
          engineLabel: displayEngineLabel,
          modelId: upstream.actualModelId,
          taskCategory: upstream.taskCategory,
          fallbackUsed: upstream.fallbackUsed,
          durationMs,
          ttftMs,
          verifiedZeroCost: upstream.backingProvider !== 'nvidia',
          intentGoal: personalContext.intent.primaryGoal,
          detectedLanguage: multilingualPolicy.detected.code,
          detectedLanguageIso6393: multilingualPolicy.detected.iso6393,
          detectedLanguageName: multilingualPolicy.detected.nativeName,
          resolvedLanguageCode: multilingualPolicy.resolvedLanguage.code,
          resolvedLanguageName: multilingualPolicy.resolvedLanguage.nativeName,
          resolvedLanguageDir: multilingualPolicy.resolvedLanguage.dir,
          languagePolicyMode: multilingualPolicy.effectiveMode,
          isMixedLanguage: multilingualPolicy.detected.isMixedLanguage,
          memoriesUsedCount: personalContext.memoriesUsedCount,
          projectContextsUsedCount: personalContext.projectContextsUsedCount,
          strictFreeEnforced,
          qualityReport,
        })}\n\n`
      );
      return res.end();
    }
    return undefined;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'تعذّر إتمام المحادثة عبر المحركات المتاحة حالياً.';
    const statusCode =
      err instanceof NvidiaUltraServiceError
        ? err.statusCode
        : typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 503;
    const errorCode =
      err instanceof NvidiaUltraServiceError
        ? err.code
        : (err as { code?: string })?.code || 'ENGINE_STREAM_ERROR';
    if (res.headersSent) {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: 'error', error: msg, code: errorCode, statusCode })}\n\n`);
        return res.end();
      }
      return undefined;
    }
    const safeHttpStatus = statusCode >= 400 && statusCode < 600 ? statusCode : 503;
    return res.status(safeHttpStatus).json({ error: msg, code: errorCode });
  } finally {
    releaseConcurrency?.();
  }
});
