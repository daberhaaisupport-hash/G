/**
 * DABERHA AI — AI Browser Engine
 * Provides live web search, SSRF-protected public page inspection with structured
 * HTML table/date/link extraction, multi-URL comparison with timestamps, and explicit
 * user approval gating before performing external URL fetch actions.
 */

import { validatePublicResearchUrl } from '../../utils/projectMasterLogic.ts';
import {
  extractStructuredWebPage,
  type ExtractedWebPage,
} from '../../utils/superPlatformLogic.ts';
import { executeFreeMultiEngineText } from '../freeEngineHub.ts';
import { runSmartResearch, type ResearchSource } from '../smartResearch.ts';

export interface AiBrowserSearchResult {
  query: string;
  searchedAtIso: string;
  liveSearchUsed: boolean;
  searchProvider: string;
  statusNoticeAr: string;
  summaryMarkdown: string;
  sources: ResearchSource[];
  model: string;
  durationMs: number;
}

export interface AiBrowserInspectResult {
  page: ExtractedWebPage;
  analysisMarkdown: string;
  engineUsed: string;
  modelUsed: string;
  durationMs: number;
}

export interface AiBrowserCompareResult {
  goal: string;
  comparedAtIso: string;
  pages: Array<{
    url: string;
    ok: boolean;
    title?: string;
    publishedDate?: string | null;
    fetchedAtIso?: string;
    tablesCount?: number;
    error?: string;
  }>;
  comparisonMarkdown: string;
  engineUsed: string;
  modelUsed: string;
  durationMs: number;
}

async function fetchPublicHtmlSafely(rawUrl: string, signal?: AbortSignal): Promise<ExtractedWebPage> {
  const checked = validatePublicResearchUrl(rawUrl);
  if (!checked.ok) {
    const err = new Error(checked.error) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), 12_000);

  try {
    let currentUrl = checked.url;
    let res: Response | null = null;
    const MAX_REDIRECTS = 3;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'DaberhaAI-Browser/2026 (+https://daberha-ai.ai.studio)',
          Accept: 'text/html, application/xhtml+xml, text/plain, application/json;q=0.9',
        },
        signal: controller.signal,
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) break;
        if (hop === MAX_REDIRECTS) {
          const err = new Error('تجاوز الرابط الحد الأقصى المسموح به لعمليات إعادة التوجيه.') as Error & {
            statusCode?: number;
          };
          err.statusCode = 400;
          throw err;
        }
        let resolvedNext: string;
        try {
          resolvedNext = new URL(location, currentUrl).toString();
        } catch {
          const err = new Error('رابط إعادة التوجيه غير صالح.') as Error & { statusCode?: number };
          err.statusCode = 400;
          throw err;
        }
        const hopCheck = validatePublicResearchUrl(resolvedNext);
        if (!hopCheck.ok) {
          const err = new Error('تم حظر إعادة توجيه الرابط إلى عنوان داخلي أو خاص غير آمن.') as Error & {
            statusCode?: number;
          };
          err.statusCode = 400;
          throw err;
        }
        currentUrl = hopCheck.url;
        continue;
      }
      break;
    }

    if (!res || !res.ok) {
      const err = new Error(`تعذّر فتح الصفحة المطلوبة (HTTP ${res?.status ?? 502}).`) as Error & {
        statusCode?: number;
      };
      err.statusCode = 502;
      throw err;
    }

    const html = (await res.text()).slice(0, 200_000);
    const extracted = extractStructuredWebPage(html, res.url || checked.url, new Date().toISOString());
    if (!extracted.cleanText && extracted.tables.length === 0) {
      const err = new Error('لم يتم العثور على محتوى نصي أو جداول قابلة للقراءة داخل الصفحة.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 422;
      throw err;
    }
    return extracted;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

export async function browserWebSearch(params: {
  query: string;
  depth?: 'quick' | 'deep';
  language?: 'ar' | 'en';
  signal?: AbortSignal;
}): Promise<AiBrowserSearchResult> {
  const res = await runSmartResearch({
    query: params.query,
    depth: params.depth || 'deep',
    language: params.language || 'ar',
    signal: params.signal,
  });

  return {
    query: res.query,
    searchedAtIso: new Date().toISOString(),
    liveSearchUsed: res.liveSearchUsed,
    searchProvider: res.searchProvider,
    statusNoticeAr: res.statusNoticeAr,
    summaryMarkdown: res.summaryMarkdown,
    sources: res.sources,
    model: res.model,
    durationMs: res.durationMs,
  };
}

export async function browserInspectUrl(params: {
  url: string;
  question?: string;
  userApproved: boolean;
  language?: 'ar' | 'en';
  signal?: AbortSignal;
}): Promise<AiBrowserInspectResult> {
  if (!params.userApproved) {
    const err = new Error(
      'يتطلب متصفح DABERHA AI موافقتك الصريحة قبل الاتصال بأي رابط خارجي وقراءة محتواه.'
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 400;
    err.code = 'USER_APPROVAL_REQUIRED';
    throw err;
  }

  const started = Date.now();
  const page = await fetchPublicHtmlSafely(params.url, params.signal);
  const langRule =
    params.language === 'en'
      ? 'Write the analysis in concise, clear English.'
      : 'اكتب التحليل باللغة العربية الاحترافية المنظمة.';

  const tablesSummary = page.tables
    .slice(0, 3)
    .map(
      (t, idx) =>
        `جدول ${idx + 1}: الأعمدة [${t.headers.join(' | ')}] (${t.rows.length} صفوف)\n` +
        t.rows
          .slice(0, 8)
          .map((r) => r.join(' | '))
          .join('\n')
    )
    .join('\n\n');

  const analysis = await executeFreeMultiEngineText({
    prompt: `الرابط: ${page.url}
العنوان: ${page.title}
تاريخ النشر المكتشف: ${page.publishedDate || 'غير مذكور في الصفحة'}
وقت الجلب: ${page.fetchedAtIso}
سؤال المستخدم: ${params.question?.trim() || 'تلخيص شامل واستخراج أهم البيانات والنقاط'}

${tablesSummary ? `الجداول المستخرجة:\n${tablesSummary}\n\n` : ''}النص المستخرج من الصفحة:
${page.cleanText.slice(0, 12_000)}`,
    systemInstruction: `أنت متصفح ذكاء اصطناعي (AI Browser) في DABERHA AI. حلّل محتوى الصفحة الفعلية المرفقة فقط دون اختلاق أي معلومة. ${langRule}
قدّم:
1. ملخص تنفيذي دقيق
2. أبرز الحقائق والأرقام والجداول المستخرجة
3. ملاحظات حول حداثة المصدر والتاريخ
4. توصية عملية للمستخدم`,
    mode: 'pro',
    toolSlug: 'ai-browser-inspect',
    timeoutMs: 28_000,
    signal: params.signal,
  });

  return {
    page,
    analysisMarkdown: analysis.text,
    engineUsed: analysis.engineUsed,
    modelUsed: analysis.actualModelId,
    durationMs: Date.now() - started,
  };
}

export async function browserCompareUrls(params: {
  urls: string[];
  goal?: string;
  userApproved: boolean;
  language?: 'ar' | 'en';
  signal?: AbortSignal;
}): Promise<AiBrowserCompareResult> {
  if (!params.userApproved) {
    const err = new Error(
      'يتطلب متصفح DABERHA AI موافقتك الصريحة قبل جلب ومقارنة الروابط الخارجية.'
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 400;
    err.code = 'USER_APPROVAL_REQUIRED';
    throw err;
  }

  const cleanUrls = Array.from(
    new Set(params.urls.map((u) => u.trim()).filter(Boolean))
  ).slice(0, 3);

  if (cleanUrls.length < 2) {
    const err = new Error('أدخل رابطين عامين على الأقل (بحد أقصى 3 روابط) لإجراء المقارنة.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const started = Date.now();
  const settled = await Promise.allSettled(
    cleanUrls.map((u) => fetchPublicHtmlSafely(u, params.signal))
  );

  const pagesMeta: AiBrowserCompareResult['pages'] = [];
  const validPages: ExtractedWebPage[] = [];

  settled.forEach((item, idx) => {
    const url = cleanUrls[idx];
    if (item.status === 'fulfilled') {
      validPages.push(item.value);
      pagesMeta.push({
        url: item.value.url,
        ok: true,
        title: item.value.title,
        publishedDate: item.value.publishedDate,
        fetchedAtIso: item.value.fetchedAtIso,
        tablesCount: item.value.tables.length,
      });
    } else {
      pagesMeta.push({
        url,
        ok: false,
        error: item.reason instanceof Error ? item.reason.message : 'تعذّر قراءة الرابط.',
      });
    }
  });

  if (validPages.length === 0) {
    const err = new Error('تعذّر جلب أي من الروابط المدخلة. تأكد من أنها روابط عامة صالحة.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 502;
    throw err;
  }

  const langRule =
    params.language === 'en'
      ? 'Write the comparison in clear English with a Markdown comparison table.'
      : 'اكتب المقارنة باللغة العربية الاحترافية مع جدول مقارنة Markdown واضح وذكر المصادر.';

  const corpus = validPages
    .map(
      (p, i) =>
        `=== مصدر [${i + 1}] ===\nالرابط: ${p.url}\nالعنوان: ${p.title}\nالتاريخ: ${p.publishedDate || 'غير محدد'}\nالجداول: ${p.tables.length}\nالمحتوى:\n${p.cleanText.slice(0, 4_500)}`
    )
    .join('\n\n');

  const goalText = params.goal?.trim() || 'مقارنة شاملة لأهم المعلومات والفروقات والموثوقية';
  const synthesis = await executeFreeMultiEngineText({
    prompt: `هدف المقارنة: ${goalText}\n\n${corpus}`,
    systemInstruction: `أنت محلل مصادر ومقارن في متصفح DABERHA AI. قارن بين المصادر الفعلية المرفقة فقط واذكر أرقامها [1]، [2]، [3] وتواريخها دون اختلاق. ${langRule}`,
    mode: 'pro',
    toolSlug: 'ai-browser-compare',
    timeoutMs: 32_000,
    signal: params.signal,
  });

  return {
    goal: goalText,
    comparedAtIso: new Date().toISOString(),
    pages: pagesMeta,
    comparisonMarkdown: synthesis.text,
    engineUsed: synthesis.engineUsed,
    modelUsed: synthesis.actualModelId,
    durationMs: Date.now() - started,
  };
}
