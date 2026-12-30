import { useEffect, useState } from 'react';
import {
  Code2,
  Download,
  Eye,
  Globe,
  Loader2,
  MessageSquare,
  Monitor,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { WEBSITE_SITE_TYPES } from '../../utils/projectMasterLogic';
import { requireJsonResponse } from '../../utils/safeJson';
import { downloadZipFromApi, type PmSharedProps } from './types';

interface WebsiteResult {
  siteTitle: string;
  summary: string;
  pages: string[];
  previewHtml: string;
  files: Array<{ path: string; content: string }>;
  dbSchemaSql?: string;
  cmsNotes?: string;
  deploymentNoticeAr?: string;
  provider?: string;
  model?: string;
  durationMs?: number;
}

export function WebsiteBuilderTab({
  apiFetch,
  activeProject,
  provider,
  selectedModel,
  speedMode,
  starterPrompt,
  onRefreshActiveProject,
}: PmSharedProps) {
  const [siteType, setSiteType] = useState<string>('company');
  const [direction, setDirection] = useState<'rtl' | 'ltr'>('rtl');
  const [prompt, setPrompt] = useState(starterPrompt || '');
  const [includeForms, setIncludeForms] = useState(true);
  const [includeDbSchema, setIncludeDbSchema] = useState(false);
  const [includeCms, setIncludeCms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [site, setSite] = useState<WebsiteResult | null>(null);
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [selectedFileIdx, setSelectedFileIdx] = useState(0);

  // Iterative chat edit
  const [editInstruction, setEditInstruction] = useState('');
  const [editing, setEditing] = useState(false);
  const [lastEditNote, setLastEditNote] = useState<string | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);

  useEffect(() => {
    if (starterPrompt && !prompt) setPrompt(starterPrompt);
  }, [starterPrompt, prompt]);

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    setLastEditNote(null);
    try {
      const res = await apiFetch('/api/pm/website/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          siteType,
          direction,
          includeForms,
          includeDbSchema,
          includeCms,
          projectId: activeProject?.id,
          provider,
          model: selectedModel || undefined,
          mode: speedMode,
        }),
      });
      const data = await requireJsonResponse<WebsiteResult>(res, 'تعذّر إنشاء الموقع.');
      setSite(data);
      setSelectedFileIdx(0);
      setViewMode('preview');
      if (activeProject) void onRefreshActiveProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إنشاء الموقع حالياً.');
    } finally {
      setLoading(false);
    }
  };

  const handleChatEdit = async () => {
    if (!site || !editInstruction.trim()) return;
    setEditing(true);
    setError(null);
    try {
      const res = await apiFetch('/api/pm/website/chat-edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instruction: editInstruction.trim(),
          currentPreviewHtml: site.previewHtml,
          currentFiles: site.files,
          projectId: activeProject?.id,
          provider,
          model: selectedModel || undefined,
        }),
      });
      const data = await requireJsonResponse<{
        changeSummary: string;
        previewHtml: string;
        files: Array<{ path: string; content: string }>;
      }>(res, 'تعذّر تطبيق التعديل.');
      setSite({
        ...site,
        previewHtml: data.previewHtml,
        files: data.files,
      });
      setLastEditNote(data.changeSummary);
      setEditInstruction('');
      if (activeProject) void onRefreshActiveProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تعديل الموقع.');
    } finally {
      setEditing(false);
    }
  };

  const handleExportZip = async () => {
    if (!site) return;
    setDownloadingZip(true);
    setError(null);
    try {
      await downloadZipFromApi(apiFetch, site.siteTitle, site.files);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تنزيل ملف ZIP.');
    } finally {
      setDownloadingZip(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Builder Configuration */}
      <div className="rounded-2xl border border-cyan-500/20 bg-[#0B1020]/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Globe className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">WEBSITE BUILDER AI — منشئ المواقع الاحترافي</h2>
              <p className="text-xs text-slate-400">
                إنشاء مواقع متعددة الصفحات مع معاينة فورية آمنة، تعديل بالمحادثة بدون إعادة بناء، وتصدير حقيقي بصيغة ZIP.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-slate-950 p-1">
            {(['rtl', 'ltr'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDirection(d)}
                className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                  direction === d ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                {d === 'rtl' ? 'عربي RTL' : 'English LTR'}
              </button>
            ))}
          </div>
        </div>

        {/* 10 Site Types */}
        <div className="flex flex-wrap gap-2">
          {WEBSITE_SITE_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSiteType(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                siteType === t.id
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
              }`}
            >
              {t.labelAr}
            </button>
          ))}
        </div>

        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="صف الموقع بالتفصيل: الاسم، الأقسام، الألوان المفضلة، المنتجات أو الخدمات..."
          className="w-full rounded-xl bg-slate-950/80 border border-white/15 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeForms}
                onChange={(e) => setIncludeForms(e.target.checked)}
                className="accent-cyan-400"
              />
              <span>نماذج تسجيل وتواصل</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeDbSchema}
                onChange={(e) => setIncludeDbSchema(e.target.checked)}
                className="accent-cyan-400"
              />
              <span>مخطط قاعدة بيانات SQL</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeCms}
                onChange={(e) => setIncludeCms(e.target.checked)}
                className="accent-cyan-400"
              />
              <span>هيكلة إدارة محتوى CMS</span>
            </label>
          </div>

          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={loading || !prompt.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 hover:from-cyan-400 hover:to-violet-500 disabled:opacity-50 text-white font-bold text-sm cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{loading ? 'جاري بناء الموقع...' : 'إنشاء الموقع الآن'}</span>
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200">
            {error}
          </div>
        )}
      </div>

      {/* Live Preview & Code Workspace */}
      {site && (
        <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-slate-950/70">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm text-white">{site.siteTitle}</span>
              <span className="text-[11px] px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                {site.files.length} ملفات
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg border border-white/10 bg-slate-900 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs cursor-pointer ${
                    viewMode === 'preview' ? 'bg-cyan-500 text-slate-950 font-bold' : 'text-slate-300'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>معاينة فورية</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('code')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs cursor-pointer ${
                    viewMode === 'code' ? 'bg-cyan-500 text-slate-950 font-bold' : 'text-slate-300'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>الأكواد والملفات</span>
                </button>
              </div>

              {viewMode === 'preview' && (
                <div className="flex rounded-lg border border-white/10 bg-slate-900 p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('desktop')}
                    title="معاينة حاسوب"
                    className={`p-1.5 rounded cursor-pointer ${
                      previewDevice === 'desktop' ? 'bg-white/15 text-cyan-300' : 'text-slate-400'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('mobile')}
                    title="معاينة هاتف"
                    className={`p-1.5 rounded cursor-pointer ${
                      previewDevice === 'mobile' ? 'bg-white/15 text-cyan-300' : 'text-slate-400'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleExportZip()}
                disabled={downloadingZip}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-semibold cursor-pointer"
              >
                {downloadingZip ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                <span>تنزيل ZIP حقيقي</span>
              </button>
            </div>
          </div>

          {site.deploymentNoticeAr && (
            <div className="px-4 py-2 bg-cyan-500/[0.06] border-b border-white/10 text-[11px] text-cyan-200">
              {site.deploymentNoticeAr}
            </div>
          )}

          {viewMode === 'preview' ? (
            <div className="p-4 bg-slate-950/90 flex justify-center">
              <iframe
                title={site.siteTitle}
                sandbox="allow-scripts"
                srcDoc={site.previewHtml}
                className={`rounded-xl border border-white/15 bg-white transition-all ${
                  previewDevice === 'mobile' ? 'w-[390px] h-[640px]' : 'w-full h-[560px]'
                }`}
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-4 min-h-[420px]">
              <div className="border-b md:border-b-0 md:border-l border-white/10 bg-slate-950/60 p-3 space-y-1">
                {site.files.map((f, idx) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => setSelectedFileIdx(idx)}
                    className={`w-full text-left px-3 py-2 rounded-lg font-mono text-xs cursor-pointer ${
                      selectedFileIdx === idx
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30'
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
                  {site.files[selectedFileIdx]?.content || ''}
                </pre>
              </div>
            </div>
          )}

          {/* Iterative Chat Editor */}
          <div className="p-4 border-t border-white/10 bg-slate-950/70 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-violet-300">
              <MessageSquare className="w-4 h-4" />
              <span>تعديل الموقع بالمحادثة (بدون إعادة بناء من الصفر)</span>
            </div>
            {lastEditNote && (
              <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-2">
                آخر تعديل مطبّق: {lastEditNote}
              </div>
            )}
            <div className="flex gap-2">
              <input
                value={editInstruction}
                onChange={(e) => setEditInstruction(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleChatEdit();
                  }
                }}
                placeholder="مثال: غيّر اللون الرئيسي إلى ذهبي وأضف قسم الأسئلة الشائعة وزر واتساب..."
                className="flex-1 rounded-xl bg-slate-900 border border-white/15 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleChatEdit()}
                disabled={editing || !editInstruction.trim()}
                className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold text-xs cursor-pointer"
              >
                {editing ? <Loader2 className="w-4 h-4 animate-spin" /> : 'طبّق التعديل'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
