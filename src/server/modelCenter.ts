/**
 * DABERHA AI 5.0 – AI Model Center
 * Unified server-side router across Google Gemini (GEMINI_API_KE), Groq (GROQ_API_KEY),
 * and OpenRouter (OPENROUTER_API_KEY) with Auto / Fast / Quality modes, manual provider/model
 * enforcement, clean failover, and diagnostic latency tracking.
 */

import type { AiProviderName, AiTaskType } from '../utils/aiRouterLogic.ts';
import { getAiDiagnosticsSnapshot, recordAiDiagnostic } from './aiMonitor.ts';
import {
  generateText,
  getApiKeySource,
  getVerifiedActiveModel,
  isGeminiConfigured,
  PRO_ALLOWED_MODELS,
  TEXT_MODEL_CATALOG,
} from './gemini.ts';
import { generateGroqText, getLiveGroqModels, GroqServiceError, isGroqConfigured } from './groq.ts';
import {
  generateOpenRouterText,
  getLiveOpenRouterFreeCatalog,
  isOpenRouterConfigured,
  OpenRouterServiceError,
} from './openrouter.ts';

export type ModelCenterProviderChoice = 'auto' | 'gemini' | 'groq' | 'openrouter';
export type ModelCenterMode = 'auto' | 'fast' | 'quality';

export interface ModelCenterResult {
  text: string;
  provider: AiProviderName;
  model: string;
  durationMs: number;
  fallbackUsed: boolean;
}

export async function runModelCenterText(params: {
  prompt: string;
  systemInstruction?: string;
  provider?: ModelCenterProviderChoice;
  model?: string;
  mode?: ModelCenterMode;
  task?: AiTaskType;
  jsonMode?: boolean;
  inlineData?: { data: string; mimeType: string };
  timeoutMs?: number;
  signal?: AbortSignal;
  toolSlug?: string;
}): Promise<ModelCenterResult> {
  const providerChoice: ModelCenterProviderChoice = params.provider || 'auto';
  const mode: ModelCenterMode = params.mode || 'auto';
  const toolSlug = params.toolSlug || params.task || 'project-master';
  const started = Date.now();
  const timeoutMs = params.timeoutMs ?? (mode === 'fast' ? 22_000 : 40_000);

  // Multimodal attachments (images/PDF inlineData) MUST route through Gemini
  if (params.inlineData) {
    const res = await generateText({
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      inlineData: params.inlineData,
      jsonMode: params.jsonMode,
      preferredModel: params.model && PRO_ALLOWED_MODELS.has(params.model) ? params.model : undefined,
      reasoningMode: mode === 'quality' ? 'balanced' : 'fast',
      task: params.task || 'image-analyze',
      timeoutMs,
      signal: params.signal,
    });
    return {
      text: res.text,
      provider: res.provider,
      model: res.model,
      durationMs: res.durationMs,
      fallbackUsed: false,
    };
  }

  // Explicit OpenRouter selection (strictly verified $0.00 free models only)
  if (providerChoice === 'openrouter') {
    const orStarted = Date.now();
    try {
      const orRes = await generateOpenRouterText({
        model: params.model || 'openrouter/free',
        systemInstruction: params.systemInstruction,
        prompt: params.prompt,
        jsonMode: params.jsonMode,
        timeoutMs,
        signal: params.signal,
      });
      recordAiDiagnostic({
        toolSlug,
        provider: 'openrouter',
        model: orRes.model,
        startedAtMs: orStarted,
        success: true,
      });
      return {
        text: orRes.text,
        provider: 'openrouter',
        model: orRes.model,
        durationMs: orRes.durationMs,
        fallbackUsed: false,
      };
    } catch (err) {
      recordAiDiagnostic({
        toolSlug,
        provider: 'openrouter',
        model: params.model || 'openrouter/free',
        startedAtMs: orStarted,
        success: false,
        errorCode: err instanceof OpenRouterServiceError ? err.code : 'OPENROUTER_ERROR',
      });
      throw err;
    }
  }

  // Explicit Groq selection
  if (providerChoice === 'groq') {
    const groqStarted = Date.now();
    const live = await getLiveGroqModels();
    const liveIds = live.models.map((m) => m.id);
    const chosenModel =
      (params.model && liveIds.includes(params.model) ? params.model : null) ||
      (mode === 'quality'
        ? liveIds.find((id) => id.includes('120b') || id.includes('70b')) || liveIds[0]
        : liveIds.find((id) => id.includes('20b') || id.includes('8b')) || liveIds[0]);

    if (!chosenModel) {
      throw new GroqServiceError(
        live.error || 'لا توجد أوضاع متاحة لمحرك DABERHA AI Fast حالياً.',
        503,
        'GROQ_NO_MODELS'
      );
    }

    try {
      const res = await generateGroqText({
        model: chosenModel,
        systemInstruction: params.systemInstruction,
        prompt: params.prompt,
        jsonMode: params.jsonMode,
        timeoutMs,
        signal: params.signal,
      });
      recordAiDiagnostic({
        toolSlug,
        provider: 'groq',
        model: res.model,
        startedAtMs: groqStarted,
        success: true,
      });
      return {
        text: res.text,
        provider: 'groq',
        model: res.model,
        durationMs: res.durationMs,
        fallbackUsed: false,
      };
    } catch (err) {
      recordAiDiagnostic({
        toolSlug,
        provider: 'groq',
        model: chosenModel,
        startedAtMs: groqStarted,
        success: false,
        errorCode: err instanceof GroqServiceError ? err.code : 'GROQ_ERROR',
      });
      throw err;
    }
  }

  // Explicit Gemini selection
  if (providerChoice === 'gemini') {
    const preferredGemini =
      params.model && PRO_ALLOWED_MODELS.has(params.model)
        ? params.model
        : mode === 'fast'
          ? 'gemini-3.1-flash-lite'
          : 'gemini-4-hydrogen';
    const res = await generateText({
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      jsonMode: params.jsonMode,
      preferredModel: preferredGemini,
      reasoningMode: mode === 'quality' ? 'balanced' : 'fast',
      task: params.task || 'builder',
      timeoutMs,
      signal: params.signal,
    });
    return {
      text: res.text,
      provider: res.provider,
      model: res.model,
      durationMs: res.durationMs,
      fallbackUsed: false,
    };
  }

  // AUTO MODE: Fast-first or Quality-first with clean single-hop failover across configured providers
  const preferredTask: AiTaskType =
    params.task || (mode === 'quality' ? 'builder' : mode === 'fast' ? 'writing' : 'ideas');

  try {
    const res = await generateText({
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      jsonMode: params.jsonMode,
      reasoningMode: mode === 'quality' ? 'balanced' : 'fast',
      task: preferredTask,
      timeoutMs,
      signal: params.signal,
    });
    return {
      text: res.text,
      provider: res.provider,
      model: res.model,
      durationMs: res.durationMs,
      fallbackUsed: false,
    };
  } catch (primaryErr) {
    // Clean optional fallback to OpenRouter if configured and request was not aborted
    if (!params.signal?.aborted && isOpenRouterConfigured()) {
      const elapsed = Date.now() - started;
      const remaining = Math.max(10_000, timeoutMs - elapsed);
      const orStarted = Date.now();
      try {
        const orRes = await generateOpenRouterText({
          systemInstruction: params.systemInstruction,
          prompt: params.prompt,
          jsonMode: params.jsonMode,
          timeoutMs: remaining,
          signal: params.signal,
        });
        recordAiDiagnostic({
          toolSlug,
          provider: 'openrouter',
          model: orRes.model,
          startedAtMs: orStarted,
          success: true,
        });
        return {
          text: orRes.text,
          provider: 'openrouter',
          model: orRes.model,
          durationMs: Date.now() - started,
          fallbackUsed: true,
        };
      } catch {
        // Fall through to primary error
      }
    }
    throw primaryErr;
  }
}

export async function getModelCenterStatus() {
  const [geminiStatus, groqLive, orCatalog] = await Promise.all([
    getVerifiedActiveModel().catch(() => ({
      model: 'gemini-4-hydrogen',
      verified: false,
      availableModels: [] as string[],
    })),
    getLiveGroqModels().catch(() => ({ connected: false, models: [], defaultModel: null, error: null })),
    getLiveOpenRouterFreeCatalog().catch(() => ({
      configured: false,
      connected: false,
      models: [],
      rejectedPaidCount: 0,
      creditUsageUsd: null,
      creditLimitUsd: null,
      fetchedAtIso: new Date().toISOString(),
      error: null,
    })),
  ]);

  const diagnostics = getAiDiagnosticsSnapshot(60);

  return {
    providers: [
      {
        id: 'gemini' as const,
        name: 'DABERHA AI Gemini',
        envVarName: 'GEMINI_API_KE',
        configured: isGeminiConfigured(),
        connected: geminiStatus.verified,
        keySource: getApiKeySource(),
        defaultModel: geminiStatus.model,
        models: TEXT_MODEL_CATALOG.map((m) => ({
          id: m.id,
          label: m.labelAr,
          available: geminiStatus.availableModels.includes(m.id),
        })),
        statusNoteAr: isGeminiConfigured()
          ? 'نشط ومتصل عبر الخطة المجانية — يدعم النصوص الطويلة، الصور، والتحليل المتقدم.'
          : 'غير مهيأ حالياً على الخادم.',
      },
      {
        id: 'groq' as const,
        name: 'DABERHA AI Groq',
        envVarName: 'GROQ_API_KEY',
        configured: isGroqConfigured(),
        connected: groqLive.connected,
        defaultModel: groqLive.defaultModel,
        models: groqLive.models.map((m) => ({
          id: m.id,
          label: m.label,
          available: true,
        })),
        statusNoteAr: groqLive.connected
          ? `نشط ومتصل بنجاح — ${groqLive.models.length} نموذج مجاني فائق السرعة متاح.`
          : groqLive.error || 'غير مهيأ حالياً على الخادم.',
      },
      {
        id: 'openrouter' as const,
        name: 'DABERHA AI OpenRouter',
        envVarName: 'OPENROUTER_API_KEY',
        configured: isOpenRouterConfigured(),
        connected: orCatalog.connected,
        defaultModel: orCatalog.models[0]?.id || 'openrouter/free',
        models: orCatalog.models.slice(0, 12).map((m) => ({
          id: m.id,
          label: m.name,
          available: orCatalog.connected,
        })),
        statusNoteAr: orCatalog.connected
          ? `نشط ومتصل — ${orCatalog.models.length} نموذج مجاني مُتحقَّق (0.00$).`
          : orCatalog.error || 'غير مهيأ حالياً على الخادم (النماذج المجانية فقط).',
      },
    ],
    diagnostics: diagnostics.summary,
    recentRequests: diagnostics.entries.slice(0, 20),
  };
}
