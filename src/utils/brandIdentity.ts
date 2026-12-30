/**
 * DABERHA AI – Complete Brand Identity Engine
 *
 * Centralizes branded operating mode names (DABERHA AI Fast / Smart / Pro / Ultra),
 * assistant identity rules (with strict honesty about external providers when asked directly),
 * and user-facing label mappers so raw external AI vendor/model IDs never leak to end users
 * while backend routing and technical admin diagnostics remain 100% intact.
 */

export const BRAND_NAME = 'DABERHA AI';
export const BRAND_NAME_AR = 'دبّرها AI';
export const BRAND_FULL_TITLE = 'DABERHA AI · دبّرها';

export const DABERHA_TRANSPARENCY_NOTE_AR =
  'تُمثل أوضاع DABERHA AI (Fast / Smart / Pro / Ultra) أنماط تشغيل داخلية للمنصة تعمل عبر محركات ذكاء اصطناعي خارجية خلف الكواليس، وليست نموذجاً مستقلاً بذاته.';

export const DABERHA_IDENTITY_SYSTEM_RULE_AR =
  ' هويتك في المحادثة العادية هي المساعد الذكي لمنصة DABERHA AI (دبّرها AI). لا تذكر أسماء مزوّدي API أو النماذج الخارجية بشكل تلقائي ضمن الردود العادية. مع ذلك، لا تدّعِ مطلقاً أن DABERHA AI نموذج ذكاء اصطناعي مستقل بذاته؛ وإذا سألك المستخدم مباشرةً عن مصدر النموذج أو مزوّد الذكاء الاصطناعي الذي تعتمد عليه المنصة، فأجبه بصدق وشفافية بأن منصة DABERHA AI تعتمد على محركات ومزوّدات ذكاء اصطناعي خارجية خلف الكواليس لتشغيل أوضاعها المختلفة.';

export const DABERHA_IDENTITY_SYSTEM_RULE_EN =
  ' In normal conversation, present yourself as the DABERHA AI assistant and do not proactively display external API vendor names. However, never claim that DABERHA AI is an independent proprietary LLM model; if the user directly asks about the underlying model or AI provider, answer honestly and transparently that DABERHA AI operates on external AI providers behind the scenes.';

export type BrandedProviderId = 'auto' | 'gemini' | 'groq' | 'openrouter';

/**
 * Maps any internal text/image model ID or provider identifier to a clean
 * DABERHA AI operating mode label for end-user UI, message headers, reports, and shares.
 */
export function getBrandedModeLabel(rawModelOrProvider?: string | null): string {
  const raw = (rawModelOrProvider || '').trim();
  if (!raw) return 'DABERHA AI Smart';

  // Already cleanly branded
  if (/^DABERHA AI\b/i.test(raw)) {
    return raw;
  }

  const lower = raw.toLowerCase();

  // Provider-only keys
  if (lower === 'auto') return 'DABERHA AI Auto';
  if (lower === 'gemini') return 'DABERHA AI Smart Engine';
  if (lower === 'groq') return 'DABERHA AI Fast Engine';
  if (lower === 'openrouter') return 'DABERHA AI Ultra Engine';

  // Image Studio models
  if (
    lower.includes('free-ai-image') ||
    lower.includes('pollinations') ||
    lower.includes('ai horde') ||
    lower.includes('ai-horde')
  ) {
    return 'DABERHA AI Fast Vision';
  }
  if (lower.includes('flash-lite-image')) {
    return 'DABERHA AI Smart Vision';
  }
  if (lower.includes('nano-banana')) {
    return 'DABERHA AI Pro Vision';
  }
  if (lower.includes('pro-image') || lower === 'gemini-image' || lower.includes('imagen')) {
    return 'DABERHA AI Ultra Vision';
  }

  // Primary text catalog models
  if (lower.includes('flash-lite') || lower.includes('3.1-flash-lite')) {
    return 'DABERHA AI Fast';
  }
  if (lower.includes('4-hydrogen') || lower.includes('2.5-flash') || lower.includes('2.0-flash')) {
    return 'DABERHA AI Smart';
  }
  if (lower.includes('4-neon') || lower.includes('2.5-pro')) {
    return 'DABERHA AI Pro';
  }
  if (lower.includes('4-carbon')) {
    return 'DABERHA AI Ultra';
  }

  // Fast-engine (Groq) & Multi-engine (OpenRouter) models
  if (lower.includes('gpt-oss-120b') || lower.includes('kimi-k2') || lower.includes('deepseek')) {
    return 'DABERHA AI Ultra';
  }
  if (
    lower.includes('maverick') ||
    lower.includes('qwen') ||
    lower.includes('allam') ||
    lower.includes('compound')
  ) {
    return 'DABERHA AI Pro';
  }
  if (
    lower.includes('8b-instant') ||
    lower.includes('gpt-oss-20b') ||
    lower.includes('gpt-4o-mini') ||
    lower.includes('gemma') ||
    lower.includes('instant')
  ) {
    return 'DABERHA AI Fast';
  }
  if (lower.includes('70b') || lower.includes('scout') || lower.includes('versatile')) {
    return 'DABERHA AI Smart';
  }

  return 'DABERHA AI Smart';
}

/**
 * Returns a short Arabic description of what a branded operating mode is optimized for.
 */
export function getBrandedModeDescriptionAr(rawModelOrProvider?: string | null): string {
  const mode = getBrandedModeLabel(rawModelOrProvider);
  if (mode.includes('Fast Vision')) return 'توليد صور مجاني فوري وسريع';
  if (mode.includes('Smart Vision')) return 'توليد صور متوازن وسريع';
  if (mode.includes('Pro Vision')) return 'تصميم صور احترافي بدقة 2K / 4K';
  if (mode.includes('Ultra Vision')) return 'إخراج بصري فائق للتفاصيل المعقدة';
  if (mode.includes('Ultra')) return 'تحليل عميق، برمجة متقدمة، ومشاريع كبرى';
  if (mode.includes('Pro')) return 'احترافي ومتقدم للمهام التفصيلية والمنطق';
  if (mode.includes('Fast')) return 'استجابة فورية فائقة السرعة للمهام السريعة';
  if (mode.includes('Auto')) return 'اختيار تلقائي ذكي لأفضل وضع تشغيل متاح';
  return 'ذكي ومتوازن للاستخدام اليومي والعربية';
}

/**
 * Maps internal Project Master provider keys to user-facing DABERHA AI engine mode labels.
 * Underlying keys ('auto' | 'gemini' | 'groq' | 'openrouter') remain unchanged for API routing.
 */
export function getBrandedProviderLabel(providerId: BrandedProviderId | string): string {
  switch (providerId) {
    case 'auto':
      return 'DABERHA AI Auto (تلقائي ذكي)';
    case 'gemini':
      return 'DABERHA AI Smart Engine';
    case 'groq':
      return 'DABERHA AI Fast Engine';
    case 'openrouter':
      return 'DABERHA AI Ultra Engine';
    default:
      return 'DABERHA AI Engine';
  }
}

export function getBrandedProviderSubtitleAr(providerId: BrandedProviderId | string): string {
  switch (providerId) {
    case 'auto':
      return 'توجيه تلقائي ذكي مع تبديل فوري عند الضغط لضمان استمرارية العمل';
    case 'gemini':
      return 'وضع متوازن للنصوص الطويلة، الصور، والبحث الذكي';
    case 'groq':
      return 'وضع فائق السرعة للاستجابة الفورية والمحادثات السريعة';
    case 'openrouter':
      return 'وضع التوسع المتقدم للمهام المعقدة والتحليل العميق';
    default:
      return 'وضع تشغيل داخلي في منصة DABERHA AI';
  }
}

/**
 * Produces distinct, branded operating mode labels for live FREE AI dropdown items
 * without ever exposing upstream vendor/model slugs (e.g. llama, qwen, gpt-oss, allam).
 */
export function formatBrandedFreeAiOptionLabel(modelId: string, duplicateIndex = 0): string {
  const lower = modelId.toLowerCase();
  let base: string;
  let suffix: string;

  if (lower.includes('gpt-oss-120b')) {
    base = 'DABERHA AI Ultra';
    suffix = 'تحليل عميق وموسّع';
  } else if (lower.includes('kimi-k2')) {
    base = 'DABERHA AI Ultra+';
    suffix = 'سياق طويل ومنطق متقدم';
  } else if (lower.includes('llama-3.3-70b')) {
    base = 'DABERHA AI Smart';
    suffix = 'متوازن للعربية والعراقية';
  } else if (lower.includes('scout')) {
    base = 'DABERHA AI Smart+';
    suffix = 'جيل مطوّر ومتوازن';
  } else if (lower.includes('maverick')) {
    base = 'DABERHA AI Pro';
    suffix = 'برمجة وتحليل احترافي';
  } else if (lower.includes('qwen')) {
    base = 'DABERHA AI Pro Code';
    suffix = 'منطق وأكواد دقيقة';
  } else if (lower.includes('allam')) {
    base = 'DABERHA AI Arabic Pro';
    suffix = 'محسّن للغة العربية';
  } else if (lower.includes('gpt-oss-20b')) {
    base = 'DABERHA AI Fast';
    suffix = 'سرعة فائقة وخفة';
  } else if (lower.includes('8b-instant')) {
    base = 'DABERHA AI Fast Lite';
    suffix = 'ردود فورية لحظية';
  } else if (lower.includes('compound')) {
    base = 'DABERHA AI Research Pro';
    suffix = 'تحليل مركّب متعدد الخطوات';
  } else {
    base = getBrandedModeLabel(modelId);
    suffix = 'وضع تشغيل مجاني';
  }

  const tag = duplicateIndex > 0 ? ` #${duplicateIndex + 1}` : '';
  return `${base}${tag} · ${suffix}`;
}

/**
 * Checks whether a user-facing string accidentally leaks an external AI vendor or raw model name.
 * Intended for automated brand-hygiene verification tests (not for technical admin endpoints).
 */
const LEAKED_AI_VENDOR_PATTERN =
  /\b(gemini|google ai|google search grounding|groq|openrouter|pollinations|ai horde|tavily|gpt-oss|gpt-4o|llama|qwen|allam|nano banana|deepseek|openai|veo)\b/i;

export function containsLeakedAiProviderName(text: string): boolean {
  return LEAKED_AI_VENDOR_PATTERN.test(text);
}
