/**
 * DABERHA AI — Next Generation Super Platform 2026
 * Pure deterministic domain logic (zero DB/network/framework dependencies).
 * Fully unit-tested via node:test in superPlatformLogic.test.ts.
 */

export type SuperAgentModeId =
  | 'quick'
  | 'smart'
  | 'deep_research'
  | 'professional'
  | 'autonomous';

export type MultiAgentRoleId =
  | 'research'
  | 'planning'
  | 'coding'
  | 'creative'
  | 'data'
  | 'review'
  | 'security'
  | 'final_judge';

export interface SuperAgentModeSpec {
  id: SuperAgentModeId;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  maxStages: number;
  allowWebResearch: boolean;
  runQualityReview: boolean;
  runFinalJudge: boolean;
  allowParallelWaves: boolean;
  defaultAgents: MultiAgentRoleId[];
}

export const SUPER_AGENT_MODES: readonly SuperAgentModeSpec[] = [
  {
    id: 'quick',
    nameAr: 'مهمة سريعة (Quick Task)',
    nameEn: 'Quick Task',
    descriptionAr: 'تحليل مباشر وتنفيذ سريع للطلبات الواضحة بأقل زمن استجابة ممكن.',
    descriptionEn: 'Direct analysis and rapid execution for straightforward goals.',
    maxStages: 1,
    allowWebResearch: false,
    runQualityReview: false,
    runFinalJudge: false,
    allowParallelWaves: false,
    defaultAgents: ['planning'],
  },
  {
    id: 'smart',
    nameAr: 'مهمة ذكية (Smart Task)',
    nameEn: 'Smart Task',
    descriptionAr: 'تخطيط تلقائي وتنفيذ متوازن مع مراجعة جودة قبل التسليم.',
    descriptionEn: 'Automatic planning, balanced execution, and pre-delivery review.',
    maxStages: 3,
    allowWebResearch: false,
    runQualityReview: true,
    runFinalJudge: false,
    allowParallelWaves: true,
    defaultAgents: ['planning', 'data', 'review'],
  },
  {
    id: 'deep_research',
    nameAr: 'بحث عميق (Deep Research)',
    nameEn: 'Deep Research',
    descriptionAr: 'بحث حي في الويب ومقارنة المصادر الموثقة بالروابط والتواريخ ثم التدقيق النهائي.',
    descriptionEn: 'Live web research, source comparison with citations, and rigorous review.',
    maxStages: 4,
    allowWebResearch: true,
    runQualityReview: true,
    runFinalJudge: true,
    allowParallelWaves: true,
    defaultAgents: ['research', 'data', 'review', 'final_judge'],
  },
  {
    id: 'professional',
    nameAr: 'تنفيذ احترافي (Professional Execution)',
    nameEn: 'Professional Execution',
    descriptionAr: 'تنسيق متكامل بين الوكلاء المتخصصين مع فحص الأمان وتقييم المحكّم النهائي.',
    descriptionEn: 'Coordinated multi-agent production with security audit and final judging.',
    maxStages: 5,
    allowWebResearch: true,
    runQualityReview: true,
    runFinalJudge: true,
    allowParallelWaves: true,
    defaultAgents: ['planning', 'research', 'coding', 'security', 'review', 'final_judge'],
  },
  {
    id: 'autonomous',
    nameAr: 'وكيل مستقل (Autonomous Agent)',
    nameEn: 'Autonomous Agent',
    descriptionAr: 'تقسيم كامل للهدف إلى خطة متعددة المراحل مع تنفيذ موازٍ للوكلاء وحفظ الحالة للاستكمال.',
    descriptionEn: 'Full goal decomposition, parallel specialist waves, retry recovery, and resumable state.',
    maxStages: 6,
    allowWebResearch: true,
    runQualityReview: true,
    runFinalJudge: true,
    allowParallelWaves: true,
    defaultAgents: ['planning', 'research', 'data', 'creative', 'review', 'security', 'final_judge'],
  },
] as const;

export interface MultiAgentSpec {
  id: MultiAgentRoleId;
  nameAr: string;
  nameEn: string;
  specialtyAr: string;
  wave: 1 | 2 | 3; // 1 = discovery/planning, 2 = parallel specialists, 3 = verification/judging
  preferredMode: 'flash' | 'pro' | 'coding' | 'ultra';
}

export const MULTI_AGENT_ROSTER: readonly MultiAgentSpec[] = [
  {
    id: 'planning',
    nameAr: 'وكيل التخطيط',
    nameEn: 'Planning Agent',
    specialtyAr: 'تحليل الهدف وبناء خطة تنفيذ مرحلية وتوزيع الأدوار.',
    wave: 1,
    preferredMode: 'pro',
  },
  {
    id: 'research',
    nameAr: 'وكيل البحث',
    nameEn: 'Research Agent',
    specialtyAr: 'البحث وجمع الحقائق والمصادر الموثقة ومقارنتها.',
    wave: 1,
    preferredMode: 'pro',
  },
  {
    id: 'coding',
    nameAr: 'وكيل البرمجة',
    nameEn: 'Coding Agent',
    specialtyAr: 'تصميم البنية البرمجية وكتابة الشيفرة والاختبارات.',
    wave: 2,
    preferredMode: 'coding',
  },
  {
    id: 'creative',
    nameAr: 'وكيل الإبداع والتصميم',
    nameEn: 'Creative Agent',
    specialtyAr: 'كتابة المحتوى الإبداعي، السيناريوهات، والهوية التسويقية.',
    wave: 2,
    preferredMode: 'pro',
  },
  {
    id: 'data',
    nameAr: 'وكيل تحليل البيانات',
    nameEn: 'Data Agent',
    specialtyAr: 'استخلاص المؤشرات والجداول والمقارنات الكمية.',
    wave: 2,
    preferredMode: 'pro',
  },
  {
    id: 'review',
    nameAr: 'وكيل المراجعة والجودة',
    nameEn: 'Review Agent',
    specialtyAr: 'اكتشاف التناقضات والأخطاء والتحقق من اكتمال المخرجات.',
    wave: 3,
    preferredMode: 'pro',
  },
  {
    id: 'security',
    nameAr: 'وكيل فحص الأمان',
    nameEn: 'Security Agent',
    specialtyAr: 'مراجعة المخاطر الأمنية وحماية البيانات والمدخلات.',
    wave: 3,
    preferredMode: 'coding',
  },
  {
    id: 'final_judge',
    nameAr: 'المحكّم النهائي',
    nameEn: 'Final Judge',
    specialtyAr: 'دمج مخرجات الفريق وتقييم النتيجة النهائية وإصدار النسخة المعتمدة.',
    wave: 3,
    preferredMode: 'ultra',
  },
] as const;

export function getSuperAgentModeSpec(mode?: string | null): SuperAgentModeSpec {
  const found = SUPER_AGENT_MODES.find((m) => m.id === mode);
  return found || SUPER_AGENT_MODES[1]; // default 'smart'
}

/**
 * Deduplicates requested agents and groups them into deterministic parallel waves:
 * Wave 1 (discovery/planning) -> Wave 2 (independent parallel specialists) -> Wave 3 (review/security) -> Final Judge.
 */
export function buildNonDuplicateAgentWaves(params: {
  mode: SuperAgentModeId;
  requestedAgents?: MultiAgentRoleId[];
  goal: string;
}): MultiAgentRoleId[][] {
  const spec = getSuperAgentModeSpec(params.mode);
  const validSet = new Set<MultiAgentRoleId>(MULTI_AGENT_ROSTER.map((a) => a.id));

  let selected: MultiAgentRoleId[] = [];
  if (params.requestedAgents && params.requestedAgents.length > 0) {
    selected = Array.from(new Set(params.requestedAgents.filter((a) => validSet.has(a))));
  } else {
    selected = [...spec.defaultAgents];
    const lowerGoal = params.goal.toLowerCase();
    const needsCoding = /(كود|برمج|تطبيق|موقع|react|typescript|python|api|sql|bug|code|app|sandbox)/i.test(lowerGoal);
    const needsCreative = /(إعلان|تسويق|محتوى|سيناريو|فيديو|رييلز|تصميم|شعار|storyboard|reel|script|ad)/i.test(lowerGoal);
    const needsSecurity = /(أمان|ثغر|حماية|تشفير|otp|auth|security|audit|xss|sql injection)/i.test(lowerGoal);
    const needsData = /(بيانات|جدول|إحصاء|تحليل|مقارنة|excel|csv|kpi|metrics|data)/i.test(lowerGoal);

    if (params.mode !== 'quick') {
      if (needsCoding && !selected.includes('coding')) selected.push('coding');
      if (needsCreative && !selected.includes('creative')) selected.push('creative');
      if (needsSecurity && !selected.includes('security')) selected.push('security');
      if (needsData && !selected.includes('data')) selected.push('data');
    }
  }

  // Enforce strict deduplication and stage cap per mode
  const unique = Array.from(new Set(selected));
  const wave1 = unique.filter((id) => id === 'planning' || id === 'research');
  const wave2 = unique.filter((id) => id === 'coding' || id === 'creative' || id === 'data');
  const wave3Audit = unique.filter((id) => id === 'review' || id === 'security');
  const wave4Judge = unique.filter((id) => id === 'final_judge');

  const waves: MultiAgentRoleId[][] = [];
  if (wave1.length > 0) waves.push(wave1);
  if (wave2.length > 0) waves.push(wave2);
  if (wave3Audit.length > 0) waves.push(wave3Audit);
  if (wave4Judge.length > 0) waves.push(wave4Judge);

  if (waves.length === 0) {
    return [['planning']];
  }
  return waves;
}

// =========================================================================
// SMART MEMORY PRIVACY & SENSITIVE DATA BLOCKER + RELEVANCE RETRIEVAL
// =========================================================================

export interface SensitiveCheckResult {
  blocked: boolean;
  reasonAr?: string;
}

export function detectSensitiveMemoryContent(text: string): SensitiveCheckResult {
  const input = String(text || '');
  if (/(AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9_-]{16,}|re_[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,})/i.test(input)) {
    return {
      blocked: true,
      reasonAr: 'ممنوع حفظ مفاتيح API أو رموز الوصول السرية داخل الذاكرة الدائمة لحماية حسابك.',
    };
  }
  if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i.test(input)) {
    return {
      blocked: true,
      reasonAr: 'ممنوع حفظ المفاتيح الخاصة أو الشهادات الأمنية داخل الذاكرة الدائمة.',
    };
  }
  if (/(?:كلمة\s*(?:المرور|السر)|password|passwd|app\s*password|smtp_pass)\s*[:=：]\s*\S+/i.test(input)) {
    return {
      blocked: true,
      reasonAr: 'ممنوع حفظ كلمات المرور داخل الذاكرة الدائمة لحماية أمان حسابك.',
    };
  }
  if (/(?:رمز\s*(?:التحقق|otp)|otp\s*(?:code)?|verification\s*code)\s*[:=：]?\s*\d{6}\b/i.test(input)) {
    return {
      blocked: true,
      reasonAr: 'ممنوع حفظ رموز التحقق (OTP) داخل الذاكرة الدائمة.',
    };
  }
  if (/\b(?:\d[ -]*?){13,16}\b/.test(input) && /(بطاقة|visa|mastercard|card|cvv|قي\s*كارد)/i.test(input)) {
    return {
      blocked: true,
      reasonAr: 'ممنوع حفظ أرقام البطاقات البنكية أو رموز CVV داخل الذاكرة الدائمة.',
    };
  }
  return { blocked: false };
}

export interface MemoryItemLike {
  id: number;
  title: string;
  content: string;
  category: string;
  scope: string;
  updatedAt?: string | Date;
}

export function rankRelevantMemories<T extends MemoryItemLike>(
  query: string,
  memories: T[],
  limit = 6
): T[] {
  if (!memories.length) return [];
  const tokens = String(query || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const scored = memories.map((m, idx) => {
    const hay = `${m.title} ${m.content} ${m.category}`.toLowerCase();
    let score = m.category === 'preference' ? 3 : 0;
    for (const t of tokens) {
      if (hay.includes(t)) score += 2;
    }
    // Slight recency preference
    score += Math.max(0, 1 - idx * 0.05);
    return { item: m, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, limit)).map((s) => s.item);
}

// =========================================================================
// AI BROWSER STRUCTURED HTML CONTENT, DATE & TABLE EXTRACTOR
// =========================================================================

export interface ExtractedWebTable {
  headers: string[];
  rows: string[][];
}

export interface ExtractedWebPage {
  url: string;
  title: string;
  description: string;
  publishedDate: string | null;
  fetchedAtIso: string;
  cleanText: string;
  tables: ExtractedWebTable[];
  links: Array<{ text: string; url: string }>;
}

function decodeHtmlBasic(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractStructuredWebPage(
  html: string,
  pageUrl: string,
  nowIso = new Date().toISOString()
): ExtractedWebPage {
  const safeHtml = String(html || '').slice(0, 200_000);
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(safeHtml);
  let fallbackHost = pageUrl;
  try {
    fallbackHost = new URL(pageUrl).hostname;
  } catch {
    // keep raw
  }
  const title = decodeHtmlBasic(titleMatch?.[1] || '') || fallbackHost;

  const descMatch =
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i.exec(safeHtml) ||
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i.exec(safeHtml);
  const description = decodeHtmlBasic(descMatch?.[1] || '').slice(0, 400);

  const dateMatch =
    /<meta[^>]+(?:property|name)=["'](?:article:published_time|article:modified_time|date|pubdate|og:updated_time)["'][^>]+content=["']([^"']+)["']/i.exec(
      safeHtml
    ) || /<time[^>]+datetime=["']([^"']+)["']/i.exec(safeHtml);
  const publishedDate = dateMatch?.[1]?.trim() || null;

  // Extract structured HTML tables (up to 5 tables, 25 rows each)
  const tables: ExtractedWebTable[] = [];
  const tableMatches = safeHtml.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi);
  for (const tm of tableMatches) {
    if (tables.length >= 5) break;
    const tableBody = tm[1];
    const trMatches = Array.from(tableBody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi));
    const parsedRows: string[][] = [];
    let headers: string[] = [];

    for (const tr of trMatches) {
      if (parsedRows.length >= 25) break;
      const thCells = Array.from(tr[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)).map((c) =>
        decodeHtmlBasic(c[1].replace(/<[^>]+>/g, ' '))
      );
      if (thCells.length > 0 && headers.length === 0) {
        headers = thCells;
        continue;
      }
      const tdCells = Array.from(tr[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)).map((c) =>
        decodeHtmlBasic(c[1].replace(/<[^>]+>/g, ' '))
      );
      if (tdCells.some((c) => c.length > 0)) {
        parsedRows.push(tdCells);
      }
    }

    if (headers.length > 0 || parsedRows.length > 0) {
      if (headers.length === 0 && parsedRows.length > 0) {
        headers = parsedRows.shift() || [];
      }
      tables.push({ headers, rows: parsedRows });
    }
  }

  // Extract clean public links (up to 15)
  const links: Array<{ text: string; url: string }> = [];
  const seenLinks = new Set<string>();
  const linkMatches = safeHtml.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi);
  for (const lm of linkMatches) {
    if (links.length >= 15) break;
    const rawHref = lm[1].trim();
    const linkText = decodeHtmlBasic(lm[2].replace(/<[^>]+>/g, ' ')).slice(0, 120);
    if (!linkText || rawHref.startsWith('#') || /^(javascript|mailto|tel):/i.test(rawHref)) continue;
    try {
      const resolved = new URL(rawHref, pageUrl).toString();
      if ((resolved.startsWith('https://') || resolved.startsWith('http://')) && !seenLinks.has(resolved)) {
        seenLinks.add(resolved);
        links.push({ text: linkText, url: resolved });
      }
    } catch {
      // skip invalid relative link
    }
  }

  const cleanText = decodeHtmlBasic(
    safeHtml
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).slice(0, 16_000);

  return {
    url: pageUrl,
    title,
    description,
    publishedDate,
    fetchedAtIso: nowIso,
    cleanText,
    tables,
    links,
  };
}

// =========================================================================
// CODING AGENT SANDBOX SAFETY GATE (BLOCKS HOST ESCAPE / DANGEROUS APIs)
// =========================================================================

const FORBIDDEN_SANDBOX_PATTERNS: Array<{ pattern: RegExp; labelAr: string }> = [
  { pattern: /\bprocess\s*\./i, labelAr: 'الوصول إلى كائن process على الخادم ممنوع داخل الـ Sandbox.' },
  { pattern: /\brequire\s*\(\s*['"`](?:fs|child_process|os|net|http|https|dgram|cluster|worker_threads|vm|path)['"`]\s*\)/i, labelAr: 'استيراد وحدات النظام (fs / child_process / net) ممنوع داخل الـ Sandbox.' },
  { pattern: /\bimport\s+[\s\S]*?from\s+['"`](?:node:)?(?:fs|child_process|os|net|http|https|vm|worker_threads)['"`]/i, labelAr: 'استيراد وحدات النظام محظور داخل بيئة التنفيذ المعزولة.' },
  { pattern: /\bchild_process\b|\bexecSync\b|\bspawnSync\b/i, labelAr: 'تنفيذ أوامر نظام التشغيل محظور داخل الـ Sandbox.' },
  { pattern: /\bconstructor\s*\.\s*constructor\b|\b__proto__\b/i, labelAr: 'محاولة تجاوز حدود بيئة الـ Sandbox محظورة.' },
  { pattern: /\bglobalThis\s*\[\s*['"`]process['"`]\s*\]/i, labelAr: 'الوصول غير المباشر إلى process محظور داخل الـ Sandbox.' },
];

export function validateSandboxCodeSafety(code: string): { safe: boolean; reasonAr?: string } {
  const src = String(code || '');
  if (src.length > 60_000) {
    return { safe: false, reasonAr: 'حجم الكود يتجاوز الحد الأقصى المسموح للتنفيذ في الـ Sandbox (60KB).' };
  }
  for (const rule of FORBIDDEN_SANDBOX_PATTERNS) {
    if (rule.pattern.test(src)) {
      return { safe: false, reasonAr: rule.labelAr };
    }
  }
  return { safe: true };
}

// =========================================================================
// MULTIMODAL CAPABILITY VERIFICATION MATRIX
// =========================================================================

export type InputModalityType = 'text' | 'image' | 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'csv' | 'audio' | 'video';

export function checkModalitySupport(params: {
  modality: InputModalityType;
  hasGeminiKey: boolean;
  hasTextEngine: boolean;
}): { supported: boolean; engineNoteAr: string } {
  const { modality, hasGeminiKey, hasTextEngine } = params;
  if (modality === 'text' || modality === 'pdf' || modality === 'docx' || modality === 'xlsx' || modality === 'pptx' || modality === 'csv') {
    return hasTextEngine
      ? {
          supported: true,
          engineNoteAr: 'مدعوم بالكامل عبر الاستخراج الحقيقي للمستندات والمحركات النصية المتصلة.',
        }
      : {
          supported: false,
          engineNoteAr: 'لا يوجد محرك نصي متصل حالياً لمعالجة المستند.',
        };
  }
  if (modality === 'image') {
    return hasGeminiKey
      ? {
          supported: true,
          engineNoteAr: 'مدعوم عبر محرك الرؤية الحاسوبية واستخراج النصوص OCR في DABERHA AI.',
        }
      : {
          supported: false,
          engineNoteAr: 'تحليل الصور وOCR يتطلب تفعيل GEMINI_API_KE بنموذج يدعم الرؤية.',
        };
  }
  if (modality === 'audio') {
    return hasGeminiKey
      ? {
          supported: true,
          engineNoteAr: 'مدعوم عبر محرك فهم وتحويل الصوت إلى نص في DABERHA AI (حتى 10MB).',
        }
      : {
          supported: false,
          engineNoteAr: 'تحليل التسجيلات الصوتية يتطلب تفعيل GEMINI_API_KE على الخادم.',
        };
  }
  if (modality === 'video') {
    return hasGeminiKey
      ? {
          supported: true,
          engineNoteAr: 'مدعوم لمقاطع الفيديو القصيرة (حتى 12MB) عبر محرك الوسائط المتعددة في DABERHA AI.',
        }
      : {
          supported: false,
          engineNoteAr: 'تلخيص وتحليل الفيديو يتطلب تفعيل GEMINI_API_KE بنموذج وسائط متعددة.',
        };
  }
  return { supported: false, engineNoteAr: 'نوع المدخل غير مدعوم.' };
}

// =========================================================================
// CREATIVE STUDIO SRT GENERATOR & PLATFORM SPECS
// =========================================================================

export interface SrtCueInput {
  startSeconds: number;
  endSeconds: number;
  text: string;
}

function formatSrtTimestamp(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function generateSrtSubtitles(cues: SrtCueInput[]): string {
  return cues
    .filter((c) => c.text && c.text.trim().length > 0)
    .map((cue, idx) => {
      const start = formatSrtTimestamp(cue.startSeconds);
      const end = formatSrtTimestamp(Math.max(cue.startSeconds + 0.5, cue.endSeconds));
      return `${idx + 1}\n${start} --> ${end}\n${cue.text.trim()}`;
    })
    .join('\n\n');
}

export const CREATIVE_PLATFORM_FORMATS = [
  { id: 'reels', labelAr: 'Instagram Reels / TikTok / Shorts', ratio: '9:16', dimensions: '1080×1920' },
  { id: 'youtube', labelAr: 'YouTube فيديو أفقي', ratio: '16:9', dimensions: '1920×1080' },
  { id: 'instagram_post', labelAr: 'منشور Instagram / Facebook مربع', ratio: '1:1', dimensions: '1080×1080' },
  { id: 'instagram_portrait', labelAr: 'بوستر / كاروسيل عمودي', ratio: '4:5', dimensions: '1080×1350' },
  { id: 'linkedin_x', labelAr: 'بطاقة LinkedIn / X', ratio: '16:9', dimensions: '1200×675' },
] as const;
