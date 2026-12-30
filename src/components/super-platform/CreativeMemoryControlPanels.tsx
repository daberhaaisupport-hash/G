import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Brain,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Loader2,
  Palette,
  Play,
  Plus,
  Server,
  Shield,
  Sparkles,
  Trash2,
  Workflow,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { CREATIVE_PLATFORM_FORMATS, MULTI_AGENT_ROSTER, type MultiAgentRoleId } from '../../utils/superPlatformLogic';
import { parseJsonResponse } from '../../utils/safeJson';

// =========================================================================
// 1. CREATIVE STUDIO PANEL
// =========================================================================

export function CreativeStudioPanel({
  uiLang,
  videoNoteAr,
}: {
  uiLang: 'ar' | 'en';
  videoNoteAr: string;
}) {
  const { apiFetch } = useAuth();
  const isEn = uiLang === 'en';

  const [taskType, setTaskType] = useState<
    'script' | 'ad' | 'social' | 'reels_ideas' | 'storyboard' | 'marketing' | 'video_seo' | 'subtitles'
  >('script');
  const [platform, setPlatform] = useState('reels');
  const [tone, setTone] = useState('احترافية وجذابة');
  const [topic, setTopic] = useState('');
  const [generateVisual, setGenerateVisual] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [output, setOutput] = useState<{
    contentMarkdown: string;
    srtContent: string | null;
    imageResult: { imageDataUrl: string; model: string } | null;
    imageError?: string | null;
    durationMs: number;
  } | null>(null);

  const handleGenerate = async () => {
    if (!topic.trim() || loading) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch('/api/super/creative/generate', {
        method: 'POST',
        body: JSON.stringify({
          taskType,
          topic: topic.trim(),
          platform,
          tone,
          language: uiLang,
          generateVisual,
        }),
      });
      const parsed = await parseJsonResponse<{
        contentMarkdown: string;
        srtContent: string | null;
        imageResult: { imageDataUrl: string; model: string } | null;
        imageError?: string | null;
        durationMs: number;
      }>(res, 'تعذّر توليد المحتوى الإبداعي.');
      if (!parsed.ok || !parsed.data) {
        setErrorMsg(parsed.errorAr || 'تعذّر توليد المحتوى الإبداعي.');
        return;
      }
      setOutput(parsed.data);
    } finally {
      setLoading(false);
    }
  };

  const downloadSrt = () => {
    if (!output?.srtContent) return;
    const blob = new Blob([output.srtContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `daberha-subtitles-${Date.now()}.srt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const taskOptions = [
    { id: 'script' as const, ar: 'سيناريو فيديو', en: 'Video Script' },
    { id: 'ad' as const, ar: 'نص إعلاني', en: 'Ad Copy' },
    { id: 'social' as const, ar: 'منشورات سوشال', en: 'Social Posts' },
    { id: 'reels_ideas' as const, ar: 'أفكار Reels/Shorts', en: 'Reels / Shorts Ideas' },
    { id: 'storyboard' as const, ar: 'Storyboard مصوّر', en: 'Storyboard' },
    { id: 'marketing' as const, ar: 'فكرة تسويقية', en: 'Marketing Concept' },
    { id: 'video_seo' as const, ar: 'عناوين ووصف SEO', en: 'Video Titles & SEO' },
    { id: 'subtitles' as const, ar: 'ملف ترجمة SRT', en: 'SRT Subtitles' },
  ];

  return (
    <div className="space-y-5">
      <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Palette className="w-5 h-5 text-cyan-400" />
            <span>{isEn ? 'DABERHA Creative Studio' : 'الاستوديو الإبداعي المتكامل (Creative Studio)'}</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {isEn
              ? 'Scripts, high-converting ads, Reels/Shorts concepts, storyboards, downloadable SRT subtitles, and real AI concept visuals.'
              : 'سيناريوهات، إعلانات، منشورات سوشال، أفكار Reels وShorts، لوحات قصصية، ملفات ترجمة SRT جاهزة، وتوليد صور مرجعية حقيقية.'}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {taskOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTaskType(opt.id)}
              className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                taskType === opt.id
                  ? 'bg-cyan-500/10 border-cyan-400/60 text-white'
                  : 'bg-[#070C18] border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              {isEn ? opt.en : opt.ar}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">
              {isEn ? 'Platform & Aspect Ratio' : 'المنصة والمقاس'}
            </label>
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
              className="w-full rounded-lg bg-[#070C18] border border-slate-800 px-3 py-2 text-xs text-slate-200"
            >
              {CREATIVE_PLATFORM_FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.labelAr} ({f.ratio} · {f.dimensions})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">
              {isEn ? 'Tone of Voice' : 'نبرة المحتوى'}
            </label>
            <input
              type="text"
              value={tone}
              onChange={(e) => setTone(e.target.value)}
              className="w-full rounded-lg bg-[#070C18] border border-slate-800 px-3 py-2 text-xs text-slate-200"
            />
          </div>
        </div>

        <textarea
          rows={3}
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder={
            isEn
              ? 'Describe your product, brand, or campaign topic...'
              : 'صف المنتج، المشروع، أو فكرة الحملة الإبداعية بالتفصيل...'
          }
          className="w-full rounded-lg bg-[#070C18] border border-slate-800 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/70"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={generateVisual}
              onChange={(e) => setGenerateVisual(e.target.checked)}
              className="accent-cyan-500"
            />
            <ImageIcon className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              {isEn
                ? 'Also generate a real concept visual (free verified image engine)'
                : 'توليد صورة مرجعية حقيقية أيضاً (محرك صور DABERHA المجاني)'}
            </span>
          </label>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={loading || topic.trim().length < 3}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-sm cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{isEn ? 'Generate Creative Pack' : 'توليد المحتوى الإبداعي'}</span>
          </button>
        </div>

        <div className="rounded-lg bg-[#070C18] border border-slate-800/80 px-3.5 py-2.5 text-[11px] text-slate-400">
          {videoNoteAr}
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {output && (
        <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <span className="text-xs font-bold text-white">
              {isEn ? 'Creative Output' : 'المخرجات الإبداعية الجاهزة'}
            </span>
            {output.srtContent && (
              <button
                type="button"
                onClick={downloadSrt}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isEn ? 'Download .SRT' : 'تحميل ملف .SRT'}</span>
              </button>
            )}
          </div>

          {output.imageResult && (
            <div className="rounded-lg overflow-hidden border border-slate-800 bg-[#050912] max-w-md">
              <img
                src={output.imageResult.imageDataUrl}
                alt="DABERHA Creative Visual"
                className="w-full h-auto object-cover"
              />
            </div>
          )}
          {output.imageError && (
            <p className="text-xs text-amber-300">{output.imageError}</p>
          )}

          <div className="text-sm text-slate-200 whitespace-pre-wrap leading-8">
            {output.contentMarkdown}
          </div>

          {output.srtContent && (
            <pre
              dir="ltr"
              className="rounded-lg bg-[#050912] border border-slate-800 p-3 text-xs font-mono text-emerald-300 overflow-x-auto"
            >
              {output.srtContent}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

// =========================================================================
// 2. AUTOMATION WORKFLOWS PANEL
// =========================================================================

interface WorkflowItem {
  id: number;
  name: string;
  description: string;
  requiresApproval: boolean;
  steps: Array<{ title: string; agentId: MultiAgentRoleId; instruction: string }>;
  lastStatus: string;
  lastOutput: { finalOutput?: string; executedAtIso?: string } | null;
  runCount: number;
}

export function AutomationWorkflowsPanel({
  uiLang,
  onOpenAuth,
}: {
  uiLang: 'ar' | 'en';
  onOpenAuth: (mode: 'login' | 'register') => void;
}) {
  const { user, apiFetch } = useAuth();
  const isEn = uiLang === 'en';

  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [requiresApproval, setRequiresApproval] = useState(true);
  const [stepTitle, setStepTitle] = useState('التخطيط والتنفيذ');
  const [stepAgent, setStepAgent] = useState<MultiAgentRoleId>('planning');
  const [stepInstruction, setStepInstruction] = useState('');
  const [draftSteps, setDraftSteps] = useState<
    Array<{ title: string; agentId: MultiAgentRoleId; instruction: string }>
  >([]);

  const [runContext, setRunContext] = useState('');
  const [approvedIds, setApprovedIds] = useState<Record<number, boolean>>({});
  const [runningId, setRunningId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadWorkflows = useCallback(async () => {
    if (!user) return;
    const res = await apiFetch('/api/super/workflows');
    const parsed = await parseJsonResponse<{ workflows: WorkflowItem[] }>(res, 'تعذّر تحميل المسارات.');
    if (parsed.ok && parsed.data) setWorkflows(parsed.data.workflows || []);
  }, [apiFetch, user]);

  useEffect(() => {
    void loadWorkflows();
  }, [loadWorkflows]);

  const addDraftStep = () => {
    if (!stepTitle.trim() || !stepInstruction.trim()) return;
    setDraftSteps((prev) => [
      ...prev,
      { title: stepTitle.trim(), agentId: stepAgent, instruction: stepInstruction.trim() },
    ]);
    setStepTitle('');
    setStepInstruction('');
  };

  const handleCreate = async () => {
    if (!name.trim() || draftSteps.length === 0) return;
    setErrorMsg(null);
    const res = await apiFetch('/api/super/workflows', {
      method: 'POST',
      body: JSON.stringify({
        name: name.trim(),
        description: description.trim(),
        requiresApproval,
        steps: draftSteps,
      }),
    });
    const parsed = await parseJsonResponse(res, 'تعذّر إنشاء المسار.');
    if (!parsed.ok) {
      setErrorMsg(parsed.errorAr || 'تعذّر إنشاء المسار.');
      return;
    }
    setName('');
    setDescription('');
    setDraftSteps([]);
    void loadWorkflows();
  };

  const handleRunWorkflow = async (wf: WorkflowItem) => {
    setRunningId(wf.id);
    setErrorMsg(null);
    try {
      const res = await apiFetch(`/api/super/workflows/${wf.id}/run`, {
        method: 'POST',
        body: JSON.stringify({
          inputContext: runContext.trim(),
          approved: Boolean(approvedIds[wf.id]),
          language: uiLang,
        }),
      });
      const parsed = await parseJsonResponse(res, 'تعذّر تشغيل مسار الأتمتة.');
      if (!parsed.ok) {
        setErrorMsg(parsed.errorAr || 'تعذّر تشغيل مسار الأتمتة.');
        return;
      }
      void loadWorkflows();
    } finally {
      setRunningId(null);
    }
  };

  const handleDelete = async (id: number) => {
    const res = await apiFetch(`/api/super/workflows/${id}`, { method: 'DELETE' });
    if (res.ok) setWorkflows((prev) => prev.filter((w) => w.id !== id));
  };

  if (!user) {
    return (
      <div className="rounded-xl bg-[#0B1120] border border-slate-800 p-8 text-center space-y-3">
        <Workflow className="w-8 h-8 text-cyan-400 mx-auto" />
        <h3 className="text-base font-bold text-white">
          {isEn ? 'Sign in to build Automation Workflows' : 'سجّل الدخول لإنشاء مسارات الأتمتة القابلة لإعادة التشغيل'}
        </h3>
        <button
          type="button"
          onClick={() => onOpenAuth('login')}
          className="px-5 py-2 rounded-lg bg-cyan-500 text-slate-950 font-bold text-xs cursor-pointer"
        >
          {isEn ? 'Sign In' : 'تسجيل الدخول'}
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      <div className="xl:col-span-5 rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <Workflow className="w-5 h-5 text-cyan-400" />
          <span>{isEn ? 'Create Reusable Workflow' : 'إنشاء مسار عمل مؤتمت (Workflow)'}</span>
        </h2>

        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={isEn ? 'Workflow Name (e.g., Weekly Market Report)' : 'اسم المسار (مثال: تقرير محتوى أسبوعي)'}
          className="w-full rounded-lg bg-[#070C18] border border-slate-800 px-3.5 py-2 text-xs text-slate-100"
        />
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={isEn ? 'Short description' : 'وصف مختصر للمسار'}
          className="w-full rounded-lg bg-[#070C18] border border-slate-800 px-3.5 py-2 text-xs text-slate-100"
        />

        <div className="rounded-lg bg-[#070C18] border border-slate-800 p-3 space-y-2.5">
          <div className="text-xs font-semibold text-slate-300">
            {isEn ? 'Add Workflow Step' : 'إضافة خطوة للمسار'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={stepTitle}
              onChange={(e) => setStepTitle(e.target.value)}
              placeholder={isEn ? 'Step title' : 'عنوان الخطوة'}
              className="rounded-md bg-[#0B1120] border border-slate-800 px-3 py-1.5 text-xs text-slate-100"
            />
            <select
              value={stepAgent}
              onChange={(e) => setStepAgent(e.target.value as MultiAgentRoleId)}
              className="rounded-md bg-[#0B1120] border border-slate-800 px-2.5 py-1.5 text-xs text-slate-200"
            >
              {MULTI_AGENT_ROSTER.map((a) => (
                <option key={a.id} value={a.id}>
                  {isEn ? a.nameEn : a.nameAr}
                </option>
              ))}
            </select>
          </div>
          <textarea
            rows={2}
            value={stepInstruction}
            onChange={(e) => setStepInstruction(e.target.value)}
            placeholder={isEn ? 'Step instruction...' : 'التعليمات التفصيلية لهذه الخطوة...'}
            className="w-full rounded-md bg-[#0B1120] border border-slate-800 px-3 py-1.5 text-xs text-slate-100"
          />
          <button
            type="button"
            onClick={addDraftStep}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-cyan-300 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isEn ? 'Add Step' : 'إضافة الخطوة'}</span>
          </button>
        </div>

        {draftSteps.length > 0 && (
          <div className="space-y-1.5">
            {draftSteps.map((s, idx) => (
              <div
                key={idx}
                className="px-3 py-2 rounded-lg bg-[#070C18] border border-slate-800 text-xs flex items-center justify-between gap-2"
              >
                <span className="text-slate-200 truncate">
                  {idx + 1}. {s.title} ({s.agentId})
                </span>
                <button
                  type="button"
                  onClick={() => setDraftSteps((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-slate-500 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={requiresApproval}
            onChange={(e) => setRequiresApproval(e.target.checked)}
            className="accent-cyan-500"
          />
          <span>
            {isEn
              ? 'Require explicit approval before executing this workflow'
              : 'طلب موافقة صريحة من المستخدم قبل تنفيذ هذا المسار'}
          </span>
        </label>

        <button
          type="button"
          onClick={handleCreate}
          disabled={!name.trim() || draftSteps.length === 0}
          className="w-full py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-xs cursor-pointer"
        >
          {isEn ? 'Save Workflow' : 'حفظ مسار الأتمتة'}
        </button>

        {errorMsg && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
      </div>

      <div className="xl:col-span-7 space-y-4">
        <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-4">
          <input
            type="text"
            value={runContext}
            onChange={(e) => setRunContext(e.target.value)}
            placeholder={
              isEn
                ? 'Optional runtime context for next workflow run...'
                : 'سياق إضافي للتشغيل التالي (مثال: منتج جديد أو شهر محدد)...'
            }
            className="w-full rounded-lg bg-[#070C18] border border-slate-800 px-3.5 py-2 text-xs text-slate-100"
          />
        </div>

        {workflows.length === 0 ? (
          <div className="rounded-xl bg-[#0B1120] border border-slate-800 p-8 text-center text-xs text-slate-500">
            {isEn ? 'No saved workflows yet.' : 'لا توجد مسارات عمل محفوظة بعد.'}
          </div>
        ) : (
          workflows.map((wf) => (
            <div
              key={wf.id}
              className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">{wf.name}</h3>
                  <p className="text-xs text-slate-400">{wf.description}</p>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-400 tabular-nums">
                  <span>{wf.steps.length} خطوات</span>
                  <span>·</span>
                  <span>{wf.runCount} تشغيل</span>
                  <button
                    type="button"
                    onClick={() => void handleDelete(wf.id)}
                    aria-label="حذف المسار"
                    className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {wf.requiresApproval && (
                <label className="flex items-center gap-2 text-xs text-amber-300/90 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(approvedIds[wf.id])}
                    onChange={(e) =>
                      setApprovedIds((prev) => ({ ...prev, [wf.id]: e.target.checked }))
                    }
                    className="accent-cyan-500"
                  />
                  <span>
                    {isEn ? 'Approve execution of all steps' : 'أوافق على تشغيل جميع خطوات هذا المسار الآن'}
                  </span>
                </label>
              )}

              <button
                type="button"
                onClick={() => void handleRunWorkflow(wf)}
                disabled={runningId === wf.id || (wf.requiresApproval && !approvedIds[wf.id])}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-xs cursor-pointer"
              >
                {runningId === wf.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>{isEn ? 'Run Workflow' : 'تشغيل المسار'}</span>
              </button>

              {wf.lastOutput?.finalOutput && (
                <div className="rounded-lg bg-[#070C18] border border-slate-800 p-3.5 text-xs text-slate-200 whitespace-pre-wrap leading-7 max-h-60 overflow-y-auto">
                  {wf.lastOutput.finalOutput}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// =========================================================================
// 3. SMART MEMORY CENTER PANEL
// =========================================================================

interface MemoryRecord {
  id: number;
  scope: 'user' | 'project';
  category: string;
  title: string;
  content: string;
  autoSaved: boolean;
  updatedAt: string;
}

export function SmartMemoryPanel({
  uiLang,
  onOpenAuth,
}: {
  uiLang: 'ar' | 'en';
  onOpenAuth: (mode: 'login' | 'register') => void;
}) {
  const { user, apiFetch } = useAuth();
  const isEn = uiLang === 'en';

  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [autoSave, setAutoSave] = useState(true);
  const [scope, setScope] = useState<'user' | 'project'>('user');
  const [category, setCategory] = useState<'preference' | 'fact' | 'context' | 'summary' | 'decision'>(
    'preference'
  );
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadMemories = useCallback(async () => {
    if (!user) return;
    const res = await apiFetch('/api/super/memory');
    const parsed = await parseJsonResponse<{
      memoryAutoSave: boolean;
      memories: MemoryRecord[];
    }>(res, 'تعذّر تحميل الذاكرة الذكية.');
    if (parsed.ok && parsed.data) {
      setMemories(parsed.data.memories || []);
      setAutoSave(parsed.data.memoryAutoSave);
    }
  }, [apiFetch, user]);

  useEffect(() => {
    void loadMemories();
  }, [loadMemories]);

  const handleToggleAutoSave = async () => {
    const next = !autoSave;
    setAutoSave(next);
    await apiFetch('/api/super/memory/settings', {
      method: 'PATCH',
      body: JSON.stringify({ memoryAutoSave: next }),
    });
  };

  const handleAddMemory = async () => {
    if (!title.trim() || !content.trim() || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch('/api/super/memory', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          content: content.trim(),
          scope,
          category,
        }),
      });
      const parsed = await parseJsonResponse<{ memory: MemoryRecord }>(res, 'تعذّر حفظ الذاكرة.');
      if (!parsed.ok) {
        setErrorMsg(parsed.errorAr || 'تعذّر حفظ الذاكرة.');
        return;
      }
      setTitle('');
      setContent('');
      void loadMemories();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMemory = async (id: number) => {
    const res = await apiFetch(`/api/super/memory/${id}`, { method: 'DELETE' });
    if (res.ok) setMemories((prev) => prev.filter((m) => m.id !== id));
  };

  if (!user) {
    return (
      <div className="rounded-xl bg-[#0B1120] border border-slate-800 p-8 text-center space-y-3">
        <Brain className="w-8 h-8 text-cyan-400 mx-auto" />
        <h3 className="text-base font-bold text-white">
          {isEn ? 'Sign in to manage your Smart Memory' : 'سجّل الدخول لإدارة الذاكرة الذكية الخاصة بحسابك'}
        </h3>
        <button
          type="button"
          onClick={() => onOpenAuth('login')}
          className="px-5 py-2 rounded-lg bg-cyan-500 text-slate-950 font-bold text-xs cursor-pointer"
        >
          {isEn ? 'Sign In' : 'تسجيل الدخول'}
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      <div className="xl:col-span-5 rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Brain className="w-5 h-5 text-cyan-400" />
            <span>{isEn ? 'Add Persistent Memory' : 'إضافة ذاكرة ذكية دائمة'}</span>
          </h2>
          <button
            type="button"
            onClick={() => void handleToggleAutoSave()}
            className={`px-3 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
              autoSave
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-slate-700 bg-slate-900 text-slate-400'
            }`}
          >
            {autoSave ? (isEn ? 'Auto-Save: ON' : 'الحفظ التلقائي: مفعّل') : isEn ? 'Auto-Save: OFF' : 'الحفظ التلقائي: متوقف'}
          </button>
        </div>

        <div className="rounded-lg bg-[#070C18] border border-slate-800 p-3 text-[11px] text-slate-400 flex items-start gap-2">
          <Shield className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>
            {isEn
              ? 'Privacy Shield: Passwords, API keys, OTP codes, private keys, and bank cards are strictly blocked from being stored in Smart Memory.'
              : 'درع الخصوصية مفعّل: يمنع النظام تلقائياً حفظ كلمات المرور أو مفاتيح API أو رموز OTP أو بيانات البطاقات داخل الذاكرة.'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as 'user' | 'project')}
            className="rounded-lg bg-[#070C18] border border-slate-800 px-3 py-2 text-xs text-slate-200"
          >
            <option value="user">{isEn ? 'User Scope' : 'ذاكرة المستخدم'}</option>
            <option value="project">{isEn ? 'Project Scope' : 'ذاكرة المشروع'}</option>
          </select>
          <select
            value={category}
            onChange={(e) =>
              setCategory(e.target.value as 'preference' | 'fact' | 'context' | 'summary' | 'decision')
            }
            className="rounded-lg bg-[#070C18] border border-slate-800 px-3 py-2 text-xs text-slate-200"
          >
            <option value="preference">{isEn ? 'Preference' : 'تفضيل شخصي'}</option>
            <option value="fact">{isEn ? 'Fact' : 'حقيقة ثابتة'}</option>
            <option value="context">{isEn ? 'Work Context' : 'سياق عمل'}</option>
            <option value="decision">{isEn ? 'Decision' : 'قرار معتمد'}</option>
          </select>
        </div>

        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={isEn ? 'Memory title (e.g., Preferred coding stack)' : 'عنوان الذاكرة (مثال: أسلوب الكتابة المفضّل)'}
          className="w-full rounded-lg bg-[#070C18] border border-slate-800 px-3.5 py-2 text-xs text-slate-100"
        />
        <textarea
          rows={3}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder={isEn ? 'Detail to remember across tasks...' : 'المعلومة أو التفضيل الذي تريد أن يتذكره DABERHA AI...'}
          className="w-full rounded-lg bg-[#070C18] border border-slate-800 px-3.5 py-2 text-xs text-slate-100"
        />

        <button
          type="button"
          onClick={handleAddMemory}
          disabled={saving || title.trim().length < 2 || content.trim().length < 3}
          className="w-full py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-xs cursor-pointer"
        >
          {saving ? (isEn ? 'Saving...' : 'جارٍ الحفظ...') : isEn ? 'Save Memory' : 'حفظ في الذاكرة الذكية'}
        </button>

        {errorMsg && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
      </div>

      <div className="xl:col-span-7 rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">
            {isEn ? `Stored Memories (${memories.length})` : `الذكريات المحفوظة (${memories.length})`}
          </h3>
        </div>
        {memories.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center">
            {isEn ? 'No stored memories yet.' : 'لا توجد عناصر محفوظة في الذاكرة بعد.'}
          </p>
        ) : (
          <div className="space-y-2.5 max-h-[540px] overflow-y-auto pe-1">
            {memories.map((m) => (
              <div
                key={m.id}
                className="rounded-lg bg-[#070C18] border border-slate-800 p-3.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-white">
                    {m.title}{' '}
                    <span className="font-normal text-slate-400">
                      · {m.scope}/{m.category} {m.autoSaved ? '(تلقائي)' : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteMemory(m.id)}
                    aria-label="حذف الذاكرة"
                    className="text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs text-slate-300 leading-6">{m.content}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// =========================================================================
// 4. CONTROL CENTER (USER DASHBOARD + ADMIN ENGINE TELEMETRY)
// =========================================================================

export function ControlCenterPanel({
  uiLang,
  onOpenAuth,
}: {
  uiLang: 'ar' | 'en';
  onOpenAuth: (mode: 'login' | 'register') => void;
}) {
  const { user, apiFetch } = useAuth();
  const isEn = uiLang === 'en';

  const [userOverview, setUserOverview] = useState<{
    counts: Record<string, number>;
    recentRuns: Array<{ id: number; mode: string; status: string; goal: string; totalDurationMs: number }>;
  } | null>(null);
  const [adminOverview, setAdminOverview] = useState<{
    verifiedCostUsd: number;
    platformTotals: Record<string, number>;
    engineCenter: {
      totalVerifiedFreeModels: number;
      engines: Array<{
        id: string;
        name: string;
        configured: boolean;
        connected: boolean;
        freeStatusAr: string;
        models: Array<{ id: string; allowed: boolean }>;
        stats: { requests: number; errors: number; avgLatencyMs: number | null };
      }>;
      alerts: Array<{ id: number; titleAr: string; detailAr: string }>;
    };
  } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    Promise.all([
      apiFetch('/api/super/user-overview').then((r) => parseJsonResponse(r, '')),
      user.role === 'admin'
        ? apiFetch('/api/super/admin-overview').then((r) => parseJsonResponse(r, ''))
        : Promise.resolve(null),
    ])
      .then(([uRes, aRes]) => {
        if (!active) return;
        if (uRes?.ok && uRes.data) setUserOverview(uRes.data as typeof userOverview);
        if (aRes && aRes.ok && aRes.data) setAdminOverview(aRes.data as typeof adminOverview);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiFetch, user]);

  if (!user) {
    return (
      <div className="rounded-xl bg-[#0B1120] border border-slate-800 p-8 text-center space-y-3">
        <Activity className="w-8 h-8 text-cyan-400 mx-auto" />
        <h3 className="text-base font-bold text-white">
          {isEn ? 'Sign in to access Control Center' : 'سجّل الدخول لفتح مركز التحكم والإحصاءات الحقيقية'}
        </h3>
        <button
          type="button"
          onClick={() => onOpenAuth('login')}
          className="px-5 py-2 rounded-lg bg-cyan-500 text-slate-950 font-bold text-xs cursor-pointer"
        >
          {isEn ? 'Sign In' : 'تسجيل الدخول'}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {loading && (
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          <span>{isEn ? 'Loading real account metrics...' : 'جارٍ تحميل بيانات مركز التحكم الحقيقية...'}</span>
        </div>
      )}

      {/* User Control Center */}
      {userOverview && (
        <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Activity className="w-5 h-5 text-cyan-400" />
            <span>{isEn ? 'User Control Center' : 'لوحة تحكم المستخدم'}</span>
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: isEn ? 'Agent Runs' : 'مهام الوكيل', val: userOverview.counts.agentRuns },
              { label: isEn ? 'Memories' : 'الذكريات', val: userOverview.counts.memories },
              { label: isEn ? 'Code Projects' : 'مشاريع البرمجة', val: userOverview.counts.codingProjects },
              { label: isEn ? 'Workflows' : 'مسارات الأتمتة', val: userOverview.counts.workflows },
              { label: isEn ? 'Workspaces' : 'مشاريع العمل', val: userOverview.counts.workspaceProjects },
              { label: isEn ? 'Usage Events' : 'عمليات الذكاء', val: userOverview.counts.totalUsageEvents },
            ].map((k) => (
              <div key={k.label} className="rounded-lg bg-[#070C18] border border-slate-800 p-3.5">
                <div className="text-xs text-slate-400">{k.label}</div>
                <div className="text-xl font-extrabold text-white tabular-nums mt-1">{k.val ?? 0}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Admin Control Center */}
      {adminOverview && (
        <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Server className="w-5 h-5 text-emerald-400" />
              <span>{isEn ? 'Admin Control Center (Live Engines)' : 'مركز تحكم الإدارة والمحركات الحية'}</span>
            </h2>
            <span className="text-xs font-mono text-emerald-400 tabular-nums">
              Verified API Cost: ${adminOverview.verifiedCostUsd.toFixed(2)} ·{' '}
              {adminOverview.engineCenter.totalVerifiedFreeModels} free models
            </span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full text-xs text-start border-collapse">
              <thead className="bg-slate-900 text-slate-300">
                <tr>
                  <th className="px-3 py-2.5 border-b border-slate-800">{isEn ? 'Engine' : 'المحرك'}</th>
                  <th className="px-3 py-2.5 border-b border-slate-800">{isEn ? 'Status' : 'الحالة'}</th>
                  <th className="px-3 py-2.5 border-b border-slate-800">{isEn ? 'Models' : 'النماذج'}</th>
                  <th className="px-3 py-2.5 border-b border-slate-800">{isEn ? 'Requests / Errors' : 'الطلبات / الأخطاء'}</th>
                  <th className="px-3 py-2.5 border-b border-slate-800">{isEn ? 'Avg Latency' : 'متوسط السرعة'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {adminOverview.engineCenter.engines.map((eng) => (
                  <tr key={eng.id} className="bg-[#070C18] text-slate-200">
                    <td className="px-3 py-2.5 font-semibold">{eng.name}</td>
                    <td className="px-3 py-2.5">
                      <span className={eng.connected ? 'text-emerald-400' : 'text-amber-400'}>
                        {eng.connected ? (
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> {eng.freeStatusAr}
                          </span>
                        ) : (
                          eng.freeStatusAr
                        )}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">{eng.models.length}</td>
                    <td className="px-3 py-2.5 tabular-nums">
                      {eng.stats.requests} / {eng.stats.errors}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">
                      {eng.stats.avgLatencyMs ? `${eng.stats.avgLatencyMs}ms` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
