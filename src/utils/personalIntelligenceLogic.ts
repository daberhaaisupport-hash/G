/**
 * DABERHA AI — Personal Intelligence Core Pure Logic
 *
 * Covers:
 * 1. Personal Memory & Project Context selection, isolation, and auto-extraction (zero secrets/PII)
 * 2. Advanced User Intent Understanding (Iraqi Arabic, MSA, English, mixed code-switching)
 * 3. Pre-Delivery Answer Quality Review & Anti-Fabrication Gate
 * 4. Tier-Aware Smart Model Routing Guard (Strict Zero Silent Paid Switch)
 * 5. Resumable Task Continuity Decomposition, Step Verification, & Sensitive-Action Approval Gate
 * 6. Privacy-Safe Self-Improvement Performance Analysis (Strictly No Auto-Production Mutation)
 */

import { detectSensitiveMemoryContent } from './superPlatformLogic.ts';
import type { CanonicalTierKey } from './subscriptionLogic.ts';
import type { DaberhaEngineId, DaberhaModeId } from './freeMultiEngineLogic.ts';

// =========================================================================
// 1. PERSONAL MEMORY & CONTEXT RANKING + SAFE EXTRACTION
// =========================================================================

export type PersonalMemoryScope = 'user' | 'project';
export type PersonalMemoryCategory = 'preference' | 'fact' | 'context' | 'summary' | 'decision';

export interface PersonalMemoryItem {
  id: number;
  userId: number;
  projectId: number | null;
  scope: PersonalMemoryScope | string;
  category: PersonalMemoryCategory | string;
  title: string;
  content: string;
  isActive?: boolean;
  importance?: number;
  autoSaved?: boolean;
  updatedAt?: Date | string;
}

export interface ProjectContextSummary {
  id: number;
  title: string;
  projectType: string;
  status: string;
  progressPercent: number;
  decisions?: string[];
  techStack?: string[];
}

export function normalizeMultilingualTokens(text: string): string[] {
  const cleaned = (text || '')
    .toLowerCase()
    // Normalize common Arabic orthographic variants so Iraqi/MSA queries match reliably
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[^\p{L}\p{N}\s_-]+/gu, ' ');

  return Array.from(
    new Set(
      cleaned
        .split(/\s+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 2)
    )
  );
}

/**
 * Selects ONLY memories belonging to the current user (defense-in-depth userId check),
 * respecting memoryEnabled, per-memory isActive, and active project scoping.
 */
export function selectRelevantPersonalMemories(params: {
  userId: number;
  query: string;
  memories: PersonalMemoryItem[];
  memoryEnabled: boolean;
  activeProjectId?: number | null;
  maxItems?: number;
}): PersonalMemoryItem[] {
  if (!params.memoryEnabled || !params.memories.length) {
    return [];
  }

  const limit = Math.min(Math.max(1, params.maxItems ?? 6), 12);
  const queryTokens = normalizeMultilingualTokens(params.query);

  // Strict user isolation + active filter
  const ownedActive = params.memories.filter(
    (m) => m.userId === params.userId && m.isActive !== false
  );
  if (ownedActive.length === 0) return [];

  const scored = ownedActive.map((item) => {
    const itemTokens = normalizeMultilingualTokens(`${item.title} ${item.content} ${item.category}`);
    let score = 0;

    for (const qt of queryTokens) {
      if (itemTokens.includes(qt)) {
        score += 4;
      } else if (itemTokens.some((it) => it.includes(qt) || qt.includes(it))) {
        score += 1.5;
      }
    }

    // Permanent user preferences always carry light baseline relevance so tone/style persists
    if (item.category === 'preference') score += 2.5;
    if (item.category === 'decision') score += 1.5;

    // Active project memories get strong relevance boost; unrelated project memories get penalized
    if (params.activeProjectId && item.projectId === params.activeProjectId) {
      score += 6;
    } else if (params.activeProjectId && item.scope === 'project' && item.projectId !== params.activeProjectId) {
      score -= 3;
    }

    score += Math.min(5, Math.max(1, item.importance ?? 3)) * 0.4;

    return { item, score };
  });

  scored.sort((a, b) => b.score - a.score);

  // Return strictly relevant memories (score > 1.5), never dumping irrelevant memories
  const filtered = scored.filter((s) => s.score > 1.5).slice(0, limit);
  return filtered.map((s) => s.item);
}

export interface MemoryCandidate {
  scope: PersonalMemoryScope;
  category: PersonalMemoryCategory;
  title: string;
  content: string;
  importance: number;
}

/**
 * Extracts high-signal durable memories (preferences, project decisions, ongoing goals)
 * from a user turn while strictly blocking secrets, passwords, API keys, and OTPs.
 */
export function extractPersonalMemoryCandidates(params: {
  userMessage: string;
  activeProjectId?: number | null;
}): MemoryCandidate[] {
  const raw = (params.userMessage || '').trim();
  if (raw.length < 12 || raw.length > 3000) return [];

  const sensitive = detectSensitiveMemoryContent(raw);
  if (sensitive.blocked) return [];

  const candidates: MemoryCandidate[] = [];

  // 1) Explicit preference signals (Arabic, Iraqi, English)
  const prefRegex =
    /(أفضل|افضل|احب|أحب|أريدك دائماً|دائماً جاوب|احجي وياي|تكلم معي|استخدم لهجة|i prefer|always reply|always use|remember that|تذكر أن|تذكر ان|خلي ببالك|احفظ عندي)/i;
  if (prefRegex.test(raw)) {
    candidates.push({
      scope: 'user',
      category: 'preference',
      title: raw.slice(0, 65),
      content: raw.slice(0, 320),
      importance: 4,
    });
  }

  // 2) Project architecture / stack / business decisions
  const decisionRegex =
    /(قررنا|القرار النهائي|مشروعي|المشروع مالتي|نستخدم\s+(react|next|vue|postgresql|node|python|flutter|tailwind|typescript)|our project|we decided|my project|tech stack|قاعدة البيانات|نعتمد)/i;
  if (decisionRegex.test(raw)) {
    candidates.push({
      scope: params.activeProjectId ? 'project' : 'user',
      category: 'decision',
      title: `قرار مشروع: ${raw.slice(0, 52)}`,
      content: raw.slice(0, 360),
      importance: 4,
    });
  }

  // Deduplicate by category + content so a message containing both a preference and a project decision preserves both
  const seen = new Set<string>();
  return candidates.filter((c) => {
    const key = `${c.category}:${c.content.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// =========================================================================
// 2. ADVANCED USER INTENT UNDERSTANDING (IRAQI / ARABIC / ENGLISH / MIXED)
// =========================================================================

export type DetectedLanguageMode = 'iraqi' | 'ar' | 'en' | 'mixed';
export type UserIntentGoal =
  | 'code'
  | 'debug'
  | 'plan'
  | 'write'
  | 'research'
  | 'continue_task'
  | 'project_decision'
  | 'explain'
  | 'compare'
  | 'creative'
  | 'general';

export type RequestedOutputFormat =
  | 'default'
  | 'table'
  | 'steps'
  | 'code'
  | 'bullets'
  | 'concise'
  | 'detailed'
  | 'json';

export interface UserIntentAnalysis {
  detectedLanguage: DetectedLanguageMode;
  primaryGoal: UserIntentGoal;
  requestedFormat: RequestedOutputFormat;
  referencesPriorContext: boolean;
  isShortFollowUp: boolean;
  needsClarification: boolean;
  clarificationReasonAr: string | null;
  complexity: 'low' | 'medium' | 'high';
  directivePrompt: string;
}

const IRAQI_MARKERS =
  /(شلون|شكو|ماكو|هسه|هسة|اريد|أريد|سويلي|سوي لي|دبرها|دبّرها|چا|جا|شبيك|مالتي|مالتك|اني|آني|عفيه|عفية|اكو|أكو|هواي|وايد|زين|مو زين|خوش|شنو|ليش|وين|گلت|كلت|يلا|صدك|صدگ|تگدر|تكدر|عندي مشكلة بـ)/i;

const PRIOR_REFERENCE_MARKERS =
  /(كمل|كمّل|تابع|نفس|السابق|القبله|اللي قبل|فوق|عليه|عليها|المشروع هذا|عدّل|عدل عليه|طوره|طوّره|continue|keep going|same as before|update it|fix it|previous|above|that project|expand on)/i;

export function analyzeUserIntent(params: {
  message: string;
  historyCount?: number;
  hasRelevantMemories?: boolean;
  preferredDialect?: string;
  responseStyle?: string;
}): UserIntentAnalysis {
  const msg = (params.message || '').trim();
  const arabicChars = (msg.match(/[\u0600-\u06FF]/g) || []).length;
  const latinChars = (msg.match(/[A-Za-z]/g) || []).length;

  let detectedLanguage: DetectedLanguageMode = 'ar';
  if (arabicChars > 0 && latinChars > 0 && latinChars >= Math.max(6, arabicChars * 0.35)) {
    detectedLanguage = IRAQI_MARKERS.test(msg) ? 'iraqi' : 'mixed';
  } else if (latinChars > 0 && arabicChars === 0) {
    detectedLanguage = 'en';
  } else if (IRAQI_MARKERS.test(msg)) {
    detectedLanguage = 'iraqi';
  } else if (arabicChars > 0) {
    detectedLanguage = 'ar';
  } else if (params.preferredDialect === 'english') {
    detectedLanguage = 'en';
  } else if (params.preferredDialect === 'iraqi') {
    detectedLanguage = 'iraqi';
  }

  // Primary goal classification
  let primaryGoal: UserIntentGoal = 'general';
  if (/(كمل|كمّل|استكمل|تابع المهمة|resume|continue task|pick up where)/i.test(msg)) {
    primaryGoal = 'continue_task';
  } else if (/(خطأ|مشكلة|لا يعمل|crash|bug|error|fix|debug|exception|stack trace|يعلق|يطرد)/i.test(msg)) {
    primaryGoal = 'debug';
  } else if (/(قارن|مقارنة|الفرق بين|versus|vs\b|compare|pros and cons)/i.test(msg)) {
    primaryGoal = 'compare';
  } else if (/(كود|برمجة|دالة|سكريبت|api|sql|react|typescript|python|html|css|component|function|class|build an app)/i.test(msg)) {
    primaryGoal = 'code';
  } else if (/(خطة|خطوات|خارطة طريق|جدول زمني|roadmap|plan|strategy|architecture|تقسيم|مراحل)/i.test(msg)) {
    primaryGoal = 'plan';
  } else if (/(بحث|مصادر|دراسة|إحصائيات|تقرير|research|sources|benchmark|market analysis)/i.test(msg)) {
    primaryGoal = 'research';
  } else if (/(قرر|قرار|اختيار تقنية|أيهما أفضل لمشروعي|should we use|architectural decision)/i.test(msg)) {
    primaryGoal = 'project_decision';
  } else if (/(اكتب|صياغة|مقال|بريد|إيميل|رسالة|بوست|منشور|write|draft|email|copywriting)/i.test(msg)) {
    primaryGoal = 'write';
  } else if (/(قصة|فكرة|اسم براند|شعار|تصميم|سيناريو|brainstorm|creative|slogan)/i.test(msg)) {
    primaryGoal = 'creative';
  } else if (/(اشرح|فسّر|ما هو|شنو يعني|explain|how does|what is|why does)/i.test(msg)) {
    primaryGoal = 'explain';
  }

  // Requested output format
  let requestedFormat: RequestedOutputFormat = 'default';
  if (/(جدول|table|markdown table)/i.test(msg)) {
    requestedFormat = 'table';
  } else if (/(json|صيغة json)/i.test(msg)) {
    requestedFormat = 'json';
  } else if (/(خطوات|بالتسلسل|1، 2|step by step|steps)/i.test(msg)) {
    requestedFormat = 'steps';
  } else if (/(نقاط|قائمة|bullets|bullet points)/i.test(msg)) {
    requestedFormat = 'bullets';
  } else if (/(باختصار|مختصر|سريع|بسطرين|brief|short|concise|tldr)/i.test(msg)) {
    requestedFormat = 'concise';
  } else if (/(بالتفصيل|شامل|مفصل|detailed|in-depth|comprehensive)/i.test(msg)) {
    requestedFormat = 'detailed';
  } else if (primaryGoal === 'code') {
    requestedFormat = 'code';
  }

  const referencesPriorContext = PRIOR_REFERENCE_MARKERS.test(msg);
  const words = msg.split(/\s+/).filter(Boolean);
  const isShortFollowUp = words.length <= 5 && ((params.historyCount ?? 0) > 0 || Boolean(params.hasRelevantMemories));

  // Only ask clarifying questions if truly ambiguous AND zero prior context exists
  const hasContext = (params.historyCount ?? 0) > 0 || Boolean(params.hasRelevantMemories);
  const isUltraVague = words.length <= 2 && !hasContext && !/(مرحبا|هلا|سلام|شلونك|hello|hi|hey)/i.test(msg);
  const needsClarification = isUltraVague && referencesPriorContext;
  const clarificationReasonAr = needsClarification
    ? 'الطلب يشير إلى سياق سابق غير متوفر في هذه المحادثة.'
    : null;

  const complexity: 'low' | 'medium' | 'high' =
    msg.length > 420 || primaryGoal === 'plan' || primaryGoal === 'research' || primaryGoal === 'debug'
      ? 'high'
      : msg.length > 110 || primaryGoal === 'code' || primaryGoal === 'compare'
        ? 'medium'
        : 'low';

  const langDirective =
    detectedLanguage === 'en'
      ? 'Reply strictly in clear, natural English matching the user tone.'
      : detectedLanguage === 'iraqi'
        ? 'تحدث باللهجة العراقية المهذبة والطبيعية مع الحفاظ على الدقة العلمية والتقنية.'
        : detectedLanguage === 'mixed'
          ? 'تحدث بالعربية الواضحة مع إبقاء المصطلحات التقنية والبرمجية بالإنجليزية بدقة كما كتبها المستخدم.'
          : 'تحدث باللغة العربية الفصحى الواضحة والمنظمة.';

  const formatDirective =
    requestedFormat === 'table'
      ? 'نظّم الإجابة في جدول Markdown واضح ومنسق.'
      : requestedFormat === 'steps'
        ? 'قدّم الإجابة كخطوات مرقمة عملية متسلسلة.'
        : requestedFormat === 'bullets'
          ? 'استخدم نقاطاً موجزة ومنظمة.'
          : requestedFormat === 'concise'
            ? 'أجب باختصار مباشر دون حشو أو مقدمات طويلة.'
            : requestedFormat === 'detailed'
              ? 'قدّم شرحاً شاملاً ومنظماً بعناوين واضحة وأمثلة عملية.'
              : requestedFormat === 'json'
                ? 'أرجع النتيجة بصيغة JSON صالحة وواضحة.'
                : params.responseStyle === 'concise'
                  ? 'التزم بأسلوب مختصر ومباشر.'
                  : params.responseStyle === 'detailed'
                    ? 'التزم بأسلوب تفصيلي منظم.'
                    : 'اختر أنسب تنسيق واضح ومباشر للطلب.';

  const clarificationDirective = needsClarification
    ? 'اطرح سؤالاً توضيحياً واحداً مختصراً ومباشراً فقط لتحديد المطلوب.'
    : 'استنتج المقصود مباشرة من السياق المتوفر ولا تطرح أسئلة توضيحية غير ضرورية.';

  const honestyDirective =
    'قواعد الصدق الصارمة: لا تختلق نتائج بحث أو اختبارات أو تنفيذ أوامر أو تحليل ملفات لم تُجرَ فعلياً. إن كانت معلومة غير مؤكدة، صرّح بذلك بوضوح.';

  return {
    detectedLanguage,
    primaryGoal,
    requestedFormat,
    referencesPriorContext,
    isShortFollowUp,
    needsClarification,
    clarificationReasonAr,
    complexity,
    directivePrompt: [langDirective, formatDirective, clarificationDirective, honestyDirective].join('\n'),
  };
}

// =========================================================================
// 3. ANSWER QUALITY REVIEW ENGINE (PRE-DELIVERY CHECK + ANTI-FABRICATION)
// =========================================================================

export interface AnswerQualityIssue {
  code:
    | 'empty_response'
    | 'unclosed_code_fence'
    | 'language_mismatch'
    | 'format_mismatch'
    | 'fabricated_execution_claim'
    | 'too_short_for_complex_request'
    | 'placeholder_leak';
  severity: 'warning' | 'critical';
  messageAr: string;
}

export interface AnswerQualityReport {
  passed: boolean;
  score: number; // 0..100
  issues: AnswerQualityIssue[];
  needsRepair: boolean;
  repairInstructionAr: string | null;
}

export function reviewAnswerQuality(params: {
  userMessage: string;
  answer: string;
  intent: UserIntentAnalysis;
  hadAttachment?: boolean;
  hadLiveSearch?: boolean;
  hadToolExecution?: boolean;
}): AnswerQualityReport {
  const answer = (params.answer || '').trim();
  const issues: AnswerQualityIssue[] = [];

  if (answer.length < 4) {
    issues.push({
      code: 'empty_response',
      severity: 'critical',
      messageAr: 'الإجابة فارغة أو قصيرة جداً ولا تجيب عن الطلب.',
    });
  }

  // Unbalanced markdown code fences
  const fenceCount = (answer.match(/```/g) || []).length;
  if (fenceCount % 2 !== 0) {
    issues.push({
      code: 'unclosed_code_fence',
      severity: 'warning',
      messageAr: 'يوجد بلوك كود غير مغلق في تنسيق Markdown.',
    });
  }

  // Language alignment check
  const ansArabic = (answer.match(/[\u0600-\u06FF]/g) || []).length;
  const ansLatin = (answer.match(/[A-Za-z]/g) || []).length;
  if (params.intent.detectedLanguage === 'en' && ansArabic > ansLatin * 1.5 && ansArabic > 40) {
    issues.push({
      code: 'language_mismatch',
      severity: 'warning',
      messageAr: 'طلب المستخدم بالإنجليزية بينما الإجابة أُنتجت بالعربية.',
    });
  } else if (
    (params.intent.detectedLanguage === 'ar' || params.intent.detectedLanguage === 'iraqi') &&
    params.intent.primaryGoal !== 'code' &&
    ansArabic < 15 &&
    ansLatin > 80
  ) {
    issues.push({
      code: 'language_mismatch',
      severity: 'warning',
      messageAr: 'طلب المستخدم بالعربية بينما الإجابة أُنتجت بالإنجليزية.',
    });
  }

  // Format alignment check (table requested)
  if (params.intent.requestedFormat === 'table' && !answer.includes('|')) {
    issues.push({
      code: 'format_mismatch',
      severity: 'warning',
      messageAr: 'طلب المستخدم جدولاً منظماً ولم يتضمن الرد جدول Markdown.',
    });
  }

  // Anti-fabrication gate: claiming to have executed tests / browsed live web / read files when none existed
  if (
    !params.hadToolExecution &&
    /(قمت بتشغيل الاختبارات|شغّ?لت الاختبارات|تم تشغيل الكود على الخادم|تم تنفيذ الأمر|نفّ?ذت الأمر على|نجحت جميع الاختبارات بعد التشغيل|i ran the tests and|i executed the command|tests ran and all passed)/i.test(
      answer
    )
  ) {
    issues.push({
      code: 'fabricated_execution_claim',
      severity: 'critical',
      messageAr: 'اكتُشف ادعاء تنفيذ اختبارات أو أوامر غير منفّذة فعلياً.',
    });
  }

  if (
    !params.hadAttachment &&
    /(بعد قراءة الملف المرفق|قمت بتحليل ملفك المرفق|قرأت الملف المرفق|after analyzing your uploaded file|i read your attached file)/i.test(
      answer
    )
  ) {
    issues.push({
      code: 'fabricated_execution_claim',
      severity: 'critical',
      messageAr: 'اكتُشف ادعاء تحليل ملف مرفق بينما لم يُرفق أي ملف.',
    });
  }

  if (
    !params.hadLiveSearch &&
    /(بحثت الآن في الإنترنت|بحثت في الإنترنت ووجدت|تصفحت الروابط التالية|i just searched live websites|i browsed the live web and verified)/i.test(
      answer
    )
  ) {
    issues.push({
      code: 'fabricated_execution_claim',
      severity: 'critical',
      messageAr: 'اكتُشف ادعاء إجراء بحث حي على الإنترنت دون أداة بحث مفعّلة.',
    });
  }

  // Placeholder / TODO leakage
  if (/(\[INSERT [A-Z_ ]+\]|TODO:\s*fill|lorem ipsum)/i.test(answer)) {
    issues.push({
      code: 'placeholder_leak',
      severity: 'warning',
      messageAr: 'تحتوي الإجابة على نصوص نائبة غير مكتملة.',
    });
  }

  if (params.intent.complexity === 'high' && params.intent.requestedFormat !== 'concise' && answer.length < 80) {
    issues.push({
      code: 'too_short_for_complex_request',
      severity: 'warning',
      messageAr: 'الإجابة مختصرة أكثر من اللازم مقارنة بتعقيد الطلب.',
    });
  }

  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const score = Math.max(0, 100 - criticalCount * 35 - warningCount * 15);
  const needsRepair = criticalCount > 0 || score < 70;

  const repairInstructionAr = needsRepair
    ? `أصلح الملاحظات التالية بدقة قبل التسليم النهائي:\n${issues.map((i) => `- ${i.messageAr}`).join('\n')}`
    : null;

  return {
    passed: !needsRepair,
    score,
    issues,
    needsRepair,
    repairInstructionAr,
  };
}

// =========================================================================
// 4. TIER-AWARE SMART MODEL ROUTING GUARD (NO SILENT PAID ESCALATION)
// =========================================================================

export interface RoutingCandidateSummary {
  modelId: string;
  provider: 'gemini' | 'groq' | 'openrouter' | 'nvidia' | 'anthropic';
  engineBucket: DaberhaEngineId;
  verifiedFree: boolean;
  available: boolean;
  qualityScore: number;
  speedScore: number;
  avgLatencyMs?: number | null;
}

export interface SmartRouteDecision {
  allowed: boolean;
  selectedModelId: string | null;
  selectedProvider: string | null;
  selectedEngine: DaberhaEngineId | null;
  effectiveMode: DaberhaModeId;
  strictFreeEnforced: boolean;
  silentPaidSwitchBlocked: boolean;
  reasonAr: string;
}

export function resolveIntelligentModelRoute(params: {
  userTier: CanonicalTierKey;
  strictFreeMode: boolean;
  requestedMode: DaberhaModeId;
  requestedEngine: DaberhaEngineId;
  intent: UserIntentAnalysis;
  candidates: RoutingCandidateSummary[];
  allowPaidFallback?: boolean;
}): SmartRouteDecision {
  // Free tier OR strictFreeMode ALWAYS enforces verified $0.00 models and NEVER silently switches to paid
  const strictFreeEnforced = params.strictFreeMode || params.userTier === 'free';
  const available = params.candidates.filter((c) => c.available);

  const eligible = strictFreeEnforced
    ? available.filter((c) => c.verifiedFree)
    : available;

  const engineFiltered =
    params.requestedEngine !== 'auto'
      ? eligible.filter((c) => c.engineBucket === params.requestedEngine)
      : eligible;

  const pool = engineFiltered.length > 0 ? engineFiltered : params.requestedEngine === 'auto' ? eligible : [];

  if (pool.length === 0) {
    const paidExists = available.some((c) => !c.verifiedFree);
    return {
      allowed: false,
      selectedModelId: null,
      selectedProvider: null,
      selectedEngine: null,
      effectiveMode: params.requestedMode,
      strictFreeEnforced,
      silentPaidSwitchBlocked: strictFreeEnforced && paidExists,
      reasonAr:
        strictFreeEnforced && paidExists
          ? 'تم تفعيل حماية الوضع المجاني: لا يتوفر نموذج مجاني متحقق للمحرك المطلوب حالياً، وتم منع الانتقال الصامت إلى أي نموذج مدفوع.'
          : 'لا يتوفر نموذج نشط ومتحقق يطابق المحرك المطلوب حالياً.',
    };
  }

  // Pick optimal mode when 'auto' based on real intent complexity
  const effectiveMode: DaberhaModeId =
    params.requestedMode !== 'auto'
      ? params.requestedMode
      : params.intent.complexity === 'high'
        ? params.userTier === 'ultra' && !strictFreeEnforced
          ? 'ultra'
          : 'pro'
        : params.intent.complexity === 'low' && params.intent.requestedFormat === 'concise'
          ? 'flash'
          : 'smart';

  const ranked = [...pool].sort((a, b) => {
    const aLatencyPenalty = a.avgLatencyMs && a.avgLatencyMs > 4000 ? 15 : 0;
    const bLatencyPenalty = b.avgLatencyMs && b.avgLatencyMs > 4000 ? 15 : 0;

    if (effectiveMode === 'flash') {
      return (b.speedScore - bLatencyPenalty) - (a.speedScore - aLatencyPenalty);
    }
    const aScore = a.qualityScore * 0.72 + a.speedScore * 0.28 - aLatencyPenalty;
    const bScore = b.qualityScore * 0.72 + b.speedScore * 0.28 - bLatencyPenalty;
    return bScore - aScore;
  });

  const best = ranked[0];
  return {
    allowed: true,
    selectedModelId: best.modelId,
    selectedProvider: best.provider,
    selectedEngine: best.engineBucket,
    effectiveMode,
    strictFreeEnforced,
    silentPaidSwitchBlocked: strictFreeEnforced,
    reasonAr: strictFreeEnforced
      ? `تم اختيار النموذج المجاني المتحقق (${best.modelId}) وفق تعقيد المهمة دون أي تحويل لنموذج مدفوع.`
      : `تم اختيار النموذج الأنسب (${best.modelId}) بناءً على الجودة والسرعة والتوفر وصلاحيات باقتك (${params.userTier.toUpperCase()}).`,
  };
}

// =========================================================================
// 5. TASK CONTINUITY STATE MACHINE (DECOMPOSITION, VERIFICATION, RESUME, APPROVAL)
// =========================================================================

export type PersistentTaskStatus =
  | 'draft'
  | 'in_progress'
  | 'awaiting_approval'
  | 'paused'
  | 'completed'
  | 'failed';

export interface PersistentTaskStep {
  index: number;
  titleAr: string;
  descriptionAr: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  requiresApproval: boolean;
  verified: boolean;
  output: string | null;
  modelUsed: string | null;
  error: string | null;
  completedAtIso: string | null;
}

const SENSITIVE_ACTION_REGEX =
  /(حذف|مسح|إزالة نهائية|نشر على الإنتاج|تعديل قاعدة البيانات|تغيير الصلاحيات|دفع مالي|إرسال جماعي|delete|drop table|truncate|production deploy|billing|irreversible|overwrite database|revoke)/i;

export function detectSensitiveTaskOperation(text: string): {
  isSensitive: boolean;
  reasonAr: string | null;
} {
  if (SENSITIVE_ACTION_REGEX.test(text || '')) {
    return {
      isSensitive: true,
      reasonAr: 'تتضمن هذه المهمة إجراءً حساساً أو غير قابل للتراجع ويتطلب موافقتك الصريحة قبل التنفيذ.',
    };
  }
  return { isSensitive: false, reasonAr: null };
}

export function decomposeComplexTaskSteps(params: {
  goal: string;
  language?: 'ar' | 'en';
}): { steps: PersistentTaskStep[]; requiresApproval: boolean; approvalReasonAr: string | null } {
  const goal = (params.goal || '').trim();
  const sensitivity = detectSensitiveTaskOperation(goal);
  const isEn = params.language === 'en';

  const baseSteps: Array<{ titleAr: string; descriptionAr: string; sensitive?: boolean }> = [
    {
      titleAr: isEn ? 'Analyze Goal & Constraints' : 'تحليل الهدف والمتطلبات والسياق',
      descriptionAr: isEn
        ? 'Extract exact requirements, constraints, and dependencies from user goal and memory.'
        : 'استخلاص المتطلبات الدقيقة والقيود والمعلومات المرتبطة من السياق والذاكرة.',
    },
    {
      titleAr: isEn ? 'Design Execution Plan' : 'تصميم الخطة والهيكلة العملية',
      descriptionAr: isEn
        ? 'Structure concrete deliverables, milestones, and edge cases.'
        : 'بناء خطة تنفيذ واضحة تحدد المخرجات والحلول التقنية أو العملية.',
    },
    {
      titleAr: isEn ? 'Execute Core Deliverable' : 'تنفيذ المخرج الأساسي',
      descriptionAr: isEn
        ? 'Produce the primary solution, code, or structured output accurately.'
        : 'إنتاج الحل الأساسي أو الكود أو المحتوى المطلوب بدقة عملية.',
      sensitive: sensitivity.isSensitive,
    },
    {
      titleAr: isEn ? 'Quality & Completeness Verification' : 'التحقق النهائي ومراجعة الجودة',
      descriptionAr: isEn
        ? 'Audit consistency, verify every requirement, and assemble final deliverable.'
        : 'فحص الاتساق، التحقق من اكتمال المتطلبات، وتجميع النتيجة النهائية الجاهزة.',
    },
  ];

  return {
    steps: baseSteps.map((s, index) => ({
      index,
      titleAr: s.titleAr,
      descriptionAr: s.descriptionAr,
      status: 'pending',
      requiresApproval: Boolean(s.sensitive),
      verified: false,
      output: null,
      modelUsed: null,
      error: null,
      completedAtIso: null,
    })),
    requiresApproval: sensitivity.isSensitive,
    approvalReasonAr: sensitivity.reasonAr,
  };
}

/**
 * Finds the next uncompleted step index while guaranteeing already-completed & verified steps
 * are NEVER re-executed upon resume!
 */
export function computeNextResumableStep(steps: PersistentTaskStep[]): {
  nextStepIndex: number | null;
  completedCount: number;
  totalCount: number;
  allCompleted: boolean;
  blockedByApproval: boolean;
} {
  const totalCount = steps.length;
  const completedCount = steps.filter((s) => s.status === 'completed' && s.verified).length;
  const next = steps.find((s) => !(s.status === 'completed' && s.verified));

  if (!next) {
    return {
      nextStepIndex: null,
      completedCount,
      totalCount,
      allCompleted: totalCount > 0,
      blockedByApproval: false,
    };
  }

  return {
    nextStepIndex: next.index,
    completedCount,
    totalCount,
    allCompleted: false,
    blockedByApproval: next.requiresApproval,
  };
}

// =========================================================================
// 6. PRIVACY-SAFE SELF-IMPROVEMENT PERFORMANCE ANALYZER
// =========================================================================

export interface AggregatedModelMetric {
  modelName: string;
  totalRequests: number;
  errorCount: number;
  avgLatencyMs: number;
}

export interface AggregatedToolMetric {
  toolSlug: string;
  totalRequests: number;
  errorCount: number;
  avgLatencyMs: number;
}

export interface ImprovementProposalDraft {
  fingerprint: string;
  category: 'slow_model' | 'recurring_error' | 'unstable_workflow' | 'routing_optimization';
  severity: 'low' | 'medium' | 'high';
  titleAr: string;
  diagnosisAr: string;
  proposedActionAr: string;
  affectedTarget: string;
  autoApplyForbidden: true;
  metrics: Record<string, number | string>;
}

/**
 * Generates strictly privacy-preserving, testable engineering suggestions from aggregated telemetry.
 * NEVER modifies production code, DB schemas, API keys, billing, or security settings automatically.
 */
export function analyzePlatformPerformanceForImprovements(params: {
  models: AggregatedModelMetric[];
  tools: AggregatedToolMetric[];
  failedTasksCount: number;
  totalTasksCount: number;
}): ImprovementProposalDraft[] {
  const proposals: ImprovementProposalDraft[] = [];

  for (const m of params.models) {
    if (m.totalRequests < 3) continue;
    const errorRate = Math.round((m.errorCount / m.totalRequests) * 100);

    if (m.avgLatencyMs >= 4500) {
      proposals.push({
        fingerprint: `slow_model:${m.modelName}`,
        category: 'slow_model',
        severity: m.avgLatencyMs >= 8000 ? 'high' : 'medium',
        titleAr: `بطء ملحوظ في استجابة النموذج ${m.modelName}`,
        diagnosisAr: `متوسط زمن استجابة النموذج بلغ ${m.avgLatencyMs} مللي ثانية عبر ${m.totalRequests} طلب.`,
        proposedActionAr: `يُقترح خفض أولوية النموذج ${m.modelName} في الوضع السريع (Flash) وتوجيه الطلبات القصيرة إلى نماذج أسرع، ثم اختبار زمن الاستجابة قبل الاعتماد.`,
        affectedTarget: m.modelName,
        autoApplyForbidden: true,
        metrics: { avgLatencyMs: m.avgLatencyMs, totalRequests: m.totalRequests, errorRate },
      });
    }

    if (errorRate >= 15 && m.errorCount >= 2) {
      proposals.push({
        fingerprint: `recurring_error:model:${m.modelName}`,
        category: 'recurring_error',
        severity: errorRate >= 35 ? 'high' : 'medium',
        titleAr: `تكرار أخطاء المزود في النموذج ${m.modelName} (${errorRate}%)`,
        diagnosisAr: `سُجّل ${m.errorCount} خطأ من أصل ${m.totalRequests} طلب (نسبة فشل ${errorRate}%).`,
        proposedActionAr: `يُقترح مراجعة حدود الحصة وفترة التهدئة (Cooldown) لهذا النموذج والتحقق من التحويل التلقائي البديل عبر اختبار انحدار.`,
        affectedTarget: m.modelName,
        autoApplyForbidden: true,
        metrics: { errorCount: m.errorCount, totalRequests: m.totalRequests, errorRate },
      });
    }
  }

  for (const t of params.tools) {
    if (t.totalRequests < 3) continue;
    const errorRate = Math.round((t.errorCount / t.totalRequests) * 100);
    if (errorRate >= 18 && t.errorCount >= 2) {
      proposals.push({
        fingerprint: `unstable_workflow:tool:${t.toolSlug}`,
        category: 'unstable_workflow',
        severity: errorRate >= 40 ? 'high' : 'medium',
        titleAr: `عدم استقرار في سير عمل الأداة ${t.toolSlug} (${errorRate}% أخطاء)`,
        diagnosisAr: `تعطّل ${t.errorCount} طلب من أصل ${t.totalRequests} في المسار ${t.toolSlug}.`,
        proposedActionAr: `يُقترح فحص معالجة المهلة الزمنية وصيغ الإدخال في الأداة ${t.toolSlug} وتشغيل اختبارات الانحدار قبل أي تعديل يدوي.`,
        affectedTarget: t.toolSlug,
        autoApplyForbidden: true,
        metrics: { errorCount: t.errorCount, totalRequests: t.totalRequests, errorRate, avgLatencyMs: t.avgLatencyMs },
      });
    }
  }

  if (params.totalTasksCount >= 3 && params.failedTasksCount / params.totalTasksCount >= 0.25) {
    const failPct = Math.round((params.failedTasksCount / params.totalTasksCount) * 100);
    proposals.push({
      fingerprint: 'unstable_workflow:persistent_tasks',
      category: 'unstable_workflow',
      severity: 'medium',
      titleAr: `ارتفاع نسبة تعثّر المهام الممتدة (${failPct}%)`,
      diagnosisAr: `تعثّرت ${params.failedTasksCount} مهمة من أصل ${params.totalTasksCount} مهمة مستمرة.`,
      proposedActionAr: 'يُقترح مراجعة حجم تقسيم الخطوات وإضافة مهلة أطول للخطوات المعقدة والتحقق عبر اختبارات الاستكمال.',
      affectedTarget: 'persistent_tasks',
      autoApplyForbidden: true,
      metrics: { failedTasksCount: params.failedTasksCount, totalTasksCount: params.totalTasksCount, failPct },
    });
  }

  return proposals;
}
