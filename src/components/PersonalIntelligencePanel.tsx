import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  FolderKanban,
  ListChecks,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { parseJsonResponse } from '../utils/safeJson';

interface IntelligenceSettings {
  preferredLanguage: string;
  preferredDialect: string;
  memoryEnabled: boolean;
  memoryAutoSave: boolean;
  personalIntelligenceEnabled: boolean;
  responseStyle: 'concise' | 'balanced' | 'detailed';
  strictFreeMode: boolean;
}

type MemoryCategory = 'preference' | 'decision' | 'fact' | 'context' | 'summary';

interface MemoryItem {
  id: number;
  projectId: number | null;
  scope: 'user' | 'project';
  category: MemoryCategory;
  title: string;
  content: string;
  isActive: boolean;
  importance: number;
  autoSaved: boolean;
  updatedAt: string;
}

interface ProjectContextItem {
  id: number;
  title: string;
  projectType: string;
  status: string;
  progressPercent: number;
  decisions?: string[];
  techStack?: string[];
}

interface PersistentTaskStepItem {
  index: number;
  titleAr: string;
  descriptionAr: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  requiresApproval: boolean;
  verified: boolean;
  output?: string | null;
  modelUsed?: string | null;
  error?: string | null;
  completedAtIso?: string | null;
}

type PersistentTaskStatus =
  | 'draft'
  | 'in_progress'
  | 'paused'
  | 'awaiting_approval'
  | 'completed'
  | 'failed';

interface PersistentTaskItem {
  id: number;
  title: string;
  goal: string;
  status: PersistentTaskStatus;
  currentStepIndex: number;
  completedStepsCount: number;
  totalStepsCount: number;
  progressPercent: number;
  requiresApproval: boolean;
  approvalReasonAr: string | null;
  approvedAt: string | null;
  lastError: string | null;
  steps: PersistentTaskStepItem[];
  updatedAt: string;
}

interface IntelligenceProfileResponse {
  settings: IntelligenceSettings;
  stats: {
    totalMemories: number;
    activeMemories: number;
    projectMemories: number;
    userMemories: number;
    activeTasks: number;
  };
  memories: MemoryItem[];
  projectContexts: ProjectContextItem[];
  tasks: PersistentTaskItem[];
}

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: 'تفضيل',
  decision: 'قرار مشروع',
  fact: 'معلومة',
  context: 'سياق',
  summary: 'ملخص',
};

const TASK_STATUS_META: Record<PersistentTaskStatus, { label: string; colorClass: string }> = {
  draft: { label: 'جاهزة للبدء', colorClass: 'text-slate-300' },
  in_progress: { label: 'قيد التنفيذ', colorClass: 'text-sky-300' },
  paused: { label: 'متوقفة مؤقتاً (قابلة للاستكمال)', colorClass: 'text-amber-300' },
  awaiting_approval: { label: 'بانتظار موافقتك الصريحة', colorClass: 'text-rose-300' },
  completed: { label: 'مكتملة ومتحقّق منها', colorClass: 'text-emerald-300' },
  failed: { label: 'تعثّرت (يمكن إعادة الاستكمال)', colorClass: 'text-rose-400' },
};

export function PersonalIntelligencePanel() {
  const { apiFetch, refreshProfile } = useAuth();
  const [subTab, setSubTab] = useState<'memory' | 'tasks' | 'settings'>('memory');
  const [profile, setProfile] = useState<IntelligenceProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Memory UI state
  const [memorySearch, setMemorySearch] = useState('');
  const [memoryScopeFilter, setMemoryScopeFilter] = useState<'all' | 'user' | 'project'>('all');
  const [showAddMemory, setShowAddMemory] = useState(false);
  const [newMemTitle, setNewMemTitle] = useState('');
  const [newMemContent, setNewMemContent] = useState('');
  const [newMemScope, setNewMemScope] = useState<'user' | 'project'>('user');
  const [newMemCategory, setNewMemCategory] = useState<MemoryCategory>('preference');
  const [newMemProjectId, setNewMemProjectId] = useState<string>('');
  const [editingMemId, setEditingMemId] = useState<number | null>(null);
  const [editMemTitle, setEditMemTitle] = useState('');
  const [editMemContent, setEditMemContent] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Persistent tasks UI state
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskGoal, setNewTaskGoal] = useState('');
  const [expandedTaskId, setExpandedTaskId] = useState<number | null>(null);

  const loadIntelligenceProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/intelligence/profile');
      const parsed = await parseJsonResponse<IntelligenceProfileResponse>(
        res,
        'تعذّر تحميل بيانات الذكاء الشخصي والذاكرة.'
      );
      if (parsed.ok && parsed.data) {
        setProfile(parsed.data);
      } else {
        setError(parsed.errorAr || 'تعذّر تحميل بيانات الذكاء الشخصي.');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadIntelligenceProfile();
  }, [loadIntelligenceProfile]);

  const filteredMemories = useMemo(() => {
    const items = profile?.memories || [];
    const q = memorySearch.trim().toLowerCase();
    return items.filter((m) => {
      if (memoryScopeFilter !== 'all' && m.scope !== memoryScopeFilter) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        (CATEGORY_LABELS[m.category] || '').includes(q)
      );
    });
  }, [profile?.memories, memorySearch, memoryScopeFilter]);

  const updateSettingsPatch = async (patch: Partial<IntelligenceSettings>) => {
    setBusyAction('settings');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/intelligence/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const parsed = await parseJsonResponse<{ settings?: IntelligenceSettings }>(
        res,
        'تعذّر حفظ إعدادات الذكاء الشخصي.'
      );
      if (parsed.ok && parsed.data?.settings) {
        setProfile((prev) => (prev ? { ...prev, settings: parsed.data!.settings! } : prev));
        setNotice('تم تحديث إعدادات الذكاء الشخصي وحفظها لحسابك.');
        void refreshProfile();
      } else {
        setError(parsed.errorAr || 'تعذّر تحديث الإعدادات.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemTitle.trim() || !newMemContent.trim()) return;
    setBusyAction('add-memory');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/intelligence/memories', {
        method: 'POST',
        body: JSON.stringify({
          title: newMemTitle.trim(),
          content: newMemContent.trim(),
          scope: newMemProjectId ? 'project' : newMemScope,
          category: newMemCategory,
          projectId: newMemProjectId ? Number(newMemProjectId) : null,
        }),
      });
      const parsed = await parseJsonResponse<{ memory?: MemoryItem }>(
        res,
        'تعذّر حفظ عنصر الذاكرة.'
      );
      if (parsed.ok) {
        setNewMemTitle('');
        setNewMemContent('');
        setNewMemProjectId('');
        setShowAddMemory(false);
        setNotice('تم حفظ المعلومة في ذاكرتك الدائمة المعزولة بنجاح.');
        await loadIntelligenceProfile();
      } else {
        setError(parsed.errorAr || 'تعذّر حفظ عنصر الذاكرة.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleMemoryActive = async (mem: MemoryItem) => {
    setBusyAction(`mem-${mem.id}`);
    setError(null);
    try {
      const res = await apiFetch(`/api/intelligence/memories/${mem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !mem.isActive }),
      });
      if (res.ok) {
        setNotice(mem.isActive ? 'تم تعطيل عنصر الذاكرة مؤقتاً.' : 'تم إعادة تفعيل عنصر الذاكرة.');
        await loadIntelligenceProfile();
      } else {
        const parsed = await parseJsonResponse(res, 'تعذّر تحديث حالة الذاكرة.');
        setError(parsed.errorAr || 'تعذّر تحديث حالة الذاكرة.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveEditMemory = async (id: number) => {
    if (!editMemTitle.trim() || !editMemContent.trim()) return;
    setBusyAction(`edit-${id}`);
    setError(null);
    try {
      const res = await apiFetch(`/api/intelligence/memories/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: editMemTitle.trim(), content: editMemContent.trim() }),
      });
      const parsed = await parseJsonResponse(res, 'تعذّر تعديل عنصر الذاكرة.');
      if (parsed.ok) {
        setEditingMemId(null);
        setNotice('تم تحديث عنصر الذاكرة بنجاح.');
        await loadIntelligenceProfile();
      } else {
        setError(parsed.errorAr || 'تعذّر تعديل عنصر الذاكرة.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteMemory = async (id: number) => {
    setBusyAction(`del-${id}`);
    setError(null);
    try {
      const res = await apiFetch(`/api/intelligence/memories/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setNotice('تم حذف عنصر الذاكرة نهائياً.');
        await loadIntelligenceProfile();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearAllMemories = async () => {
    setBusyAction('clear-all');
    setError(null);
    try {
      const res = await apiFetch('/api/intelligence/memories', { method: 'DELETE' });
      const parsed = await parseJsonResponse<{ deletedCount?: number }>(res, 'تعذّر مسح الذاكرة.');
      if (parsed.ok) {
        setConfirmClearAll(false);
        setNotice(`تم مسح جميع عناصر الذاكرة الدائمة (${parsed.data?.deletedCount ?? 0} عنصر).`);
        await loadIntelligenceProfile();
      } else {
        setError(parsed.errorAr || 'تعذّر مسح الذاكرة.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim() || !newTaskGoal.trim()) return;
    setBusyAction('create-task');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/intelligence/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: newTaskTitle.trim(),
          goal: newTaskGoal.trim(),
        }),
      });
      const parsed = await parseJsonResponse<{ task?: PersistentTaskItem }>(
        res,
        'تعذّر إنشاء المهمة المستمرة.'
      );
      if (parsed.ok) {
        setNewTaskTitle('');
        setNewTaskGoal('');
        if (parsed.data?.task?.id) setExpandedTaskId(parsed.data.task.id);
        setNotice('تم تقسيم المهمة إلى خطوات وحفظها في قاعدة البيانات بنجاح.');
        await loadIntelligenceProfile();
      } else {
        setError(parsed.errorAr || 'تعذّر إنشاء المهمة.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleTaskAction = async (
    taskId: number,
    action: 'approve' | 'pause' | 'resume-one' | 'resume-all' | 'delete'
  ) => {
    setBusyAction(`task-${taskId}-${action}`);
    setError(null);
    setNotice(null);
    try {
      let res: Response;
      if (action === 'delete') {
        res = await apiFetch(`/api/intelligence/tasks/${taskId}`, { method: 'DELETE' });
      } else if (action === 'approve') {
        res = await apiFetch(`/api/intelligence/tasks/${taskId}/approve`, { method: 'POST' });
      } else if (action === 'pause') {
        res = await apiFetch(`/api/intelligence/tasks/${taskId}/pause`, { method: 'POST' });
      } else {
        res = await apiFetch(`/api/intelligence/tasks/${taskId}/resume`, {
          method: 'POST',
          body: JSON.stringify({ maxSteps: action === 'resume-all' ? 6 : 1 }),
        });
      }
      const parsed = await parseJsonResponse<{
        pausedForApproval?: boolean;
        stepsExecutedNow?: number;
        error?: string;
      }>(res, 'تعذّر تنفيذ الإجراء على المهمة.');
      if (parsed.ok) {
        if (action === 'approve') {
          setNotice('تم تسجيل موافقتك الصريحة — يمكنك الآن استكمال الخطوة التالية.');
        } else if (action === 'pause') {
          setNotice('تم إيقاف المهمة مؤقتاً وحفظ التقدم الحالي.');
        } else if (action === 'delete') {
          setNotice('تم حذف المهمة المستمرة.');
        } else if (parsed.data?.pausedForApproval) {
          setNotice('توقفت المهمة تلقائياً قبل خطوة حساسة بانتظار موافقتك الصريحة.');
        } else {
          setNotice(
            `تم تنفيذ والتحقق من ${parsed.data?.stepsExecutedNow ?? 1} خطوة وحفظ النتيجة تلقائياً.`
          );
        }
        setExpandedTaskId(taskId);
        await loadIntelligenceProfile();
      } else {
        setError(parsed.errorAr || 'تعذّر تنفيذ الإجراء.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !profile) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-slate-400 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
        <span>جارٍ تحميل مركز الذكاء الشخصي والذاكرة...</span>
      </div>
    );
  }

  const settings = profile?.settings;
  const tasks = profile?.tasks || [];
  const projectContexts = profile?.projectContexts || [];

  return (
    <div className="space-y-6">
      {/* Header + Privacy Guarantee */}
      <div className="rounded-2xl glass-panel p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center">
              <Brain className="w-5 h-5 text-sky-300" />
            </div>
            <h2 className="font-display text-xl font-bold text-white">
              مركز الذكاء الشخصي والذاكرة المستمرة
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-300/85 leading-6 max-w-3xl">
            ذاكرة معزولة تماماً لحسابك فقط — يتذكر DABERHA AI تفضيلاتك وقرارات مشاريعك عند الحاجة فقط، ويفصل بين المحادثة المؤقتة والذاكرة الدائمة، مع إمكانية تعديل أو تعطيل أو حذف أي معلومة في أي لحظة.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadIntelligenceProfile()}
          disabled={loading}
          className="self-start lg:self-center inline-flex items-center gap-2 px-3.5 py-2 rounded-xl neon-btn-glass text-xs text-slate-200"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث</span>
        </button>
      </div>

      {/* 4 KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl glass-panel p-4">
          <div className="text-xs text-slate-400">الذاكرة النشطة</div>
          <div className="font-display text-2xl font-bold text-white mt-1.5 tabular-nums">
            {profile?.stats.activeMemories ?? 0}
            <span className="text-xs font-normal text-slate-500 mr-1.5">
              / {profile?.stats.totalMemories ?? 0}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {profile?.stats.userMemories ?? 0} شخصي · {profile?.stats.projectMemories ?? 0} مشروع
          </div>
        </div>

        <div className="rounded-2xl glass-panel p-4">
          <div className="text-xs text-slate-400">سياق المشاريع المحفوظة</div>
          <div className="font-display text-2xl font-bold text-violet-300 mt-1.5 tabular-nums">
            {projectContexts.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">مربوط بـ Project Master</div>
        </div>

        <div className="rounded-2xl glass-panel p-4">
          <div className="text-xs text-slate-400">المهام القابلة للاستكمال</div>
          <div className="font-display text-2xl font-bold text-sky-300 mt-1.5 tabular-nums">
            {tasks.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {tasks.filter((t) => t.status === 'completed').length} مكتملة ·{' '}
            {profile?.stats.activeTasks ?? 0} جارية/متوقفة
          </div>
        </div>

        <div className="rounded-2xl glass-panel p-4">
          <div className="text-xs text-slate-400">سياسة النماذج المجانية</div>
          <div
            className={`font-display text-lg font-bold mt-2 ${
              settings?.strictFreeMode ? 'text-emerald-300' : 'text-sky-200'
            }`}
          >
            {settings?.strictFreeMode ? 'وضع مجاني صارم' : 'توجيه ذكي حسب الباقة'}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">يمنع الانتقال الصامت للمدفوع</div>
        </div>
      </div>

      {/* Alerts */}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs sm:text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs sm:text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
        {[
          { id: 'memory' as const, label: 'الذاكرة الدائمة وسياق المشاريع', icon: Brain },
          { id: 'tasks' as const, label: 'المهام المستمرة القابلة للاستكمال', icon: ListChecks },
          { id: 'settings' as const, label: 'إعدادات الذكاء الشخصي والتوجيه', icon: SlidersHorizontal },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSubTab(item.id);
                setError(null);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-medium transition-all ${
                subTab === item.id
                  ? 'neon-btn-primary font-semibold'
                  : 'neon-btn-glass text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: MEMORY & PROJECT CONTEXT */}
      {subTab === 'memory' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Permanent Memory Column */}
          <div className="lg:col-span-8 space-y-4">
            <div className="rounded-2xl glass-panel p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold text-white">عناصر الذاكرة الدائمة</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    يسترجع المحرك العناصر المرتبطة بطلبك الحالي فقط دون حشو أو تسريب بين الحسابات.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddMemory((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/15 border border-sky-400/35 text-sky-200 hover:bg-sky-500/25 text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة ذاكرة</span>
                  </button>
                  {(profile?.memories.length ?? 0) > 0 && !confirmClearAll && (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(true)}
                      className="px-3 py-2 rounded-xl border border-rose-500/30 text-rose-300 hover:bg-rose-500/15 text-xs"
                    >
                      مسح الكل
                    </button>
                  )}
                </div>
              </div>

              {confirmClearAll && (
                <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-rose-200">
                    هل تؤكد مسح جميع عناصر الذاكرة الدائمة لحسابك؟ لا يمكن التراجع عن هذا الإجراء.
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction === 'clear-all'}
                      onClick={() => void handleClearAllMemories()}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                    >
                      نعم، امسح الذاكرة
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="px-3 py-1.5 rounded-lg border border-white/10 text-slate-300 text-xs"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              )}

              {showAddMemory && (
                <form
                  onSubmit={handleAddMemory}
                  className="p-4 rounded-xl bg-[#07090F] border border-sky-400/25 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="mem-title" className="block text-xs text-slate-300 mb-1">
                        عنوان مختصر
                      </label>
                      <input
                        id="mem-title"
                        type="text"
                        required
                        value={newMemTitle}
                        onChange={(e) => setNewMemTitle(e.target.value)}
                        placeholder="مثلاً: لغتي المفضلة في البرمجة"
                        className="w-full px-3 py-2 rounded-lg bg-[#0D1018] border border-white/10 text-xs sm:text-sm text-white focus:outline-none focus:border-sky-400"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="mem-scope" className="block text-xs text-slate-300 mb-1">
                          النطاق
                        </label>
                        <select
                          id="mem-scope"
                          value={newMemScope}
                          onChange={(e) => setNewMemScope(e.target.value as 'user' | 'project')}
                          className="w-full px-2.5 py-2 rounded-lg bg-[#0D1018] border border-white/10 text-xs text-white"
                        >
                          <option value="user">شخصي</option>
                          <option value="project">مشروع</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="mem-cat" className="block text-xs text-slate-300 mb-1">
                          التصنيف
                        </label>
                        <select
                          id="mem-cat"
                          value={newMemCategory}
                          onChange={(e) => setNewMemCategory(e.target.value as MemoryCategory)}
                          className="w-full px-2.5 py-2 rounded-lg bg-[#0D1018] border border-white/10 text-xs text-white"
                        >
                          <option value="preference">تفضيل</option>
                          <option value="decision">قرار مشروع</option>
                          <option value="fact">معلومة</option>
                          <option value="context">سياق</option>
                          <option value="summary">ملخص</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {projectContexts.length > 0 && newMemScope === 'project' && (
                    <div>
                      <label htmlFor="mem-proj" className="block text-xs text-slate-300 mb-1">
                        ربط بمشروع محدد (اختياري)
                      </label>
                      <select
                        id="mem-proj"
                        value={newMemProjectId}
                        onChange={(e) => setNewMemProjectId(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-[#0D1018] border border-white/10 text-xs text-white"
                      >
                        <option value="">مشروع عام</option>
                        {projectContexts.map((p) => (
                          <option key={p.id} value={String(p.id)}>
                            {p.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label htmlFor="mem-content" className="block text-xs text-slate-300 mb-1">
                      تفاصيل المعلومة أو القرار (تُمنع كلمات المرور ومفاتيح API تلقائياً)
                    </label>
                    <textarea
                      id="mem-content"
                      rows={2}
                      required
                      value={newMemContent}
                      onChange={(e) => setNewMemContent(e.target.value)}
                      placeholder="مثلاً: أفضّل TypeScript وPostgreSQL والردود المختصرة باللهجة العراقية."
                      className="w-full px-3 py-2 rounded-lg bg-[#0D1018] border border-white/10 text-xs sm:text-sm text-white focus:outline-none focus:border-sky-400"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddMemory(false)}
                      className="px-3.5 py-1.5 rounded-lg border border-white/10 text-xs text-slate-300"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      disabled={busyAction === 'add-memory'}
                      className="px-4 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-semibold disabled:opacity-50"
                    >
                      حفظ في الذاكرة
                    </button>
                  </div>
                </form>
              )}

              {/* Search & Scope Filter */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={memorySearch}
                    onChange={(e) => setMemorySearch(e.target.value)}
                    placeholder="ابحث داخل ذاكرتك الشخصية أو قرارات المشاريع..."
                    className="w-full pr-9 pl-3 py-2 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  {[
                    { id: 'all' as const, label: 'الكل' },
                    { id: 'user' as const, label: 'شخصي' },
                    { id: 'project' as const, label: 'مشاريع' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setMemoryScopeFilter(f.id)}
                      className={`px-3 py-2 rounded-xl text-xs transition-colors ${
                        memoryScopeFilter === f.id
                          ? 'bg-sky-500/20 border border-sky-400/40 text-sky-200 font-semibold'
                          : 'bg-[#07090F] border border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Memory List */}
              {filteredMemories.length === 0 ? (
                <div className="py-10 text-center text-xs sm:text-sm text-slate-400 border border-dashed border-white/10 rounded-xl">
                  لا توجد عناصر ذاكرة مطابقة حالياً. أضف تفضيلك الأول أو ابدأ المحادثة ليتعلم النظام سياقك بأمان.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredMemories.map((mem) => (
                    <div
                      key={mem.id}
                      className={`rounded-xl border p-3.5 transition-colors ${
                        mem.isActive
                          ? 'bg-[#07090F] border-white/10'
                          : 'bg-[#07090F]/50 border-white/[0.05] opacity-65'
                      }`}
                    >
                      {editingMemId === mem.id ? (
                        <div className="space-y-2.5">
                          <input
                            type="text"
                            value={editMemTitle}
                            onChange={(e) => setEditMemTitle(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg bg-[#0D1018] border border-white/15 text-xs sm:text-sm text-white"
                          />
                          <textarea
                            rows={2}
                            value={editMemContent}
                            onChange={(e) => setEditMemContent(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg bg-[#0D1018] border border-white/15 text-xs text-slate-200"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingMemId(null)}
                              className="px-3 py-1 rounded-lg border border-white/10 text-xs text-slate-300"
                            >
                              إلغاء
                            </button>
                            <button
                              type="button"
                              disabled={busyAction === `edit-${mem.id}`}
                              onClick={() => void handleSaveEditMemory(mem.id)}
                              className="px-3 py-1 rounded-lg bg-sky-400 text-slate-950 text-xs font-semibold"
                            >
                              حفظ التعديل
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <span className="text-sky-300 font-medium">
                                {mem.scope === 'project' ? 'سياق مشروع' : 'ذاكرة شخصية'}
                              </span>
                              <span className="text-slate-600">·</span>
                              <span className="text-slate-400">
                                {CATEGORY_LABELS[mem.category] || mem.category}
                              </span>
                              {mem.autoSaved && (
                                <>
                                  <span className="text-slate-600">·</span>
                                  <span className="text-violet-300">حفظ تلقائي</span>
                                </>
                              )}
                              {!mem.isActive && (
                                <>
                                  <span className="text-slate-600">·</span>
                                  <span className="text-amber-300">معطّل</span>
                                </>
                              )}
                            </div>
                            <div className="text-sm font-semibold text-white">{mem.title}</div>
                            <p className="text-xs text-slate-300/90 leading-6 whitespace-pre-wrap">
                              {mem.content}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleToggleMemoryActive(mem)}
                              disabled={busyAction === `mem-${mem.id}`}
                              title={mem.isActive ? 'تعطيل مؤقت' : 'تفعيل'}
                              className="px-2.5 py-1.5 rounded-lg border border-white/10 text-[11px] text-slate-300 hover:text-white hover:border-sky-400/40"
                            >
                              {mem.isActive ? 'تعطيل' : 'تفعيل'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMemId(mem.id);
                                setEditMemTitle(mem.title);
                                setEditMemContent(mem.content);
                              }}
                              aria-label="تعديل الذاكرة"
                              className="p-1.5 text-slate-400 hover:text-sky-300"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteMemory(mem.id)}
                              disabled={busyAction === `del-${mem.id}`}
                              aria-label="حذف الذاكرة"
                              className="p-1.5 text-slate-400 hover:text-rose-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Saved Project Contexts Column */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-2xl glass-panel p-5 space-y-3.5">
              <div className="flex items-center gap-2">
                <FolderKanban className="w-4 h-4 text-violet-300" />
                <h3 className="font-display text-base font-bold text-white">سياق المشاريع المحفوظة</h3>
              </div>
              <p className="text-xs text-slate-400 leading-5">
                عندما تشير إلى أي مشروع من مشاريعك في المحادثة، يستحضر DABERHA AI تقنياته وقراراته تلقائياً.
              </p>

              {projectContexts.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-white/10 rounded-xl">
                  لا توجد مشاريع في Project Master بعد.
                </div>
              ) : (
                <div className="space-y-3">
                  {projectContexts.map((proj) => (
                    <div
                      key={proj.id}
                      className="rounded-xl bg-[#07090F] border border-white/10 p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-semibold text-white truncate">{proj.title}</div>
                        <span className="text-xs font-mono text-sky-300 tabular-nums">
                          {proj.progressPercent}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-l from-sky-400 to-violet-400"
                          style={{ width: `${Math.min(100, Math.max(0, proj.progressPercent))}%` }}
                        />
                      </div>
                      {proj.techStack && proj.techStack.length > 0 && (
                        <div className="text-[11px] text-slate-400 truncate">
                          التقنيات: {proj.techStack.slice(0, 4).join(' · ')}
                        </div>
                      )}
                      {proj.decisions && proj.decisions.length > 0 && (
                        <div className="text-[11px] text-slate-300/80 line-clamp-2">
                          آخر قرار: {proj.decisions[0]}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: RESUMABLE PERSISTENT TASKS */}
      {subTab === 'tasks' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateTask}
            className="lg:col-span-4 rounded-2xl glass-panel p-5 space-y-3.5 self-start"
          >
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-sky-300" />
              <h3 className="font-display text-base font-bold text-white">إنشاء مهمة مستمرة جديدة</h3>
            </div>
            <p className="text-xs text-slate-400 leading-5">
              يقسّم النظام هدفك إلى خطوات واضحة ويحفظ التقدم تلقائياً بعد كل خطوة. إذا توقفت أو انقطع الاتصال، تكمل من الخطوة التالية دون تكرار.
            </p>
            <div>
              <label htmlFor="task-title" className="block text-xs text-slate-300 mb-1">
                عنوان المهمة
              </label>
              <input
                id="task-title"
                type="text"
                required
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="مثلاً: خطة إطلاق متجر إلكتروني"
                className="w-full px-3 py-2 rounded-xl bg-[#07090F] border border-white/10 text-xs sm:text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>
            <div>
              <label htmlFor="task-goal" className="block text-xs text-slate-300 mb-1">
                الهدف والتفاصيل
              </label>
              <textarea
                id="task-goal"
                rows={4}
                required
                value={newTaskGoal}
                onChange={(e) => setNewTaskGoal(e.target.value)}
                placeholder="اشرح المطلوب بالتفصيل. إذا تضمنت المهمة عملية حساسة مثل حذف أو نشر، سيطلب النظام موافقتك الصريحة قبل تنفيذها."
                className="w-full px-3 py-2 rounded-xl bg-[#07090F] border border-white/10 text-xs sm:text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>
            <button
              type="submit"
              disabled={busyAction === 'create-task'}
              className="w-full py-2.5 rounded-xl neon-btn-primary text-xs sm:text-sm font-semibold disabled:opacity-50"
            >
              {busyAction === 'create-task' ? 'جارٍ تقسيم وحفظ الخطوات...' : 'إنشاء وحفظ خطوات المهمة'}
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3.5">
            {tasks.length === 0 ? (
              <div className="rounded-2xl glass-panel p-10 text-center text-xs sm:text-sm text-slate-400">
                لا توجد مهام مستمرة محفوظة حالياً. أنشئ مهمتك الأولى لتجربة الحفظ التلقائي والاستكمال الذكي بعد أي انقطاع.
              </div>
            ) : (
              tasks.map((task) => {
                const meta = TASK_STATUS_META[task.status] || TASK_STATUS_META.draft;
                const isExpanded = expandedTaskId === task.id;
                const approvalGranted = Boolean(task.approvedAt);

                return (
                  <div key={task.id} className="rounded-2xl glass-panel p-5 space-y-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className={`font-semibold ${meta.colorClass}`}>{meta.label}</span>
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-400 font-mono tabular-nums">
                            {task.completedStepsCount} / {task.totalStepsCount} خطوة ({task.progressPercent}%)
                          </span>
                        </div>
                        <h4 className="font-display text-base font-bold text-white">{task.title}</h4>
                        <p className="text-xs text-slate-300/85 line-clamp-2">{task.goal}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {task.requiresApproval && !approvalGranted && (
                          <button
                            type="button"
                            disabled={busyAction === `task-${task.id}-approve`}
                            onClick={() => void handleTaskAction(task.id, 'approve')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 hover:bg-amber-500/30 text-xs font-semibold"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>منح الموافقة الصريحة</span>
                          </button>
                        )}
                        {task.status !== 'completed' && (
                          <>
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => void handleTaskAction(task.id, 'resume-one')}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/20 border border-sky-400/40 text-sky-200 hover:bg-sky-500/30 text-xs font-semibold disabled:opacity-50"
                            >
                              <Play className="w-3.5 h-3.5" />
                              <span>استكمال خطوة</span>
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => void handleTaskAction(task.id, 'pause')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-white/10 text-slate-300 hover:text-white text-xs"
                            >
                              <Pause className="w-3.5 h-3.5" />
                              <span>إيقاف</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setExpandedTaskId(isExpanded ? null : task.id)}
                          className="px-2.5 py-1.5 rounded-xl border border-white/10 text-slate-300 hover:text-white text-xs"
                        >
                          {isExpanded ? 'إخفاء الخطوات' : 'عرض الخطوات'}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => void handleTaskAction(task.id, 'delete')}
                          aria-label="حذف المهمة"
                          className="p-1.5 text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-l from-sky-400 to-emerald-400 transition-all"
                        style={{ width: `${task.progressPercent}%` }}
                      />
                    </div>

                    {task.requiresApproval && !approvalGranted && task.approvalReasonAr && (
                      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-200 flex items-start gap-2">
                        <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                        <span>{task.approvalReasonAr}</span>
                      </div>
                    )}

                    {task.lastError && (
                      <div className="text-xs text-rose-300">{task.lastError}</div>
                    )}

                    {isExpanded && (
                      <div className="space-y-2 pt-2 border-t border-white/[0.08]">
                        {task.steps.map((step) => (
                          <div
                            key={step.index}
                            className="rounded-xl bg-[#07090F] border border-white/[0.08] p-3 space-y-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="font-semibold text-white">
                                <span className="font-mono text-sky-400 ml-1.5 tabular-nums">
                                  #{step.index + 1}
                                </span>
                                {step.titleAr}
                              </div>
                              <span
                                className={
                                  step.status === 'completed'
                                    ? 'text-emerald-400'
                                    : step.requiresApproval && !approvalGranted
                                    ? 'text-amber-300'
                                    : step.status === 'failed'
                                    ? 'text-rose-400'
                                    : 'text-slate-400'
                                }
                              >
                                {step.status === 'completed'
                                  ? step.verified
                                    ? 'مكتملة ومتحقّق منها'
                                    : 'مكتملة'
                                  : step.requiresApproval && !approvalGranted
                                  ? 'تتطلب موافقة'
                                  : step.status === 'failed'
                                  ? 'تعثّرت'
                                  : 'بانتظار التنفيذ'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400">{step.descriptionAr}</div>
                            {step.output && (
                              <div className="mt-2 p-2.5 rounded-lg bg-[#0D1018] border border-white/[0.06] text-xs text-slate-200 whitespace-pre-wrap leading-6">
                                {step.output}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PERSONAL INTELLIGENCE SETTINGS */}
      {subTab === 'settings' && settings && (
        <div className="rounded-2xl glass-panel p-6 space-y-5">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              تخصيص سلوك الذكاء الشخصي وتوجيه النماذج
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              تُحفظ هذه التفضيلات لحسابك فقط وتُطبّق فوراً على المحادثات والمهام المستمرة.
            </p>
          </div>

          <div className="divide-y divide-white/[0.07]">
            {[
              {
                key: 'personalIntelligenceEnabled' as const,
                title: 'تفعيل طبقة الذكاء الشخصي',
                desc: 'فهم النية المتقدم باللهجة العراقية والعربية والإنجليزية وربط السياق بالمحادثات السابقة.',
                value: settings.personalIntelligenceEnabled,
              },
              {
                key: 'memoryEnabled' as const,
                title: 'تفعيل الذاكرة الدائمة المعزولة',
                desc: 'استرجاع التفضيلات وقرارات المشاريع المرتبطة بطلبك الحالي فقط عند الإجابة.',
                value: settings.memoryEnabled,
              },
              {
                key: 'memoryAutoSave' as const,
                title: 'الحفظ التلقائي للتفضيلات وقرارات المشاريع',
                desc: 'يحفظ القرارات الواضحة تلقائياً مع حظر كامل لكلمات المرور أو المفاتيح السرية.',
                value: settings.memoryAutoSave,
              },
              {
                key: 'strictFreeMode' as const,
                title: 'وضع النماذج المجانية الصارم (منع التحويل للمدفوع)',
                desc: 'يلزم المحرك باستخدام النماذج المجانية المتحقق منها فقط ($0.00) ويمنع أي انتقال صامت لمحرك مدفوع.',
                value: settings.strictFreeMode,
              },
            ].map((toggle) => (
              <div key={toggle.key} className="py-4 flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-white">{toggle.title}</div>
                  <div className="text-xs text-slate-400 leading-5">{toggle.desc}</div>
                </div>
                <button
                  type="button"
                  disabled={busyAction === 'settings'}
                  onClick={() => void updateSettingsPatch({ [toggle.key]: !toggle.value })}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-colors ${
                    toggle.value
                      ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                      : 'bg-white/[0.04] border border-white/15 text-slate-400'
                  }`}
                >
                  {toggle.value ? 'مفعّل' : 'معطّل'}
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label htmlFor="pi-style" className="block text-xs text-slate-300 mb-1.5">
                أسلوب الإجابة المفضّل
              </label>
              <select
                id="pi-style"
                value={settings.responseStyle}
                disabled={busyAction === 'settings'}
                onChange={(e) =>
                  void updateSettingsPatch({
                    responseStyle: e.target.value as IntelligenceSettings['responseStyle'],
                  })
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white"
              >
                <option value="concise">مختصر ومباشر</option>
                <option value="balanced">متوازن وواضح</option>
                <option value="detailed">مفصّل وشامل</option>
              </select>
            </div>
            <div>
              <label htmlFor="pi-dialect" className="block text-xs text-slate-300 mb-1.5">
                اللهجة المفضّلة
              </label>
              <select
                id="pi-dialect"
                value={settings.preferredDialect}
                disabled={busyAction === 'settings'}
                onChange={(e) => void updateSettingsPatch({ preferredDialect: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white"
              >
                <option value="iraqi">اللهجة العراقية</option>
                <option value="msa">العربية الفصحى</option>
                <option value="gulf">الخليجية</option>
                <option value="egyptian">المصرية</option>
                <option value="levantine">الشامية</option>
                <option value="english">English</option>
              </select>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
