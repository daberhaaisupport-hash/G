import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  FileText,
  Languages,
  Lightbulb,
  Loader2,
  RefreshCw,
  Sparkles,
  Square,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { useAbortableTask } from '../../hooks/useAbortableTask';
import { getBrandedModeLabel } from '../../utils/brandIdentity';
import { requireJsonResponse } from '../../utils/safeJson';
import { MarkdownRenderer } from '../MarkdownRenderer';

interface SmartToolProps {
  mode: 'translator' | 'writing' | 'ideas';
}

const LANGUAGES = [
  'تلقائي (Auto-Detect)',
  'العربية الفصحى (Arabic)',
  'اللهجة العراقية (Iraqi Arabic)',
  'English',
  '中文 (Simplified Chinese)',
  '繁體中文 (Traditional Chinese)',
  'Español (Spanish)',
  'Français (French)',
  'Deutsch (German)',
  '日本語 (Japanese)',
  '한국어 (Korean)',
  'हिन्दी (Hindi)',
  'اردو (Urdu)',
  'Türkçe (Turkish)',
  'فارسی (Persian)',
  'Русский (Russian)',
  'Português (Portuguese)',
  'Italiano (Italian)',
  'Bahasa Indonesia (Indonesian)',
  'বাংলা (Bengali)',
  'Tiếng Việt (Vietnamese)',
  'ไทย (Thai)',
  'کوردیی سۆرانی (Kurdish Sorani)',
  'Kurdî Kurmancî (Kurdish Kurmanji)',
  'עברית (Hebrew)',
  'Українська (Ukrainian)',
  'Nederlands (Dutch)',
  'Polski (Polish)',
  'Kiswahili (Swahili)',
  'Bahasa Melayu (Malay)',
  'Tagalog / Filipino',
  'தமிழ் (Tamil)',
  'Ελληνικά (Greek)',
  'Latina (Latin)',
  'ܣܘܪܝܝܐ (Syriac / Aramaic)',
];

const WRITING_TASKS = [
  'كتابة مقال احترافي متكامل',
  'صياغة رسالة بريد إلكتروني رسمية',
  'إعادة صياغة وتحسين أسلوب نص',
  'تدقيق لغوي وإملائي وتصحيح الأخطاء',
  'تلخيص نص طويل إلى نقاط مركّزة',
  'كتابة تقرير عمل أو مقترح مشروع',
];

const IDEA_DOMAINS = [
  'التطبيقات والمواقع الرقمية (SaaS)',
  'التجارة الإلكترونية والمنتجات',
  'الذكاء الاصطناعي والأتمتة',
  'التعليم والدورات التدريبية',
  'الخدمات المحلية في العراق والوطن العربي',
  'صناعة المحتوى والإعلام الرقمي',
];

export function SmartToolsView({ mode }: SmartToolProps) {
  const { apiFetch, refreshProfile } = useAuth();
  const { t, activeEntry } = useI18n();
  const taskTimeoutMs = mode === 'translator' ? 25_000 : mode === 'writing' ? 28_000 : 34_000;
  const { busy, elapsedSec, error, setError, stop, run } = useAbortableTask(taskTimeoutMs);

  // Translator state
  const [sourceLang, setSourceLang] = useState('تلقائي (Auto-Detect)');
  const [targetLang, setTargetLang] = useState('English');
  const [customTargetLang, setCustomTargetLang] = useState('');
  const [detectedSourceLabel, setDetectedSourceLabel] = useState<string | null>(null);
  const [translateTone, setTranslateTone] = useState('احترافي طبيعي');

  // Writing state
  const [writingTask, setWritingTask] = useState(WRITING_TASKS[0]);
  const [writingTone, setWritingTone] = useState('احترافي واضح');
  const [writingLength, setWritingLength] = useState('متوسط');

  // Ideas state
  const [domain, setDomain] = useState(IDEA_DOMAINS[0]);
  const [budget, setBudget] = useState('محدودة (أقل من 1000$)');
  const [market, setMarket] = useState('العراق والعالم العربي');

  // Shared state
  const [inputText, setInputText] = useState('');
  const [output, setOutput] = useState<string>('');
  const [modelUsed, setModelUsed] = useState<string | null>(null);
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  // Cancel any pending request cleanly when switching between translator/writing/ideas
  useEffect(() => {
    stop();
    setError(null);
  }, [mode, stop, setError]);

  const executeTask = async () => {
    if (!inputText.trim()) {
      setError('يرجى إدخال النص أو التفاصيل أولاً.');
      return;
    }

    const endpoint =
      mode === 'translator'
        ? '/api/ai/translate'
        : mode === 'writing'
          ? '/api/ai/writing'
          : '/api/ai/ideas';

    const effectiveTargetLang = customTargetLang.trim() || targetLang;
    const payload =
      mode === 'translator'
        ? {
            text: inputText.trim(),
            sourceLang: sourceLang.startsWith('تلقائي') ? 'auto' : sourceLang,
            targetLang: effectiveTargetLang,
            tone: translateTone,
          }
        : mode === 'writing'
          ? {
              taskType: writingTask,
              topic: inputText.trim(),
              tone: writingTone,
              length: writingLength,
              uiLanguage: activeEntry.code,
            }
          : {
              domain,
              budget,
              market,
              details: inputText.trim(),
            };

    await run(
      async (signal) => {
        const res = await apiFetch(endpoint, {
          method: 'POST',
          signal,
          body: JSON.stringify(payload),
        });
        return requireJsonResponse<{
          content?: string;
          model?: string;
          durationMs?: number;
          detectedSource?: { nativeName?: string; nameEn?: string; iso6393?: string };
        }>(res, t('common.errorGeneric'));
      },
      {
        timeoutMs: taskTimeoutMs,
        onSuccess: (data) => {
          setOutput(data.content || '');
          setModelUsed(data.model || null);
          setLastDurationMs(typeof data.durationMs === 'number' ? data.durationMs : null);
          if (data.detectedSource?.nativeName) {
            setDetectedSourceLabel(
              `${data.detectedSource.nativeName} (${data.detectedSource.iso6393 || data.detectedSource.nameEn || ''})`
            );
          } else {
            setDetectedSourceLabel(null);
          }
          void refreshProfile();
        },
      }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeTask();
  };

  const copyOutput = async () => {
    if (!output) return;
    await navigator.clipboard.writeText(output);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const Icon = mode === 'translator' ? Languages : mode === 'writing' ? FileText : Lightbulb;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form onSubmit={handleSubmit} className="lg:col-span-5 rounded-2xl glass-panel p-5 space-y-4">
        {mode === 'translator' && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">من لغة</label>
                <select
                  value={sourceLang}
                  onChange={(e) => setSourceLang(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">إلى لغة</label>
                <select
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                >
                  {LANGUAGES.filter((l) => !l.startsWith('تلقائي')).map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {t('lang.searchPlaceholder')} (ISO 639-3 / Custom)
              </label>
              <input
                type="text"
                value={customTargetLang}
                onChange={(e) => setCustomTargetLang(e.target.value)}
                placeholder="e.g. Quechua, Navajo, Sumerian, Amharic, iso:nav..."
                className="w-full px-3 py-2 rounded-xl bg-[#050812] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
              />
            </div>
            {detectedSourceLabel && (
              <div className="px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-400/25 text-[11px] text-emerald-200 flex items-center justify-between">
                <span>{t('chat.detectedBadge')}:</span>
                <strong className="font-mono">{detectedSourceLabel}</strong>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">أسلوب الترجمة</label>
              <select
                value={translateTone}
                onChange={(e) => setTranslateTone(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
              >
                <option value="احترافي طبيعي">احترافي طبيعي</option>
                <option value="رسمي أكاديمي / قانوني">رسمي أكاديمي / قانوني</option>
                <option value="ودي يومي سلس">ودي يومي سلس</option>
                <option value="تقني وبرمجي دقيق">تقني وبرمجي دقيق</option>
              </select>
            </div>
          </>
        )}

        {mode === 'writing' && (
          <>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">نوع المهمة الكتابية</label>
              <select
                value={writingTask}
                onChange={(e) => setWritingTask(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
              >
                {WRITING_TASKS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">النبرة</label>
                <select
                  value={writingTone}
                  onChange={(e) => setWritingTone(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                >
                  <option value="احترافي واضح">احترافي واضح</option>
                  <option value="إقناعي تسويقي">إقناعي تسويقي</option>
                  <option value="رسمي مؤسسي">رسمي مؤسسي</option>
                  <option value="بسيط ومباشر">بسيط ومباشر</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">الطول المطلوب</label>
                <select
                  value={writingLength}
                  onChange={(e) => setWritingLength(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                >
                  <option value="مختصر ومركّز">مختصر ومركّز</option>
                  <option value="متوسط">متوسط</option>
                  <option value="مفصّل وشامل">مفصّل وشامل</option>
                </select>
              </div>
            </div>
          </>
        )}

        {mode === 'ideas' && (
          <>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">مجال المشروع</label>
              <select
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
              >
                {IDEA_DOMAINS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">الميزانية</label>
                <select
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                >
                  <option value="محدودة (أقل من 1000$)">محدودة (أقل من 1000$)</option>
                  <option value="متوسطة (1000$ - 5000$)">متوسطة (1000$ - 5000$)</option>
                  <option value="موسّعة (أكثر من 5000$)">موسّعة (أكثر من 5000$)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">السوق المستهدف</label>
                <input
                  type="text"
                  value={market}
                  onChange={(e) => setMarket(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                />
              </div>
            </div>
          </>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            {mode === 'translator'
              ? 'النص المطلوب ترجمته'
              : mode === 'writing'
                ? 'الموضوع أو النص المراد تحريره'
                : 'مهاراتك أو الفئة التي تريد خدمتها'}
          </label>
          <textarea
            rows={6}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              mode === 'translator'
                ? 'اكتب أو الصق النص هنا بأي لغة أو لهجة...'
                : mode === 'writing'
                  ? 'اكتب فكرة المقال أو البريد الإلكتروني أو الصق النص لإعادة صياغته وتدقيقه...'
                  : 'مثال: مبرمج ويب مهتم بحل مشاكل المتاجر المحلية في بغداد وإدارة الطلبات...'
            }
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-200 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{error}</span>
            </div>
            {!busy && inputText.trim() && (
              <button
                type="button"
                onClick={() => void executeTask()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 text-[11px] font-medium"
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
            className="flex-1 py-3 px-4 rounded-xl neon-btn-primary font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>
              {busy
                ? `جارٍ المعالجة... (${elapsedSec}ث)`
                : mode === 'translator'
                  ? 'ترجمة ذكية الآن'
                  : mode === 'writing'
                    ? 'تنفيذ المهمة الكتابية'
                    : 'ابتكار أفكار المشاريع'}
            </span>
          </button>
          {busy && (
            <button
              type="button"
              onClick={stop}
              className="py-3 px-4 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 font-semibold text-sm inline-flex items-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>إيقاف</span>
            </button>
          )}
        </div>
      </form>

      {/* Output Area */}
      <div className="lg:col-span-7 rounded-2xl glass-panel p-5 sm:p-6 min-h-[420px] flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-4 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Icon className="w-5 h-5 text-sky-400" />
            <h2 className="font-display text-base font-bold text-white">
              {mode === 'translator'
                ? 'نتيجة الترجمة الاحترافية'
                : mode === 'writing'
                  ? 'النص الاحترافي الجاهز'
                  : 'مقترحات المشاريع وخطة التنفيذ'}
            </h2>
          </div>
          {output && (
            <div className="flex flex-wrap items-center gap-2">
              {modelUsed && (
                <span className="text-[11px] font-mono text-sky-300/90" dir="ltr">
                  {getBrandedModeLabel(modelUsed)}
                  {lastDurationMs ? ` · ${(lastDurationMs / 1000).toFixed(2)}s` : ''}
                </span>
              )}
              {!busy && inputText.trim() && (
                <button
                  type="button"
                  onClick={() => void executeTask()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg neon-btn-glass text-xs text-sky-200"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{mode === 'translator' ? 'إعادة الترجمة' : 'إعادة التوليد'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void copyOutput()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg neon-btn-glass text-xs text-slate-200"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'تم النسخ' : 'نسخ النتيجة'}</span>
              </button>
            </div>
          )}
        </div>

        {busy ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-300 py-14">
            <Loader2 className="w-7 h-7 animate-spin text-sky-400" />
            <p className="text-sm">
              {mode === 'translator' ? 'جارٍ الترجمة الفورية...' : 'جارٍ تنفيذ طلبك بدقة...'} ({elapsedSec}ث)
            </p>
            <button
              type="button"
              onClick={stop}
              className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-xs text-rose-100"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>إيقاف الطلب</span>
            </button>
          </div>
        ) : output ? (
          <div className="flex-1 overflow-y-auto">
            <MarkdownRenderer content={output} />
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-slate-400 space-y-2">
            <Icon className="w-10 h-10 text-sky-400/60" />
            <p className="text-sm leading-7 max-w-md">
              أدخل تفاصيل طلبك في اللوحة الجانبية واضغط على زر التنفيذ للحصول على مخرجات فورية وسريعة.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
