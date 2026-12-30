import React, { useState } from 'react';
import { AlertCircle, Check, Code2, Copy, Download, Loader2, RefreshCw, Square } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAbortableTask } from '../../hooks/useAbortableTask';
import { getFileExtensionForLanguage } from '../../utils/platformLogic';
import { requireJsonResponse } from '../../utils/safeJson';
import { MarkdownRenderer } from '../MarkdownRenderer';

interface CodeResult {
  summaryAr: string;
  explanationAr: string;
  code: string;
  filename: string;
}

const LANGUAGES = [
  'JavaScript',
  'TypeScript',
  'Python',
  'HTML',
  'CSS',
  'Java',
  'Kotlin',
  'PHP',
  'SQL',
  'Android (Kotlin)',
  'Web (React/TS)',
];

const MODES: Array<{ id: 'generate' | 'debug' | 'fix' | 'explain' | 'project'; label: string }> = [
  { id: 'generate', label: 'كتابة كود' },
  { id: 'debug', label: 'اكتشاف أخطاء' },
  { id: 'fix', label: 'إصلاح كود' },
  { id: 'explain', label: 'شرح كود' },
  { id: 'project', label: 'إنشاء مشروع' },
];

export function CodeAssistantView() {
  const { apiFetch, refreshProfile } = useAuth();
  const { busy, elapsedSec, error, setError, stop, run } = useAbortableTask(42_000);
  const [language, setLanguage] = useState('Python');
  const [mode, setMode] = useState<'generate' | 'debug' | 'fix' | 'explain' | 'project'>('generate');
  const [prompt, setPrompt] = useState('');
  const [existingCode, setExistingCode] = useState('');
  const [editableOutput, setEditableOutput] = useState('');
  const [result, setResult] = useState<CodeResult | null>(null);
  const [copied, setCopied] = useState(false);

  const executeCode = async () => {
    if (!prompt.trim() && !existingCode.trim()) {
      setError('يرجى كتابة وصف المهمة أو لصق الكود المطلوب معالجته.');
      return;
    }
    await run(
      async (signal) => {
        const res = await apiFetch('/api/ai/code', {
          method: 'POST',
          signal,
          body: JSON.stringify({
            language,
            mode,
            prompt: prompt.trim() || `نفّذ مهمة ${mode} على الكود المرفق`,
            existingCode: existingCode.trim() || undefined,
          }),
        });
        return requireJsonResponse<{ result: CodeResult }>(res, 'تعذّر تنفيذ الطلب البرمجي.');
      },
      {
        onSuccess: (data) => {
          setResult(data.result);
          setEditableOutput(data.result?.code || '');
          void refreshProfile();
        },
      }
    );
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeCode();
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(editableOutput);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleDownload = () => {
    const ext = getFileExtensionForLanguage(language);
    const filename = result?.filename || `dabberha_code.${ext}`;
    const blob = new Blob([editableOutput], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Input Form */}
      <form
        onSubmit={handleRun}
        className="lg:col-span-5 rounded-2xl bg-[#0D1018] border border-white/10 p-5 space-y-4 h-fit"
      >
        <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-[#07090F] border border-white/[0.08]">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`flex-1 py-2 px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                mode === m.id ? 'bg-sky-400 text-slate-950 font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div>
          <label htmlFor="code-lang" className="block text-xs font-medium text-slate-300 mb-1.5">
            اللغة أو البيئة البرمجية
          </label>
          <select
            id="code-lang"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
          >
            {LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="code-prompt" className="block text-xs font-medium text-slate-300 mb-1.5">
            وصف المطلوب البرمجي
          </label>
          <textarea
            id="code-prompt"
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="مثال: اكتب دالة Python للاتصال بقاعدة PostgreSQL والتحقق من المدخلات..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
        </div>

        <div>
          <label htmlFor="code-existing" className="block text-xs font-medium text-slate-300 mb-1.5">
            الكود الحالي (اختياري — للإصلاح أو الشرح أو اكتشاف الأخطاء)
          </label>
          <textarea
            id="code-existing"
            rows={6}
            dir="ltr"
            value={existingCode}
            onChange={(e) => setExistingCode(e.target.value)}
            placeholder="// الصق الكود هنا..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs font-mono text-sky-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-400 text-left"
          />
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
            {!busy && (prompt.trim() || existingCode.trim()) && (
              <button
                type="button"
                onClick={() => void executeCode()}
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
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Code2 className="w-4 h-4" />}
            <span>{busy ? `جارٍ المعالجة البرمجية... (${elapsedSec}ث)` : 'تنفيذ الطلب البرمجي'}</span>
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

      {/* Code Editor & Explanation Output */}
      <div className="lg:col-span-7 space-y-5">
        <div className="rounded-2xl bg-[#0D1018] border border-white/10 overflow-hidden">
          <div className="px-4 py-3 border-b border-white/[0.08] bg-[#090B12] flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-mono text-slate-300" dir="ltr">
              {result?.filename || `editor.${getFileExtensionForLanguage(language)}`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!editableOutput}
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-40 text-xs text-slate-200"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'تم النسخ' : 'نسخ الكود'}</span>
              </button>
              <button
                type="button"
                disabled={!editableOutput}
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-400/15 hover:bg-sky-400/25 disabled:opacity-40 text-xs text-sky-300"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تنزيل الملف</span>
              </button>
            </div>
          </div>

          <textarea
            aria-label="محرر الكود الناتج"
            dir="ltr"
            rows={15}
            value={editableOutput}
            onChange={(e) => setEditableOutput(e.target.value)}
            placeholder="// سيظهر الكود البرمجي الناتج هنا مع إمكانية التعديل والنسخ والتنزيل..."
            className="w-full p-4 bg-[#07090F] text-sm font-mono text-emerald-200 placeholder:text-slate-600 focus:outline-none leading-6 text-left"
          />
        </div>

        {result && (
          <div className="rounded-2xl bg-[#0D1018] border border-white/10 p-5 space-y-3">
            <h2 className="font-display text-lg font-bold text-white">{result.summaryAr}</h2>
            <MarkdownRenderer content={result.explanationAr} />
          </div>
        )}
      </div>
    </div>
  );
}
