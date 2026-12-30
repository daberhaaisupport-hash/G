/**
 * Pure task-based AI model routing, timeout budgeting, and fast-path logic.
 * Decoupled from SDKs/DB so it is fast, deterministic, and unit-tested.
 */

export type AiTaskType =
  | 'translator'
  | 'chat'
  | 'writing'
  | 'content'
  | 'prompts'
  | 'ideas'
  | 'code'
  | 'builder'
  | 'hardware'
  | 'education'
  | 'video'
  | 'image-analyze'
  | 'image-generate'
  | 'free-ai';

export type AiProviderName = 'gemini' | 'groq' | 'openrouter' | 'nvidia' | 'pollinations' | 'ai-horde';

export type ThinkingPreset = 'minimal' | 'low' | 'medium' | 'high';

export interface TaskRoutingProfile {
  task: AiTaskType;
  defaultGeminiModel: string;
  thinkingPreset: ThinkingPreset;
  timeoutMs: number;
  maxRetries: number;
  preferFastProvider: boolean;
  allowGroqFailover: boolean;
  preferredGroqModels: string[];
  descriptionAr: string;
}

export const FAST_LITE_GEMINI_MODEL = 'gemini-3.1-flash-lite';
export const FAST_FLASH_GEMINI_MODEL = 'gemini-4-hydrogen';
export const PRO_GEMINI_MODEL = 'gemini-4-neon';
export const DEEP_GEMINI_MODEL = 'gemini-4-carbon';

/**
 * Strict timeout ceilings (milliseconds) by task complexity:
 * - Simple text (translator, prompts, content, short writing): <= 25s
 * - Standard/streaming chat & ideas: <= 30s
 * - Complex structured tasks (code, builder, hardware, education, video): <= 45s
 * - Image generation / multimodal analysis: <= 60s
 */
export const TASK_ROUTING_TABLE: Record<AiTaskType, TaskRoutingProfile> = {
  translator: {
    task: 'translator',
    defaultGeminiModel: FAST_LITE_GEMINI_MODEL,
    thinkingPreset: 'minimal',
    timeoutMs: 20_000,
    maxRetries: 1,
    preferFastProvider: true,
    allowGroqFailover: true,
    preferredGroqModels: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'allam-2-7b'],
    descriptionAr: 'نموذج سريع مباشر للترجمة الفورية بدون تفكير مطوّل',
  },
  chat: {
    task: 'chat',
    defaultGeminiModel: FAST_FLASH_GEMINI_MODEL,
    thinkingPreset: 'low',
    timeoutMs: 30_000,
    maxRetries: 1,
    preferFastProvider: true,
    allowGroqFailover: true,
    preferredGroqModels: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'allam-2-7b'],
    descriptionAr: 'نموذج سريع متوازن للمحادثات المتدفقة',
  },
  writing: {
    task: 'writing',
    defaultGeminiModel: FAST_LITE_GEMINI_MODEL,
    thinkingPreset: 'minimal',
    timeoutMs: 25_000,
    maxRetries: 1,
    preferFastProvider: true,
    allowGroqFailover: true,
    preferredGroqModels: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'allam-2-7b'],
    descriptionAr: 'نموذج سريع للكتابة والتلخيص والتحرير اللغوي',
  },
  content: {
    task: 'content',
    defaultGeminiModel: FAST_LITE_GEMINI_MODEL,
    thinkingPreset: 'minimal',
    timeoutMs: 25_000,
    maxRetries: 1,
    preferFastProvider: true,
    allowGroqFailover: true,
    preferredGroqModels: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'allam-2-7b'],
    descriptionAr: 'نموذج سريع لصناعة المحتوى والعناوين والسكربتات',
  },
  prompts: {
    task: 'prompts',
    defaultGeminiModel: FAST_LITE_GEMINI_MODEL,
    thinkingPreset: 'minimal',
    timeoutMs: 25_000,
    maxRetries: 1,
    preferFastProvider: true,
    allowGroqFailover: true,
    preferredGroqModels: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b'],
    descriptionAr: 'نموذج سريع لهندسة البرومبتات',
  },
  ideas: {
    task: 'ideas',
    defaultGeminiModel: FAST_FLASH_GEMINI_MODEL,
    thinkingPreset: 'low',
    timeoutMs: 30_000,
    maxRetries: 1,
    preferFastProvider: true,
    allowGroqFailover: true,
    preferredGroqModels: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b'],
    descriptionAr: 'نموذج متوازن لتوليد أفكار المشاريع وخطط الأعمال',
  },
  code: {
    task: 'code',
    defaultGeminiModel: FAST_FLASH_GEMINI_MODEL,
    thinkingPreset: 'low',
    timeoutMs: 40_000,
    maxRetries: 1,
    preferFastProvider: true,
    allowGroqFailover: true,
    preferredGroqModels: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'],
    descriptionAr: 'نموذج متخصص للبرمجة وتصحيح الأكواد بسرعة ودقة',
  },
  builder: {
    task: 'builder',
    defaultGeminiModel: FAST_FLASH_GEMINI_MODEL,
    thinkingPreset: 'low',
    timeoutMs: 45_000,
    maxRetries: 1,
    preferFastProvider: true,
    allowGroqFailover: true,
    preferredGroqModels: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'],
    descriptionAr: 'نموذج معماري لتخطيط المشاريع البرمجية',
  },
  hardware: {
    task: 'hardware',
    defaultGeminiModel: FAST_FLASH_GEMINI_MODEL,
    thinkingPreset: 'low',
    timeoutMs: 35_000,
    maxRetries: 1,
    preferFastProvider: true,
    allowGroqFailover: true,
    preferredGroqModels: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b'],
    descriptionAr: 'نموذج سريع للتشخيص التقني للأجهزة',
  },
  education: {
    task: 'education',
    defaultGeminiModel: FAST_FLASH_GEMINI_MODEL,
    thinkingPreset: 'low',
    timeoutMs: 35_000,
    maxRetries: 1,
    preferFastProvider: true,
    allowGroqFailover: true,
    preferredGroqModels: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'allam-2-7b'],
    descriptionAr: 'نموذج تعليمي سريع للشرح والاختبارات وبطاقات المراجعة',
  },
  video: {
    task: 'video',
    defaultGeminiModel: FAST_FLASH_GEMINI_MODEL,
    thinkingPreset: 'low',
    timeoutMs: 35_000,
    maxRetries: 1,
    preferFastProvider: true,
    allowGroqFailover: true,
    preferredGroqModels: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b'],
    descriptionAr: 'نموذج سريع لكتابة سيناريو ومشاهد الفيديو',
  },
  'image-analyze': {
    task: 'image-analyze',
    defaultGeminiModel: FAST_FLASH_GEMINI_MODEL,
    thinkingPreset: 'low',
    timeoutMs: 35_000,
    maxRetries: 1,
    preferFastProvider: true,
    allowGroqFailover: true,
    preferredGroqModels: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b'],
    descriptionAr: 'نموذج متعدد الوسائط لتحليل الصور والملفات وتجهيز البرومبتات',
  },
  'image-generate': {
    task: 'image-generate',
    defaultGeminiModel: 'free-ai-image',
    thinkingPreset: 'minimal',
    timeoutMs: 60_000,
    maxRetries: 1,
    preferFastProvider: false,
    allowGroqFailover: false,
    preferredGroqModels: [],
    descriptionAr: 'محرك توليد الصور مع مهلة زمنية مخصصة',
  },
  'free-ai': {
    task: 'free-ai',
    defaultGeminiModel: 'openai/gpt-oss-20b',
    thinkingPreset: 'minimal',
    timeoutMs: 25_000,
    maxRetries: 1,
    preferFastProvider: true,
    allowGroqFailover: false,
    preferredGroqModels: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'allam-2-7b'],
    descriptionAr: 'قسم FREE AI المستقل عبر Groq API',
  },
};

export interface ResolvedModelSelection {
  model: string;
  thinkingPreset: ThinkingPreset;
  timeoutMs: number;
  isManualSelection: boolean;
  preferFastProvider: boolean;
  allowGroqFailover: boolean;
  preferredGroqModels: string[];
}

/**
 * Resolves the optimal model & thinking preset for a task while strictly respecting
 * any explicit user-chosen model (never silently swapping a manual selection).
 */
export function resolveTaskModelSelection(params: {
  task: AiTaskType;
  manualModel?: string | null;
  reasoningMode?: 'fast' | 'balanced' | 'deep';
  hasInlineAttachment?: boolean;
  allowedGeminiModels?: ReadonlySet<string>;
}): ResolvedModelSelection {
  const profile = TASK_ROUTING_TABLE[params.task] || TASK_ROUTING_TABLE.chat;
  const trimmedManual = params.manualModel?.trim() || '';
  const isManualValid =
    Boolean(trimmedManual) &&
    (!params.allowedGeminiModels || params.allowedGeminiModels.has(trimmedManual));

  if (isManualValid) {
    let thinkingPreset: ThinkingPreset =
      trimmedManual === FAST_LITE_GEMINI_MODEL
        ? 'minimal'
        : params.reasoningMode === 'deep'
          ? 'high'
          : params.reasoningMode === 'fast'
            ? 'low'
            : 'low';
    if (trimmedManual === DEEP_GEMINI_MODEL && params.reasoningMode === 'deep') {
      thinkingPreset = 'high';
    }
    return {
      model: trimmedManual,
      thinkingPreset,
      timeoutMs: params.reasoningMode === 'deep' ? Math.max(profile.timeoutMs, 45_000) : profile.timeoutMs,
      isManualSelection: true,
      preferFastProvider: false,
      // Respect manual selection: never silently switch provider when user picked a specific model
      allowGroqFailover: false,
      preferredGroqModels: [],
    };
  }

  // Automatic smart selection by task complexity
  let model = profile.defaultGeminiModel;
  let thinkingPreset = profile.thinkingPreset;
  let timeoutMs = profile.timeoutMs;

  if (params.hasInlineAttachment && model === FAST_LITE_GEMINI_MODEL) {
    model = FAST_FLASH_GEMINI_MODEL;
    thinkingPreset = 'low';
    timeoutMs = Math.max(timeoutMs, 35_000);
  }

  if (params.task === 'chat') {
    if (params.reasoningMode === 'fast') {
      model = FAST_LITE_GEMINI_MODEL;
      thinkingPreset = 'minimal';
      timeoutMs = 22_000;
    } else if (params.reasoningMode === 'deep') {
      model = FAST_FLASH_GEMINI_MODEL;
      thinkingPreset = 'medium';
      timeoutMs = 45_000;
    } else {
      model = FAST_FLASH_GEMINI_MODEL;
      thinkingPreset = 'low';
      timeoutMs = 28_000;
    }
  }

  return {
    model,
    thinkingPreset,
    timeoutMs,
    isManualSelection: false,
    preferFastProvider: profile.preferFastProvider && !params.hasInlineAttachment,
    allowGroqFailover: profile.allowGroqFailover && !params.hasInlineAttachment,
    preferredGroqModels: profile.preferredGroqModels,
  };
}

/**
 * Determines whether a translation input is short/direct (e.g. "hi", "Hello, how are you?")
 * so the translator returns a crisp, instant translation without verbose linguistic notes.
 */
export function isShortDirectTranslation(text: string): boolean {
  const cleaned = text.trim();
  const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
  return cleaned.length <= 160 && wordCount <= 28 && !cleaned.includes('\n\n');
}

/**
 * Builds a clean, minimal-token translation prompt for maximum speed and accuracy.
 */
export function buildFastTranslationPrompt(params: {
  text: string;
  sourceLang: string;
  targetLang: string;
  tone: string;
}): { systemInstruction: string; userPrompt: string; isShort: boolean } {
  const isShort = isShortDirectTranslation(params.text);
  const systemInstruction = isShort
    ? 'You are a fast, accurate multilingual translator (Modern Standard Arabic, Iraqi Arabic dialect, English, and world languages). Output ONLY the natural translation itself with zero commentary, zero explanations, zero notes, and no surrounding quotes.'
    : 'أنت مترجم محترف متعدد اللغات خبير بالعربية الفصحى واللهجة العراقية والإنجليزية. حافظ على المعنى والسياق والنبرة بدقة ووضوح دون إطالة أو مقدمات غير ضرورية.';

  const sourceHint =
    params.sourceLang && params.sourceLang !== 'تلقائي'
      ? `من ${params.sourceLang} `
      : '';

  const userPrompt = isShort
    ? `Translate ${sourceHint}to ${params.targetLang} (tone: ${params.tone}). Return ONLY the translation:\n${params.text.trim()}`
    : `ترجم النص التالي ${sourceHint}إلى ${params.targetLang} بأسلوب ${params.tone} مع الحفاظ على المعنى والسياق:\n\n${params.text.trim()}`;

  return { systemInstruction, userPrompt, isShort };
}

/**
 * Picks the best available live Groq model for a task from the live Groq model list.
 */
export function pickGroqModelForTask(
  task: AiTaskType,
  availableGroqModelIds: string[]
): string | null {
  if (!availableGroqModelIds.length) return null;
  const profile = TASK_ROUTING_TABLE[task] || TASK_ROUTING_TABLE.chat;
  for (const preferred of profile.preferredGroqModels) {
    if (availableGroqModelIds.includes(preferred)) {
      return preferred;
    }
  }
  return availableGroqModelIds[0] || null;
}

/**
 * Checks whether a Gemini error represents a quota/rate-limit/transient outage
 * where automatic failover to the secondary fast provider is appropriate.
 */
export function isFailoverEligibleError(statusCode: number, rawMessage: string): boolean {
  if (statusCode === 429 || statusCode === 502 || statusCode === 503 || statusCode === 504) {
    return true;
  }
  const lower = rawMessage.toLowerCase();
  return (
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded')
  );
}

/**
 * Detects if a prompt is already primarily ASCII English so image generation
 * can skip an unnecessary extra LLM translation hop.
 */
export function isAlreadyEnglishPrompt(prompt: string): boolean {
  const cleaned = prompt.trim();
  if (!cleaned) return false;
  const nonAscii = cleaned.replace(/[\x20-\x7E]/g, '');
  return nonAscii.length / cleaned.length < 0.08;
}
