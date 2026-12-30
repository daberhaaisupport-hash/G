import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookText,
  Bug,
  CheckCircle2,
  Code2,
  Eye,
  FilePlus2,
  History,
  Loader2,
  Play,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { parseJsonResponse } from '../../utils/safeJson';

interface SandboxFile {
  path: string;
  content: string;
  language: string;
}

interface SandboxTestResult {
  ok: boolean;
  logs: string[];
  tests: Array<{ name: string; passed: boolean; error?: string }>;
  passedCount: number;
  failedCount: number;
  error: string | null;
  durationMs: number;
}

interface SandboxProject {
  id: number;
  title: string;
  description: string;
  framework: string;
  files: SandboxFile[];
  versions: Array<{
    version: number;
    label: string;
    savedAtIso: string;
    files: SandboxFile[];
  }>;
  lastTestResult: SandboxTestResult | null;
  docsMarkdown: string | null;
  updatedAt: string;
}

const DEFAULT_FILES: SandboxFile[] = [
  {
    path: 'main.js',
    language: 'javascript',
    content: `// DABERHA AI Coding Sandbox
function calculateDiscount(price, percent) {
  if (typeof price !== 'number' || price < 0) throw new Error('Invalid price');
  const clamped = Math.min(100, Math.max(0, percent));
  return Number((price * (1 - clamped / 100)).toFixed(2));
}

console.log('Net price:', calculateDiscount(150, 20));
`,
  },
  {
    path: 'tests.js',
    language: 'javascript',
    content: `test('applies 20% discount correctly', () => {
  assert.equal(calculateDiscount(150, 20), 120);
});

test('clamps discount above 100%', () => {
  assert.equal(calculateDiscount(100, 150), 0);
});

test('throws on negative price', () => {
  assert.throws(() => calculateDiscount(-10, 10));
});
`,
  },
  {
    path: 'preview.html',
    language: 'html',
    content: `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <style>
    body { font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; padding: 24px; }
    .card { border: 1px solid #334155; border-radius: 12px; padding: 20px; background: #1e293b; max-width: 420px; }
    h2 { margin: 0 0 8px; color: #38bdf8; font-size: 18px; }
    p { margin: 0; color: #cbd5e1; font-size: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <h2>معاينة DABERHA AI الحية</h2>
    <p>يمكنك تعديل preview.html ومشاهدة النتيجة مباشرة داخل بيئة معزولة.</p>
  </div>
</body>
</html>`,
  },
];

export function CodingSandboxPanel({
  uiLang,
  onOpenAuth,
}: {
  uiLang: 'ar' | 'en';
  onOpenAuth: (mode: 'login' | 'register') => void;
}) {
  const { user, apiFetch } = useAuth();
  const isEn = uiLang === 'en';

  const [projectTitle, setProjectTitle] = useState('مشروع DABERHA البرمجي');
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null);
  const [files, setFiles] = useState<SandboxFile[]>(DEFAULT_FILES);
  const [activeFilePath, setActiveFilePath] = useState('main.js');
  const [newFileName, setNewFileName] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResponse, setAiResponse] = useState<{
    action: string;
    markdown: string;
    suggestedCode: string | null;
  } | null>(null);

  const [sandboxLoading, setSandboxLoading] = useState(false);
  const [sandboxResult, setSandboxResult] = useState<SandboxTestResult | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  const [savedProjects, setSavedProjects] = useState<SandboxProject[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const activeFile = files.find((f) => f.path === activeFilePath) || files[0];
  const htmlPreviewFile = files.find((f) => f.path.endsWith('.html'));

  const loadProjects = useCallback(async () => {
    if (!user) {
      setSavedProjects([]);
      return;
    }
    const res = await apiFetch('/api/super/coding/projects');
    const parsed = await parseJsonResponse<{ projects: SandboxProject[] }>(
      res,
      'تعذّر تحميل المشاريع.'
    );
    if (parsed.ok && parsed.data) {
      setSavedProjects(parsed.data.projects || []);
    }
  }, [apiFetch, user]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const updateActiveFileContent = (content: string) => {
    setFiles((prev) =>
      prev.map((f) => (f.path === activeFile.path ? { ...f, content } : f))
    );
  };

  const handleAddFile = () => {
    const clean = newFileName.trim().replace(/[^a-zA-Z0-9._-]/g, '');
    if (!clean || files.some((f) => f.path === clean)) return;
    const lang = clean.endsWith('.html')
      ? 'html'
      : clean.endsWith('.css')
        ? 'css'
        : clean.endsWith('.md')
          ? 'markdown'
          : 'javascript';
    setFiles((prev) => [...prev, { path: clean, language: lang, content: '' }]);
    setActiveFilePath(clean);
    setNewFileName('');
  };

  const handleRunSandbox = async () => {
    setSandboxLoading(true);
    setErrorMsg(null);
    try {
      const mainJs =
        files.find((f) => f.path === 'main.js')?.content ||
        files.find((f) => f.language === 'javascript' && !f.path.includes('test'))?.content ||
        activeFile.content;
      const testJs = files.find((f) => f.path.includes('test'))?.content || '';

      const res = await apiFetch('/api/super/coding/run-sandbox', {
        method: 'POST',
        body: JSON.stringify({ code: mainJs, testCode: testJs }),
      });
      const parsed = await parseJsonResponse<SandboxTestResult>(res, 'تعذّر تشغيل بيئة الاختبار.');
      if (!parsed.ok || !parsed.data) {
        setErrorMsg(parsed.errorAr || 'تعذّر تشغيل بيئة الاختبار.');
        return;
      }
      setSandboxResult(parsed.data);
    } finally {
      setSandboxLoading(false);
    }
  };

  const handleAiAction = async (
    action: 'generate' | 'fix' | 'review' | 'optimize' | 'tests' | 'docs'
  ) => {
    if (aiLoading) return;
    setAiLoading(true);
    setErrorMsg(null);
    const defaultPrompts: Record<typeof action, string> = {
      generate: 'أنشئ وحدة برمجية نظيفة وجاهزة للاختبار',
      fix: 'اكتشف وأصلح الأخطاء في ملفات المشروع الحالية',
      review: 'راجع الكود أمنياً ومعمارياً وحدد نقاط التحسين',
      optimize: 'حسّن أداء ونظافة الكود الحالي',
      tests: 'اكتب اختبارات وحدة متوافقة مع test() و assert في tests.js',
      docs: 'أنشئ توثيق README كامل لهذا المشروع',
    };
    try {
      const res = await apiFetch('/api/super/coding/ai-assist', {
        method: 'POST',
        body: JSON.stringify({
          action,
          prompt: aiPrompt.trim() || defaultPrompts[action],
          files,
          framework: 'javascript',
          language: uiLang,
        }),
      });
      const parsed = await parseJsonResponse<{
        action: string;
        markdown: string;
        suggestedCode: string | null;
      }>(res, 'تعذّر تنفيذ طلب وكيل البرمجة.');
      if (!parsed.ok || !parsed.data) {
        setErrorMsg(parsed.errorAr || 'تعذّر تنفيذ طلب وكيل البرمجة.');
        return;
      }
      setAiResponse(parsed.data);
    } finally {
      setAiLoading(false);
    }
  };

  const applySuggestedCode = () => {
    if (!aiResponse?.suggestedCode) return;
    if (aiResponse.action === 'tests') {
      const hasTests = files.some((f) => f.path === 'tests.js');
      if (hasTests) {
        setFiles((prev) =>
          prev.map((f) =>
            f.path === 'tests.js' ? { ...f, content: aiResponse.suggestedCode! } : f
          )
        );
      } else {
        setFiles((prev) => [
          ...prev,
          { path: 'tests.js', language: 'javascript', content: aiResponse.suggestedCode! },
        ]);
      }
      setActiveFilePath('tests.js');
    } else {
      updateActiveFileContent(aiResponse.suggestedCode);
    }
    setNoticeMsg(isEn ? 'Applied AI code to editor.' : 'تم تطبيق الكود المقترح داخل المحرر.');
    setTimeout(() => setNoticeMsg(null), 2400);
  };

  const handleSaveProject = async () => {
    if (!user) {
      onOpenAuth('login');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      if (activeProjectId) {
        const res = await apiFetch(`/api/super/coding/projects/${activeProjectId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: projectTitle.trim() || 'مشروع برمجي',
            files,
            snapshotLabel: `حفظ ${new Date().toLocaleTimeString()}`,
            lastTestResult: sandboxResult,
          }),
        });
        const parsed = await parseJsonResponse<{ project: SandboxProject }>(res, 'تعذّر حفظ التعديلات.');
        if (!parsed.ok) {
          setErrorMsg(parsed.errorAr || 'تعذّر حفظ التعديلات.');
          return;
        }
        setNoticeMsg(isEn ? 'Project & new version snapshot saved.' : 'تم حفظ المشروع وإنشاء لقطة إصدار جديدة.');
      } else {
        const res = await apiFetch('/api/super/coding/projects', {
          method: 'POST',
          body: JSON.stringify({
            title: projectTitle.trim() || 'مشروع برمجي',
            framework: 'javascript',
            files,
          }),
        });
        const parsed = await parseJsonResponse<{ project: SandboxProject }>(res, 'تعذّر إنشاء المشروع.');
        if (!parsed.ok || !parsed.data) {
          setErrorMsg(parsed.errorAr || 'تعذّر إنشاء المشروع.');
          return;
        }
        setActiveProjectId(parsed.data.project.id);
        setNoticeMsg(isEn ? 'Project saved to your account.' : 'تم حفظ المشروع في حسابك بنجاح.');
      }
      void loadProjects();
      setTimeout(() => setNoticeMsg(null), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProject = async (id: number) => {
    const res = await apiFetch(`/api/super/coding/projects/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setSavedProjects((prev) => prev.filter((p) => p.id !== id));
      if (activeProjectId === id) setActiveProjectId(null);
    }
  };

  const activeSavedProject = savedProjects.find((p) => p.id === activeProjectId);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      <div className="xl:col-span-8 space-y-4">
        {/* Top Editor Header */}
        <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
              <Code2 className="w-5 h-5 text-cyan-400 shrink-0" />
              <input
                type="text"
                value={projectTitle}
                onChange={(e) => setProjectTitle(e.target.value)}
                aria-label="اسم المشروع البرمجي"
                className="bg-transparent text-base font-bold text-white border-b border-transparent focus:border-cyan-400 focus:outline-none w-full"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleRunSandbox}
                disabled={sandboxLoading}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                {sandboxLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isEn ? 'Run Sandbox & Tests' : 'تشغيل واختبار Sandbox'}</span>
              </button>

              {htmlPreviewFile && (
                <button
                  type="button"
                  onClick={() => setShowPreview((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 hover:border-slate-600 text-xs text-slate-200 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{showPreview ? (isEn ? 'Hide Preview' : 'إخفاء المعاينة') : isEn ? 'HTML Preview' : 'معاينة HTML'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleSaveProject}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{isEn ? 'Save Snapshot' : 'حفظ إصدار'}</span>
              </button>
            </div>
          </div>

          {/* File Tabs */}
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
            {files.map((f) => (
              <button
                key={f.path}
                type="button"
                onClick={() => setActiveFilePath(f.path)}
                className={`px-3 py-1.5 rounded-md text-xs font-mono transition-colors cursor-pointer ${
                  f.path === activeFile.path
                    ? 'bg-slate-800 text-cyan-300 border border-cyan-500/40'
                    : 'bg-[#070C18] text-slate-400 border border-slate-800 hover:text-slate-200'
                }`}
              >
                {f.path}
              </button>
            ))}

            <div className="flex items-center gap-1 ms-auto">
              <input
                type="text"
                dir="ltr"
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                placeholder="utils.js"
                className="w-24 rounded-md bg-[#070C18] border border-slate-800 px-2 py-1 text-xs text-slate-200 font-mono"
              />
              <button
                type="button"
                onClick={handleAddFile}
                aria-label="إضافة ملف"
                className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Code Editor */}
          <textarea
            dir="ltr"
            rows={14}
            spellCheck={false}
            value={activeFile.content}
            onChange={(e) => updateActiveFileContent(e.target.value)}
            aria-label={`محرر ${activeFile.path}`}
            className="w-full rounded-lg bg-[#050912] border border-slate-800 p-4 font-mono text-xs leading-6 text-slate-100 focus:outline-none focus:border-cyan-400/70"
          />

          {/* AI Coding Agent Actions */}
          <div className="space-y-2.5 pt-2 border-t border-slate-800">
            <input
              type="text"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder={
                isEn
                  ? 'Instruct Coding Agent (e.g., Add coupon support and write edge-case tests)...'
                  : 'اكتب تعليماتك لوكيل البرمجة (مثال: أضف دعم أكواد الخصم واكتب اختبارات لها)...'
              }
              className="w-full rounded-lg bg-[#070C18] border border-slate-800 px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/70"
            />
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'generate' as const, label: isEn ? 'Generate' : 'إنشاء كود', icon: Sparkles },
                { id: 'fix' as const, label: isEn ? 'Fix Bugs' : 'إصلاح أخطاء', icon: Bug },
                { id: 'review' as const, label: isEn ? 'Security Review' : 'مراجعة وأمان', icon: ShieldCheck },
                { id: 'optimize' as const, label: isEn ? 'Optimize' : 'تحسين الأداء', icon: Zap },
                { id: 'tests' as const, label: isEn ? 'Write Tests' : 'كتابة اختبارات', icon: CheckCircle2 },
                { id: 'docs' as const, label: isEn ? 'Generate Docs' : 'توثيق README', icon: BookText },
              ].map((act) => {
                const Icon = act.icon;
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => void handleAiAction(act.id)}
                    disabled={aiLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-800 bg-[#070C18] hover:border-cyan-400/50 text-xs text-slate-200 cursor-pointer"
                  >
                    <Icon className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{act.label}</span>
                  </button>
                );
              })}
              {aiLoading && <Loader2 className="w-4 h-4 animate-spin text-cyan-400 self-center" />}
            </div>
          </div>

          {noticeMsg && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-3.5 py-2 text-xs text-emerald-200">
              {noticeMsg}
            </div>
          )}
          {errorMsg && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2 text-xs text-rose-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Sandboxed Live HTML Preview */}
        {showPreview && htmlPreviewFile && (
          <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-4 space-y-2">
            <div className="text-xs font-bold text-slate-300">
              {isEn ? 'Isolated HTML Live Preview (sandbox="allow-scripts")' : 'معاينة HTML المعزولة'}
            </div>
            <iframe
              title="DABERHA Live Preview"
              sandbox="allow-scripts"
              srcDoc={htmlPreviewFile.content}
              className="w-full h-64 rounded-lg border border-slate-800 bg-slate-950"
            />
          </div>
        )}

        {/* Real Sandbox Output */}
        {sandboxResult && (
          <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold">
                {sandboxResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-400" />
                )}
                <span className={sandboxResult.ok ? 'text-emerald-300' : 'text-rose-300'}>
                  {sandboxResult.ok
                    ? isEn
                      ? `Sandbox Passed (${sandboxResult.passedCount} tests)`
                      : `نجح التنفيذ والاختبارات (${sandboxResult.passedCount} ناجح)`
                    : sandboxResult.error || 'فشل التنفيذ'}
                </span>
              </div>
              <span className="text-[11px] text-slate-400 tabular-nums">{sandboxResult.durationMs}ms</span>
            </div>

            {sandboxResult.tests.length > 0 && (
              <div className="space-y-1.5">
                {sandboxResult.tests.map((t, idx) => (
                  <div
                    key={idx}
                    className="px-3 py-2 rounded-lg bg-[#070C18] border border-slate-800 text-xs flex items-center justify-between gap-2"
                  >
                    <span className={t.passed ? 'text-emerald-300' : 'text-rose-300'}>
                      {t.passed ? '✓' : '✗'} {t.name}
                    </span>
                    {t.error && <span className="text-rose-400 font-mono text-[11px]">{t.error}</span>}
                  </div>
                ))}
              </div>
            )}

            {sandboxResult.logs.length > 0 && (
              <pre
                dir="ltr"
                className="rounded-lg bg-[#050912] border border-slate-800 p-3 text-[11px] font-mono text-slate-300 overflow-x-auto"
              >
                {sandboxResult.logs.join('\n')}
              </pre>
            )}
          </div>
        )}

        {/* AI Coding Assistant Response */}
        {aiResponse && (
          <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <span className="text-xs font-bold text-cyan-300">
                {isEn ? `Coding Agent Output (${aiResponse.action})` : `مخرجات وكيل البرمجة (${aiResponse.action})`}
              </span>
              {aiResponse.suggestedCode && (
                <button
                  type="button"
                  onClick={applySuggestedCode}
                  className="px-3 py-1 rounded-md bg-cyan-500 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  {isEn ? 'Apply Code to Editor' : 'تطبيق الكود في المحرر'}
                </button>
              )}
            </div>
            <div className="text-xs text-slate-200 whitespace-pre-wrap leading-7">
              {aiResponse.markdown}
            </div>
          </div>
        )}
      </div>

      {/* Saved Projects & Versions Sidebar */}
      <aside className="xl:col-span-4 space-y-4">
        <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
          <h3 className="text-sm font-bold text-white">
            {isEn ? 'Saved Coding Projects' : 'مشاريع البرمجة المحفوظة'}
          </h3>
          {!user ? (
            <p className="text-xs text-slate-400">
              {isEn
                ? 'Sign in to persist projects and restore version snapshots.'
                : 'سجّل الدخول لحفظ مشاريعك البرمجية وإصداراتها.'}
            </p>
          ) : savedProjects.length === 0 ? (
            <p className="text-xs text-slate-500">{isEn ? 'No saved projects yet.' : 'لا توجد مشاريع محفوظة بعد.'}</p>
          ) : (
            <div className="space-y-2">
              {savedProjects.map((p) => (
                <div
                  key={p.id}
                  className={`rounded-lg border p-3 flex items-center justify-between gap-2 ${
                    activeProjectId === p.id
                      ? 'bg-slate-900 border-cyan-500/50'
                      : 'bg-[#070C18] border-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveProjectId(p.id);
                      setProjectTitle(p.title);
                      setFiles(p.files);
                      setActiveFilePath(p.files[0]?.path || 'main.js');
                      setSandboxResult(p.lastTestResult);
                    }}
                    className="text-start flex-1 min-w-0 cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-white truncate">{p.title}</div>
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      {p.files.length} ملفات · {p.versions.length} إصدارات
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteProject(p.id)}
                    aria-label="حذف المشروع"
                    className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {activeSavedProject && activeSavedProject.versions.length > 0 && (
            <div className="pt-4 border-t border-slate-800 space-y-2">
              <h4 className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-cyan-400" />
                <span>{isEn ? 'Version Snapshots' : 'إدارة الإصدارات (Snapshots)'}</span>
              </h4>
              <div className="space-y-1.5">
                {activeSavedProject.versions.map((v) => (
                  <button
                    key={v.version}
                    type="button"
                    onClick={() => {
                      setFiles(v.files);
                      setActiveFilePath(v.files[0]?.path || 'main.js');
                    }}
                    className="w-full text-start px-3 py-2 rounded-lg bg-[#070C18] border border-slate-800 hover:border-cyan-500/40 text-xs flex items-center justify-between cursor-pointer"
                  >
                    <span className="text-slate-200">v{v.version} · {v.label}</span>
                    <span className="text-[10px] text-cyan-400">{isEn ? 'Restore' : 'استرجاع'}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
