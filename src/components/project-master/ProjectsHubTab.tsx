import { useState } from 'react';
import {
  Bookmark,
  Bot,
  CheckCircle2,
  Clock,
  FolderPlus,
  Layers,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { PM_READY_TEMPLATES } from '../../utils/projectMasterLogic';
import { requireJsonResponse } from '../../utils/safeJson';
import { MarkdownRenderer } from '../MarkdownRenderer';
import type { PmProjectRecord, PmSharedProps, PmTabId } from './types';

interface EditableIdeaPlan {
  title: string;
  projectType: string;
  summary: string;
  coreFeatures: string[];
  techStack: string[];
  phases: Array<{
    name: string;
    goal: string;
    tasks: Array<{ title: string; description: string; agentKey: string }>;
  }>;
  risks: string[];
  recommendedNextStudio?: string;
}

interface ProjectsHubTabProps extends PmSharedProps {
  isAuthenticated: boolean;
  projects: PmProjectRecord[];
  loadingProjects: boolean;
  onSelectProject: (project: PmProjectRecord) => Promise<void>;
  onRefreshProjects: () => Promise<void>;
}

export function ProjectsHubTab({
  apiFetch,
  isAuthenticated,
  projects,
  loadingProjects,
  activeProject,
  provider,
  selectedModel,
  speedMode,
  onSelectProject,
  onRefreshProjects,
  onOpenAuthModal,
  onSwitchTab,
}: ProjectsHubTabProps) {
  const [filter, setFilter] = useState<'all' | 'in_progress' | 'completed' | 'saved' | 'recent'>('all');
  const [ideaInput, setIdeaInput] = useState('');
  const [analyzingIdea, setAnalyzingIdea] = useState(false);
  const [ideaError, setIdeaError] = useState<string | null>(null);
  const [editablePlan, setEditablePlan] = useState<EditableIdeaPlan | null>(null);
  const [creatingFromPlan, setCreatingFromPlan] = useState(false);

  // Smart Project Assistant
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantReply, setAssistantReply] = useState<string | null>(null);
  const [assistantError, setAssistantError] = useState<string | null>(null);

  const filteredProjects = projects.filter((p) => {
    if (filter === 'in_progress') return p.status === 'in_progress' || p.status === 'draft';
    if (filter === 'completed') return p.status === 'completed';
    if (filter === 'saved') return p.isSaved;
    if (filter === 'recent') return true;
    return true;
  });

  const displayedProjects = filter === 'recent' ? filteredProjects.slice(0, 6) : filteredProjects;

  const handleAnalyzeIdea = async () => {
    if (!ideaInput.trim()) return;
    setAnalyzingIdea(true);
    setIdeaError(null);
    try {
      const res = await apiFetch('/api/pm/idea-engine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idea: ideaInput.trim(),
          provider,
          model: selectedModel || undefined,
          mode: speedMode,
        }),
      });
      const data = await requireJsonResponse<{ plan: EditableIdeaPlan }>(res, 'تعذّر تحليل الفكرة.');
      setEditablePlan({
        title: data.plan.title || ideaInput.trim().slice(0, 60),
        projectType: data.plan.projectType || 'general',
        summary: data.plan.summary || '',
        coreFeatures: Array.isArray(data.plan.coreFeatures) ? data.plan.coreFeatures : [],
        techStack: Array.isArray(data.plan.techStack) ? data.plan.techStack : [],
        phases: Array.isArray(data.plan.phases) ? data.plan.phases : [],
        risks: Array.isArray(data.plan.risks) ? data.plan.risks : [],
        recommendedNextStudio: data.plan.recommendedNextStudio,
      });
    } catch (err) {
      setIdeaError(err instanceof Error ? err.message : 'تعذّر تحليل الفكرة حالياً.');
    } finally {
      setAnalyzingIdea(false);
    }
  };

  const handleCreateProjectFromPlan = async () => {
    if (!editablePlan) return;
    if (!isAuthenticated) {
      onOpenAuthModal();
      return;
    }
    setCreatingFromPlan(true);
    setIdeaError(null);
    try {
      const flatTasks = editablePlan.phases.flatMap((phase) =>
        (phase.tasks || []).map((t) => ({
          phase: phase.name || 'التنفيذ',
          title: t.title,
          description: t.description || '',
          agentKey: t.agentKey || 'project_manager',
        }))
      );

      const validTypes = ['website', 'app', 'brand', 'business', 'content', 'document', 'code', 'research', 'general'];
      const projectType = validTypes.includes(editablePlan.projectType) ? editablePlan.projectType : 'general';

      const res = await apiFetch('/api/pm/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editablePlan.title,
          description: editablePlan.summary,
          projectType,
          status: 'in_progress',
          isSaved: true,
          ideaPlan: editablePlan,
          techStack: editablePlan.techStack,
          initialTasks: flatTasks.slice(0, 20),
        }),
      });
      const data = await requireJsonResponse<{ project: PmProjectRecord }>(res, 'تعذّر حفظ المشروع.');
      await onRefreshProjects();
      await onSelectProject(data.project);
      setEditablePlan(null);
      setIdeaInput('');
      onSwitchTab('tasks');
    } catch (err) {
      setIdeaError(err instanceof Error ? err.message : 'تعذّر إنشاء المشروع.');
    } finally {
      setCreatingFromPlan(false);
    }
  };

  const handleToggleSaved = async (project: PmProjectRecord) => {
    try {
      const res = await apiFetch(`/api/pm/projects/${project.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isSaved: !project.isSaved }),
      });
      await requireJsonResponse(res);
      await onRefreshProjects();
    } catch {
      // ignore
    }
  };

  const handleDeleteProject = async (projectId: number) => {
    try {
      const res = await apiFetch(`/api/pm/projects/${projectId}`, { method: 'DELETE' });
      await requireJsonResponse(res);
      await onRefreshProjects();
    } catch {
      // ignore
    }
  };

  const handleAskAssistant = async () => {
    if (!assistantInput.trim()) return;
    setAssistantLoading(true);
    setAssistantError(null);
    try {
      const res = await apiFetch('/api/pm/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: assistantInput.trim(),
          projectId: activeProject?.id,
          provider,
          model: selectedModel || undefined,
          mode: speedMode,
        }),
      });
      const data = await requireJsonResponse<{ reply: string }>(res, 'تعذّر التواصل مع مساعد المشاريع.');
      setAssistantReply(data.reply);
    } catch (err) {
      setAssistantError(err instanceof Error ? err.message : 'تعذّر الحصول على إجابة.');
    } finally {
      setAssistantLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Smart Idea Engine Hero Card */}
      <section className="rounded-2xl border border-cyan-500/25 bg-gradient-to-br from-[#0D1426]/95 via-[#0B1020]/95 to-[#160F2A]/90 p-5 sm:p-6 shadow-[0_12px_40px_-20px_rgba(6,182,212,0.4)]">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center text-cyan-300">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-xl font-bold text-white">
                SMART IDEA ENGINE — محرك تحليل وبناء الأفكار
              </h2>
              <p className="text-xs sm:text-sm text-slate-400">
                اكتب فكرة مشروعك بالعربية أو الإنجليزية ليقوم النظام بتحليلها، تقسيم مراحلها، واقتراح التقنيات — مع إمكانية تعديل الخطة قبل التنفيذ.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <textarea
            rows={2}
            value={ideaInput}
            onChange={(e) => setIdeaInput(e.target.value)}
            placeholder="مثال: أريد إنشاء متجر إلكتروني لبيع الأجهزة الذكية في العراق مع تطبيق أندرويد وخطة تسويق..."
            className="flex-1 rounded-xl bg-slate-950/80 border border-white/15 focus:border-cyan-400/60 focus:outline-none px-4 py-3 text-sm text-white placeholder:text-slate-500 resize-none"
          />
          <button
            type="button"
            onClick={handleAnalyzeIdea}
            disabled={analyzingIdea || !ideaInput.trim()}
            className="sm:w-48 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 hover:from-cyan-400 hover:to-violet-500 disabled:opacity-50 text-white font-semibold text-sm shadow-lg shadow-cyan-500/20 transition-all cursor-pointer"
          >
            {analyzingIdea ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
            <span>{analyzingIdea ? 'جاري التحليل...' : 'حلّل الفكرة الآن'}</span>
          </button>
        </div>

        {ideaError && (
          <div className="mt-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200">
            {ideaError}
          </div>
        )}

        {/* Editable Plan Preview */}
        {editablePlan && (
          <div className="mt-5 rounded-2xl border border-violet-400/30 bg-slate-950/75 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2 text-cyan-300 font-semibold text-sm">
                <Layers className="w-4 h-4" />
                <span>خطة المشروع المقترحة (قابلة للتعديل قبل التنفيذ)</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onSwitchTab((editablePlan.recommendedNextStudio as PmTabId) || 'website', ideaInput || editablePlan.summary)
                  }
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-slate-200 cursor-pointer"
                >
                  افتح مباشرة في الاستوديو المقترح
                </button>
                <button
                  type="button"
                  onClick={handleCreateProjectFromPlan}
                  disabled={creatingFromPlan}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  {creatingFromPlan ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderPlus className="w-3.5 h-3.5" />}
                  <span>{isAuthenticated ? 'حفظ المشروع وبدء التنفيذ' : 'سجّل الدخول لحفظ المشروع'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">اسم المشروع (قابل للتعديل)</label>
                <input
                  value={editablePlan.title}
                  onChange={(e) => setEditablePlan({ ...editablePlan, title: e.target.value })}
                  className="w-full rounded-lg bg-slate-900 border border-white/10 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">نوع المشروع</label>
                <select
                  value={editablePlan.projectType}
                  onChange={(e) => setEditablePlan({ ...editablePlan, projectType: e.target.value })}
                  className="w-full rounded-lg bg-slate-900 border border-white/10 px-3 py-2 text-sm text-white"
                >
                  <option value="website">موقع إلكتروني (Website)</option>
                  <option value="app">تطبيق (App)</option>
                  <option value="brand">هوية وعلامة تجارية (Brand)</option>
                  <option value="business">خطة أعمال وجدوى (Business)</option>
                  <option value="content">مشروع محتوى (Content)</option>
                  <option value="document">حزمة مستندات (Document)</option>
                  <option value="code">نظام برمجي (Code)</option>
                  <option value="research">مشروع بحثي (Research)</option>
                  <option value="general">مشروع متعدد التخصصات</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">ملخص التحليل الاستراتيجي</label>
              <textarea
                rows={2}
                value={editablePlan.summary}
                onChange={(e) => setEditablePlan({ ...editablePlan, summary: e.target.value })}
                className="w-full rounded-lg bg-slate-900 border border-white/10 px-3 py-2 text-sm text-slate-200"
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5">
                <h4 className="text-xs font-bold text-cyan-300 mb-2">الوظائف المقترحة ({editablePlan.coreFeatures.length})</h4>
                <ul className="space-y-1.5 text-xs text-slate-200">
                  {editablePlan.coreFeatures.map((feat, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                      <input
                        value={feat}
                        onChange={(e) => {
                          const next = [...editablePlan.coreFeatures];
                          next[i] = e.target.value;
                          setEditablePlan({ ...editablePlan, coreFeatures: next });
                        }}
                        className="flex-1 bg-transparent border-b border-transparent focus:border-cyan-400/40 focus:outline-none text-slate-200"
                      />
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5">
                <h4 className="text-xs font-bold text-violet-300 mb-2">التقنيات والأدوات المناسبة</h4>
                <div className="flex flex-wrap gap-2 mb-3">
                  {editablePlan.techStack.map((t, i) => (
                    <span
                      key={i}
                      className="px-2.5 py-1 rounded-md bg-violet-500/15 border border-violet-400/30 text-xs text-violet-200"
                    >
                      {t}
                    </span>
                  ))}
                </div>
                {editablePlan.risks.length > 0 && (
                  <>
                    <h4 className="text-xs font-bold text-amber-300 mb-1.5">المخاطر ونقاط الانتباه</h4>
                    <ul className="list-disc pr-4 space-y-1 text-xs text-slate-300">
                      {editablePlan.risks.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-white mb-2">مراحل وخطوات التنفيذ ({editablePlan.phases.length} مراحل)</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {editablePlan.phases.map((phase, pIdx) => (
                  <div key={pIdx} className="rounded-xl border border-white/10 bg-slate-900/70 p-3 space-y-2">
                    <div className="font-semibold text-xs text-cyan-300">{phase.name}</div>
                    <p className="text-[11px] text-slate-400">{phase.goal}</p>
                    <ul className="space-y-1">
                      {(phase.tasks || []).map((task, tIdx) => (
                        <li key={tIdx} className="text-xs text-slate-200 flex items-center justify-between gap-2 bg-white/[0.03] px-2.5 py-1.5 rounded-lg">
                          <span>{task.title}</span>
                          <span className="text-[10px] text-violet-300 shrink-0">{task.agentKey}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* My Projects Workspace Filters & List */}
      <section className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-white">مشاريعي المحفوظة وسير التنفيذ</h3>
            <p className="text-xs text-slate-400">
              {isAuthenticated
                ? 'كل مشروع محفوظ في قاعدة البيانات معزول بحسابك مع ذاكرة ومهام مستقلة.'
                : 'سجّل الدخول لحفظ مشاريعك ومتابعة المهام والذاكرة الدائمة بين الجلسات.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'مشاريعي'],
                ['in_progress', 'قيد التنفيذ'],
                ['completed', 'المكتملة'],
                ['saved', 'المحفوظة'],
                ['recent', 'آخر المشاريع'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  filter === key
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                    : 'bg-white/[0.04] text-slate-300 border border-white/10 hover:bg-white/[0.08]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {!isAuthenticated ? (
          <div className="rounded-xl border border-dashed border-cyan-400/30 bg-cyan-500/[0.04] p-6 text-center space-y-3">
            <p className="text-sm text-slate-200">
              يمكنك تجربة جميع استوديوهات PROJECT MASTER مباشرة الآن، أو تسجيل الدخول لحفظ مشاريعك ومهامك في السحابة.
            </p>
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>تسجيل الدخول لحفظ وإدارة مشاريعي</span>
            </button>
          </div>
        ) : loadingProjects ? (
          <div className="py-10 flex items-center justify-center gap-2 text-slate-400 text-sm">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
            <span>جاري تحميل مشاريعك...</span>
          </div>
        ) : displayedProjects.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-6 text-center text-sm text-slate-400">
            لا توجد مشاريع في هذا التصنيف بعد. اكتب فكرتك في محرك الأفكار أعلاه أو اختر قالباً جاهزاً أدناه.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {displayedProjects.map((proj) => {
              const isActive = activeProject?.id === proj.id;
              return (
                <div
                  key={proj.id}
                  className={`rounded-xl border p-4 transition-all flex flex-col justify-between gap-3 ${
                    isActive
                      ? 'border-cyan-400/60 bg-cyan-500/[0.08]'
                      : 'border-white/10 bg-slate-950/60 hover:border-white/25'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-semibold text-sm text-white line-clamp-1">{proj.title}</h4>
                      <span className="px-2 py-0.5 rounded bg-violet-500/20 text-violet-200 text-[10px] shrink-0">
                        {proj.projectType}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 line-clamp-2">{proj.description || 'بدون وصف تفصيلي'}</p>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>التقدم</span>
                        <span className="text-cyan-300 font-mono">{proj.progressPercent}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-cyan-400 to-violet-500"
                          style={{ width: `${Math.min(100, Math.max(0, proj.progressPercent))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => void onSelectProject(proj)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-xs font-medium cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{isActive ? 'المشروع النشط' : 'فتح المشروع'}</span>
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleToggleSaved(proj)}
                        title={proj.isSaved ? 'إزالة من المحفوظة' : 'حفظ في المفضلة'}
                        className={`p-1.5 rounded-lg border cursor-pointer ${
                          proj.isSaved
                            ? 'border-amber-400/40 bg-amber-400/15 text-amber-300'
                            : 'border-white/10 text-slate-400 hover:text-white'
                        }`}
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteProject(proj.id)}
                        title="حذف المشروع"
                        className="p-1.5 rounded-lg border border-white/10 text-slate-400 hover:text-rose-400 hover:border-rose-400/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Ready Templates + Smart Project Assistant */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-violet-400" />
            <h3 className="font-display text-base font-bold text-white">قوالب جاهزة للانطلاق السريع</h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {PM_READY_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  setIdeaInput(tpl.starterPrompt);
                  onSwitchTab(tpl.defaultTargetTab as PmTabId, tpl.starterPrompt);
                }}
                className="text-right rounded-xl border border-white/10 bg-slate-950/70 hover:border-cyan-400/40 hover:bg-cyan-500/[0.06] p-3.5 transition-all space-y-1.5 cursor-pointer"
              >
                <div className="font-semibold text-sm text-white">{tpl.titleAr}</div>
                <p className="text-xs text-slate-400 leading-relaxed">{tpl.summaryAr}</p>
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-cyan-400" />
              <h3 className="font-display text-base font-bold text-white">مساعد المشاريع الذكي</h3>
              {activeProject && (
                <span className="text-[11px] px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                  مرتبط بـ: {activeProject.title}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              اسأل المساعد عن أولويات التنفيذ، معمارية مشروعك، اختيار التقنيات، أو تحسين الخطة — يقرأ ذاكرة المشروع النشط تلقائياً.
            </p>
            <div className="flex gap-2">
              <input
                value={assistantInput}
                onChange={(e) => setAssistantInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleAskAssistant();
                  }
                }}
                placeholder="مثال: ما أفضل خطة إطلاق لأول 30 يوماً لهذا المشروع؟"
                className="flex-1 rounded-xl bg-slate-950/80 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleAskAssistant()}
                disabled={assistantLoading || !assistantInput.trim()}
                className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-xs cursor-pointer"
              >
                {assistantLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'اسأل'}
              </button>
            </div>
            {assistantError && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                {assistantError}
              </div>
            )}
            {assistantReply && (
              <div className="max-h-72 overflow-y-auto rounded-xl border border-white/10 bg-slate-950/70 p-4">
                <MarkdownRenderer content={assistantReply} />
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
