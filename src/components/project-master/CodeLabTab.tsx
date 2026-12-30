import { useState } from 'react';
import { Check, Code2, Copy, GitCompare, Loader2, ShieldCheck, Sparkles } from 'lucide-react';
import type { DiffLineItem } from '../../utils/projectMasterLogic';
import { requireJsonResponse } from '../../utils/safeJson';
import { MarkdownRenderer } from '../MarkdownRenderer';
import type { PmSharedProps } from './types';

const CODE_MODES = [
  { id: 'generate', labelAr: 'توليد كود جديد' },
  { id: 'analyze_project', labelAr: 'تحليل مشروع' },
  { id: 'find_bugs', labelAr: 'اكتشاف الأخطاء' },
  { id: 'fix_code', labelAr: 'إصلاح الكود' },
  { id: 'explain', labelAr: 'شرح الكود' },
  { id: 'optimize', labelAr: 'تحسين الأداء' },
  { id: 'build_ui', labelAr: 'بناء واجهات UI' },
  { id: 'build_api', labelAr: 'بناء APIs' },
  { id: 'build_db', labelAr: 'قواعد بيانات SQL' },
  { id: 'config_files', labelAr: 'ملفات الإعدادات' },
  { id: 'security_review', labelAr: 'مراجعة أمنية' },
] as const;

interface CodeLabResponse {
  summary: string;
  language: string;
  updatedCode: string;
  findings: string[];
  explanationMarkdown: string;
  diff: {
    lines: DiffLineItem[];
    addedCount: number;
    removedCount: number;
    unchangedCount: number;
  } | null;
  safetyNoticeAr: string;
}

export function CodeLabTab({
  apiFetch,
  activeProject,
  provider,
  selectedModel,
  onRefreshActiveProject,
}: PmSharedProps) {
  const [mode, setMode] = useState<(typeof CODE_MODES)[number]['id']>('fix_code');
  const [language, setLanguage] = useState('typescript');
  const [prompt, setPrompt] = useState('');
  const [editorCode, setEditorCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CodeLabResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const handleRun = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/pm/code-lab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          language,
          prompt: prompt.trim(),
          existingCode: editorCode.trim() || undefined,
          projectId: activeProject?.id,
          provider,
          model: selectedModel || undefined,
        }),
      });
      const data = await requireJsonResponse<CodeLabResponse>(res, 'تعذّر تنفيذ التحليل البرمجي.');
      setResult(data);
      if (activeProject) void onRefreshActiveProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تشغيل Code Lab.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-cyan-500/20 bg-[#0B1020]/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Code2 className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">CODE LAB — مختبر البرمجة ومقارنة الفروقات</h2>
              <p className="text-xs text-slate-400">
                توليد وإصلاح ومراجعة أمنية مع مقارنة سطر بسطر (Diff) قبل تطبيق التعديلات على الكود.
              </p>
            </div>
          </div>

          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="rounded-lg bg-slate-950 border border-white/15 px-3 py-1.5 text-xs font-mono text-cyan-200"
          >
            {['typescript', 'javascript', 'python', 'kotlin', 'sql', 'html', 'css', 'php', 'go', 'bash'].map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-2">
          {CODE_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                mode === m.id
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
              }`}
            >
              {m.labelAr}
            </button>
          ))}
        </div>

        <input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="اكتب المهمة البرمجية المطلوبة (مثال: اكتشف الثغرات وأصلح الاستعلام وحسّن الأداء)..."
          className="w-full rounded-xl bg-slate-950/80 border border-white/15 px-4 py-2.5 text-sm text-white placeholder:text-slate-500"
        />

        <div>
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
            <span>محرر الكود الحالي (اختياري — الصق الكود هنا لتفعيل مقارنة Diff)</span>
            <span className="font-mono">{editorCode.split('\n').length} lines</span>
          </div>
          <textarea
            rows={7}
            dir="ltr"
            value={editorCode}
            onChange={(e) => setEditorCode(e.target.value)}
            placeholder="// Paste existing code here to inspect, fix, optimize, or compare diffs..."
            className="w-full rounded-xl bg-[#060914] border border-white/15 px-4 py-3 font-mono text-xs text-cyan-100 placeholder:text-slate-600 focus:border-cyan-400/60 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>تحليل آمن بالكامل بدون تنفيذ كود غير موثوق على الخادم</span>
          </span>
          <button
            type="button"
            onClick={() => void handleRun()}
            disabled={loading || !prompt.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{loading ? 'جاري التحليل...' : 'تشغيل Code Lab'}</span>
          </button>
        </div>

        {error && <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</div>}
      </div>

      {result && (
        <div className="space-y-4">
          {/* Diff Comparison View */}
          {result.diff && (
            <div className="rounded-2xl border border-violet-400/30 bg-[#0B1020]/90 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-slate-950/80">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <GitCompare className="w-4 h-4 text-violet-400" />
                  <span>مقارنة التغييرات قبل التطبيق (Diff)</span>
                  <span className="text-emerald-300 font-mono">+{result.diff.addedCount}</span>
                  <span className="text-rose-300 font-mono">-{result.diff.removedCount}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setEditorCode(result.updatedCode)}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  تطبيق التعديلات على المحرر
                </button>
              </div>
              <div className="max-h-80 overflow-y-auto bg-[#060914] font-mono text-xs" dir="ltr">
                {result.diff.lines.map((line, i) => (
                  <div
                    key={i}
                    className={`px-3 py-0.5 flex gap-3 whitespace-pre-wrap ${
                      line.type === 'added'
                        ? 'bg-emerald-500/15 text-emerald-200'
                        : line.type === 'removed'
                          ? 'bg-rose-500/15 text-rose-200'
                          : 'text-slate-400'
                    }`}
                  >
                    <span className="w-4 shrink-0 select-none font-bold">
                      {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                    </span>
                    <span>{line.text}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Output Code & Findings */}
          <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-bold text-sm text-white">{result.summary}</h3>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(result.updatedCode).catch(() => {});
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'تم النسخ' : 'نسخ الكود'}</span>
              </button>
            </div>

            {result.findings.length > 0 && (
              <ul className="list-disc pr-4 space-y-1 text-xs text-amber-200 bg-amber-500/10 border border-amber-400/25 rounded-xl p-3.5">
                {result.findings.map((f, idx) => (
                  <li key={idx}>{f}</li>
                ))}
              </ul>
            )}

            <pre
              dir="ltr"
              className="rounded-xl bg-[#060914] border border-white/10 p-4 overflow-x-auto text-xs font-mono text-cyan-100 leading-relaxed"
            >
              <code>{result.updatedCode}</code>
            </pre>

            {result.explanationMarkdown && <MarkdownRenderer content={result.explanationMarkdown} />}
          </div>
        </div>
      )}
    </div>
  );
}
