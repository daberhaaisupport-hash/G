import crypto from 'crypto';
import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { conversations, messages } from '../../db/schema.ts';
import { resolveMultilingualAiPolicy } from '../../i18n/aiLanguagePolicy.ts';
import { SlidingWindowRateLimiter } from '../../utils/platformLogic.ts';
import { requireAuth, requireAuthForAi, type AuthRequest } from '../authMiddleware.ts';
import { enforceUnifiedAiAccess } from '../modelAccessService.ts';
import {
  getAllObservedProviderLimits,
  getGroqQuotaSnapshot,
  getGroqQuotaSnapshotFast,
  getLiveGroqModels,
  GroqServiceError,
  isGroqConfigured,
  openGroqChatStream,
  recordGroqSuccessUsage,
} from '../groq.ts';
import { recordAiDiagnostic } from '../aiMonitor.ts';
import { getClientIp } from '../security.ts';
import {
  buildSafeTextCacheKey,
  classifyTextComplexity,
} from '../../utils/speedEnforcementLogic.ts';
import {
  getAdaptiveMaxTokensForTier,
  getCachedTextResponse,
  recordSpeedTelemetry,
  setCachedTextResponse,
} from '../speedEnforcement.ts';

export const groqRouter = Router();

// Dedicated anti-spam protection for FREE AI: max 18 requests/min per IP + duplicate burst guard
const groqRateLimiter = new SlidingWindowRateLimiter(18, 60_000);
const recentRequestDigests = new Map<string, number>();

function checkGroqBurstGuard(ip: string, model: string, message: string): { allowed: boolean; error?: string; retryAfterSec?: number } {
  const rate = groqRateLimiter.check(`groq:${ip}`);
  if (!rate.allowed) {
    return {
      allowed: false,
      retryAfterSec: rate.retryAfterSec,
      error: `تم تجاوز معدل الطلبات السريعة مؤقتاً. يرجى الانتظار ${rate.retryAfterSec} ثانية قبل إرسال الطلب التالي.`,
    };
  }

  const now = Date.now();
  // Prune old digests periodically
  if (recentRequestDigests.size > 400) {
    for (const [k, ts] of recentRequestDigests.entries()) {
      if (now - ts > 5_000) recentRequestDigests.delete(k);
    }
  }

  const digest = crypto
    .createHash('sha256')
    .update(`${ip}|${model}|${message.trim()}`)
    .digest('hex');
  const prev = recentRequestDigests.get(digest);
  if (prev && now - prev < 2500) {
    return {
      allowed: false,
      retryAfterSec: 3,
      error: 'تم إرسال نفس الرسالة بشكل متكرر بسرعة. يرجى الانتظار لحظة قبل إعادة الإرسال.',
    };
  }
  recentRequestDigests.set(digest, now);
  return { allowed: true };
}

// GET /api/groq/status — Live connection, real available models, and honest UTC daily quota
groqRouter.get('/status', async (req, res) => {
  try {
    const requestedModel = typeof req.query.model === 'string' ? req.query.model.trim() : undefined;
    const forceRefresh = req.query.refresh === '1';
    const configured = isGroqConfigured();
    const live = configured
      ? await getLiveGroqModels(forceRefresh)
      : {
          connected: false,
          models: [],
          defaultModel: null,
          error: 'مفتاح GROQ_API_KEY غير مضاف في إعدادات أسرار الخادم.',
        };

    const activeModel =
      requestedModel && live.models.some((m) => m.id === requestedModel)
        ? requestedModel
        : live.defaultModel || undefined;

    const quota = await getGroqQuotaSnapshot(activeModel);

    return res.json({
      provider: 'Groq',
      serviceName: 'FREE AI',
      configured,
      connected: live.connected,
      defaultModel: live.defaultModel,
      models: live.models,
      quota,
      providerRateLimitsByModel: getAllObservedProviderLimits(),
      error: live.error,
    });
  } catch {
    return res.status(500).json({
      provider: 'Groq',
      serviceName: 'FREE AI',
      configured: isGroqConfigured(),
      connected: false,
      models: [],
      error: 'تعذّر فحص حالة خدمة FREE AI حالياً.',
    });
  }
});

// ================= FREE AI CONVERSATIONS (PERSISTED FOR LOGGED-IN USERS) =================

groqRouter.get('/conversations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.userId, req.dbUser!.id), eq(conversations.toolType, 'free-ai')))
      .orderBy(desc(conversations.updatedAt))
      .limit(50);
    return res.json({ conversations: rows });
  } catch (err) {
    console.error('[FREE AI] Fetch conversations error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل سجل محادثات FREE AI.' });
  }
});

groqRouter.get('/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId) || convId <= 0) {
      return res.status(400).json({ error: 'معرّف المحادثة غير صالح.' });
    }

    const [conv] = await db
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.id, convId),
          eq(conversations.userId, req.dbUser!.id),
          eq(conversations.toolType, 'free-ai')
        )
      )
      .limit(1);

    if (!conv) return res.status(404).json({ error: 'المحادثة غير موجودة.' });

    const msgs = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, convId))
      .orderBy(messages.createdAt);

    return res.json({ conversation: conv, messages: msgs });
  } catch (err) {
    console.error('[FREE AI] Fetch messages error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل رسائل المحادثة.' });
  }
});

groqRouter.patch('/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId) || convId <= 0) {
      return res.status(400).json({ error: 'معرّف المحادثة غير صالح.' });
    }

    const parsed = z.object({ title: z.string().trim().min(1).max(120) }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال عنوان صالح للمحادثة.' });
    }

    const [updated] = await db
      .update(conversations)
      .set({ title: parsed.data.title, updatedAt: new Date() })
      .where(
        and(
          eq(conversations.id, convId),
          eq(conversations.userId, req.dbUser!.id),
          eq(conversations.toolType, 'free-ai')
        )
      )
      .returning();

    if (!updated) return res.status(404).json({ error: 'المحادثة غير موجودة.' });
    return res.json({ conversation: updated });
  } catch (err) {
    console.error('[FREE AI] Rename conversation error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث عنوان المحادثة.' });
  }
});

groqRouter.delete('/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId) || convId <= 0) {
      return res.status(400).json({ error: 'معرّف المحادثة غير صالح.' });
    }

    const deleted = await db
      .delete(conversations)
      .where(
        and(
          eq(conversations.id, convId),
          eq(conversations.userId, req.dbUser!.id),
          eq(conversations.toolType, 'free-ai')
        )
      )
      .returning();

    if (deleted.length === 0) return res.status(404).json({ error: 'المحادثة غير موجودة.' });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[FREE AI] Delete conversation error:', err);
    return res.status(500).json({ error: 'تعذّر حذف المحادثة.' });
  }
});

// ================= FREE AI STREAMING CHAT (GROQ API) =================

const chatSchema = z.object({
  conversationId: z.number().int().positive().optional().nullable(),
  message: z.string().trim().min(1, 'يرجى كتابة رسالة قبل الإرسال.').max(12000, 'الرسالة طويلة جداً (الحد الأقصى 12000 حرف).'),
  model: z.string().trim().min(2).max(120).optional(),
  dialect: z.string().trim().max(32).optional().default('auto'),
  responseLanguageMode: z.enum(['auto', 'manual']).optional().default('auto'),
  targetLanguage: z.string().trim().max(24).optional().nullable(),
  uiLanguage: z.string().trim().max(24).optional().nullable(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(12000),
      })
    )
    .max(24)
    .optional(),
});

groqRouter.post('/chat', requireAuthForAi, async (req: AuthRequest, res) => {
  const started = Date.now();
  const abortController = new AbortController();
  let releaseConcurrency: (() => void) | null = null;

  req.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  try {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstMsg = parsed.error.issues[0]?.message || 'بيانات الطلب غير صالحة.';
      return res.status(400).json({ error: firstMsg });
    }

    const guard = await enforceUnifiedAiAccess({
      req,
      modelIds: ['groq'],
      checkProviderAvailability: true,
    });
    if (!guard.ok) {
      if (guard.retryAfterSec) res.setHeader('Retry-After', String(guard.retryAfterSec));
      return res.status(guard.httpStatus).json({
        error: guard.error,
        code: guard.code,
        upgradeRequired: guard.upgradeRequired,
        isExpired: guard.isExpired,
      });
    }
    releaseConcurrency = guard.releaseConcurrency;

    const { message, dialect, responseLanguageMode, targetLanguage, uiLanguage, history } = parsed.data;
    const ip = getClientIp(req);

    // 1) Fetch live Groq models & strictly validate requested model against live account allowlist
    const live = await getLiveGroqModels();
    if (!live.connected || live.models.length === 0) {
      return res.status(503).json({
        error: live.error || 'خدمة DABERHA AI · FREE AI غير متصلة حالياً. يرجى المحاولة لاحقاً.',
      });
    }

    const selectedModel = parsed.data.model || live.defaultModel!;
    if (!live.models.some((m) => m.id === selectedModel)) {
      return res.status(400).json({
        error: 'النموذج المختار غير متاح حالياً في حساب Groq. يرجى اختيار نموذج من القائمة.',
        availableModels: live.models.map((m) => m.id),
      });
    }

    // 2) Anti-spam & duplicate burst guard
    const burst = checkGroqBurstGuard(ip, selectedModel, message);
    if (!burst.allowed) {
      if (burst.retryAfterSec) res.setHeader('Retry-After', String(burst.retryAfterSec));
      return res.status(429).json({ error: burst.error });
    }

    // 3) Check honest UTC daily quota BEFORE calling Groq (fast memory-synced counter, 0ms DB overhead after warm!)
    const preQuota = await getGroqQuotaSnapshot(selectedModel);
    if (!preQuota.canSend) {
      return res.status(429).json({
        error: preQuota.cappedByProvider
          ? `تم استهلاك الحصة اليومية الفعلية المتاحة لهذا الوضع (${preQuota.effectiveDailyLimit} طلب/يوم). يُعاد ضبط العداد تلقائياً عند منتصف الليل بتوقيت UTC.`
          : `وصلت إلى الحد اليومي لخدمة FREE AI (${preQuota.effectiveDailyLimit} طلب يومياً بتوقيت UTC). يُعاد ضبط العداد تلقائياً في بداية يوم UTC الجديد.`,
        quota: preQuota,
      });
    }

    const tierSla = classifyTextComplexity({
      prompt: message,
      task: 'free-ai',
      historyLength: history?.length ?? 0,
    });

    const multilingualPolicy = resolveMultilingualAiPolicy({
      message,
      history,
      responseLanguageMode,
      targetLanguageCode: targetLanguage,
      legacyDialect: dialect,
      uiLanguageCode: uiLanguage || 'ar',
    });
    const baseSysPrompt = multilingualPolicy.systemPolicyPrompt;
    const effectiveSysPrompt =
      tierSla.tier === 'very_simple'
        ? `${baseSysPrompt}\nRespond very concisely in 1-2 direct sentences.`
        : tierSla.tier === 'easy'
          ? `${baseSysPrompt}\nRespond clearly and concisely.`
          : baseSysPrompt;

    const preStreamInternalMs = Date.now() - started;

    // Safe LRU fast-path for single-turn non-personal FREE AI queries
    const cacheKey = buildSafeTextCacheKey({
      task: 'free-ai',
      prompt: message,
      dialect,
      hasHistory: Boolean(history && history.length > 0),
      manualModel: selectedModel,
      tier: tierSla.tier,
    });
    const cachedHit = getCachedTextResponse(cacheKey);
    if (cachedHit) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const ttftMs = Math.max(1, Date.now() - started);
      res.write(`data: ${JSON.stringify({ type: 'meta', model: selectedModel })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: 'chunk', text: cachedHit.text })}\n\n`);

      const durationMs = Math.max(1, Date.now() - started);
      recordSpeedTelemetry({
        task: 'free-ai',
        tier: tierSla.tier,
        provider: 'cache',
        model: selectedModel,
        durationMs,
        ttftMs,
        internalOverheadMs: durationMs,
        providerMs: 0,
        success: true,
        cacheHit: true,
        outputChars: cachedHit.text.length,
      });

      const updatedQuota = getGroqQuotaSnapshotFast(selectedModel);
      res.write(
        `data: ${JSON.stringify({
          type: 'done',
          model: selectedModel,
          durationMs,
          ttftMs,
          quota: updatedQuota,
          cached: true,
          aborted: false,
        })}\n\n`
      );
      return res.end();
    }

    // 4) Build Groq OpenAI-compatible message array
    const groqMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: effectiveSysPrompt },
      ...(history || []).map((m) => ({
        role: m.role,
        content: m.content,
      })),
      { role: 'user', content: message },
    ];

    const adaptiveMaxTokens = getAdaptiveMaxTokensForTier(tierSla.tier);
    const groqReasoningEffort: 'low' | undefined =
      tierSla.tier === 'very_simple' || tierSla.tier === 'easy' || tierSla.tier === 'medium'
        ? 'low'
        : undefined;

    // 5) Open upstream Groq stream BEFORE committing DB user message or SSE headers so 401/429/500 return proper HTTP status!
    const providerStartMs = Date.now();
    const upstream = await openGroqChatStream({
      model: selectedModel,
      messages: groqMessages,
      maxTokens: adaptiveMaxTokens,
      temperature: tierSla.tier === 'very_simple' ? 0.3 : 0.55,
      reasoningEffort: groqReasoningEffort,
      signal: abortController.signal,
    });

    // 6) Persist user message in parallel so SSE streaming starts immediately with 0ms DB blocking!
    const persistUserPromise: Promise<number | null> = req.dbUser
      ? (async () => {
          let convId = parsed.data.conversationId ?? null;
          if (convId) {
            const [owned] = await db
              .select({ id: conversations.id })
              .from(conversations)
              .where(
                and(
                  eq(conversations.id, convId),
                  eq(conversations.userId, req.dbUser!.id),
                  eq(conversations.toolType, 'free-ai')
                )
              )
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
                toolType: 'free-ai',
              })
              .returning({ id: conversations.id });
            convId = created.id;
          }
          await db.insert(messages).values({
            conversationId: convId,
            role: 'user',
            content: message,
          });
          return convId;
        })().catch(() => null)
      : Promise.resolve(null);

    // 7) Start SSE stream to browser immediately
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write(`data: ${JSON.stringify({ type: 'meta', model: selectedModel })}\n\n`);

    const decoder = new TextDecoder('utf-8');
    let sseBuffer = '';
    let fullText = '';
    let ttftMs: number | null = null;
    let streamTimedOut = false;

    try {
      while (true) {
        let stallTimer: ReturnType<typeof setTimeout> | undefined;
        const readResult = await Promise.race([
          upstream.reader.read(),
          new Promise<never>((_, reject) => {
            stallTimer = setTimeout(() => {
              streamTimedOut = true;
              abortController.abort();
              reject(new GroqServiceError('توقف تدفق الرد في DABERHA AI لفترة طويلة وتم إيقافه تلقائياً. يرجى إعادة المحاولة.', 504, 'GROQ_STREAM_STALL'));
            }, 20_000);
          }),
        ]).finally(() => {
          if (stallTimer) clearTimeout(stallTimer);
        });

        const { done, value } = readResult;
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split('\n');
        sseBuffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;

          try {
            const parsedChunk = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string } }>;
            };
            const piece = parsedChunk.choices?.[0]?.delta?.content;
            if (typeof piece === 'string' && piece.length > 0) {
              if (ttftMs === null) {
                ttftMs = Date.now() - started;
              }
              fullText += piece;
              if (!res.writableEnded) {
                res.write(`data: ${JSON.stringify({ type: 'chunk', text: piece })}\n\n`);
              }
            }
          } catch {
            // Ignore malformed SSE comment/keepalive frames
          }
        }
      }
    } catch (streamErr) {
      if (streamTimedOut) {
        throw streamErr;
      }
      if (abortController.signal.aborted) {
        // User stopped generation intentionally
      } else {
        throw streamErr;
      }
    }

    const providerElapsedMs = Date.now() - providerStartMs;
    const durationMs = Date.now() - started;

    // 8) Non-blocking persistence + immediate memory quota update (0ms wait before SSE done!)
    if (fullText.trim().length > 0) {
      if (cacheKey && !abortController.signal.aborted) {
        setCachedTextResponse(cacheKey, {
          text: fullText,
          model: selectedModel,
          provider: 'groq',
        });
      }

      recordAiDiagnostic({
        toolSlug: 'free-ai',
        provider: 'groq',
        model: selectedModel,
        startedAtMs: started,
        success: true,
      });

      recordSpeedTelemetry({
        task: 'free-ai',
        tier: tierSla.tier,
        provider: 'groq',
        model: selectedModel,
        durationMs,
        ttftMs,
        internalOverheadMs: preStreamInternalMs,
        providerMs: providerElapsedMs,
        success: true,
        outputChars: fullText.length,
        hasFasterAlternativeModel: selectedModel === 'allam-2-7b',
      });

      void recordGroqSuccessUsage({
        userId: req.dbUser?.id,
        modelName: selectedModel,
        tokensEstimate: Math.ceil((message.length + fullText.length) / 4),
        durationMs,
      });

      if (req.dbUser) {
        void persistUserPromise.then(async (activeConvId) => {
          if (!activeConvId) return;
          try {
            await db.insert(messages).values({
              conversationId: activeConvId,
              role: 'assistant',
              content: fullText,
              modelUsed: selectedModel,
            });
            await db
              .update(conversations)
              .set({ updatedAt: new Date() })
              .where(eq(conversations.id, activeConvId));
          } catch (persistErr) {
            console.error('[FREE AI] Persist assistant msg error:', persistErr);
          }
        });
      }
    }

    const activeConvId = req.dbUser ? await persistUserPromise : null;
    if (activeConvId && !res.writableEnded) {
      res.write(`data: ${JSON.stringify({ type: 'meta', conversationId: activeConvId, model: selectedModel })}\n\n`);
    }

    const updatedQuota = getGroqQuotaSnapshotFast(selectedModel);

    if (!res.writableEnded) {
      res.write(
        `data: ${JSON.stringify({
          type: 'done',
          model: selectedModel,
          durationMs,
          ttftMs,
          quota: updatedQuota,
          aborted: abortController.signal.aborted,
        })}\n\n`
      );
      return res.end();
    }
    return undefined;
  } catch (err) {
    if (abortController.signal.aborted && !(err instanceof GroqServiceError && err.code === 'GROQ_STREAM_STALL')) {
      if (!res.writableEnded) return res.end();
      return undefined;
    }

    const e =
      err instanceof GroqServiceError
        ? err
        : new GroqServiceError('تعذّر إتمام الطلب من خادم Groq حالياً. لم يُحتسب الطلب ضمن حصتك اليومية.', 502);

    recordAiDiagnostic({
      toolSlug: 'free-ai',
      provider: 'groq',
      model: typeof req.body?.model === 'string' && req.body.model ? req.body.model : 'groq',
      startedAtMs: started,
      success: false,
      errorCode: e.code,
    });

    const quota = await getGroqQuotaSnapshot(
      typeof req.body?.model === 'string' ? req.body.model : undefined
    ).catch(() => null);

    if (res.headersSent) {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: 'error', error: e.message, code: e.code, quota })}\n\n`);
        return res.end();
      }
      return undefined;
    }

    if (e.retryAfterSec) {
      res.setHeader('Retry-After', String(e.retryAfterSec));
    }
    return res.status(e.statusCode).json({ error: e.message, code: e.code, quota });
  } finally {
    releaseConcurrency?.();
  }
});
