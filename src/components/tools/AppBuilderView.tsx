import React, { useState } from 'react';
import { AlertCircle, Check, Copy, Download, Layers, Loader2, RefreshCw, Square } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAbortableTask } from '../../hooks/useAbortableTask';
import { requireJsonResponse } from '../../utils/safeJson';

interface StarterFile {
  path: string;
  language: string;
  content: string;
}

interface ProjectBlueprint {
  projectName: string;
  ideaAnalysis: string;
  coreFeatures: string[];
  folderStructure: string;
  uiArchitecture: string;
  databaseSchemaSql: string;
  starterFiles: StarterFile[];
  runInstructions: string[];
  debuggingChecklist: string[];
}

export function AppBuilderView() {
  const { apiFetch, refreshProfile } = useAuth();
  const [projectType, setProjectType] = useState<'web' | 'mobile' | 'fullstack' | 'saas'>('fullstack');
  const [stack, setStack] = useState('React + Node.js + PostgreSQL');
  const [idea, setIdea] = useState('');
  const task = useAbortableTask(48_000);
  const [blueprint, setBlueprint] = useState<ProjectBlueprint | null>(null);
  const [activeFileIdx, setActiveFileIdx] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const executeBuild = async () => {
    if (idea.trim().length < 8) {
      task.setError('يرجى كتابة فكرة مشروعك بتفصيل كافٍ (8 أحرف على الأقل).');
      return;
    }
    await task.run(async (signal) => {
      const res = await apiFetch('/api/ai/builder', {
        method: 'POST',
        signal,
        body: JSON.stringify({ projectType, stack, idea: idea.trim() }),
      });
      const data = await requireJsonResponse<{ blueprint: ProjectBlueprint }>(
        res,
        'تعذّر إنشاء مخطط المشروع.'
      );
      setBlueprint(data.blueprint);
      setActiveFileIdx(0);
      void refreshProfile();
    });
  };

  const handleBuild = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeBuild();
  };

  const copyValue = async (key: string, val: string) => {
    await navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const downloadFile = (file: StarterFile) => {
    const cleanName = file.path.split('/').pop() || 'project-file.txt';
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = cleanName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleBuild}
        className="rounded-2xl bg-[#0D1018] border border-white/10 p-5 sm:p-6 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="builder-type" className="block text-xs font-medium text-slate-300 mb-1.5">
              نوع المشروع
            </label>
            <select
              id="builder-type"
              value={projectType}
              onChange={(e) => setProjectType(e.target.value as typeof projectType)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white"
            >
              <option value="fullstack">موقع متكامل (Full-Stack Web App)</option>
              <option value="saas">منصة SaaS باشتراكات</option>
              <option value="web">موقع تعريفي / متجر ويب</option>
              <option value="mobile">تطبيق هاتف (Android / Flutter / React Native)</option>
            </select>
          </div>
          <div>
            <label htmlFor="builder-stack" className="block text-xs font-medium text-slate-300 mb-1.5">
              التقنيات المفضلة
            </label>
            <select
              id="builder-stack"
              value={stack}
              onChange={(e) => setStack(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white"
            >
              <option>React + Node.js + PostgreSQL</option>
              <option>Next.js + TypeScript + PostgreSQL</option>
              <option>Kotlin + Jetpack Compose (Android)</option>
              <option>Flutter + Firebase / REST API</option>
              <option>Python FastAPI + React + PostgreSQL</option>
              <option>PHP Laravel + MySQL</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="builder-idea" className="block text-xs font-medium text-slate-300 mb-1.5">
            صف فكرة الموقع أو التطبيق الذي تريد بناءه
          </label>
          <textarea
            id="builder-idea"
            rows={3}
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder="مثال: تطبيق لحجز مواعيد عيادات الأطباء في بغداد مع ملف طبي للمريض وتنبيهات وتقييمات..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
        </div>

        {task.error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{task.error}</span>
            </div>
            <button
              type="button"
              onClick={() => void executeBuild()}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>إعادة المحاولة</span>
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="submit"
            disabled={task.busy}
            className="px-6 py-2.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-sm inline-flex items-center gap-2 disabled:opacity-50"
          >
            {task.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Layers className="w-4 h-4" />}
            <span>
              {task.busy
                ? `جارٍ بناء مخطط المشروع (${task.elapsedSec}ث)...`
                : 'تحويل الفكرة إلى مشروع هندسي كامل'}
            </span>
          </button>
          {task.busy && (
            <button
              type="button"
              onClick={task.stop}
              className="px-4 py-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>إيقاف</span>
            </button>
          )}
        </div>
      </form>

      {blueprint && (
        <div className="space-y-5">
          {/* Analysis & Core Features */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl bg-[#0D1018] border border-white/10 p-5 space-y-2.5">
              <h2 className="font-display text-xl font-bold text-white">{blueprint.projectName}</h2>
              <p className="text-xs font-semibold text-sky-400">1. تحليل الفكرة والقيمة</p>
              <p className="text-sm text-slate-300 leading-7">{blueprint.ideaAnalysis}</p>
            </div>
            <div className="rounded-2xl bg-[#0D1018] border border-white/10 p-5 space-y-2.5">
              <h3 className="text-xs font-semibold text-sky-400">2. المميزات الأساسية للمشروع</h3>
              <ul className="list-disc pr-5 space-y-1.5 text-sm text-slate-200">
                {blueprint.coreFeatures?.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            </div>
          </div>

          {/* Folder Structure & UI Architecture */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl bg-[#0D1018] border border-white/10 p-5 space-y-2.5">
              <h3 className="text-xs font-semibold text-sky-400">3. هيكل ملفات المشروع</h3>
              <pre
                dir="ltr"
                className="p-4 rounded-xl bg-[#07090F] border border-white/[0.08] text-xs font-mono text-slate-200 overflow-x-auto leading-6"
              >
                {blueprint.folderStructure}
              </pre>
            </div>
            <div className="rounded-2xl bg-[#0D1018] border border-white/10 p-5 space-y-2.5">
              <h3 className="text-xs font-semibold text-sky-400">4. تصميم واجهات المستخدم وتدفق الشاشات</h3>
              <p className="text-sm text-slate-300 leading-7 whitespace-pre-wrap">{blueprint.uiArchitecture}</p>
            </div>
          </div>

          {/* Starter Code Files */}
          {blueprint.starterFiles?.length > 0 && (
            <div className="rounded-2xl bg-[#0D1018] border border-white/10 overflow-hidden">
              <div className="px-4 py-3 border-b border-white/[0.08] bg-[#090B12] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {blueprint.starterFiles.map((file, idx) => (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => setActiveFileIdx(idx)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-colors ${
                        activeFileIdx === idx
                          ? 'bg-sky-400/20 text-sky-300 border border-sky-400/40'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {file.path}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void copyValue('code', blueprint.starterFiles[activeFileIdx].content)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] text-xs text-slate-200 hover:bg-white/[0.1]"
                  >
                    {copiedKey === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>نسخ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadFile(blueprint.starterFiles[activeFileIdx])}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-400/15 text-xs text-sky-300 hover:bg-sky-400/25"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تنزيل الملف</span>
                  </button>
                </div>
              </div>
              <pre
                dir="ltr"
                className="p-4 bg-[#07090F] text-xs sm:text-sm font-mono text-emerald-200 overflow-x-auto leading-6 max-h-[420px]"
              >
                <code>{blueprint.starterFiles[activeFileIdx]?.content}</code>
              </pre>
            </div>
          )}

          {/* Database Schema SQL */}
          <div className="rounded-2xl bg-[#0D1018] border border-white/10 p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-sky-400">6. إعداد قاعدة البيانات (SQL Schema)</h3>
              <button
                type="button"
                onClick={() => void copyValue('sql', blueprint.databaseSchemaSql)}
                className="text-xs text-slate-300 hover:text-sky-300 inline-flex items-center gap-1"
              >
                {copiedKey === 'sql' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>نسخ SQL</span>
              </button>
            </div>
            <pre
              dir="ltr"
              className="p-4 rounded-xl bg-[#07090F] border border-white/[0.08] text-xs font-mono text-sky-200 overflow-x-auto leading-6"
            >
              {blueprint.databaseSchemaSql}
            </pre>
          </div>

          {/* Run Instructions & Debugging */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl bg-[#0D1018] border border-white/10 p-5 space-y-2">
              <h3 className="text-xs font-semibold text-sky-400">7. شرح طريقة التشغيل</h3>
              <ol className="list-decimal pr-5 space-y-1.5 text-sm text-slate-300">
                {blueprint.runInstructions?.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
            <div className="rounded-2xl bg-[#0D1018] border border-white/10 p-5 space-y-2">
              <h3 className="text-xs font-semibold text-violet-400">8. قائمة اكتشاف الأخطاء والفحص</h3>
              <ul className="list-disc pr-5 space-y-1.5 text-sm text-slate-300">
                {blueprint.debuggingChecklist?.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
