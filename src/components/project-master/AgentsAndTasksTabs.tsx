import { useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ListChecks,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { getBrandedModeLabel } from '../../utils/brandIdentity';
import { PM_AGENTS, type PmAgentDefinition } from '../../utils/projectMasterLogic';
import { requireJsonResponse } from '../../utils/safeJson';
import { MarkdownRenderer } from '../MarkdownRenderer';
import type { PmSharedProps, PmTaskRecord } from './types';

// ==========================================
// AI AGENT WORKSPACE (9 AGENTS + AUTO MODE)
// ==========================================

export function AgentsWorkspaceTab({
  apiFetch,
  activeProject,
  provider,
  selectedModel,
  speedMode,
  onRefreshActiveProject,
}: PmSharedProps) {
  const [selectedAgent, setSelectedAgent] = useState<string>('auto');
  const [goal, setGoal] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<{
    agent: PmAgentDefinition;
    autoSelected: boolean;
    executionLog: Array<{ step: number; action: string; status: string; timestamp: string }>;
    report: string;
    executionModeNoticeAr: string;
    provider: string;
    model: string;
    durationMs: number;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const activeAgentMeta = PM_AGENTS.find((a) => a.key === selectedAgent);

  const handleRunAgent = async () => {
    if (!goal.trim()) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setError(null);
    try {
      const res = await apiFetch('/api/pm/agents/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentKey: selectedAgent,
          goal: goal.trim(),
          projectId: activeProject?.id,
          provider,
          model: selectedModel || undefined,
          mode: speedMode,
        }),
        signal: controller.signal,
      });
      const data = await requireJsonResponse<{
        agent: PmAgentDefinition;
        autoSelected: boolean;
        executionLog: Array<{ step: number; action: string; status: string; timestamp: string }>;
        report: string;
        executionModeNoticeAr: string;
        provider: string;
        model: string;
        durationMs: number;
      }>(res, 'تعذّر تشغيل الوكيل الذكي.');
      setRunResult(data);
      if (activeProject) void onRefreshActiveProject();
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setError('تم إيقاف تنفيذ الوكيل بناءً على طلبك.');
      } else {
        setError(err instanceof Error ? err.message : 'تعذّر تشغيل الوكيل.');
      }
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-violet-500/25 bg-[#0B1020]/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Bot className="w-5 h-5 text-violet-400" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">AI AGENT WORKSPACE — مساحة الوكلاء المتخصصين</h2>
              <p className="text-xs text-slate-400">
                9 وكلاء متخصصين + الوضع التلقائي Auto Mode، لكل وكيل هدف وصلاحيات وحدود استخدام وسجل تنفيذ وتقرير واضح (تنفيذ عند الطلب داخل الجلسة).
              </p>
            </div>
          </div>
        </div>

        {/* Agent Selector Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          <button
            type="button"
            onClick={() => setSelectedAgent('auto')}
            className={`text-right rounded-xl border p-3 transition-all cursor-pointer ${
              selectedAgent === 'auto'
                ? 'border-cyan-400 bg-cyan-500/20 text-white'
                : 'border-white/10 bg-slate-950/70 text-slate-300 hover:border-white/25'
            }`}
          >
            <div className="text-xs font-bold text-cyan-300">Auto Mode</div>
            <div className="text-[11px] text-slate-400 mt-0.5">اختيار الوكيل الأنسب تلقائياً</div>
          </button>

          {PM_AGENTS.map((agent) => (
            <button
              key={agent.key}
              type="button"
              onClick={() => setSelectedAgent(agent.key)}
              className={`text-right rounded-xl border p-3 transition-all cursor-pointer ${
                selectedAgent === agent.key
                  ? 'border-violet-400 bg-violet-500/20 text-white'
                  : 'border-white/10 bg-slate-950/70 text-slate-300 hover:border-white/25'
              }`}
            >
              <div className="text-xs font-bold">{agent.nameAr}</div>
              <div className="text-[10px] text-slate-400 mt-0.5 truncate">{agent.nameEn}</div>
            </button>
          ))}
        </div>

        {/* Explicit Goal, Tools, Permissions, Cap */}
        {activeAgentMeta && (
          <div className="rounded-xl border border-white/10 bg-slate-950/75 p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <div className="text-cyan-300 font-semibold mb-1">هدف الوكيل</div>
              <p className="text-slate-300 leading-relaxed">{activeAgentMeta.goalAr}</p>
            </div>
            <div>
              <div className="text-violet-300 font-semibold mb-1">الأدوات والحد الأقصى</div>
              <div className="flex flex-wrap gap-1.5">
                {activeAgentMeta.tools.map((t) => (
                  <span key={t} className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-slate-200">
                    {t}
                  </span>
                ))}
              </div>
              <div className="text-[11px] text-slate-400 mt-1.5">
                حد الخطوات: {activeAgentMeta.maxStepsPerRun} · {activeAgentMeta.executionModeAr}
              </div>
            </div>
            <div>
              <div className="text-emerald-300 font-semibold mb-1 inline-flex items-center gap-1">
                <Shield className="w-3.5 h-3.5" />
                <span>الصلاحيات</span>
              </div>
              <ul className="list-disc pr-4 text-slate-300 space-y-0.5">
                {activeAgentMeta.permissions.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <textarea
          rows={3}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="اكتب الهدف المطلوب تنفيذه من الوكيل..."
          className="w-full rounded-xl bg-slate-950/80 border border-white/15 px-4 py-3 text-sm text-white placeholder:text-slate-500"
        />

        <div className="flex justify-end gap-2">
          {running && (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-bold cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              <span>إيقاف</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleRunAgent()}
            disabled={running || !goal.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{running ? 'الوكيل قيد التنفيذ...' : 'تشغيل الوكيل الآن'}</span>
          </button>
        </div>

        {error && <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</div>}
      </div>

      {runResult && (
        <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div>
              <h3 className="font-bold text-base text-white">
                تقرير {runResult.agent.nameAr} {runResult.autoSelected ? '(تم اختياره تلقائياً)' : ''}
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">{runResult.executionModeNoticeAr}</p>
            </div>
            <span className="text-xs font-mono text-cyan-300" dir="ltr">
              {getBrandedModeLabel(runResult.model)} · {(runResult.durationMs / 1000).toFixed(1)}s
            </span>
          </div>

          <div className="rounded-xl bg-slate-950/75 border border-white/10 p-3.5 space-y-1.5">
            <div className="text-xs font-bold text-cyan-300">سجل التنفيذ</div>
            {runResult.executionLog.map((log) => (
              <div key={log.step} className="flex items-center gap-2 text-xs text-slate-300">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>
                  الخطوة {log.step}: {log.action}
                </span>
              </div>
            ))}
          </div>

          <MarkdownRenderer content={runResult.report} />
        </div>
      )}
    </div>
  );
}

// ==========================================
// TASK EXECUTION CENTER (PERSISTED IN CLOUD SQL)
// ==========================================

interface TaskExecutionTabProps extends PmSharedProps {
  isAuthenticated: boolean;
  tasks: PmTaskRecord[];
}

export function TaskExecutionTab({
  apiFetch,
  isAuthenticated,
  activeProject,
  tasks,
  provider,
  selectedModel,
  speedMode,
  onOpenAuthModal,
  onRefreshActiveProject,
}: TaskExecutionTabProps) {
  const [planning, setPlanning] = useState(false);
  const [planGoal, setPlanGoal] = useState('');
  const [runningTaskId, setRunningTaskId] = useState<number | null>(null);
  const [isAutoRunning, setIsAutoRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pauseFlagRef = useRef(false);

  if (!isAuthenticated || !activeProject) {
    return (
      <div className="rounded-2xl border border-dashed border-cyan-400/30 bg-[#0B1020]/90 p-8 text-center space-y-3">
        <ListChecks className="w-8 h-8 text-cyan-400 mx-auto" />
        <h3 className="font-display text-base font-bold text-white">مركز تنفيذ المهام المرحلية</h3>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          {!isAuthenticated
            ? 'سجّل الدخول وأنشئ مشروعاً لتقسيمه إلى مهام متسلسلة محفوظة في قاعدة البيانات مع تتبع التقدم والإيقاف والاستئناف.'
            : 'اختر مشروعاً من "مشاريعي" أو أنشئ مشروعاً جديداً من محرك الأفكار لبدء تنفيذ خطواته هنا.'}
        </p>
        {!isAuthenticated && (
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 font-bold text-xs cursor-pointer"
          >
            تسجيل الدخول الآن
          </button>
        )}
      </div>
    );
  }

  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const failedCount = tasks.filter((t) => t.status === 'failed').length;
  const remainingCount = tasks.length - completedCount;
  const progress = tasks.length > 0 ? Math.round((completedCount / tasks.length) * 100) : 0;

  const handlePlanTasks = async () => {
    setPlanning(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/pm/projects/${activeProject.id}/tasks/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal: planGoal.trim() || undefined,
          provider,
          model: selectedModel || undefined,
        }),
      });
      await requireJsonResponse(res, 'تعذّر توليد خطوات المشروع.');
      setPlanGoal('');
      await onRefreshActiveProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تقسيم المهام.');
    } finally {
      setPlanning(false);
    }
  };

  const executeSingleTask = async (taskId: number): Promise<boolean> => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setRunningTaskId(taskId);
    setError(null);
    try {
      const res = await apiFetch(`/api/pm/projects/${activeProject.id}/tasks/${taskId}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          model: selectedModel || undefined,
          mode: speedMode,
        }),
        signal: controller.signal,
      });
      await requireJsonResponse(res, 'فشل تنفيذ الخطوة.');
      await onRefreshActiveProject();
      return true;
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'فشل تنفيذ المهمة.');
      }
      await onRefreshActiveProject();
      return false;
    } finally {
      setRunningTaskId(null);
    }
  };

  const handleRunRemainingSequentially = async () => {
    pauseFlagRef.current = false;
    setIsAutoRunning(true);
    const pendingList = tasks.filter((t) => t.status !== 'completed');
    for (const t of pendingList) {
      if (pauseFlagRef.current) break;
      const ok = await executeSingleTask(t.id);
      if (!ok || pauseFlagRef.current) break;
    }
    setIsAutoRunning(false);
  };

  const handleStopPause = () => {
    pauseFlagRef.current = true;
    abortRef.current?.abort();
    setIsAutoRunning(false);
  };

  const handleDeleteTask = async (taskId: number) => {
    try {
      const res = await apiFetch(`/api/pm/projects/${activeProject.id}/tasks/${taskId}`, { method: 'DELETE' });
      await requireJsonResponse(res);
      await onRefreshActiveProject();
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-5">
      {/* Progress & Control Header */}
      <div className="rounded-2xl border border-cyan-500/25 bg-[#0B1020]/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              TASK EXECUTION CENTER — {activeProject.title}
            </h2>
            <p className="text-xs text-slate-400">
              المكتمل: {completedCount} · المتبقي: {remainingCount} · الأخطاء: {failedCount}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isAutoRunning || runningTaskId !== null ? (
              <button
                type="button"
                onClick={handleStopPause}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs font-bold cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>إيقاف مؤقت</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleRunRemainingSequentially()}
                disabled={remainingCount === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-xs cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{completedCount > 0 ? 'استئناف التنفيذ المتسلسل' : 'بدء التنفيذ المتسلسل'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs text-slate-300">
            <span>نسبة الإنجاز الكلية</span>
            <span className="font-mono text-cyan-300 font-bold">{progress}%</span>
          </div>
          <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-cyan-400 via-sky-500 to-violet-500 transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-white/10">
          <input
            value={planGoal}
            onChange={(e) => setPlanGoal(e.target.value)}
            placeholder="أضف هدفاً لتوليد خطوات تنفيذية جديدة بالذكاء الاصطناعي (اختياري)..."
            className="flex-1 rounded-xl bg-slate-950/80 border border-white/15 px-3.5 py-2 text-xs text-white"
          />
          <button
            type="button"
            onClick={() => void handlePlanTasks()}
            disabled={planning}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {planning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>تقسيم تلقائي إلى خطوات</span>
          </button>
        </div>

        {error && <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</div>}
      </div>

      {/* Task Cards */}
      <div className="space-y-3">
        {tasks.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-6 text-center text-xs text-slate-400">
            لا توجد خطوات مجدولة بعد. اضغط على "تقسيم تلقائي إلى خطوات" لإنشاء خطة التنفيذ.
          </div>
        ) : (
          tasks.map((task) => {
            const isRunning = runningTaskId === task.id || task.status === 'running';
            return (
              <div
                key={task.id}
                className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-white/5 text-[10px] text-slate-300 font-mono">
                        #{task.stepOrder}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-violet-500/15 text-[10px] text-violet-300">
                        {task.phase}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          task.status === 'completed'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : task.status === 'failed'
                              ? 'bg-rose-500/20 text-rose-300'
                              : task.status === 'paused'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-cyan-500/15 text-cyan-300'
                        }`}
                      >
                        {task.status}
                      </span>
                    </div>
                    <h4 className="font-semibold text-sm text-white">{task.title}</h4>
                    {task.description && <p className="text-xs text-slate-400">{task.description}</p>}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void executeSingleTask(task.id)}
                      disabled={isRunning || isAutoRunning}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-cyan-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {isRunning ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : task.status === 'failed' || task.status === 'completed' ? (
                        <RotateCcw className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isRunning ? 'جاري التنفيذ' : task.status === 'completed' ? 'إعادة التنفيذ' : 'تنفيذ الخطوة'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteTask(task.id)}
                      className="p-1.5 rounded-lg border border-white/10 text-slate-400 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {task.errorMessage && (
                  <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-200">
                    {task.errorMessage}
                  </div>
                )}

                {task.outputContent && (
                  <details className="rounded-xl bg-slate-950/75 border border-white/10 p-3" open={task.stepOrder === tasks.length}>
                    <summary className="cursor-pointer text-xs font-semibold text-emerald-300">
                      عرض مخرج الخطوة {task.modelUsed ? `(${getBrandedModeLabel(task.modelUsed)})` : ''}
                    </summary>
                    <div className="mt-3">
                      <MarkdownRenderer content={task.outputContent} />
                    </div>
                  </details>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
