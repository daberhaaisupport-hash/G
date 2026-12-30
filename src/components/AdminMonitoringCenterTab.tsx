import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Bot,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSearch,
  Fingerprint,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Ticket,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { requireJsonResponse } from '../utils/safeJson';

interface AgentSettings {
  id: number;
  agentKey: string;
  agentName: string;
  status: 'active' | 'paused' | 'error' | string;
  intervalMinutes: number;
  isRunning: boolean;
  lockActive: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastRunStatus: string | null;
  lastError: string | null;
  consecutiveFailures: number;
  totalRuns: number;
  totalErrorsDetected: number;
  totalTicketsCreated: number;
  totalSuggestionsCreated: number;
  totalDuplicatesPrevented: number;
  totalTicketsReopened: number;
  updatedByAdminEmail: string | null;
  baghdadNow: string;
  cronSecretConfigured: boolean;
  cronEndpoint: string;
}

interface MonitoringRunRow {
  id: number;
  runCode: string;
  triggerSource: string;
  triggeredByEmail: string | null;
  status: string;
  startedAt: string;
  completedAt: string | null;
  durationMs: number;
  checksTotal: number;
  checksPassed: number;
  checksFailed: number;
  aiModelUsed: string | null;
  aiProviderUsed: string | null;
  aiAnalysisSucceeded: boolean;
  errorsDetected: number;
  ticketsCreated: number;
  suggestionsCreated: number;
  duplicatesPrevented: number;
  ticketsReopened: number;
  summaryAr: string | null;
  errorMessage: string | null;
}

interface TrackedIssueRow {
  id: number;
  fingerprint: string;
  issueType: string;
  checkCategory: string;
  priority: string;
  affectedPage: string;
  title: string;
  description: string;
  lastEvidence: string | null;
  proposedSolution: string | null;
  supportTicketId: number | null;
  supportTicketCode: string | null;
  occurrences: number;
  reopenCount: number;
  status: string;
  firstDetectedAt: string;
  lastDetectedAt: string;
  ticketStatus: string | null;
  ticketArchived: boolean | null;
}

interface MonitoringFindingRow {
  id: number;
  runId: number;
  checkCategory: string;
  issueType: string;
  severity: string;
  affectedPage: string;
  title: string;
  description: string;
  evidence: string | null;
  proposedSolution: string | null;
  fingerprint: string;
  actionTaken: string;
  supportTicketId: number | null;
  aiGenerated: boolean;
  createdAt: string;
}

interface CreatedTicketRow {
  id: number;
  ticketCode: string;
  subject: string;
  category: string;
  status: string;
  priority: string;
  isArchived: boolean;
  reporterName: string | null;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string;
}

interface RunCheckMetric {
  category: string;
  name: string;
  target: string;
  passed: boolean;
  statusCode: number | null;
  latencyMs: number;
  detail: string;
}

interface OverviewResponse {
  agent: AgentSettings;
  recentRuns: MonitoringRunRow[];
  trackedIssues: TrackedIssueRow[];
  recentFindings: MonitoringFindingRow[];
  createdTickets: CreatedTicketRow[];
  recentServerErrorsCount: number;
}

interface AdminMonitoringCenterTabProps {
  onOpenSupportTickets: (ticketId?: number | null) => void;
}

type SubView = 'reports' | 'issues' | 'tickets' | 'scheduler';

function formatBaghdad(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('ar-IQ', {
      timeZone: 'Asia/Baghdad',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getAgentStatusBadge(status: string, lockActive: boolean) {
  if (lockActive) {
    return {
      label: 'جارٍ الفحص الآن...',
      cls: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
    };
  }
  switch (status) {
    case 'active':
      return {
        label: 'Active · نشط',
        cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35',
      };
    case 'paused':
      return {
        label: 'Paused · متوقف مؤقتاً',
        cls: 'bg-amber-500/15 text-amber-300 border-amber-400/35',
      };
    case 'error':
      return {
        label: 'Error · يحتاج مراجعة',
        cls: 'bg-rose-500/20 text-rose-300 border-rose-400/40',
      };
    default:
      return {
        label: status,
        cls: 'bg-slate-500/15 text-slate-300 border-slate-400/30',
      };
  }
}

function getTriggerLabel(trigger: string): string {
  switch (trigger) {
    case 'scheduler':
      return 'تلقائي (15 د)';
    case 'cloud_scheduler':
      return 'Cloud Scheduler';
    case 'manual_admin':
      return 'فحص يدوي';
    case 'retry':
      return 'إعادة محاولة';
    default:
      return trigger;
  }
}

function getActionBadge(action: string): { label: string; cls: string } {
  switch (action) {
    case 'ticket_created':
      return { label: 'تذكرة جديدة', cls: 'bg-sky-500/15 text-sky-300 border-sky-400/35' };
    case 'ticket_updated':
      return { label: 'تحديث (منع تكرار)', cls: 'bg-violet-500/15 text-violet-300 border-violet-400/35' };
    case 'ticket_reopened':
      return { label: 'إعادة فتح', cls: 'bg-amber-500/15 text-amber-300 border-amber-400/35' };
    default:
      return { label: action, cls: 'bg-slate-500/15 text-slate-300 border-slate-400/30' };
  }
}

function getPriorityBadge(priority: string): string {
  switch (priority) {
    case 'urgent':
      return 'bg-rose-500/20 text-rose-300 border-rose-400/40';
    case 'high':
      return 'bg-orange-500/15 text-orange-300 border-orange-400/35';
    case 'medium':
      return 'bg-violet-500/15 text-violet-300 border-violet-400/35';
    default:
      return 'bg-slate-500/15 text-slate-300 border-slate-400/30';
  }
}

export function AdminMonitoringCenterTab({ onOpenSupportTickets }: AdminMonitoringCenterTabProps) {
  const { apiFetch } = useAuth();
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [subView, setSubView] = useState<SubView>('reports');

  // Detailed run report modal/drawer panel
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);
  const [runDetail, setRunDetail] = useState<{
    run: MonitoringRunRow;
    checks: RunCheckMetric[];
    findings: MonitoringFindingRow[];
  } | null>(null);
  const [loadingRunDetail, setLoadingRunDetail] = useState(false);

  const loadOverview = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await apiFetch('/api/monitoring/admin/overview');
        const data = await requireJsonResponse<OverviewResponse>(
          res,
          'تعذّر تحميل بيانات مركز المراقبة الذكية.'
        );
        setOverview(data);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات مركز المراقبة الذكية.');
      } finally {
        setLoading(false);
      }
    },
    [apiFetch]
  );

  useEffect(() => {
    void loadOverview(false);
    const id = setInterval(() => {
      void loadOverview(true);
    }, 20_000);
    return () => clearInterval(id);
  }, [loadOverview]);

  const loadRunDetail = async (runId: number) => {
    setSelectedRunId(runId);
    setLoadingRunDetail(true);
    try {
      const res = await apiFetch(`/api/monitoring/admin/runs/${runId}`);
      const data = await requireJsonResponse<{
        run: MonitoringRunRow;
        checks: RunCheckMetric[];
        findings: MonitoringFindingRow[];
      }>(res, 'تعذّر تحميل تفاصيل التقرير.');
      setRunDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل تفاصيل التقرير.');
    } finally {
      setLoadingRunDetail(false);
    }
  };

  const handleControlAction = async (endpoint: 'start' | 'pause' | 'run-now') => {
    setBusyAction(endpoint);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/monitoring/admin/${endpoint}`, { method: 'POST' });
      const data = await requireJsonResponse<{ ok?: boolean; messageAr?: string }>(
        res,
        'تعذّر تنفيذ الإجراء المطلوب.'
      );
      setNotice(data.messageAr || 'تم تنفيذ الإجراء بنجاح.');
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تنفيذ الإجراء المطلوب.');
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !overview) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-slate-400 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
        <span>جارٍ تحميل مركز المراقبة الذكية (AI MONITORING CENTER)...</span>
      </div>
    );
  }

  const agent = overview?.agent;
  const statusBadge = getAgentStatusBadge(agent?.status || 'active', Boolean(agent?.lockActive));

  return (
    <div className="space-y-6">
      {/* Header & Control Bar */}
      <div className="rounded-2xl glass-panel p-5 space-y-5 border border-sky-400/20">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-sky-500/15 border border-sky-400/35 shadow-[0_0_24px_-8px_rgba(56,189,248,0.5)]">
              <Bot className="w-6 h-6 text-sky-300" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-lg font-bold text-white">
                  AI MONITORING CENTER · وكيل المراقبة الذكية
                </h2>
                <span className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold border ${statusBadge.cls}`}>
                  {statusBadge.label}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {agent?.agentName || 'DABERHA AI Site Intelligence Agent'} — يعمل على الخادم كل{' '}
                <strong className="text-sky-300">{agent?.intervalMinutes ?? 15} دقيقة</strong> ويفحص 10 محاور
                وينشئ تذاكر مستقلة عبر نماذج مجانية (0$) تحت هوية{' '}
                <span className="font-mono text-cyan-300" dir="ltr">
                  DABERHA AI Monitoring
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadOverview(false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>

        {/* All 5 Mandatory Control Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-white/10">
          <button
            type="button"
            disabled={busyAction !== null || agent?.status === 'active'}
            onClick={() => void handleControlAction('start')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-45 border border-emerald-400/35 text-emerald-200 text-xs font-semibold transition-all"
          >
            {busyAction === 'start' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>Start Monitoring · تشغيل المراقبة</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null || agent?.status === 'paused'}
            onClick={() => void handleControlAction('pause')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-45 border border-amber-400/35 text-amber-200 text-xs font-semibold transition-all"
          >
            {busyAction === 'pause' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Pause className="w-3.5 h-3.5" />}
            <span>Pause Monitoring · إيقاف مؤقت</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null || Boolean(agent?.lockActive)}
            onClick={() => void handleControlAction('run-now')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold disabled:opacity-50"
          >
            {busyAction === 'run-now' || agent?.lockActive ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Activity className="w-3.5 h-3.5" />
            )}
            <span>
              {busyAction === 'run-now' || agent?.lockActive
                ? 'جارٍ تنفيذ الفحص...'
                : 'Run Scan Now · تشغيل فحص الآن'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubView('reports')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border transition-all ${
              subView === 'reports'
                ? 'bg-sky-500/20 border-sky-400/45 text-sky-200'
                : 'neon-btn-glass border-white/10 text-slate-200'
            }`}
          >
            <FileSearch className="w-3.5 h-3.5" />
            <span>View Reports · عرض التقارير</span>
          </button>

          <button
            type="button"
            onClick={() => setSubView('tickets')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border transition-all ${
              subView === 'tickets'
                ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                : 'neon-btn-glass border-white/10 text-slate-200'
            }`}
          >
            <Ticket className="w-3.5 h-3.5" />
            <span>View Created Tickets · التذاكر المُنشأة ({overview?.createdTickets.length ?? 0})</span>
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        {agent?.lastError && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/30 text-amber-200 text-xs">
            <strong>آخر خطأ مسجّل:</strong> {agent.lastError}
          </div>
        )}
      </div>

      {/* 8 Live KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <div className="rounded-2xl glass-panel p-4">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-sky-400" />
            <span>وقت آخر فحص (بغداد)</span>
          </div>
          <div className="text-xs font-semibold text-white mt-2 tabular-nums">
            {formatBaghdad(agent?.lastRunAt)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            الحالة: {agent?.lastRunStatus === 'completed' ? 'مكتمل بنجاح' : agent?.lastRunStatus || 'لم يبدأ بعد'}
          </div>
        </div>

        <div className="rounded-2xl glass-panel p-4">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-emerald-400" />
            <span>موعد الفحص القادم</span>
          </div>
          <div className="text-xs font-semibold text-emerald-300 mt-2 tabular-nums">
            {agent?.status === 'paused' ? 'متوقف مؤقتاً' : formatBaghdad(agent?.nextRunAt)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            الدورة التلقائية: كل {agent?.intervalMinutes ?? 15} دقيقة
          </div>
        </div>

        <div className="rounded-2xl glass-panel p-4">
          <div className="text-[11px] text-slate-400">عدد الدورات المنفّذة</div>
          <div className="font-display text-2xl font-bold text-white mt-1.5 tabular-nums">
            {agent?.totalRuns ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            أخطاء خادم (آخر ساعة): {overview?.recentServerErrorsCount ?? 0}
          </div>
        </div>

        <div className="rounded-2xl glass-panel p-4">
          <div className="text-[11px] text-slate-400">الأخطاء والمشاكل المكتشفة</div>
          <div className="font-display text-2xl font-bold text-rose-300 mt-1.5 tabular-nums">
            {agent?.totalErrorsDetected ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">فحص حقيقي بدون توقعات وهمية</div>
        </div>

        <div className="rounded-2xl glass-panel p-4">
          <div className="text-[11px] text-slate-400">التذاكر المُنشأة تلقائياً</div>
          <div className="font-display text-2xl font-bold text-sky-300 mt-1.5 tabular-nums">
            {agent?.totalTicketsCreated ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">كل مشكلة في تذكرة مستقلة</div>
        </div>

        <div className="rounded-2xl glass-panel p-4">
          <div className="text-[11px] text-slate-400">الاقتراحات والتحسينات</div>
          <div className="font-display text-2xl font-bold text-violet-300 mt-1.5 tabular-nums">
            {agent?.totalSuggestionsCreated ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">ميزات جديدة + تحسين UX</div>
        </div>

        <div className="rounded-2xl glass-panel p-4">
          <div className="text-[11px] text-slate-400">التكرارات التي تم منعها</div>
          <div className="font-display text-2xl font-bold text-emerald-300 mt-1.5 tabular-nums">
            {agent?.totalDuplicatesPrevented ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">عبر بصمة المشكلة + التشابه</div>
        </div>

        <div className="rounded-2xl glass-panel p-4">
          <div className="text-[11px] text-slate-400">التذاكر المُعاد فتحها</div>
          <div className="font-display text-2xl font-bold text-amber-300 mt-1.5 tabular-nums">
            {agent?.totalTicketsReopened ?? 0}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">عند عودة مشكلة بعد إغلاقها</div>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-3">
        {[
          { id: 'reports' as const, label: `سجل الدورات والتقارير (${overview?.recentRuns.length ?? 0})` },
          { id: 'issues' as const, label: `البصمات والمشاكل المتتبّعة (${overview?.trackedIssues.length ?? 0})` },
          { id: 'tickets' as const, label: `التذاكر المُنشأة (${overview?.createdTickets.length ?? 0})` },
          { id: 'scheduler' as const, label: 'الجدولة السحابية والأمان' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSubView(item.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-all ${
              subView === item.id
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                : 'neon-btn-glass text-slate-300 hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* SUBVIEW 1: REPORTS & OPERATIONS LOG */}
      {subView === 'reports' && (
        <div className="space-y-5">
          <div className="rounded-2xl glass-panel p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <FileSearch className="w-4 h-4 text-sky-400" />
                <span>سجل آخر عمليات الفحص التلقائي واليدوي</span>
              </h3>
              <span className="text-[11px] text-slate-400">اضغط على أي دورة لعرض تقرير الفحوصات العشرة بالكامل</span>
            </div>

            {!overview?.recentRuns.length ? (
              <div className="py-10 text-center text-xs text-slate-400">
                لم يتم تنفيذ أي دورة فحص بعد. اضغط على «Run Scan Now» لتشغيل أول دورة فورية.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="py-2.5 px-2">رمز الدورة</th>
                      <th className="py-2.5 px-2">المصدر</th>
                      <th className="py-2.5 px-2">الوقت (بغداد)</th>
                      <th className="py-2.5 px-2">الفحوصات</th>
                      <th className="py-2.5 px-2">النموذج المجاني ($0)</th>
                      <th className="py-2.5 px-2">تذاكر / تكرارات</th>
                      <th className="py-2.5 px-2">المدة</th>
                      <th className="py-2.5 px-2">التقرير</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {overview.recentRuns.map((run) => (
                      <tr
                        key={run.id}
                        className={`hover:bg-white/[0.04] transition-colors ${
                          selectedRunId === run.id ? 'bg-sky-500/10' : ''
                        }`}
                      >
                        <td className="py-2.5 px-2 font-mono font-semibold text-sky-300 whitespace-nowrap" dir="ltr">
                          {run.runCode}
                        </td>
                        <td className="py-2.5 px-2 text-slate-300 whitespace-nowrap">
                          {getTriggerLabel(run.triggerSource)}
                        </td>
                        <td className="py-2.5 px-2 text-slate-300 whitespace-nowrap tabular-nums">
                          {formatBaghdad(run.startedAt)}
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap tabular-nums">
                          <span className="text-emerald-300 font-semibold">{run.checksPassed}</span>
                          <span className="text-slate-500"> / {run.checksTotal}</span>
                          {run.checksFailed > 0 && (
                            <span className="mr-1.5 text-rose-300">({run.checksFailed} تنبيه)</span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 font-mono text-[11px] text-slate-300 max-w-[180px] truncate" dir="ltr">
                          {run.aiModelUsed ? `${run.aiProviderUsed}/${run.aiModelUsed}` : 'فحص حتمي'}
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap tabular-nums">
                          <span className="text-sky-300 font-semibold">{run.ticketsCreated}</span>
                          <span className="text-slate-500"> جديدة · </span>
                          <span className="text-violet-300">{run.duplicatesPrevented}</span>
                          <span className="text-slate-500"> مكرر</span>
                          {run.ticketsReopened > 0 && (
                            <span className="text-amber-300"> · {run.ticketsReopened} أُعيد فتحها</span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 font-mono text-slate-400 whitespace-nowrap tabular-nums" dir="ltr">
                          {run.durationMs}ms
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => void loadRunDetail(run.id)}
                            className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-200 text-[11px]"
                          >
                            عرض التفاصيل
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Selected Run Detailed Inspection Panel */}
          {selectedRunId && (
            <div className="rounded-2xl glass-panel p-5 space-y-4 border border-sky-400/30">
              {loadingRunDetail ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                  <span>جارٍ تحميل تفاصيل تقرير الدورة...</span>
                </div>
              ) : runDetail ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                    <div>
                      <h4 className="font-display text-sm font-bold text-white">
                        تقرير الدورة التفصيلي:{' '}
                        <span className="font-mono text-sky-300" dir="ltr">
                          {runDetail.run.runCode}
                        </span>
                      </h4>
                      {runDetail.run.summaryAr && (
                        <p className="text-xs text-slate-300 mt-1">{runDetail.run.summaryAr}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRunId(null);
                        setRunDetail(null);
                      }}
                      className="text-xs text-slate-400 hover:text-white px-2.5 py-1 rounded-lg bg-white/5"
                    >
                      إغلاق التقرير
                    </button>
                  </div>

                  {/* Probe Checks Matrix */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-200">
                      نتائج الفحوصات الميدانية ({runDetail.checks.length} فحصاً):
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {runDetail.checks.map((chk, idx) => (
                        <div
                          key={`${chk.category}-${idx}`}
                          className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-2 ${
                            chk.passed
                              ? 'bg-emerald-500/[0.06] border-emerald-400/20'
                              : 'bg-rose-500/[0.08] border-rose-400/30'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-semibold text-white">
                              {chk.passed ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                              )}
                              <span className="truncate">{chk.name}</span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-1 break-words">{chk.detail}</div>
                          </div>
                          <span className="font-mono text-[10px] text-slate-400 shrink-0" dir="ltr">
                            {chk.latencyMs > 0 ? `${chk.latencyMs}ms` : chk.category}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Findings Produced in This Run */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-200">
                      الملاحظات والتذاكر الناتجة عن هذه الدورة ({runDetail.findings.length}):
                    </div>
                    {runDetail.findings.length === 0 ? (
                      <p className="text-xs text-emerald-300">لم تُسجّل أي ملاحظات أو أخطاء في هذه الدورة.</p>
                    ) : (
                      <div className="space-y-2">
                        {runDetail.findings.map((f) => {
                          const badge = getActionBadge(f.actionTaken);
                          return (
                            <div
                              key={f.id}
                              className="p-3.5 rounded-xl bg-[#070B16]/75 border border-white/10 space-y-1.5 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${badge.cls}`}>
                                    {badge.label}
                                  </span>
                                  <span className={`px-2 py-0.5 rounded-md border text-[10px] ${getPriorityBadge(f.severity)}`}>
                                    {f.severity}
                                  </span>
                                  <span className="text-sky-300 font-mono text-[11px]" dir="ltr">
                                    {f.affectedPage}
                                  </span>
                                  {f.aiGenerated && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-500/15 border border-violet-400/30 text-violet-200 text-[10px]">
                                      <Sparkles className="w-3 h-3" />
                                      تحليل ذكي مجاني
                                    </span>
                                  )}
                                </div>
                                {f.supportTicketId && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenSupportTickets(f.supportTicketId)}
                                    className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200"
                                  >
                                    <span>فتح التذكرة</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                              <div className="font-semibold text-white">{f.title}</div>
                              <div className="text-slate-300 leading-5">{f.description}</div>
                              {f.proposedSolution && (
                                <div className="text-[11px] text-emerald-300/90">
                                  <strong>الحل المقترح:</strong> {f.proposedSolution}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          )}
        </div>
      )}

      {/* SUBVIEW 2: TRACKED ISSUES & FINGERPRINTS */}
      {subView === 'issues' && (
        <div className="rounded-2xl glass-panel p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Fingerprint className="w-4 h-4 text-violet-400" />
              <span>سجل البصمات الذكية لمنع التكرار وإعادة الفتح</span>
            </h3>
          </div>

          {!overview?.trackedIssues.length ? (
            <p className="text-xs text-slate-400 py-8 text-center">لا توجد مشاكل متتبّعة حتى الآن.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="py-2.5 px-2">النوع والأولوية</th>
                    <th className="py-2.5 px-2">العنوان والمسار</th>
                    <th className="py-2.5 px-2">البصمة (Fingerprint)</th>
                    <th className="py-2.5 px-2">مرات الرصد / إعادة الفتح</th>
                    <th className="py-2.5 px-2">التذكرة المرتبطة</th>
                    <th className="py-2.5 px-2">آخر رصد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {overview.trackedIssues.map((issue) => (
                    <tr key={issue.id} className="hover:bg-white/[0.04]">
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <div className="font-semibold text-white">{issue.issueType}</div>
                        <span className={`inline-block mt-1 px-2 py-0.5 rounded border text-[10px] ${getPriorityBadge(issue.priority)}`}>
                          {issue.priority}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 max-w-[300px]">
                        <div className="text-white font-medium">{issue.title}</div>
                        <div className="text-[11px] font-mono text-sky-300 mt-0.5" dir="ltr">
                          {issue.affectedPage}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[11px] text-slate-400 whitespace-nowrap" dir="ltr">
                        {issue.fingerprint.slice(0, 14)}…
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap tabular-nums">
                        <span className="text-white font-semibold">{issue.occurrences}</span> مرة
                        {issue.reopenCount > 0 && (
                          <span className="mr-1.5 text-amber-300">({issue.reopenCount} إعادة فتح)</span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        {issue.supportTicketId ? (
                          <button
                            type="button"
                            onClick={() => onOpenSupportTickets(issue.supportTicketId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 font-mono text-[11px] text-sky-200"
                            dir="ltr"
                          >
                            <span>{issue.supportTicketCode || `#${issue.supportTicketId}`}</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-slate-400 whitespace-nowrap tabular-nums">
                        {formatBaghdad(issue.lastDetectedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUBVIEW 3: CREATED SUPPORT TICKETS */}
      {subView === 'tickets' && (
        <div className="rounded-2xl glass-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Ticket className="w-4 h-4 text-cyan-400" />
              <span>التذاكر المستقلة المُنشأة بواسطة DABERHA AI Monitoring</span>
            </h3>
            <button
              type="button"
              onClick={() => onOpenSupportTickets(null)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-primary text-xs font-semibold"
            >
              <span>فتح مركز الدعم الفني بالكامل</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>

          {!overview?.createdTickets.length ? (
            <p className="text-xs text-slate-400 py-8 text-center">
              لم يُنشئ الوكيل أي تذاكر دعم فني بعد. شغّل فحصاً فورياً أو انتظر الدورة القادمة.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="py-2.5 px-2">رقم التذكرة</th>
                    <th className="py-2.5 px-2">العنوان</th>
                    <th className="py-2.5 px-2">الأولوية</th>
                    <th className="py-2.5 px-2">الحالة</th>
                    <th className="py-2.5 px-2">آخر تحديث</th>
                    <th className="py-2.5 px-2">فتح</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {overview.createdTickets.map((t) => (
                    <tr key={t.id} className="hover:bg-white/[0.04]">
                      <td className="py-2.5 px-2 font-mono font-bold text-sky-300 whitespace-nowrap" dir="ltr">
                        {t.ticketCode}
                      </td>
                      <td className="py-2.5 px-2 text-white font-medium max-w-[360px]">
                        <div className="truncate">{t.subject}</div>
                        <div className="text-[11px] text-cyan-300/90 mt-0.5">
                          {t.reporterName || 'DABERHA AI Monitoring'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded border text-[10px] ${getPriorityBadge(t.priority)}`}>
                          {t.priority}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-slate-200 whitespace-nowrap">
                        {t.status}
                        {t.isArchived ? ' (مؤرشفة)' : ''}
                      </td>
                      <td className="py-2.5 px-2 text-slate-400 whitespace-nowrap tabular-nums">
                        {formatBaghdad(t.lastMessageAt)}
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenSupportTickets(t.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-cyan-200 text-[11px]"
                        >
                          <span>معاينة التذكرة</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUBVIEW 4: SCHEDULER & SAFETY GUARANTEES */}
      {subView === 'scheduler' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-2xl glass-panel p-5 space-y-3 text-xs leading-6">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-sky-400" />
              <span>نظام الجدولة الموثوق (كل 15 دقيقة على الخادم)</span>
            </h3>
            <p className="text-slate-300">
              يعمل وكيل المراقبة في الخلفية عبر الخادم مع حفظ كامل للحالة وموعد الدورة القادمة في قاعدة بيانات
              PostgreSQL (Cloud SQL)، مع قفل صفّي ذرّي (<span className="font-mono">FOR UPDATE</span>) يمنع تداخل
              أي دورتين، واستعادة تلقائية بعد إعادة تشغيل الخادم.
            </p>
            <div className="rounded-xl bg-[#070B16]/80 border border-white/10 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">نقطة Cloud Scheduler الخارجية:</span>
                <span className="font-mono text-sky-300" dir="ltr">
                  POST {agent?.cronEndpoint || '/api/monitoring/cron'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">حالة سرّ المصادقة (MONITORING_CRON_SECRET):</span>
                <span
                  className={
                    agent?.cronSecretConfigured ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'
                  }
                >
                  {agent?.cronSecretConfigured ? 'مهيأ على الخادم' : 'اختياري — غير مضاف بعد'}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 font-mono" dir="ltr">
                Schedule: */15 * * * * · Header: Authorization: Bearer &lt;MONITORING_CRON_SECRET&gt;
              </div>
            </div>
          </div>

          <div className="rounded-2xl glass-panel p-5 space-y-3 text-xs leading-6">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>حدود الأمان والخصوصية الصارمة</span>
            </h3>
            <ul className="space-y-1.5 text-slate-300 list-disc list-inside">
              <li>يعمل الوكيل بوضع القراءة والتحليل فقط — لا يعدّل أي ملفات إنتاج أو شيفرة برمجية.</li>
              <li>لا يحذف المستخدمين ولا يعدّل الاشتراكات أو المدفوعات أو مفاتيح API.</li>
              <li>لا ينشئ حسابات وهمية في جدول users ولا ينتحل هوية أي مستخدم حقيقي.</li>
              <li>يستخدم نماذج ذكاء اصطناعي مجانية ($0.00) فقط دون أي بديل مدفوع.</li>
              <li>يحجب تلقائياً كلمات المرور ومفاتيح API والكوكيز وروابط القاعدة ورسائل البريد الخاصة قبل الحفظ.</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
