import { useEffect, useState } from 'react';
import {
  Activity,
  Brain,
  CheckCircle2,
  Cpu,
  ExternalLink,
  FileSearch,
  Globe2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import {
  DABERHA_TRANSPARENCY_NOTE_AR,
  getBrandedModeLabel,
  getBrandedProviderLabel,
  getBrandedProviderSubtitleAr,
} from '../../utils/brandIdentity';
import { requireJsonResponse } from '../../utils/safeJson';
import { MarkdownRenderer } from '../MarkdownRenderer';
import type { PmFileRecord, PmMemoryRecord, PmSharedProps } from './types';

// ==========================================
// FILE INTELLIGENCE (MULTI-FILE PDF/DOCX/XLSX/PPTX/CSV/TXT/IMAGES)
// ==========================================

interface QueuedFile {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  base64Data: string;
}

export function FileIntelligenceTab({
  apiFetch,
  activeProject,
  provider,
  selectedModel,
  savedFiles,
  onRefreshActiveProject,
}: PmSharedProps & { savedFiles: PmFileRecord[] }) {
  const [files, setFiles] = useState<QueuedFile[]>([]);
  const [action, setAction] = useState<'summarize' | 'extract_info' | 'extract_tables' | 'qa' | 'compare' | 'generate_doc'>('summarize');
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    analysis: string;
    files: Array<{ fileName: string; fileType: string; sizeBytes: number; extractedChars: number }>;
    provider: string;
    model: string;
  } | null>(null);

  const handleFilePick = async (fileList: FileList | null) => {
    if (!fileList) return;
    const picked: QueuedFile[] = [];
    for (const file of Array.from(fileList).slice(0, 5)) {
      if (file.size > 10 * 1024 * 1024) {
        setError(`الملف "${file.name}" أكبر من الحد الأقصى 10MB.`);
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      picked.push({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        base64Data: dataUrl,
      });
    }
    setFiles((prev) => [...prev, ...picked].slice(0, 5));
  };

  const handleAnalyze = async () => {
    if (files.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/pm/files/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          question: question.trim() || undefined,
          projectId: activeProject?.id,
          provider,
          model: selectedModel || undefined,
          files: files.map((f) => ({
            fileName: f.fileName,
            mimeType: f.mimeType,
            base64Data: f.base64Data,
          })),
        }),
      });
      const data = await requireJsonResponse<{
        analysis: string;
        files: Array<{ fileName: string; fileType: string; sizeBytes: number; extractedChars: number }>;
        provider: string;
        model: string;
      }>(res, 'تعذّر تحليل الملفات.');
      setResult(data);
      if (activeProject) void onRefreshActiveProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحليل الملفات.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-cyan-500/20 bg-[#0B1020]/90 p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <FileSearch className="w-5 h-5 text-cyan-400" />
          <div>
            <h2 className="font-display text-lg font-bold text-white">FILE INTELLIGENCE — ذكاء تحليل الملفات المتعددة</h2>
            <p className="text-xs text-slate-400">
              قراءة فعلية لملفات PDF وDOCX وXLSX وPPTX وCSV وTXT والصور — تلخيص، استخراج جداول، مقارنة عدة ملفات، وأسئلة دقيقة.
            </p>
          </div>
        </div>

        <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-cyan-400/35 bg-cyan-500/[0.04] hover:bg-cyan-500/[0.08] p-6 cursor-pointer transition-colors">
          <Upload className="w-6 h-6 text-cyan-300" />
          <span className="text-sm font-semibold text-white">اضغط لاختيار ملف أو عدة ملفات (حتى 5 ملفات)</span>
          <span className="text-xs text-slate-400">PDF · DOCX · XLSX · PPTX · CSV · TXT · PNG/JPG</span>
          <input
            type="file"
            multiple
            accept=".pdf,.docx,.xlsx,.pptx,.csv,.txt,image/*"
            onChange={(e) => void handleFilePick(e.target.files)}
            className="hidden"
          />
        </label>

        {files.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {files.map((f, idx) => (
              <div
                key={`${f.fileName}-${idx}`}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-slate-200"
              >
                <span>{f.fileName}</span>
                <span className="text-slate-500">({Math.max(1, Math.round(f.sizeBytes / 1024))} KB)</span>
                <button
                  type="button"
                  onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-slate-400 hover:text-rose-400 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {(
            [
              ['summarize', 'تلخيص شامل'],
              ['extract_info', 'استخراج المعلومات'],
              ['extract_tables', 'استخراج الجداول'],
              ['qa', 'أسئلة على الملفات'],
              ['compare', 'مقارنة عدة ملفات'],
              ['generate_doc', 'إنشاء مستند جديد من الملفات'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setAction(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                action === id
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/10 bg-white/[0.03] text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {(action === 'qa' || action === 'generate_doc' || action === 'compare') && (
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="اكتب سؤالك أو تعليماتك المحددة حول الملفات المرفوعة..."
            className="w-full rounded-xl bg-slate-950/80 border border-white/15 px-4 py-2.5 text-sm text-white"
          />
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void handleAnalyze()}
            disabled={loading || files.length === 0}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSearch className="w-4 h-4" />}
            <span>{loading ? 'جاري قراءة وتحليل الملفات...' : 'تحليل الملفات الآن'}</span>
          </button>
        </div>

        {error && <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</div>}
      </div>

      {result && (
        <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-5 space-y-4">
          <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
            {result.files.map((f, idx) => (
              <span key={idx} className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-200 text-xs">
                {f.fileName} ({f.fileType.toUpperCase()} · {f.extractedChars} حرف مستخرج)
              </span>
            ))}
          </div>
          <MarkdownRenderer content={result.analysis} />
        </div>
      )}

      {savedFiles.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-4 space-y-2">
          <h4 className="text-xs font-bold text-slate-300">ملفات المشروع المحفوظة ({savedFiles.length})</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {savedFiles.map((f) => (
              <div key={f.id} className="rounded-lg bg-slate-950/70 border border-white/10 px-3 py-2 text-xs text-slate-300 flex justify-between">
                <span className="truncate">{f.fileName}</span>
                <span className="text-cyan-300 uppercase shrink-0">{f.fileType}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ==========================================
// SMART RESEARCH (REAL SEARCH GROUNDING + SSRF-SAFE URL FETCH)
// ==========================================

export function SmartResearchTab({
  apiFetch,
  activeProject,
  provider,
  onRefreshActiveProject,
}: PmSharedProps) {
  const [query, setQuery] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [depth, setDepth] = useState<'quick' | 'deep'>('quick');
  const [language, setLanguage] = useState<'ar' | 'en'>('ar');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    liveSearchUsed: boolean;
    searchProvider: string;
    statusNoticeAr: string;
    summaryMarkdown: string;
    sources: Array<{ title: string; url: string; snippet?: string }>;
    model: string;
    durationMs: number;
  } | null>(null);

  const handleResearch = async () => {
    if (!query.trim() && !targetUrl.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/pm/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: query.trim(),
          targetUrl: targetUrl.trim() || undefined,
          depth,
          language,
          projectId: activeProject?.id,
          provider,
        }),
      });
      const data = await requireJsonResponse<{
        liveSearchUsed: boolean;
        searchProvider: string;
        statusNoticeAr: string;
        summaryMarkdown: string;
        sources: Array<{ title: string; url: string; snippet?: string }>;
        model: string;
        durationMs: number;
      }>(res, 'تعذّر إجراء البحث.');
      setResult(data);
      if (activeProject) void onRefreshActiveProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إتمام البحث حالياً.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-cyan-500/20 bg-[#0B1020]/90 p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <Globe2 className="w-5 h-5 text-cyan-400" />
          <div>
            <h2 className="font-display text-lg font-bold text-white">SMART RESEARCH — البحث الذكي والمصادر الحقيقية</h2>
            <p className="text-xs text-slate-400">
              بحث ويب متصل عبر محرك البحث الذكي في DABERHA AI أو تحليل رابط عام مباشر بحماية SSRF مع فصل صريح بين الحقائق المؤكدة والاستنتاجات.
            </p>
          </div>
        </div>

        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="اكتب سؤال البحث أو الموضوع (مثال: أحدث اتجاهات التجارة الإلكترونية في العراق 2026)..."
          className="w-full rounded-xl bg-slate-950/80 border border-white/15 px-4 py-2.5 text-sm text-white placeholder:text-slate-500"
        />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            dir="ltr"
            placeholder="https://... (رابط عام اختياري لتحليله مباشرة)"
            className="md:col-span-2 rounded-xl bg-slate-950/80 border border-white/15 px-3.5 py-2 text-xs font-mono text-cyan-200 placeholder:text-slate-500"
          />
          <div className="flex gap-2">
            <select
              value={depth}
              onChange={(e) => setDepth(e.target.value as 'quick' | 'deep')}
              className="flex-1 rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-xs text-white"
            >
              <option value="quick">بحث سريع</option>
              <option value="deep">بحث معمّق</option>
            </select>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'ar' | 'en')}
              className="rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-xs text-white"
            >
              <option value="ar">العربية</option>
              <option value="en">EN</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void handleResearch()}
            disabled={loading || (!query.trim() && !targetUrl.trim())}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            <span>{loading ? 'جاري البحث والتحقق...' : 'ابدأ البحث الذكي'}</span>
          </button>
        </div>

        {error && <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</div>}
      </div>

      {result && (
        <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-5 space-y-4">
          <div
            className={`rounded-xl px-4 py-2.5 text-xs border ${
              result.liveSearchUsed
                ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
                : 'border-amber-400/35 bg-amber-500/10 text-amber-200'
            }`}
          >
            {result.statusNoticeAr}
          </div>

          <MarkdownRenderer content={result.summaryMarkdown} />

          {result.sources.length > 0 && (
            <div className="pt-3 border-t border-white/10 space-y-2">
              <h4 className="text-xs font-bold text-cyan-300">المصادر والروابط الفعلية ({result.sources.length})</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {result.sources.map((src, i) => (
                  <a
                    key={i}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-xl border border-white/10 bg-slate-950/75 hover:border-cyan-400/40 p-3 flex items-start justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{src.title}</div>
                      <div className="text-[11px] text-cyan-400 font-mono truncate mt-0.5" dir="ltr">
                        {src.url}
                      </div>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ==========================================
// AI MODEL CENTER
// ==========================================

interface ModelCenterPayload {
  providers: Array<{
    id: 'gemini' | 'groq' | 'openrouter';
    name: string;
    envVarName: string;
    configured: boolean;
    connected: boolean;
    defaultModel: string | null;
    models: Array<{ id: string; label: string; available: boolean }>;
    statusNoteAr: string;
  }>;
  diagnostics: {
    totalRecorded: number;
    successRate: number;
    avgLatencyMs: number;
  };
  recentRequests: Array<{
    id: number;
    toolSlug: string;
    provider: string;
    model: string;
    durationMs: number;
    success: boolean;
    errorCode: string | null;
  }>;
}

export function ModelCenterTab({
  apiFetch,
  provider,
  speedMode,
  onChangeProvider,
  onChangeModel,
  onChangeSpeedMode,
}: {
  apiFetch: (url: string, options?: RequestInit) => Promise<Response>;
  provider: 'auto' | 'gemini' | 'groq' | 'openrouter';
  speedMode: 'auto' | 'fast' | 'quality';
  onChangeProvider: (p: 'auto' | 'gemini' | 'groq' | 'openrouter') => void;
  onChangeModel: (m: string) => void;
  onChangeSpeedMode: (s: 'auto' | 'fast' | 'quality') => void;
}) {
  const [data, setData] = useState<ModelCenterPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const loadModels = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/pm/models');
      const payload = await requireJsonResponse<ModelCenterPayload>(res);
      setData(payload);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadModels();
  }, []);

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-cyan-500/20 bg-[#0B1020]/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Cpu className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">أوضاع تشغيل DABERHA AI — التحكم الذكي بالأداء</h2>
              <p className="text-xs text-slate-400">
                اختر وضع التشغيل المناسب لمهامك (Auto / Smart / Fast / Pro / Ultra) مع تبديل تلقائي ومراقبة الأداء.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadModels()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث الحالة</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {(['auto', 'fast', 'quality'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onChangeSpeedMode(m)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                speedMode === m
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/10 bg-slate-950 text-slate-300'
              }`}
            >
              {m === 'auto'
                ? 'DABERHA AI Smart (توازن ذكي)'
                : m === 'fast'
                  ? 'DABERHA AI Fast (أقصى سرعة)'
                  : 'DABERHA AI Pro / Ultra (أعلى دقة)'}
            </button>
          ))}
        </div>

        <p className="text-[11px] text-slate-400 bg-slate-950/60 border border-white/10 rounded-xl px-3.5 py-2 leading-5">
          {DABERHA_TRANSPARENCY_NOTE_AR}
        </p>

        {data && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {data.providers.map((prov) => (
              <div
                key={prov.id}
                className={`rounded-2xl border p-4 space-y-3 ${
                  provider === prov.id
                    ? 'border-cyan-400 bg-cyan-500/[0.08]'
                    : 'border-white/10 bg-slate-950/75'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-sm text-white">{getBrandedProviderLabel(prov.id)}</h3>
                    <span className="text-[10px] text-slate-400">{getBrandedProviderSubtitleAr(prov.id)}</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                      prov.connected
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {prov.connected ? 'نشط' : 'غير مفعّل'}
                  </span>
                </div>

                <p className="text-xs text-slate-400">{prov.statusNoteAr}</p>

                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {prov.models.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      disabled={!prov.connected}
                      onClick={() => {
                        onChangeProvider(prov.id);
                        onChangeModel(m.id);
                      }}
                      className="w-full text-right px-2.5 py-1.5 rounded-lg bg-white/[0.03] hover:bg-cyan-500/15 border border-white/10 text-[11px] text-slate-200 flex items-center justify-between gap-2 disabled:opacity-40 cursor-pointer"
                    >
                      <span className="truncate">
                        {m.label || getBrandedModeLabel(m.id)}
                      </span>
                      <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {data && (
        <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Activity className="w-4 h-4 text-cyan-400" />
            <span>مراقبة الأداء وسرعة الاستجابة الحية في DABERHA AI</span>
          </div>
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl bg-slate-950/75 border border-white/10 p-3">
              <div className="text-[11px] text-slate-400">الطلبات المسجلة</div>
              <div className="text-lg font-mono font-bold text-white mt-1">{data.diagnostics.totalRecorded}</div>
            </div>
            <div className="rounded-xl bg-slate-950/75 border border-white/10 p-3">
              <div className="text-[11px] text-slate-400">نسبة النجاح</div>
              <div className="text-lg font-mono font-bold text-emerald-300 mt-1">{data.diagnostics.successRate}%</div>
            </div>
            <div className="rounded-xl bg-slate-950/75 border border-white/10 p-3">
              <div className="text-[11px] text-slate-400">متوسط الاستجابة</div>
              <div className="text-lg font-mono font-bold text-cyan-300 mt-1">
                {(data.diagnostics.avgLatencyMs / 1000).toFixed(2)}s
              </div>
            </div>
          </div>

          {data.recentRequests.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full text-xs text-right">
                <thead className="bg-slate-950 text-slate-400">
                  <tr>
                    <th className="px-3 py-2">الأداة</th>
                    <th className="px-3 py-2">محرك التشغيل</th>
                    <th className="px-3 py-2">وضع DABERHA AI</th>
                    <th className="px-3 py-2">الزمن</th>
                    <th className="px-3 py-2">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 text-slate-200">
                  {data.recentRequests.slice(0, 12).map((req) => (
                    <tr key={req.id}>
                      <td className="px-3 py-2 font-mono">{req.toolSlug}</td>
                      <td className="px-3 py-2">{getBrandedProviderLabel(req.provider)}</td>
                      <td className="px-3 py-2 font-mono text-cyan-300" dir="ltr">
                        {getBrandedModeLabel(req.model)}
                      </td>
                      <td className="px-3 py-2 font-mono">{(req.durationMs / 1000).toFixed(2)}s</td>
                      <td className="px-3 py-2">
                        <span className={req.success ? 'text-emerald-400' : 'text-rose-400'}>
                          {req.success ? 'OK' : req.errorCode || 'ERR'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ==========================================
// PROJECT MEMORY (USER-ISOLATED PER PROJECT)
// ==========================================

export function ProjectMemoryTab({
  apiFetch,
  isAuthenticated,
  activeProject,
  memory,
  onOpenAuthModal,
  onRefreshActiveProject,
}: PmSharedProps & { isAuthenticated: boolean; memory: PmMemoryRecord[] }) {
  const [entryType, setEntryType] = useState<'decision' | 'note' | 'code' | 'edit'>('decision');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);

  if (!isAuthenticated || !activeProject) {
    return (
      <div className="rounded-2xl border border-dashed border-violet-400/30 bg-[#0B1020]/90 p-8 text-center space-y-3">
        <Brain className="w-8 h-8 text-violet-400 mx-auto" />
        <h3 className="font-display text-base font-bold text-white">ذاكرة المشروع المستقلة (PROJECT MEMORY)</h3>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          سجّل الدخول واختر مشروعاً لحفظ قراراته، أكواده، ملفاته، وتعديلاته في ذاكرة معزولة بحسابك يقرأها جميع الوكلاء تلقائياً.
        </p>
        {!isAuthenticated && (
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="px-4 py-2 rounded-xl bg-violet-600 text-white font-bold text-xs cursor-pointer"
          >
            تسجيل الدخول
          </button>
        )}
      </div>
    );
  }

  const handleAddMemory = async () => {
    if (!title.trim() || !content.trim()) return;
    setSaving(true);
    try {
      const res = await apiFetch(`/api/pm/projects/${activeProject.id}/memory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entryType, title: title.trim(), content: content.trim() }),
      });
      await requireJsonResponse(res);
      setTitle('');
      setContent('');
      await onRefreshActiveProject();
    } catch {
      // ignore
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-violet-500/25 bg-[#0B1020]/90 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Brain className="w-5 h-5 text-violet-400" />
          <h2 className="font-display text-lg font-bold text-white">ذاكرة المشروع — {activeProject.title}</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <select
            value={entryType}
            onChange={(e) => setEntryType(e.target.value as 'decision' | 'note' | 'code' | 'edit')}
            className="rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-xs text-white"
          >
            <option value="decision">قرار معماري / تجاري</option>
            <option value="note">ملاحظة وتوجيه</option>
            <option value="code">مرجع كود</option>
            <option value="edit">سجل تعديل</option>
          </select>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="عنوان العنصر في الذاكرة..."
            className="sm:col-span-2 rounded-xl bg-slate-950/80 border border-white/15 px-3.5 py-2 text-xs text-white"
          />
        </div>
        <textarea
          rows={2}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="اكتب التفاصيل أو القرارات التي تريد أن يتذكرها الذكاء الاصطناعي طوال العمل على المشروع..."
          className="w-full rounded-xl bg-slate-950/80 border border-white/15 px-3.5 py-2 text-xs text-white"
        />
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void handleAddMemory()}
            disabled={saving || !title.trim() || !content.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            <span>حفظ في ذاكرة المشروع</span>
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {memory.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-6 text-center text-xs text-slate-400">
            ذاكرة المشروع فارغة حالياً — ستتم إضافة كل خطوة وتقرير وملف تلقائياً هنا.
          </div>
        ) : (
          memory.map((item) => (
            <div key={item.id} className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm text-white">{item.title}</span>
                <span className="px-2 py-0.5 rounded bg-violet-500/15 text-[10px] text-violet-300">
                  {item.entryType}
                </span>
              </div>
              <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed line-clamp-6">
                {item.content}
              </p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
