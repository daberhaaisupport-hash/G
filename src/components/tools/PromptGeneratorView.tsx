import React, { useState } from 'react';
import { AlertCircle, Check, Copy, Loader2, RefreshCw, Sparkles, Square } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAbortableTask } from '../../hooks/useAbortableTask';
import { requireJsonResponse } from '../../utils/safeJson';

interface PromptResult {
  titleAr: string;
  promptEn: string;
  promptAr: string;
  negativePrompt: string;
  tipsAr: string[];
}

const PROMPT_CATEGORIES = [
  'برومبتات الصور',
  'برومبتات الفيديو',
  'برومبتات الأنمي',
  'برومبتات الصور الواقعية',
  'برومبتات الإعلانات',
  'برومبتات المواقع',
  'برومبتات التطبيقات',
  'برومبتات البرمجة',
  'برومبتات الشخصيات',
  'برومبتات القصص',
];

export function PromptGeneratorView() {
  const { apiFetch, refreshProfile } = useAuth();
  const { busy, elapsedSec, error, setError, stop, run } = useAbortableTask(28_000);
  const [category, setCategory] = useState(PROMPT_CATEGORIES[0]);
  const [idea, setIdea] = useState('');
  const [detailLevel, setDetailLevel] = useState<'concise' | 'detailed' | 'cinematic'>('detailed');
  const [outputLanguage, setOutputLanguage] = useState<'both' | 'en' | 'ar'>('both');
  const [result, setResult] = useState<PromptResult | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const executePrompt = async () => {
    if (idea.trim().length < 3) {
      setError('يرجى كتابة فكرتك بشكل واضح لتحويلها إلى برومبت احترافي.');
      return;
    }
    await run(
      async (signal) => {
        const res = await apiFetch('/api/ai/prompts', {
          method: 'POST',
          signal,
          body: JSON.stringify({
            category,
            idea: idea.trim(),
            detailLevel,
            outputLanguage,
          }),
        });
        return requireJsonResponse<{ result: PromptResult }>(res, 'تعذّر توليد البرومبت.');
      },
      {
        onSuccess: (data) => {
          setResult(data.result);
          void refreshProfile();
        },
      }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executePrompt();
  };

  const handleCopy = async (field: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1600);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 rounded-2xl bg-[#0D1018] border border-white/10 p-5 space-y-4 h-fit"
      >
        <div>
          <span className="block text-xs font-medium text-slate-300 mb-2">نوع البرومبت</span>
          <div className="grid grid-cols-2 gap-1.5">
            {PROMPT_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-2 rounded-lg text-xs text-right border transition-colors ${
                  category === cat
                    ? 'bg-sky-400/15 border-sky-400/40 text-sky-200 font-semibold'
                    : 'bg-[#07090F] border-white/[0.08] text-slate-400 hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="prompt-detail" className="block text-xs font-medium text-slate-300 mb-1.5">
              مستوى التفصيل
            </label>
            <select
              id="prompt-detail"
              value={detailLevel}
              onChange={(e) => setDetailLevel(e.target.value as typeof detailLevel)}
              className="w-full px-3 py-2 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
            >
              <option value="concise">مختصر ومركّز</option>
              <option value="detailed">احترافي مفصل</option>
              <option value="cinematic">سينمائي فائق الدقة</option>
            </select>
          </div>
          <div>
            <label htmlFor="prompt-lang" className="block text-xs font-medium text-slate-300 mb-1.5">
              لغة المخرجات
            </label>
            <select
              id="prompt-lang"
              value={outputLanguage}
              onChange={(e) => setOutputLanguage(e.target.value as typeof outputLanguage)}
              className="w-full px-3 py-2 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
            >
              <option value="both">العربية والإنجليزية معاً</option>
              <option value="en">الإنجليزية فقط</option>
              <option value="ar">العربية فقط</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="prompt-idea" className="block text-xs font-medium text-slate-300 mb-1.5">
            اكتب فكرتك البسيطة
          </label>
          <textarea
            id="prompt-idea"
            rows={4}
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder="مثال: شاب عراقي يجلس في مقهى قديم في شارع المتنبي يقرأ كتاباً وقت الغروب..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
            {!busy && idea.trim().length >= 3 && (
              <button
                type="button"
                onClick={() => void executePrompt()}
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
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{busy ? `جارٍ التوليد... (${elapsedSec}ث)` : 'تحويل الفكرة إلى برومبت احترافي'}</span>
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
        {result ? (
          <div className="space-y-5">
            <h2 className="font-display text-xl font-bold text-white">{result.titleAr}</h2>

            {(outputLanguage === 'both' || outputLanguage === 'en') && result.promptEn && (
              <div className="rounded-xl bg-[#07090F] border border-white/10 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-sky-400">البرومبت بالإنجليزية (موصى به للأدوات العالمية)</span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('en', result.promptEn)}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-sky-300"
                  >
                    {copiedField === 'en' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedField === 'en' ? 'تم النسخ' : 'نسخ البرومبت'}</span>
                  </button>
                </div>
                <p className="text-sm font-mono text-slate-200 leading-7" dir="ltr">
                  {result.promptEn}
                </p>
              </div>
            )}

            {(outputLanguage === 'both' || outputLanguage === 'ar') && result.promptAr && (
              <div className="rounded-xl bg-[#07090F] border border-white/10 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-violet-400">البرومبت باللغة العربية</span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('ar', result.promptAr)}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-sky-300"
                  >
                    {copiedField === 'ar' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedField === 'ar' ? 'تم النسخ' : 'نسخ'}</span>
                  </button>
                </div>
                <p className="text-sm text-slate-200 leading-7">{result.promptAr}</p>
              </div>
            )}

            {result.negativePrompt && (
              <div className="rounded-xl bg-[#07090F] border border-white/[0.08] p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-400">البرومبت السلبي (عناصر يجب تجنبها)</span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('neg', result.negativePrompt)}
                    className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1"
                  >
                    {copiedField === 'neg' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>نسخ</span>
                  </button>
                </div>
                <p className="text-xs font-mono text-slate-400" dir="ltr">
                  {result.negativePrompt}
                </p>
              </div>
            )}

            {result.tipsAr?.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-slate-400 mb-2">نصائح للحصول على أفضل نتيجة</h3>
                <ul className="list-disc pr-5 space-y-1.5 text-sm text-slate-300">
                  {result.tipsAr.map((tip, i) => (
                    <li key={i}>{tip}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <div className="py-16 text-center max-w-md mx-auto space-y-2">
            <Sparkles className="w-8 h-8 text-sky-400 mx-auto mb-3" />
            <h2 className="font-display text-lg font-bold text-white">حوّل أي فكرة بسيطة إلى أمر احترافي</h2>
            <p className="text-sm text-slate-400 leading-7">
              اختر التصنيف من القائمة واكتب سطراً واحداً عن فكرتك، وسيتولى المولّد صياغة برومبت دقيق متكامل جاهز للنسخ والاستخدام الفوري.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
