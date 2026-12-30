import React, { useState } from 'react';
import { AlertCircle, Check, Copy, Loader2, Megaphone, RefreshCw, Square } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAbortableTask } from '../../hooks/useAbortableTask';
import { requireJsonResponse } from '../../utils/safeJson';
import { MarkdownRenderer } from '../MarkdownRenderer';

const CONTENT_TOOLS = [
  'عناوين يوتيوب جذابة',
  'وصف فيديو يوتيوب متوافق مع SEO',
  'توليد هاشتاكات مستهدفة',
  'سكربت Shorts / Reels سريع',
  'أفكار فيديوهات جديدة',
  'منشور فيسبوك تفاعلي',
  'منشور إنستغرام وكابشن',
  'كتابة إعلان تجاري مقنع',
  'خطة نشر أسبوعية وشهرية',
  'تحليل أداء المحتوى من البيانات',
];

export function ContentCreatorView() {
  const { apiFetch, refreshProfile } = useAuth();
  const { busy, elapsedSec, error, setError, stop, run } = useAbortableTask(28_000);
  const [toolType, setToolType] = useState(CONTENT_TOOLS[0]);
  const [topic, setTopic] = useState('');
  const [tone, setTone] = useState('احترافي وجذاب');
  const [audience, setAudience] = useState('الجمهور العربي والشباب');
  const [metricsData, setMetricsData] = useState('');
  const [output, setOutput] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const isAnalyticsMode = toolType === 'تحليل أداء المحتوى من البيانات';

  const executeContent = async () => {
    if (topic.trim().length < 3) {
      setError('يرجى كتابة موضوع المحتوى أو وصف الحساب.');
      return;
    }
    await run(
      async (signal) => {
        const res = await apiFetch('/api/ai/content', {
          method: 'POST',
          signal,
          body: JSON.stringify({
            toolType,
            topic: topic.trim(),
            tone,
            audience,
            metricsData: metricsData.trim() || undefined,
          }),
        });
        return requireJsonResponse<{ content: string }>(res, 'تعذّر إنشاء المحتوى.');
      },
      {
        onSuccess: (data) => {
          setOutput(data.content);
          void refreshProfile();
        },
      }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeContent();
  };

  const handleCopy = async () => {
    if (!output) return;
    await navigator.clipboard.writeText(output);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 rounded-2xl bg-[#0D1018] border border-white/10 p-5 space-y-4 h-fit"
      >
        <div>
          <label htmlFor="content-type" className="block text-xs font-medium text-slate-300 mb-1.5">
            أداة صناعة المحتوى
          </label>
          <select
            id="content-type"
            value={toolType}
            onChange={(e) => setToolType(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
          >
            {CONTENT_TOOLS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="content-tone" className="block text-xs font-medium text-slate-300 mb-1.5">
              نبرة الكتابة
            </label>
            <select
              id="content-tone"
              value={tone}
              onChange={(e) => setTone(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white"
            >
              <option>احترافي وجذاب</option>
              <option>ودود باللهجة العراقية</option>
              <option>تسويقي إقناعي مباشر</option>
              <option>تعليمي منظم</option>
              <option>ترفيهي سريع</option>
            </select>
          </div>
          <div>
            <label htmlFor="content-audience" className="block text-xs font-medium text-slate-300 mb-1.5">
              الجمهور المستهدف
            </label>
            <input
              id="content-audience"
              type="text"
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
            />
          </div>
        </div>

        <div>
          <label htmlFor="content-topic" className="block text-xs font-medium text-slate-300 mb-1.5">
            موضوع الفيديو أو المنشور أو المنتج
          </label>
          <textarea
            id="content-topic"
            rows={4}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="مثال: مراجعة أرخص 3 لابتوبات لطلبة البرمجة في 2026..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
        </div>

        {isAnalyticsMode && (
          <div>
            <label htmlFor="content-metrics" className="block text-xs font-medium text-slate-300 mb-1.5">
              أدخل أرقام وبيانات الأداء (المشاهدات، CTR، وقت المشاهدة، التفاعل)
            </label>
            <textarea
              id="content-metrics"
              rows={3}
              value={metricsData}
              onChange={(e) => setMetricsData(e.target.value)}
              placeholder="مثال: المشاهدات 12,400، نسبة النقر CTR 3.2%، متوسط المشاهدة 1:45 من 8 دقائق، الإعجابات 620..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
            {!busy && topic.trim().length >= 3 && (
              <button
                type="button"
                onClick={() => void executeContent()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 text-[11px]"
              >
                <RefreshCw className="w-3 h-3" />
                <span>إعادة المحاولة</span>
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={busy}
            className="flex-1 py-2.5 px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Megaphone className="w-4 h-4" />}
            <span>{busy ? `جارٍ إنشاء المحتوى... (${elapsedSec}ث)` : 'إنشاء المحتوى الآن'}</span>
          </button>
          {busy && (
            <button
              type="button"
              onClick={stop}
              className="py-2.5 px-3.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 text-sm inline-flex items-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>إيقاف</span>
            </button>
          )}
        </div>
      </form>

      <div className="lg:col-span-7 rounded-2xl bg-[#0D1018] border border-white/10 p-5 sm:p-6">
        {output ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
              <h2 className="font-display text-lg font-bold text-white">{toolType}</h2>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs text-slate-200"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'تم النسخ' : 'نسخ النتيجة'}</span>
              </button>
            </div>
            <MarkdownRenderer content={output} />
          </div>
        ) : (
          <div className="py-16 text-center max-w-md mx-auto space-y-2">
            <Megaphone className="w-8 h-8 text-sky-400 mx-auto mb-3" />
            <h2 className="font-display text-lg font-bold text-white">أدوات شاملة لصنّاع المحتوى والمسوّقين</h2>
            <p className="text-sm text-slate-400 leading-7">
              أنشئ عناوين يوتيوب، أوصافاً، هاشتاكات، سكربتات Shorts، منشورات فيسبوك وإنستغرام، خطط نشر، أو حلل أرقام قناتك الحقيقية للحصول على توصيات عملية.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
