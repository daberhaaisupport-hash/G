import { useEffect, useState } from 'react';
import {
  Download,
  FileCode2,
  Loader2,
  ShieldAlert,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { APP_CATEGORIES } from '../../utils/projectMasterLogic';
import { requireJsonResponse } from '../../utils/safeJson';
import { downloadZipFromApi, type PmSharedProps } from './types';

interface AppBlueprintResult {
  appName: string;
  architectureSummary: string;
  screens: Array<{ name: string; route: string; purpose: string }>;
  apiEndpoints: Array<{ method: string; path: string; purpose: string }>;
  dbSchemaSql: string;
  securityAndBugAudit: string[];
  files: Array<{ path: string; content: string }>;
  buildHonestyNoticeAr: string;
  provider?: string;
  model?: string;
}

export function AppBuilderTab({
  apiFetch,
  activeProject,
  provider,
  selectedModel,
  speedMode,
  starterPrompt,
  onRefreshActiveProject,
}: PmSharedProps) {
  const [category, setCategory] = useState<'android' | 'web' | 'business' | 'education' | 'ecommerce' | 'services'>('android');
  const [language, setLanguage] = useState<'ar' | 'en'>('ar');
  const [prompt, setPrompt] = useState(starterPrompt || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appData, setAppData] = useState<AppBlueprintResult | null>(null);
  const [selectedFile, setSelectedFile] = useState(0);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (starterPrompt && !prompt) setPrompt(starterPrompt);
  }, [starterPrompt, prompt]);

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/pm/app/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          category,
          language,
          projectId: activeProject?.id,
          provider,
          model: selectedModel || undefined,
          mode: speedMode,
        }),
      });
      const data = await requireJsonResponse<AppBlueprintResult>(res, 'تعذّر توليد هيكلة التطبيق.');
      setAppData(data);
      setSelectedFile(0);
      if (activeProject) void onRefreshActiveProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر توليد التطبيق حالياً.');
    } finally {
      setLoading(false);
    }
  };

  const handleExportZip = async () => {
    if (!appData) return;
    setDownloading(true);
    setError(null);
    try {
      await downloadZipFromApi(apiFetch, appData.appName, appData.files);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تنزيل حزمة التطبيق.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-violet-500/25 bg-[#0B1020]/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-violet-400" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">APP BUILDER AI — منشئ التطبيقات الكامل</h2>
              <p className="text-xs text-slate-400">
                هيكلة أندرويد وويب وأعمال وتعليم وتجارة إلكترونية: شاشات، API، قاعدة بيانات، فحص أمني، وتصدير ZIP حقيقي.
              </p>
            </div>
          </div>
          <div className="flex gap-1 rounded-lg border border-white/10 bg-slate-950 p-1">
            {(['ar', 'en'] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLanguage(l)}
                className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                  language === l ? 'bg-violet-500 text-white' : 'text-slate-300'
                }`}
              >
                {l === 'ar' ? 'العربية' : 'English'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {APP_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                category === c.id
                  ? 'border-violet-400/60 bg-violet-500/20 text-violet-200'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
              }`}
            >
              {c.labelAr}
            </button>
          ))}
        </div>

        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="صف التطبيق المطلوب: المستخدمون، الشاشات الرئيسية، الميزات، نظام الحجز أو الدفع أو التنبيهات..."
          className="w-full rounded-xl bg-slate-950/80 border border-white/15 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none"
        />

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={loading || !prompt.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 hover:from-violet-500 hover:to-cyan-400 disabled:opacity-50 text-white font-bold text-sm cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{loading ? 'جاري هندسة التطبيق...' : 'إنشاء هيكلة وأكواد التطبيق'}</span>
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200">
            {error}
          </div>
        )}
      </div>

      {appData && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-cyan-500/25 bg-[#0B1020]/90 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-white">{appData.appName}</h3>
                <p className="text-xs text-slate-300 mt-1">{appData.architectureSummary}</p>
              </div>
              <button
                type="button"
                onClick={() => void handleExportZip()}
                disabled={downloading}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-bold cursor-pointer"
              >
                {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                <span>تصدير مشروع التطبيق (ZIP)</span>
              </button>
            </div>
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
              {appData.buildHonestyNoticeAr}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-4 space-y-2.5">
              <h4 className="text-xs font-bold text-cyan-300">الشاشات والتنقل ({appData.screens.length})</h4>
              <div className="space-y-2">
                {appData.screens.map((s, i) => (
                  <div key={i} className="rounded-lg bg-slate-950/70 border border-white/10 p-2.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-white">
                      <span>{s.name}</span>
                      <span className="font-mono text-[10px] text-cyan-300" dir="ltr">
                        {s.route}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">{s.purpose}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-4 space-y-2.5">
              <h4 className="text-xs font-bold text-violet-300">نقاط API ({appData.apiEndpoints.length})</h4>
              <div className="space-y-2">
                {appData.apiEndpoints.map((ep, i) => (
                  <div key={i} className="rounded-lg bg-slate-950/70 border border-white/10 p-2.5">
                    <div className="flex items-center gap-2 font-mono text-[11px]" dir="ltr">
                      <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold">{ep.method}</span>
                      <span className="text-white truncate">{ep.path}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">{ep.purpose}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                <ShieldAlert className="w-4 h-4" />
                <span>فحص الأخطاء والأمان ({appData.securityAndBugAudit.length})</span>
              </div>
              <ul className="space-y-1.5 text-xs text-slate-200 list-disc pr-4">
                {appData.securityAndBugAudit.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          {/* Code Tree Viewer */}
          <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 overflow-hidden">
            <div className="px-4 py-3 border-b border-white/10 bg-slate-950/70 flex items-center gap-2 text-xs font-bold text-white">
              <FileCode2 className="w-4 h-4 text-cyan-400" />
              <span>ملفات المشروع ({appData.files.length})</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 min-h-[360px]">
              <div className="border-b md:border-b-0 md:border-l border-white/10 bg-slate-950/60 p-3 space-y-1">
                {appData.files.map((f, idx) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => setSelectedFile(idx)}
                    className={`w-full text-left px-3 py-2 rounded-lg font-mono text-xs truncate cursor-pointer ${
                      selectedFile === idx
                        ? 'bg-violet-500/20 text-violet-200 border border-violet-400/35'
                        : 'text-slate-300 hover:bg-white/5'
                    }`}
                    dir="ltr"
                  >
                    {f.path}
                  </button>
                ))}
              </div>
              <div className="md:col-span-3 p-4 overflow-x-auto bg-[#060914]" dir="ltr">
                <pre className="text-xs font-mono text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {appData.files[selectedFile]?.content || ''}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
