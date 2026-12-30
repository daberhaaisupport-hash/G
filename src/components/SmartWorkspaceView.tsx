import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Brain,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  FileText,
  FolderKanban,
  GitBranch,
  History,
  Layers,
  Loader2,
  Lock,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { DaberhaEngineId, DaberhaModeId } from '../utils/freeMultiEngineLogic';
import { parseJsonResponse } from '../utils/safeJson';
import { copyFormattedAnswer } from '../utils/smartCopyLogic';
import { DaberhaIntelligenceSelector } from './DaberhaIntelligenceSelector';
import { MarkdownRenderer } from './MarkdownRenderer';

interface WorkspaceProject {
  id: number;
  title: string;
  description: string;
  projectType: string;
  status: 'draft' | 'in_progress' | 'completed' | 'archived';
  progressPercent: number;
  isSaved: boolean;
  createdAt: string;
  updatedAt: string;
}

interface WorkspaceMemoryEntry {
  id: number;
  entryType: string;
  title: string;
  content: string;
  createdAt: string;
}

interface WorkspaceFileItem {
  id: number;
  fileName: string;
  fileType: string;
  mimeType: string;
  sizeBytes: number;
  extractedText: string;
  summaryText: string;
  createdAt: string;
}

interface WorkspaceStageOutput {
  stepOrder: number;
  title: string;
  role: 'planner' | 'executor' | 'reviewer' | 'refiner';
  engineUsed: string;
  modeUsed: string;
  actualModelId: string;
  status: 'completed' | 'failed';
  durationMs: number;
  output: string;
  error?: string;
}

interface QualityControlAudit {
  checked: boolean;
  passed: boolean;
  completenessSummaryAr: string;
  issuesFound: string[];
  improvementsApplied: string[];
  reviewerEngine: string;
  reviewerModel: string;
}

interface WorkspaceHistoryItem {
  id: number;
  goal: string;
  status: string;
  provider: string;
  modelUsed: string;
  reportContent: string;
  errorMessage: string | null;
  durationMs: number;
  createdAt: string;
  stages: WorkspaceStageOutput[];
  qualityControl: QualityControlAudit | null;
  collaborationUsed: boolean;
  collaborationReasonAr: string;
}

interface HydratedWorkspace {
  project: WorkspaceProject;
  memories: WorkspaceMemoryEntry[];
  files: WorkspaceFileItem[];
  history: WorkspaceHistoryItem[];
}

interface ExecuteResult {
  runId: number;
  projectId: number;
  goal: string;
  status: 'completed' | 'failed';
  collaborationUsed: boolean;
  collaborationReasonAr: string;
  stages: WorkspaceStageOutput[];
  qualityControl: QualityControlAudit;
  finalOutput: string;
  totalDurationMs: number;
  enginesInvolved: string[];
}

interface SmartWorkspaceViewProps {
  onOpenAuth: (mode: 'login' | 'register') => void;
}

const PROJECT_TYPES = [
  { id: 'general', label: 'مشروع عام' },
  { id: 'business', label: 'خطة عمل وتجارة' },
  { id: 'code', label: 'مشروع برمجي' },
  { id: 'website', label: 'موقع أو تطبيق' },
  { id: 'content', label: 'محتوى وتسويق' },
  { id: 'research', label: 'بحث وتحليل' },
  { id: 'document', label: 'مستندات وتقارير' },
];

const MEMORY_TYPES: Record<string, string> = {
  goal: 'هدف',
  instruction: 'تعليمات',
  decision: 'قرار',
  milestone: 'إنجاز',
  file: 'ملف',
  output: 'مخرَج',
  note: 'ملاحظة',
};

const ROLE_LABELS_AR: Record<WorkspaceStageOutput['role'], string> = {
  planner: 'التخطيط وتقسيم المراحل',
  executor: 'تنفيذ المرحلة',
  reviewer: 'مراقبة الجودة والتدقيق',
  refiner: 'التحسين النهائي',
};

function formatDateTimeAr(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ar-IQ', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SmartWorkspaceView({ onOpenAuth }: SmartWorkspaceViewProps) {
  const { user, apiFetch } = useAuth();

  const [projects, setProjects] = useState<WorkspaceProject[]>([]);
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived'>('active');
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [hydrated, setHydrated] = useState<HydratedWorkspace | null>(null);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [activeTab, setActiveTab] = useState<'execute' | 'memory' | 'files' | 'history'>('execute');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create project panel
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState('general');
  const [newDesc, setNewDesc] = useState('');
  const [newGoal, setNewGoal] = useState('');
  const [newInstructions, setNewInstructions] = useState('');
  const [creatingProject, setCreatingProject] = useState(false);

  // Rename / Delete inline state
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Task execution state
  const [taskGoal, setTaskGoal] = useState('');
  const [selectedMode, setSelectedMode] = useState<DaberhaModeId>('auto');
  const [selectedEngine, setSelectedEngine] = useState<DaberhaEngineId>('auto');
  const [enableCollaboration, setEnableCollaboration] = useState(true);
  const [enableQualityControl, setEnableQualityControl] = useState(true);
  const [executing, setExecuting] = useState(false);
  const [latestRun, setLatestRun] = useState<ExecuteResult | null>(null);
  const [copiedOutput, setCopiedOutput] = useState(false);

  // Memory add state
  const [memType, setMemType] = useState<'goal' | 'instruction' | 'decision' | 'milestone' | 'note'>('goal');
  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');
  const [savingMem, setSavingMem] = useState(false);

  // File intelligence state
  const [fileQuestion, setFileQuestion] = useState('');
  const [uploadingFile, setUploadingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // History search & expand
  const [historySearch, setHistorySearch] = useState('');
  const [expandedHistoryId, setExpandedHistoryId] = useState<number | null>(null);

  const loadProjects = useCallback(async () => {
    if (!user) return;
    setLoadingProjects(true);
    try {
      const res = await apiFetch(`/api/workspace/projects?status=${statusFilter}`);
      const parsed = await parseJsonResponse<{ projects: WorkspaceProject[] }>(
        res,
        'تعذّر تحميل مشاريع مساحة العمل.'
      );
      if (parsed.ok && parsed.data) {
        setProjects(parsed.data.projects);
        setSelectedProjectId((prev) => {
          if (prev && parsed.data!.projects.some((p) => p.id === prev)) return prev;
          return parsed.data!.projects[0]?.id ?? null;
        });
      }
    } catch {
      setError('تعذّر الاتصال بمساحة العمل حالياً.');
    } finally {
      setLoadingProjects(false);
    }
  }, [apiFetch, statusFilter, user]);

  const loadHydratedProject = useCallback(
    async (projectId: number) => {
      if (!user) return;
      setLoadingDetail(true);
      setError(null);
      try {
        const res = await apiFetch(`/api/workspace/projects/${projectId}`);
        const parsed = await parseJsonResponse<HydratedWorkspace>(res, 'تعذّر تحميل تفاصيل المشروع.');
        if (parsed.ok && parsed.data) {
          setHydrated(parsed.data);
        } else {
          setError(parsed.errorAr || 'تعذّر تحميل المشروع.');
        }
      } catch {
        setError('تعذّر تحميل بيانات المشروع.');
      } finally {
        setLoadingDetail(false);
      }
    },
    [apiFetch, user]
  );

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    if (selectedProjectId) {
      setLatestRun(null);
      void loadHydratedProject(selectedProjectId);
    } else {
      setHydrated(null);
    }
  }, [selectedProjectId, loadHydratedProject]);

  const handleCreateProject = async () => {
    if (!newTitle.trim() || creatingProject) return;
    setCreatingProject(true);
    setError(null);
    try {
      const res = await apiFetch('/api/workspace/projects', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle.trim(),
          projectType: newType,
          description: newDesc.trim(),
          initialGoal: newGoal.trim() || undefined,
          initialInstructions: newInstructions.trim() || undefined,
        }),
      });
      const parsed = await parseJsonResponse<{ project: WorkspaceProject }>(res, 'تعذّر إنشاء المشروع.');
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر إنشاء المشروع.');
        return;
      }
      setShowCreateForm(false);
      setNewTitle('');
      setNewDesc('');
      setNewGoal('');
      setNewInstructions('');
      setStatusFilter('active');
      await loadProjects();
      setSelectedProjectId(parsed.data.project.id);
      setNotice('تم إنشاء المشروع بذاكرة معزولة خاصة به.');
    } finally {
      setCreatingProject(false);
    }
  };

  const handleRenameProject = async (projectId: number) => {
    if (!renameText.trim()) return;
    const res = await apiFetch(`/api/workspace/projects/${projectId}`, {
      method: 'PATCH',
      body: JSON.stringify({ title: renameText.trim() }),
    });
    const parsed = await parseJsonResponse<{ project: WorkspaceProject }>(res, 'تعذّر إعادة تسمية المشروع.');
    if (parsed.ok) {
      setRenamingId(null);
      await loadProjects();
      if (selectedProjectId === projectId) await loadHydratedProject(projectId);
    }
  };

  const handleToggleArchive = async (proj: WorkspaceProject) => {
    const nextStatus = proj.status === 'archived' ? 'in_progress' : 'archived';
    const res = await apiFetch(`/api/workspace/projects/${proj.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) {
      await loadProjects();
      setNotice(nextStatus === 'archived' ? 'تمت أرشفة المشروع.' : 'تمت استعادة المشروع بنجاح.');
    }
  };

  const handleDeleteProject = async (projectId: number) => {
    const res = await apiFetch(`/api/workspace/projects/${projectId}`, { method: 'DELETE' });
    if (res.ok) {
      setConfirmDeleteId(null);
      if (selectedProjectId === projectId) {
        setSelectedProjectId(null);
        setHydrated(null);
      }
      await loadProjects();
      setNotice('تم حذف المشروع وذاكرته المعزولة بالكامل.');
    }
  };

  const handleExecuteTask = async () => {
    if (!selectedProjectId || !taskGoal.trim() || executing) return;
    setExecuting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/workspace/projects/${selectedProjectId}/execute`, {
        method: 'POST',
        body: JSON.stringify({
          goal: taskGoal.trim(),
          mode: selectedMode,
          engine: selectedEngine,
          enableCollaboration,
          enableQualityControl,
        }),
      });
      const parsed = await parseJsonResponse<ExecuteResult>(res, 'تعذّر تنفيذ المهمة متعددة المراحل.');
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر تنفيذ المهمة.');
        return;
      }
      setLatestRun(parsed.data);
      setTaskGoal('');
      await Promise.all([loadHydratedProject(selectedProjectId), loadProjects()]);
      setNotice('اكتمل تنفيذ المهمة وتم حفظ المراحل والمخرَج في ذاكرة المشروع وسجل المهام الدائم.');
    } finally {
      setExecuting(false);
    }
  };

  const handleAddMemory = async () => {
    if (!selectedProjectId || !memTitle.trim() || !memContent.trim() || savingMem) return;
    setSavingMem(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/workspace/projects/${selectedProjectId}/memory`, {
        method: 'POST',
        body: JSON.stringify({
          entryType: memType,
          title: memTitle.trim(),
          content: memContent.trim(),
        }),
      });
      const parsed = await parseJsonResponse<{ memory: WorkspaceMemoryEntry }>(
        res,
        'تعذّر حفظ عنصر الذاكرة.'
      );
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر حفظ عنصر الذاكرة.');
        return;
      }
      setMemTitle('');
      setMemContent('');
      await loadHydratedProject(selectedProjectId);
      setNotice('تم حفظ العنصر في ذاكرة هذا المشروع المعزولة.');
    } finally {
      setSavingMem(false);
    }
  };

  const handleDeleteMemory = async (memoryId: number) => {
    if (!selectedProjectId) return;
    const res = await apiFetch(`/api/workspace/projects/${selectedProjectId}/memory/${memoryId}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await loadHydratedProject(selectedProjectId);
    }
  };

  const handleFileUpload = async (file: File) => {
    if (!selectedProjectId || uploadingFile) return;
    if (file.size > 6 * 1024 * 1024) {
      setError('حجم الملف يتجاوز الحد المسموح (6 ميغابايت).');
      return;
    }
    setUploadingFile(true);
    setError(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          const clean = result.includes(',') ? result.split(',')[1] : result;
          resolve(clean);
        };
        reader.onerror = () => reject(new Error('فشل قراءة الملف.'));
        reader.readAsDataURL(file);
      });

      const res = await apiFetch(`/api/workspace/projects/${selectedProjectId}/files`, {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64,
          analysisQuestion: fileQuestion.trim() || undefined,
          mode: selectedMode,
          engine: selectedEngine,
        }),
      });
      const parsed = await parseJsonResponse<{ file: WorkspaceFileItem }>(
        res,
        'تعذّر رفع وتحليل الملف.'
      );
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر رفع وتحليل الملف.');
        return;
      }
      setFileQuestion('');
      await loadHydratedProject(selectedProjectId);
      setNotice(`تم تحليل الملف "${file.name}" وربطه بذاكرة هذا المشروع.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر معالجة الملف.');
    } finally {
      setUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDeleteFile = async (fileId: number) => {
    if (!selectedProjectId) return;
    const res = await apiFetch(`/api/workspace/projects/${selectedProjectId}/files/${fileId}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await loadHydratedProject(selectedProjectId);
    }
  };

  const filteredHistory = useMemo(() => {
    const items = hydrated?.history || [];
    const q = historySearch.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (h) =>
        h.goal.toLowerCase().includes(q) ||
        h.reportContent.toLowerCase().includes(q) ||
        h.provider.toLowerCase().includes(q)
    );
  }, [hydrated?.history, historySearch]);

  const handleCopyFinal = async (text: string) => {
    const res = await copyFormattedAnswer(text);
    if (res.ok) {
      setCopiedOutput(true);
      window.setTimeout(() => setCopiedOutput(false), 1800);
    }
  };

  // Unauthenticated Guest Preview State
  if (!user) {
    return (
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-12 space-y-10" dir="rtl">
        <section className="rounded-2xl bg-[#070C18] border border-sky-400/20 p-7 sm:p-10 space-y-6">
          <div className="space-y-3 max-w-3xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-sky-300">
              <FolderKanban className="w-4 h-4" />
              <span>DABERHA Smart Workspace · مساحة العمل الذكية</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white leading-tight">
              نظام إدارة وتنفيذ مشاريع حقيقي بذاكرة معزولة وتعاون متعدد المحركات
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-8">
              مساحة عمل عملية تتجاوز المحادثة العادية: أنشئ مشاريعك الخاصة، احفظ أهدافها وتعليماتها في ذاكرة معزولة لكل مشروع، نفّذ مهامك عبر مراحل متسلسلة مع مراجعة جودة تلقائية وتحليل ملفات مربوط بالمشروع — باستخدام محركات مجانية مُتحقَّقة (0.00$).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="px-6 py-3 rounded-xl neon-btn-primary text-sm font-bold"
            >
              تسجيل الدخول لفتح مساحة العمل
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('register')}
              className="px-5 py-3 rounded-xl neon-btn-glass text-sm font-semibold text-slate-100"
            >
              إنشاء حساب مجاني
            </button>
          </div>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              icon: FolderKanban,
              title: 'مساحة عمل مشاريع متكاملة',
              desc: 'إنشاء وتسمية وحفظ وأرشفة المشاريع مع نسبة تقدم حقيقية محفوظة في قاعدة البيانات.',
            },
            {
              icon: Lock,
              title: 'ذاكرة مشروع معزولة 100%',
              desc: 'أهداف وتعليمات وقرارات وملفات كل مشروع محفوظة في نطاقه الخاص دون اختلاط بين المشاريع.',
            },
            {
              icon: Layers,
              title: 'تنفيذ المهام على مراحل',
              desc: 'تقسيم المهمة الكبيرة تلقائياً إلى خطوات منظمة وتنفيذ كل مرحلة بالاعتماد على الذاكرة.',
            },
            {
              icon: ShieldCheck,
              title: 'مراقبة الجودة التلقائية',
              desc: 'طبقة تدقيق ذكية تفحص النتيجة بحثاً عن التناقضات أو النقص وتحسّن الصياغة قبل التسليم.',
            },
            {
              icon: GitBranch,
              title: 'تعاون متعدد المحركات',
              desc: 'توزيع الأدوار (تخطيط ← تنفيذ ← مراجعة) بين المحركات المجانية المتاحة عند الحاجة فقط.',
            },
            {
              icon: FileText,
              title: 'ذكاء الملفات وسجل دائم',
              desc: 'رفع وتحليل ملفات PDF وWord وExcel والصور وربطها مباشرة بالمشروع ومتابعة العمل عليها.',
            },
          ].map((item) => (
            <div key={item.title} className="rounded-2xl bg-[#070C18] border border-white/10 p-5 space-y-2.5">
              <item.icon className="w-5 h-5 text-sky-400" />
              <h2 className="font-display text-base font-bold text-white">{item.title}</h2>
              <p className="text-xs text-slate-400 leading-6">{item.desc}</p>
            </div>
          ))}
        </section>
      </main>
    );
  }

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5" dir="rtl">
      {/* Top Workspace Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white flex items-center gap-2.5">
            <FolderKanban className="w-6 h-6 text-sky-400" />
            <span>مساحة العمل الذكية · DABERHA Smart Workspace</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            مشاريع مستمرة، ذاكرة معزولة لكل مشروع، تنفيذ متعدد المراحل، مراقبة جودة، وتحليل ملفات.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          data-testid="workspace-new-project-btn"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl neon-btn-primary text-sm font-bold"
        >
          <Plus className="w-4 h-4" />
          <span>مشروع جديد</span>
        </button>
      </div>

      {/* Alerts */}
      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-400/30 px-4 py-3 text-xs sm:text-sm text-rose-200 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="إغلاق التنبيه">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 px-4 py-3 text-xs sm:text-sm text-emerald-200 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="إغلاق الإشعار">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Create Project Inline Drawer */}
      {showCreateForm && (
        <section className="rounded-2xl bg-[#080E1E] border border-sky-400/30 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-white">إنشاء مشروع جديد بذاكرة معزولة</h2>
            <button type="button" onClick={() => setShowCreateForm(false)} className="text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-slate-300">اسم المشروع *</label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="مثال: إطلاق متجر إلكتروني في بغداد"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-300">نوع المشروع</label>
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-sm text-white focus:outline-none focus:border-sky-400"
              >
                {PROJECT_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1 md:col-span-2">
              <label className="text-xs text-slate-300">وصف مختصر</label>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="وصف سريع لنطاق المشروع..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-300">الهدف الأساسي (يُحفظ في ذاكرة المشروع)</label>
              <textarea
                rows={2}
                value={newGoal}
                onChange={(e) => setNewGoal(e.target.value)}
                placeholder="ما النتيجة النهائية التي تريد تحقيقها؟"
                className="w-full px-3.5 py-2 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-300">تعليمات وضوابط ثابتة للمشروع</label>
              <textarea
                rows={2}
                value={newInstructions}
                onChange={(e) => setNewInstructions(e.target.value)}
                placeholder="مثال: استخدم اللغة العربية الفصحى، التزم بميزانية محدودة..."
                className="w-full px-3.5 py-2 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-300"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={creatingProject || newTitle.trim().length < 2}
              onClick={() => void handleCreateProject()}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl neon-btn-primary text-xs font-bold disabled:opacity-50"
            >
              {creatingProject && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>إنشاء وحفظ المشروع</span>
            </button>
          </div>
        </section>
      )}

      {/* Main Two-Column SaaS Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Sidebar: Projects List */}
        <aside className="lg:col-span-4 xl:col-span-3 rounded-2xl bg-[#070C18] border border-white/10 overflow-hidden">
          <div className="p-3.5 border-b border-white/10 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-white">مشاريعي ({projects.length})</span>
            <div className="flex items-center gap-1 bg-[#050812] p-0.5 rounded-lg border border-white/10">
              <button
                type="button"
                onClick={() => setStatusFilter('active')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium ${
                  statusFilter === 'active' ? 'bg-sky-500/20 text-sky-200' : 'text-slate-400'
                }`}
              >
                النشطة
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('archived')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium ${
                  statusFilter === 'archived' ? 'bg-sky-500/20 text-sky-200' : 'text-slate-400'
                }`}
              >
                المؤرشفة
              </button>
            </div>
          </div>

          <div className="max-h-[600px] overflow-y-auto p-2.5 space-y-2">
            {loadingProjects ? (
              <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                <span>جارٍ تحميل المشاريع...</span>
              </div>
            ) : projects.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-3">
                <p className="text-xs text-slate-400 leading-6">
                  {statusFilter === 'archived'
                    ? 'لا توجد مشاريع مؤرشفة حالياً.'
                    : 'لا توجد مشاريع نشطة بعد. أنشئ أول مشروع لتبدأ العمل بذاكرة معزولة.'}
                </p>
                {statusFilter === 'active' && (
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(true)}
                    className="px-3.5 py-2 rounded-lg bg-sky-500/15 border border-sky-400/35 text-xs font-semibold text-sky-200"
                  >
                    + إنشاء أول مشروع
                  </button>
                )}
              </div>
            ) : (
              projects.map((proj) => {
                const isSelected = selectedProjectId === proj.id;
                return (
                  <div
                    key={proj.id}
                    className={`rounded-xl border p-3 transition-all space-y-2 ${
                      isSelected
                        ? 'bg-sky-500/12 border-sky-400/50'
                        : 'bg-[#0A1020] border-white/[0.07] hover:border-white/20'
                    }`}
                  >
                    {renamingId === proj.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={renameText}
                          onChange={(e) => setRenameText(e.target.value)}
                          className="flex-1 px-2.5 py-1 rounded-lg bg-[#050812] border border-sky-400/40 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRenameProject(proj.id)}
                          className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-300"
                          aria-label="حفظ الاسم"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingId(null)}
                          className="p-1.5 rounded-lg bg-white/5 text-slate-400"
                          aria-label="إلغاء"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : confirmDeleteId === proj.id ? (
                      <div className="space-y-2">
                        <p className="text-[11px] text-rose-300">حذف المشروع وذاكرته نهائياً؟</p>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDeleteProject(proj.id)}
                            className="flex-1 py-1 rounded-lg bg-rose-500/25 border border-rose-400/40 text-[11px] font-semibold text-rose-200"
                          >
                            تأكيد الحذف
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="flex-1 py-1 rounded-lg bg-white/5 text-[11px] text-slate-300"
                          >
                            إلغاء
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setSelectedProjectId(proj.id)}
                          className="w-full text-right space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-xs sm:text-sm text-white truncate">
                              {proj.title}
                            </span>
                            <span className="text-[11px] font-mono text-sky-300 tabular-nums shrink-0">
                              {proj.progressPercent}%
                            </span>
                          </div>
                          {proj.description && (
                            <p className="text-[11px] text-slate-400 line-clamp-2 leading-5">
                              {proj.description}
                            </p>
                          )}
                          <div className="w-full h-1 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full bg-sky-400 rounded-full transition-all"
                              style={{ width: `${Math.min(100, Math.max(4, proj.progressPercent))}%` }}
                            />
                          </div>
                        </button>
                        <div className="flex items-center justify-between pt-1 border-t border-white/[0.06] text-[10px] text-slate-500">
                          <span className="tabular-nums">{formatDateTimeAr(proj.updatedAt)}</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              title="إعادة تسمية"
                              onClick={() => {
                                setRenamingId(proj.id);
                                setRenameText(proj.title);
                              }}
                              className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white"
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              title={proj.status === 'archived' ? 'استعادة' : 'أرشفة'}
                              onClick={() => void handleToggleArchive(proj)}
                              className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-amber-300"
                            >
                              {proj.status === 'archived' ? (
                                <ArchiveRestore className="w-3 h-3" />
                              ) : (
                                <Archive className="w-3 h-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              title="حذف المشروع"
                              onClick={() => setConfirmDeleteId(proj.id)}
                              className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-300"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Main Active Project Area */}
        <section className="lg:col-span-8 xl:col-span-9 rounded-2xl bg-[#070C18] border border-white/10 overflow-hidden min-h-[540px]">
          {!selectedProjectId || !hydrated ? (
            <div className="py-24 px-6 text-center space-y-3">
              {loadingDetail ? (
                <div className="inline-flex items-center gap-2 text-sm text-slate-300">
                  <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
                  <span>جارٍ تحميل المشروع وذاكرته المعزولة...</span>
                </div>
              ) : (
                <>
                  <FolderKanban className="w-10 h-10 text-sky-400/60 mx-auto" />
                  <h2 className="font-display text-lg font-bold text-white">اختر مشروعاً أو أنشئ مشروعاً جديداً</h2>
                  <p className="text-xs text-slate-400 max-w-md mx-auto leading-6">
                    كل مشروع في مساحة العمل يمتلك ذاكرة مستقلة وملفات مرتبطة وسجل مهام دائم ومراحل تنفيذ قابلة للمراجعة.
                  </p>
                </>
              )}
            </div>
          ) : (
            <>
              {/* Project Header & Navigation Tabs */}
              <div className="px-5 pt-5 pb-3 border-b border-white/10 bg-[#090F20] space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-display text-xl font-bold text-white">
                        {hydrated.project.title}
                      </h2>
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-400/25 px-2 py-0.5 rounded-md">
                        <Lock className="w-3 h-3" />
                        <span>ذاكرة معزولة</span>
                      </span>
                    </div>
                    {hydrated.project.description && (
                      <p className="text-xs text-slate-400 mt-1">{hydrated.project.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-4 text-xs tabular-nums">
                    <div className="text-center">
                      <div className="font-bold text-sky-300">{hydrated.project.progressPercent}%</div>
                      <div className="text-[10px] text-slate-500">التقدم</div>
                    </div>
                    <div className="text-center">
                      <div className="font-bold text-white">{hydrated.memories.length}</div>
                      <div className="text-[10px] text-slate-500">عناصر الذاكرة</div>
                    </div>
                    <div className="text-center">
                      <div className="font-bold text-white">{hydrated.files.length}</div>
                      <div className="text-[10px] text-slate-500">الملفات</div>
                    </div>
                    <div className="text-center">
                      <div className="font-bold text-white">{hydrated.history.length}</div>
                      <div className="text-[10px] text-slate-500">المهام المنفّذة</div>
                    </div>
                  </div>
                </div>

                {/* Tabs */}
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { id: 'execute' as const, label: 'تنفيذ المهام (متعدد المراحل)', icon: Play },
                    { id: 'memory' as const, label: `ذاكرة المشروع (${hydrated.memories.length})`, icon: Brain },
                    { id: 'files' as const, label: `ذكاء الملفات (${hydrated.files.length})`, icon: FileText },
                    { id: 'history' as const, label: `سجل المهام الدائم (${hydrated.history.length})`, icon: History },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                        activeTab === tab.id
                          ? 'bg-sky-500/20 text-sky-200 border border-sky-400/45'
                          : 'bg-white/[0.03] text-slate-400 hover:text-white border border-transparent'
                      }`}
                    >
                      <tab.icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* TAB 1: Multi-Stage Task Execution + Quality Control + Multi-Model Collaboration */}
              {activeTab === 'execute' && (
                <div className="p-5 space-y-5">
                  <div className="rounded-xl bg-[#0A1124] border border-white/10 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs font-bold text-white">اختر ذكاء ومحرك التنفيذ (مجاني 0$):</span>
                      <DaberhaIntelligenceSelector
                        selectedMode={selectedMode}
                        selectedEngine={selectedEngine}
                        onSelectMode={setSelectedMode}
                        onSelectEngine={setSelectedEngine}
                        disabled={executing}
                        compact
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="workspace-task-goal" className="text-xs font-semibold text-slate-200">
                        صف المهمة المطلوب تقسيمها وتنفيذها ضمن هذا المشروع:
                      </label>
                      <textarea
                        id="workspace-task-goal"
                        rows={3}
                        value={taskGoal}
                        onChange={(e) => setTaskGoal(e.target.value)}
                        disabled={executing}
                        placeholder="مثال: أعدّ خطة إطلاق كاملة لمدة 30 يوماً استناداً إلى أهداف المشروع وملفاته المرفوعة مع جدول تنفيذ ومؤشرات قياس..."
                        className="w-full px-4 py-3 rounded-xl bg-[#050812] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={enableCollaboration}
                            onChange={(e) => setEnableCollaboration(e.target.checked)}
                            className="accent-sky-400 w-4 h-4"
                          />
                          <span>تعاون متعدد المحركات (تخطيط ← تنفيذ ← مراجعة)</span>
                        </label>
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={enableQualityControl}
                            onChange={(e) => setEnableQualityControl(e.target.checked)}
                            className="accent-emerald-400 w-4 h-4"
                          />
                          <span>مراقبة الجودة التلقائية (Quality Control)</span>
                        </label>
                      </div>

                      <button
                        type="button"
                        disabled={executing || taskGoal.trim().length < 4}
                        onClick={() => void handleExecuteTask()}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl neon-btn-primary text-xs sm:text-sm font-bold disabled:opacity-50"
                      >
                        {executing ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>جارٍ التخطيط والتنفيذ والتدقيق...</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-4 h-4" />
                            <span>تنفيذ المهمة على مراحل</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Latest Execution Stages + Quality Control + Final Deliverable */}
                  {latestRun && (
                    <div className="space-y-4">
                      {/* Collaboration & Quality Banner */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="rounded-xl bg-[#0A1124] border border-sky-400/25 p-4 space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-sky-300 inline-flex items-center gap-1.5">
                              <GitBranch className="w-4 h-4" />
                              <span>تعاون المحركات</span>
                            </span>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {(latestRun.totalDurationMs / 1000).toFixed(1)}s
                            </span>
                          </div>
                          <p className="text-xs text-slate-300 leading-5">{latestRun.collaborationReasonAr}</p>
                          <div className="text-[11px] text-slate-400">
                            المحركات المشاركة:{' '}
                            <strong className="text-white" dir="ltr">
                              {latestRun.enginesInvolved.join(' · ')}
                            </strong>
                          </div>
                        </div>

                        <div className="rounded-xl bg-[#0A1124] border border-emerald-400/25 p-4 space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-emerald-300 inline-flex items-center gap-1.5">
                              <ShieldCheck className="w-4 h-4" />
                              <span>تقرير مراقبة الجودة (Quality Control)</span>
                            </span>
                            <span
                              className={`text-[11px] font-semibold ${
                                latestRun.qualityControl.passed ? 'text-emerald-300' : 'text-amber-300'
                              }`}
                            >
                              {latestRun.qualityControl.checked
                                ? latestRun.qualityControl.passed
                                  ? 'اجتاز التدقيق'
                                  : 'تم التحسين'
                                : 'غير مفعّل'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-300 leading-5">
                            {latestRun.qualityControl.completenessSummaryAr}
                          </p>
                          {latestRun.qualityControl.improvementsApplied.length > 0 && (
                            <ul className="text-[11px] text-emerald-200/90 space-y-0.5 pt-1">
                              {latestRun.qualityControl.improvementsApplied.slice(0, 3).map((imp, idx) => (
                                <li key={idx}>• {imp}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>

                      {/* Stage-by-Stage Timeline */}
                      <div className="rounded-xl bg-[#090F20] border border-white/10 p-4 space-y-3">
                        <h3 className="text-xs font-bold text-slate-200">مراحل التنفيذ المتسلسلة ({latestRun.stages.length})</h3>
                        <div className="space-y-2">
                          {latestRun.stages.map((st) => (
                            <div
                              key={`${st.stepOrder}-${st.role}`}
                              className="rounded-lg bg-[#050812] border border-white/[0.08] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                                <span className="font-semibold text-white">{st.title}</span>
                                <span className="text-[11px] text-slate-400">({ROLE_LABELS_AR[st.role]})</span>
                              </div>
                              <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400 tabular-nums" dir="ltr">
                                <span className="text-sky-300">{st.engineUsed}</span>
                                <span>{(st.durationMs / 1000).toFixed(1)}s</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Final Deliverable */}
                      <div className="rounded-xl bg-[#090F20] border border-sky-400/25 overflow-hidden">
                        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                          <span className="text-xs font-bold text-white">المخرَج النهائي المُدقَّق</span>
                          <button
                            type="button"
                            onClick={() => void handleCopyFinal(latestRun.finalOutput)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-200"
                          >
                            {copiedOutput ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{copiedOutput ? 'تم النسخ' : 'نسخ النتيجة'}</span>
                          </button>
                        </div>
                        <div className="p-4 sm:p-5 text-sm text-slate-100">
                          <MarkdownRenderer content={latestRun.finalOutput} />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: Isolated Project Memory */}
              {activeTab === 'memory' && (
                <div className="p-5 space-y-5">
                  <div className="rounded-xl bg-emerald-500/8 border border-emerald-400/25 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>
                      هذه الذاكرة معزولة تماماً داخل مشروع <strong>{hydrated.project.title}</strong> فقط، وتُحقن تلقائياً في كل مهمة جديدة داخل هذا المشروع دون أي اختلاط مع مشاريعك الأخرى.
                    </span>
                  </div>

                  {/* Add Memory Entry Form */}
                  <div className="rounded-xl bg-[#0A1124] border border-white/10 p-4 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <select
                        value={memType}
                        onChange={(e) => setMemType(e.target.value as typeof memType)}
                        className="px-3 py-2 rounded-xl bg-[#050812] border border-white/15 text-xs text-white"
                      >
                        <option value="goal">هدف المشروع</option>
                        <option value="instruction">تعليمات وضوابط</option>
                        <option value="decision">قرار معتمد</option>
                        <option value="milestone">إنجاز مرحلي</option>
                        <option value="note">ملاحظة</option>
                      </select>
                      <input
                        type="text"
                        value={memTitle}
                        onChange={(e) => setMemTitle(e.target.value)}
                        placeholder="عنوان عنصر الذاكرة..."
                        className="sm:col-span-2 px-3.5 py-2 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={memContent}
                      onChange={(e) => setMemContent(e.target.value)}
                      placeholder="التفاصيل التي يجب أن يتذكرها DABERHA AI في كل مهمة داخل هذا المشروع..."
                      className="w-full px-3.5 py-2 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={savingMem || memTitle.trim().length < 2 || memContent.trim().length < 2}
                        onClick={() => void handleAddMemory()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl neon-btn-primary text-xs font-bold disabled:opacity-50"
                      >
                        {savingMem && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>حفظ في ذاكرة المشروع</span>
                      </button>
                    </div>
                  </div>

                  {/* Memory Entries List */}
                  <div className="space-y-2.5">
                    {hydrated.memories.length === 0 ? (
                      <p className="text-center py-8 text-xs text-slate-400">
                        لا توجد عناصر محفوظة في ذاكرة هذا المشروع بعد.
                      </p>
                    ) : (
                      hydrated.memories.map((m) => (
                        <div
                          key={m.id}
                          className="rounded-xl bg-[#0A1020] border border-white/10 p-4 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[11px] font-semibold text-sky-300 bg-sky-500/15 border border-sky-400/30 px-2 py-0.5 rounded-md">
                                {MEMORY_TYPES[m.entryType] || m.entryType}
                              </span>
                              <h3 className="font-bold text-xs sm:text-sm text-white">{m.title}</h3>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[10px] text-slate-500 tabular-nums">
                                {formatDateTimeAr(m.createdAt)}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleDeleteMemory(m.id)}
                                aria-label="حذف عنصر الذاكرة"
                                className="p-1 rounded text-slate-500 hover:text-rose-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <p className="text-xs text-slate-300 leading-6 whitespace-pre-wrap line-clamp-6">
                            {m.content}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: File Intelligence */}
              {activeTab === 'files' && (
                <div className="p-5 space-y-5">
                  <div className="rounded-xl bg-[#0A1124] border border-dashed border-sky-400/35 p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <h3 className="text-sm font-bold text-white">رفع وتحليل ملف وربطه بالمشروع</h3>
                        <p className="text-xs text-slate-400">
                          يدعم PDF, DOCX, XLSX, CSV, TXT, MD, JSON والصور (حتى 6MB). يُضاف ملخص الملف تلقائياً إلى ذاكرة المشروع.
                        </p>
                      </div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.md,.json,image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleFileUpload(file);
                        }}
                      />
                      <button
                        type="button"
                        disabled={uploadingFile}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl neon-btn-primary text-xs font-bold disabled:opacity-50"
                      >
                        {uploadingFile ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Upload className="w-4 h-4" />
                        )}
                        <span>{uploadingFile ? 'جارٍ الاستخراج والتحليل...' : 'اختيار ملف للرفع'}</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      value={fileQuestion}
                      onChange={(e) => setFileQuestion(e.target.value)}
                      placeholder="سؤال تحليل اختياري قبل الرفع (مثال: استخرج الأرقام والمخاطر الرئيسية من هذا الملف)"
                      className="w-full px-3.5 py-2 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                    />
                  </div>

                  <div className="space-y-3">
                    {hydrated.files.length === 0 ? (
                      <p className="text-center py-8 text-xs text-slate-400">
                        لم تُرفع ملفات لهذا المشروع بعد.
                      </p>
                    ) : (
                      hydrated.files.map((f) => (
                        <div
                          key={f.id}
                          className="rounded-xl bg-[#0A1020] border border-white/10 p-4 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText className="w-4 h-4 text-sky-400 shrink-0" />
                              <span className="font-bold text-xs sm:text-sm text-white truncate" dir="ltr">
                                {f.fileName}
                              </span>
                              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                                {formatBytes(f.sizeBytes)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setTaskGoal(
                                    `بالاعتماد على الملف "${f.fileName}" المحفوظ في هذا المشروع، قم بإعداد خطة عمل تنفيذية مفصلة ومتابعة الخطوات التالية.`
                                  );
                                  setActiveTab('execute');
                                }}
                                className="px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-[11px] font-semibold text-sky-200"
                              >
                                متابعة العمل على هذا الملف
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteFile(f.id)}
                                aria-label="حذف الملف"
                                className="p-1.5 rounded text-slate-500 hover:text-rose-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          {f.summaryText && (
                            <div className="rounded-lg bg-[#050812] border border-white/[0.06] p-3 text-xs text-slate-300 leading-6">
                              <MarkdownRenderer content={f.summaryText} />
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* TAB 4: Permanent Task History */}
              {activeTab === 'history' && (
                <div className="p-5 space-y-4">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder="ابحث في سجل المهام المنفّذة والنتائج..."
                      className="w-full pr-10 pl-4 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                    />
                  </div>

                  {filteredHistory.length === 0 ? (
                    <p className="text-center py-10 text-xs text-slate-400">
                      لا توجد مهام منفّذة مطابقة للبحث في سجل هذا المشروع بعد.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {filteredHistory.map((item) => {
                        const isOpen = expandedHistoryId === item.id;
                        return (
                          <div
                            key={item.id}
                            className="rounded-xl bg-[#0A1020] border border-white/10 overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => setExpandedHistoryId(isOpen ? null : item.id)}
                              className="w-full text-right p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-white/[0.02]"
                            >
                              <div className="space-y-1 min-w-0 flex-1">
                                <div className="font-bold text-xs sm:text-sm text-white line-clamp-1">
                                  {item.goal}
                                </div>
                                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 tabular-nums">
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3 h-3 text-sky-400" />
                                    {formatDateTimeAr(item.createdAt)}
                                  </span>
                                  <span dir="ltr" className="font-mono text-sky-300">
                                    {item.provider}
                                  </span>
                                  <span>{(item.durationMs / 1000).toFixed(1)}s</span>
                                  {item.stages.length > 0 && <span>{item.stages.length} مراحل</span>}
                                  {item.collaborationUsed && (
                                    <span className="text-violet-300">تعاون متعدد المحركات</span>
                                  )}
                                </div>
                              </div>
                              <span
                                className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg ${
                                  item.status === 'completed'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'bg-rose-500/15 text-rose-300'
                                }`}
                              >
                                {item.status === 'completed' ? 'مكتملة' : 'فشل'}
                              </span>
                            </button>

                            {isOpen && (
                              <div className="px-4 pb-4 pt-2 border-t border-white/[0.07] space-y-3">
                                {item.qualityControl && (
                                  <div className="text-xs text-emerald-200/90 bg-emerald-500/8 border border-emerald-400/20 rounded-lg px-3 py-2">
                                    مراقبة الجودة: {item.qualityControl.completenessSummaryAr}
                                  </div>
                                )}
                                <div className="rounded-lg bg-[#050812] border border-white/[0.06] p-4 text-xs sm:text-sm text-slate-200">
                                  <MarkdownRenderer content={item.reportContent || item.errorMessage || ''} />
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
