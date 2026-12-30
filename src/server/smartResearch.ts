/**
 * DABERHA AI 5.0 – Smart Research Engine
 * Performs real web search via:
 *  1) Gemini Google Search Grounding (tools: [{ googleSearch: {} }])
 *  2) Optional Tavily Search API when TAVILY_API_KEY is configured
 *  3) SSRF-safe public URL fetcher when the user submits a URL to analyze
 * Strictly returns ONLY real verified citations/links and separates confirmed facts from inferences.
 */

import { validatePublicResearchUrl } from '../utils/projectMasterLogic.ts';
import { recordAiDiagnostic } from './aiMonitor.ts';
import { getGeminiClient, isGeminiConfigured } from './gemini.ts';
import { runModelCenterText, type ModelCenterProviderChoice } from './modelCenter.ts';

export interface ResearchSource {
  title: string;
  url: string;
  snippet?: string;
  origin: 'google_search' | 'tavily' | 'fetched_url';
}

export interface SmartResearchResult {
  query: string;
  liveSearchUsed: boolean;
  searchProvider: 'google_search_grounding' | 'tavily' | 'url_fetch' | 'model_knowledge_only';
  statusNoticeAr: string;
  summaryMarkdown: string;
  sources: ResearchSource[];
  searchQueries: string[];
  model: string;
  durationMs: number;
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchPublicUrlContent(rawUrl: string, signal?: AbortSignal): Promise<{
  title: string;
  url: string;
  text: string;
}> {
  const checked = validatePublicResearchUrl(rawUrl);
  if (!checked.ok) {
    throw new Error(checked.error);
  }

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), 12_000);

  try {
    const res = await fetch(checked.url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'DaberhaAI-SmartResearch/5.0 (+https://daberha-ai.ai.studio)',
        Accept: 'text/html, text/plain, application/json;q=0.8',
      },
      signal: controller.signal,
    });

    // Re-validate final redirected URL against SSRF rules
    if (res.url) {
      const finalCheck = validatePublicResearchUrl(res.url);
      if (!finalCheck.ok) {
        throw new Error('تم حظر إعادة توجيه الرابط إلى عنوان داخلي غير آمن.');
      }
    }

    if (!res.ok) {
      throw new Error(`تعذّر جلب الصفحة المطلوبة (HTTP ${res.status}).`);
    }

    const rawBody = (await res.text()).slice(0, 120_000);
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(rawBody);
    const title = titleMatch?.[1]?.replace(/\s+/g, ' ').trim() || new URL(checked.url).hostname;
    const text = stripHtmlToText(rawBody).slice(0, 14_000);

    if (!text) {
      throw new Error('لم يتم العثور على نص قابل للقراءة داخل الرابط المحدد.');
    }

    return { title, url: res.url || checked.url, text };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

async function searchWithTavily(query: string, signal?: AbortSignal): Promise<ResearchSource[] | null> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey || apiKey.length < 8) return null;

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        max_results: 6,
        search_depth: 'basic',
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{ title?: string; url?: string; content?: string }>;
    };
    const list = (data.results || [])
      .filter((r) => typeof r.url === 'string' && r.url.startsWith('http'))
      .map((r) => ({
        title: (r.title || r.url || 'مصدر ويب').trim(),
        url: r.url!.trim(),
        snippet: (r.content || '').slice(0, 320),
        origin: 'tavily' as const,
      }));
    return list.length > 0 ? list : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

export async function runSmartResearch(params: {
  query: string;
  targetUrl?: string;
  depth?: 'quick' | 'deep';
  language?: 'ar' | 'en';
  provider?: ModelCenterProviderChoice;
  signal?: AbortSignal;
}): Promise<SmartResearchResult> {
  const started = Date.now();
  const query = params.query.trim();
  const langNote = params.language === 'en' ? 'Write the report in clear English.' : 'اكتب التقرير باللغة العربية الاحترافية الواضحة.';

  // 1) If user supplied a public URL, fetch and analyze it with strict SSRF protection
  if (params.targetUrl?.trim()) {
    const fetched = await fetchPublicUrlContent(params.targetUrl.trim(), params.signal);
    const analysis = await runModelCenterText({
      provider: params.provider || 'auto',
      mode: params.depth === 'deep' ? 'quality' : 'fast',
      task: 'ideas',
      toolSlug: 'pm-research-url',
      systemInstruction: `أنت باحث ومحلل محتوى دقيق في DABERHA AI 5.0. حلّل النص المستخرج من الرابط الفعلي التالي فقط. ${langNote}
قسّم التقرير بوضوح إلى:
1. الملخص التنفيذي
2. الحقائق المؤكدة الواردة في المصدر
3. التحليل والاستنتاجات (تمييز واضح عما هو غير مذكور صراحةً في النص)
4. التوصيات العملية`,
      prompt: `الرابط: ${fetched.url}
العنوان: ${fetched.title}
سؤال البحث: ${query || 'تلخيص وتحليل شامل لمحتوى الرابط'}

النص المستخرج من الصفحة:
${fetched.text}`,
      timeoutMs: 32_000,
      signal: params.signal,
    });

    return {
      query: query || fetched.title,
      liveSearchUsed: true,
      searchProvider: 'url_fetch',
      statusNoticeAr: 'تم جلب وتحليل الرابط العام بنجاح مع فحص أمان SSRF.',
      summaryMarkdown: analysis.text,
      sources: [
        {
          title: fetched.title,
          url: fetched.url,
          snippet: fetched.text.slice(0, 220),
          origin: 'fetched_url',
        },
      ],
      searchQueries: [],
      model: analysis.model,
      durationMs: Date.now() - started,
    };
  }

  // 2) Try optional Tavily live search if TAVILY_API_KEY is configured
  const tavilySources = await searchWithTavily(query, params.signal);
  if (tavilySources && tavilySources.length > 0) {
    const contextBlock = tavilySources
      .map((s, idx) => `[${idx + 1}] ${s.title}\nURL: ${s.url}\nSnippet: ${s.snippet || ''}`)
      .join('\n\n');

    const synthesis = await runModelCenterText({
      provider: params.provider || 'auto',
      mode: params.depth === 'deep' ? 'quality' : 'fast',
      task: 'ideas',
      toolSlug: 'pm-research-tavily',
      systemInstruction: `أنت محرك البحث الذكي في DABERHA AI 5.0. استند إلى نتائج البحث الحية المرفقة فقط للإشارات المصدرية ولا تختلق أي رابط. ${langNote}
نظّم الإجابة إلى:
- ملخص تنفيذي
- الحقائق المؤكدة من المصادر (مع أرقام المصادر [1], [2])
- تحليل ومقارنة
- استنتاجات وتوصيات (مع توضيح أنها استنتاجات تحليلية)`,
      prompt: `موضوع البحث: ${query}\n\nنتائج البحث الحية:\n${contextBlock}`,
      timeoutMs: 32_000,
      signal: params.signal,
    });

    return {
      query,
      liveSearchUsed: true,
      searchProvider: 'tavily',
      statusNoticeAr: `تم البحث الحي عبر محرك بحث DABERHA AI وجلب ${tavilySources.length} مصادر حقيقية.`,
      summaryMarkdown: synthesis.text,
      sources: tavilySources,
      searchQueries: [query],
      model: synthesis.model,
      durationMs: Date.now() - started,
    };
  }

  // 3) Real Google Search Grounding via Gemini SDK (tools: [{ googleSearch: {} }])
  let groundingErrorReason = '';
  if (isGeminiConfigured()) {
    const geminiStarted = Date.now();
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    if (params.signal) {
      if (params.signal.aborted) controller.abort();
      else params.signal.addEventListener('abort', onAbort, { once: true });
    }
    const timer = setTimeout(() => controller.abort(), 28_000);

    try {
      const ai = getGeminiClient();
      const searchModel = 'gemini-4-hydrogen';
      const response = await ai.models.generateContent({
        model: searchModel,
        contents: `ابحث في الويب وأعد تقريراً بحثياً دقيقاً حول: ${query}

${langNote}
يجب أن يتضمن التقرير:
1. **الملخص التنفيذي**
2. **الحقائق والمعلومات المؤكدة من المصادر الحية**
3. **مقارنة أو نقاط رئيسية**
4. **التحليل والاستنتاجات** (مع الفصل التام بين ما ورد في المصادر وما هو تحليل استنتاجي)`,
        config: {
          tools: [{ googleSearch: {} }],
          abortSignal: controller.signal,
        },
      });

      const text = (response.text ?? '').trim();
      const candidate = response.candidates?.[0] as
        | {
            groundingMetadata?: {
              webSearchQueries?: string[];
              groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
            };
          }
        | undefined;

      const groundingMeta = candidate?.groundingMetadata;
      const rawChunks = groundingMeta?.groundingChunks || [];
      const seenUrls = new Set<string>();
      const sources: ResearchSource[] = [];
      for (const chunk of rawChunks) {
        const uri = chunk.web?.uri?.trim();
        if (uri && uri.startsWith('http') && !seenUrls.has(uri)) {
          seenUrls.add(uri);
          sources.push({
            title: chunk.web?.title?.trim() || uri,
            url: uri,
            origin: 'google_search',
          });
        }
      }

      if (text) {
        recordAiDiagnostic({
          toolSlug: 'pm-research',
          provider: 'gemini',
          model: searchModel,
          startedAtMs: geminiStarted,
          success: true,
        });

        return {
          query,
          liveSearchUsed: sources.length > 0,
          searchProvider: sources.length > 0 ? 'google_search_grounding' : 'model_knowledge_only',
          statusNoticeAr:
            sources.length > 0
              ? `تم البحث الحي عبر محرك بحث DABERHA AI وإرفاق ${sources.length} روابط مصادر حقيقية.`
              : 'أُنجز التحليل عبر DABERHA AI دون إرجاع روابط ويب مباشرة لهذا الاستعلام (يُنصح بالتحقق من المصادر عند الحاجة لأرقام محدثة).',
          summaryMarkdown: text,
          sources,
          searchQueries: groundingMeta?.webSearchQueries || [query],
          model: searchModel,
          durationMs: Date.now() - started,
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      groundingErrorReason = msg.toLowerCase().includes('429') || msg.toLowerCase().includes('quota')
        ? 'وصلت حصة البحث الحي المؤقتة إلى الحد الأقصى حالياً.'
        : 'تعذّر الاتصال بمحرك البحث الحي حالياً.';
      recordAiDiagnostic({
        toolSlug: 'pm-research',
        provider: 'gemini',
        model: 'gemini-4-hydrogen',
        startedAtMs: geminiStarted,
        success: false,
        errorCode: 'GROUNDING_UNAVAILABLE',
      });
    } finally {
      clearTimeout(timer);
      if (params.signal) params.signal.removeEventListener('abort', onAbort);
    }
  } else {
    groundingErrorReason = 'خدمة البحث الحي على الويب غير مهيأة حالياً.';
  }

  // 4) Honest analytical fallback without EVER fabricating fake URLs or claiming live search succeeded
  const fallback = await runModelCenterText({
    provider: params.provider || 'auto',
    mode: params.depth === 'deep' ? 'quality' : 'fast',
    task: 'ideas',
    toolSlug: 'pm-research-fallback',
    systemInstruction: `أنت باحث تحليلي صادق في DABERHA AI 5.0. البحث الحي على الإنترنت غير متاح لهذا الطلب حالياً.
لا تختلق أبداً روابط URL أو إحصاءات محدثة أو اقتباسات وهمية. ${langNote}
قسّم الإجابة بوضوح إلى:
1. الملخص المعرفي العام
2. النقاط المتعارف عليها والمفاهيم الأساسية
3. أسئلة ومؤشرات تحتاج تحققاً من مصادر حية خارجية
4. توصيات عملية`,
    prompt: `أعدّ تحليلاً معرفياً منظماً حول: ${query}`,
    timeoutMs: 28_000,
    signal: params.signal,
  });

  return {
    query,
    liveSearchUsed: false,
    searchProvider: 'model_knowledge_only',
    statusNoticeAr: `تنبيه صريح: لم يتوفر بحث ويب حي لهذا الطلب (${groundingErrorReason || 'خدمة البحث الحي غير متاحة حالياً'}). النتيجة أدناه مبنية على المعرفة التحليلية لـ DABERHA AI بدون روابط ويب حية، ويمكنك لصق رابط عام لتحليله مباشرة.`,
    summaryMarkdown: fallback.text,
    sources: [],
    searchQueries: [],
    model: fallback.model,
    durationMs: Date.now() - started,
  };
}
