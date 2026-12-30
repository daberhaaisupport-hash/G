import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Globe2,
  Loader2,
  OctagonX,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  AUTONOMOUS_REPORT_FILENAME,
  AUTONOMOUS_TARGET_SITE_URL,
  type AutonomousCycleLogEntry,
  type AutonomousDiscoveredSite,
  type AutonomousEligibilityStatus,
  type AutonomousPublisherState,
  type AutonomousSiteCategory,
  type AutonomousSubmissionRecord,
} from '../../utils/autonomousPromotionLogic';

interface AutonomousDashboardPayload {
  state: AutonomousPublisherState;
  metrics: {
    discoveredSitesCount: number;
    inspectedSitesCount: number;
    eligibleSitesCount: number;
    eligibleRemainingCount: number;
    noLoginManualCount: number;
    excludedCount: number;
    verifiedPublishedCount: number;
    unverifiedSubmittedCount: number;
    dryRunCount: number;
    rejectedOrFailedCount: number;
  };
  sites: AutonomousDiscoveredSite[];
  submissions: AutonomousSubmissionRecord[];
  cycles: AutonomousCycleLogEntry[];
  schedulerActiveInMemory: boolean;
  cycleInFlight: boolean;
}

interface Props {
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onNotify: (msg: string, isError?: boolean) => void;
}

function safeHttpsHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function formatIsoShort(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ar-IQ', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatCategoryAr(cat: AutonomousSiteCategory): string {
  switch (cat) {
    case 'ai_tools_directory':
      return 'دليل أدوات AI';
    case 'website_directory':
      return 'دليل مواقع';
    case 'product_submission':
      return 'إطلاق منتجات';
    case 'guest_content_public_api':
      return 'نشر محتوى عام (API)';
    case 'web_indexing_archive':
      return 'فهرسة وأرشفة عامة';
    default:
      return cat;
  }
}

export function PromotionAutonomousPublisherView({ apiFetch, onNotify }: Props) {
  const [data, setData] = useState<AutonomousDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [siteFilter, setSiteFilter] = useState<'all' | AutonomousEligibilityStatus>('all');
  const [customName, setCustomName] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customCategory, setCustomCategory] = useState<AutonomousSiteCategory>('ai_tools_directory');
  const [nowTick, setNowTick] = useState(() => Date.now());

  const loadStatus = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await apiFetch('/api/promotion/admin/autonomous/status');
        if (res.ok) {
          const payload = (await res.json()) as AutonomousDashboardPayload;
          setData(payload);
        } else {
          onNotify('تعذّر تحميل حالة الناشر المستقل.', true);
        }
      } catch {
        onNotify('تعذّر الاتصال بخدمة الناشر المستقل.', true);
      } finally {
        setLoading(false);
      }
    },
    [apiFetch, onNotify]
  );

  useEffect(() => {
    void loadStatus(false);
  }, [loadStatus]);

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const handleControl = async (patch: {
    schedulerEnabled?: boolean;
    mode?: 'dry_run' | 'live';
    clearEmergencyStop?: boolean;
    clearAutoPause?: boolean;
  }) => {
    setBusyAction('control');
    try {
      const res = await apiFetch('/api/promotion/admin/autonomous/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify(json.error || 'تعذّر تحديث إعدادات الجدولة.', true);
        return;
      }
      await loadStatus(true);
      onNotify('تم تحديث إعدادات الناشر المستقل بنجاح.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleEmergencyStop = async () => {
    setBusyAction('emergency');
    try {
      const res = await apiFetch('/api/promotion/admin/autonomous/emergency-stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify(json.error || 'تعذّر تنفيذ الإيقاف الفوري.', true);
        return;
      }
      await loadStatus(true);
      onNotify(json.message || 'تم تفعيل الإيقاف الفوري لجميع عمليات النشر.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDiscover = async (includeAiDiscovery: boolean) => {
    setBusyAction('discover');
    try {
      const res = await apiFetch('/api/promotion/admin/autonomous/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ includeAiDiscovery, recheckAll: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify(json.error || 'فشل فحص المواقع الحي.', true);
        return;
      }
      if (json.dashboard) setData(json.dashboard);
      else await loadStatus(true);
      onNotify(
        `تم فحص ${json.inspectedCount ?? 0} موقعاً حياً${json.newlyDiscoveredCount ? ` واكتشاف ${json.newlyDiscoveredCount} موقعاً جديداً` : ''}.`
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunCycle = async (mode: 'dry_run' | 'live') => {
    setBusyAction(mode === 'live' ? 'cycle-live' : 'cycle-dry');
    try {
      const res = await apiFetch('/api/promotion/admin/autonomous/run-cycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, runDiscoveryFirst: false }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify(json.error || 'فشل تشغيل الدورة.', true);
        return;
      }
      if (json.dashboard) setData(json.dashboard);
      else await loadStatus(true);
      onNotify(json.cycle?.summaryAr || 'اكتملت دورة الناشر المستقل.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleInspectCustomUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim() || !customUrl.trim()) {
      onNotify('يرجى إدخال اسم الموقع ورابط صفحة الإرسال (HTTPS).', true);
      return;
    }
    setBusyAction('inspect-custom');
    try {
      const res = await apiFetch('/api/promotion/admin/autonomous/inspect-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: customName.trim(),
          submitUrl: customUrl.trim(),
          category: customCategory,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify(json.error || 'تعذّر فحص الرابط.', true);
        return;
      }
      setCustomName('');
      setCustomUrl('');
      await loadStatus(true);
      onNotify(`تم فحص ${json.site?.name || 'الموقع'} حياً: ${json.site?.eligibilityStatus || 'مكتمل'}.`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadReport = async () => {
    setBusyAction('report');
    try {
      const res = await apiFetch('/api/promotion/admin/autonomous/report/download');
      if (!res.ok) {
        onNotify('تعذّر تنزيل تقرير الناشر المستقل.', true);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = AUTONOMOUS_REPORT_FILENAME;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify(`تم تنزيل ${AUTONOMOUS_REPORT_FILENAME} بنجاح.`);
    } finally {
      setBusyAction(null);
    }
  };

  if (loading || !data) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-slate-400 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
        <span>جارٍ تحميل لوحة AUTONOMOUS NO-LOGIN PUBLISHER...</span>
      </div>
    );
  }

  const { state, metrics, sites, submissions, cycles } = data;
  const filteredSites =
    siteFilter === 'all' ? sites : sites.filter((s) => s.eligibilityStatus === siteFilter);

  const nextCycleRemainingMin = state.nextCycleAt
    ? Math.max(0, Math.ceil((Date.parse(state.nextCycleAt) - nowTick) / 60_000))
    : null;

  const statusMeta = state.emergencyStopped
    ? { label: 'إيقاف فوري طارئ (EMERGENCY STOPPED)', cls: 'bg-rose-500/20 text-rose-200 border-rose-500/40' }
    : state.autoPausedReason
      ? { label: 'متوقف تلقائياً (حماية الأخطاء)', cls: 'bg-amber-500/20 text-amber-200 border-amber-500/40' }
      : state.schedulerEnabled
        ? { label: 'يعمل — جدولة كل 15 دقيقة', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/40' }
        : { label: 'متوقف مؤقتاً (PAUSED)', cls: 'bg-slate-700/60 text-slate-200 border-white/15' };

  return (
    <div className="space-y-5" data-testid="autonomous-no-login-publisher">
      {/* Header & Emergency Control Bar */}
      <div className="glass-panel rounded-2xl p-5 border border-sky-400/25 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Bot className="w-5 h-5 text-sky-400 shrink-0" />
              <h3 className="font-display text-base sm:text-lg font-bold text-white">
                AUTONOMOUS NO-LOGIN PUBLISHER
              </h3>
              <span className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${statusMeta.cls}`}>
                {statusMeta.label}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-mono ${
                  state.mode === 'live'
                    ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                    : 'bg-indigo-500/20 text-indigo-200 border-indigo-400/40'
                }`}
              >
                {state.mode === 'live' ? 'LIVE MODE' : 'DRY RUN MODE'}
              </span>
            </div>
            <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
              محرك مستقل بالكامل للبحث عن المواقع والواجهات العامة التي تقبل النشر مجاناً بدون حساب أو تسجيل دخول، بفحص حي للشروط الـ 6 الإلزامية، ونشر موقع واحد كحد أقصى كل 15 دقيقة باستخدام نماذج OpenRouter المجانية ($0.00 فقط) واستهداف:{' '}
              <span className="font-mono text-sky-300">{state.targetSiteUrl || AUTONOMOUS_TARGET_SITE_URL}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="autonomous-emergency-stop-btn"
              disabled={busyAction !== null}
              onClick={() => void handleEmergencyStop()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-lg shadow-rose-950/50 transition-colors cursor-pointer disabled:opacity-50"
            >
              {busyAction === 'emergency' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <OctagonX className="w-3.5 h-3.5" />
              )}
              <span>إيقاف فوري لجميع عمليات النشر</span>
            </button>

            <button
              type="button"
              data-testid="autonomous-download-report-btn"
              disabled={busyAction !== null}
              onClick={() => void handleDownloadReport()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {busyAction === 'report' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>تنزيل التقرير الرسمي TXT</span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void loadStatus(true)}
              aria-label="تحديث بيانات الناشر المستقل"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyAction ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
          </div>
        </div>

        {(state.emergencyStopped || state.autoPausedReason) && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-200">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
              <span>
                {state.emergencyStopped
                  ? `الإيقاف الفوري مفعّل منذ ${formatIsoShort(state.emergencyStoppedAt)} (${state.emergencyStoppedBy || 'الإدارة'}). لن يُرسل أي منشور قبل إلغاء حالة الطوارئ يدوياً.`
                  : state.autoPausedReason}
              </span>
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void handleControl({
                  clearEmergencyStop: true,
                  clearAutoPause: true,
                  schedulerEnabled: false,
                })
              }
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-semibold cursor-pointer"
            >
              إلغاء حالة الإيقاف الطارئ (مع بقاء الجدولة متوقفة)
            </button>
          </div>
        )}

        {/* Primary Scheduler Controls */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
          <button
            type="button"
            data-testid="autonomous-toggle-scheduler-btn"
            disabled={busyAction !== null || state.emergencyStopped}
            onClick={() =>
              void handleControl({
                schedulerEnabled: !state.schedulerEnabled,
                clearAutoPause: !state.schedulerEnabled,
              })
            }
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50 ${
              state.schedulerEnabled
                ? 'bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-100'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
            }`}
          >
            {state.schedulerEnabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{state.schedulerEnabled ? 'إيقاف جدولة 15 دقيقة' : 'تشغيل جدولة كل 15 دقيقة'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              void handleControl({ mode: state.mode === 'dry_run' ? 'live' : 'dry_run' })
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
            <span>
              {state.mode === 'dry_run'
                ? 'التبديل إلى وضع Live الحقيقي'
                : 'العودة إلى وضع Dry Run الآمن'}
            </span>
          </button>

          <button
            type="button"
            data-testid="autonomous-discover-btn"
            disabled={busyAction !== null}
            onClick={() => void handleDiscover(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 cursor-pointer disabled:opacity-50"
          >
            {busyAction === 'discover' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
            ) : (
              <Search className="w-3.5 h-3.5 text-sky-400" />
            )}
            <span>فحص واكتشاف المواقع حياً</span>
          </button>

          <button
            type="button"
            data-testid="autonomous-dryrun-btn"
            disabled={busyAction !== null || state.emergencyStopped}
            onClick={() => void handleRunCycle('dry_run')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-indigo-200 cursor-pointer disabled:opacity-50"
          >
            {busyAction === 'cycle-dry' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
            )}
            <span>اختبار دورة Dry Run الآن</span>
          </button>

          <button
            type="button"
            data-testid="autonomous-live-cycle-btn"
            disabled={busyAction !== null || state.emergencyStopped || metrics.eligibleRemainingCount === 0}
            onClick={() => void handleRunCycle('live')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-600/80 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-45"
          >
            {busyAction === 'cycle-live' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Globe2 className="w-3.5 h-3.5" />
            )}
            <span>إرسال حقيقي واحد الآن (لموقع مؤهل)</span>
          </button>
        </div>

        {/* 15-Minute Cadence Timing Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
          <div className="p-3 rounded-xl bg-slate-950/60 border border-white/10 flex items-center gap-2.5">
            <Clock className="w-4 h-4 text-sky-400 shrink-0" />
            <div>
              <div className="text-[11px] text-slate-400">وقت آخر دورة</div>
              <div className="font-mono text-slate-100 mt-0.5">{formatIsoShort(state.lastCycleAt)}</div>
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-950/60 border border-white/10 flex items-center gap-2.5">
            <Clock className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <div className="text-[11px] text-slate-400">الموعد القادم (كل 15 دقيقة)</div>
              <div className="font-mono text-slate-100 mt-0.5">
                {state.nextCycleAt
                  ? `${formatIsoShort(state.nextCycleAt)}${nextCycleRemainingMin !== null ? ` (~${nextCycleRemainingMin} د)` : ''}`
                  : 'الجدولة متوقفة حالياً'}
              </div>
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-950/60 border border-white/10 flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-indigo-400 shrink-0" />
            <div>
              <div className="text-[11px] text-slate-400">آخر إرسال حقيقي · حماية التكرار</div>
              <div className="font-mono text-slate-100 mt-0.5">
                {formatIsoShort(state.lastLiveSubmissionAt)} · {state.submittedDomains.length} نطاق محفوظ
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="glass-panel rounded-2xl p-4 border border-white/10">
          <div className="text-[11px] text-slate-400">عدد المواقع المكتشفة</div>
          <div className="text-2xl font-bold text-white tabular-nums mt-1">
            {metrics.discoveredSitesCount}
          </div>
          <div className="text-[11px] text-sky-300 mt-1">
            تم فحصها حياً: {metrics.inspectedSitesCount} · بدون تسجيل يدوي: {metrics.noLoginManualCount}
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-4 border border-emerald-400/20">
          <div className="text-[11px] text-slate-400">المواقع المؤهلة للإرسال الآلي</div>
          <div className="text-2xl font-bold text-emerald-300 tabular-nums mt-1">
            {metrics.eligibleSitesCount}
          </div>
          <div className="text-[11px] text-slate-300 mt-1">
            متبقية للنشر: {metrics.eligibleRemainingCount} (استوفت الشروط الـ 6)
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-4 border border-sky-400/20">
          <div className="text-[11px] text-slate-400">إرسالات ناجحة ومُتحقق من ظهورها</div>
          <div className="text-2xl font-bold text-sky-300 tabular-nums mt-1">
            {metrics.verifiedPublishedCount}
          </div>
          <div className="text-[11px] text-slate-300 mt-1">
            غير مؤكدة علناً: {metrics.unverifiedSubmittedCount} · Dry Run: {metrics.dryRunCount}
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-4 border border-rose-400/20">
          <div className="text-[11px] text-slate-400">الرفض والفشل والاستبعاد</div>
          <div className="text-2xl font-bold text-rose-300 tabular-nums mt-1">
            {metrics.rejectedOrFailedCount + metrics.excludedCount}
          </div>
          <div className="text-[11px] text-slate-300 mt-1">
            مواقع مستبعدة: {metrics.excludedCount} · فشل/رفض إرسال: {metrics.rejectedOrFailedCount}
          </div>
        </div>
      </div>

      {/* Add & Live-Inspect Custom Submission URL */}
      <form
        onSubmit={(e) => void handleInspectCustomUrl(e)}
        className="glass-panel rounded-2xl p-4 border border-white/10 space-y-3"
      >
        <div className="text-xs font-bold text-white">
          فحص موقع جديد حياً ضد الشروط الستة الإلزامية (بدون إرسال قبل التحقق)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-3">
            <label htmlFor="auto-custom-name" className="sr-only">
              اسم الموقع
            </label>
            <input
              id="auto-custom-name"
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="اسم الدليل أو الموقع..."
              className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/15 text-xs text-white placeholder:text-slate-500"
            />
          </div>
          <div className="md:col-span-5">
            <label htmlFor="auto-custom-url" className="sr-only">
              رابط صفحة الإرسال
            </label>
            <input
              id="auto-custom-url"
              type="url"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://example.com/submit-tool"
              className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/15 text-xs text-white font-mono placeholder:text-slate-500"
              dir="ltr"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="auto-custom-cat" className="sr-only">
              الفئة
            </label>
            <select
              id="auto-custom-cat"
              value={customCategory}
              onChange={(e) => setCustomCategory(e.target.value as AutonomousSiteCategory)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/15 text-xs text-white"
            >
              <option value="ai_tools_directory">دليل أدوات AI</option>
              <option value="website_directory">دليل مواقع</option>
              <option value="product_submission">إطلاق منتجات</option>
              <option value="guest_content_public_api">نشر محتوى عام</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={busyAction !== null}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {busyAction === 'inspect-custom' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>فحص حياً</span>
            </button>
          </div>
        </div>
      </form>

      {/* Published & Submitted Log (With Verified Live Public Links) */}
      <div className="glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-white">
            سجل المواقع التي تم النشر فيها والروابط المُتحقق من ظهورها العام ({submissions.length})
          </h4>
          <span className="text-[11px] text-slate-400">
            لا يُحتسب أي إرسال كناجح إلا بعد فحص عام مستقل لظهور الرابط والمحتوى
          </span>
        </div>

        {submissions.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400 bg-slate-950/40 rounded-xl border border-white/5">
            لم تُنفَّذ أي عملية إرسال بعد. ابدأ بـ «فحص واكتشاف المواقع حياً» ثم «اختبار دورة Dry Run الآن».
          </div>
        ) : (
          <div className="space-y-2.5 max-h-96 overflow-y-auto">
            {submissions.map((sub) => {
              const safePublicHref = safeHttpsHref(sub.publishedUrl);
              const safeUtmHref = safeHttpsHref(sub.utmUrl);
              return (
                <div
                  key={sub.id}
                  className="p-3.5 rounded-xl bg-slate-950/65 border border-white/10 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-white">{sub.siteName}</span>
                      <span className="font-mono text-[11px] text-slate-400">({sub.siteDomain})</span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                          sub.status === 'published_verified'
                            ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                            : sub.status === 'dry_run_simulated'
                              ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/30'
                              : sub.status === 'submitted_unverified'
                                ? 'bg-amber-500/20 text-amber-200 border border-amber-400/30'
                                : 'bg-rose-500/20 text-rose-200 border border-rose-400/30'
                        }`}
                      >
                        {sub.status === 'published_verified'
                          ? 'منشور ومُتحقق علناً (VERIFIED)'
                          : sub.status === 'dry_run_simulated'
                            ? 'DRY RUN (بدون إرسال خارجي)'
                            : sub.status === 'submitted_unverified'
                              ? 'مُرسل — غير مؤكد علناً بعد'
                              : sub.status === 'blocked_by_policy'
                                ? 'محظور بالسياسة'
                                : 'مرفوض / فشل'}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400">
                      {formatIsoShort(sub.createdAt)}
                    </span>
                  </div>

                  {sub.seoTitle && (
                    <div className="text-slate-200 font-medium">{sub.seoTitle}</div>
                  )}

                  <div className="text-[11px] text-slate-300 leading-relaxed">
                    {sub.publicVerificationNoteAr}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px]">
                    {safePublicHref && (
                      <a
                        href={safePublicHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200 font-mono underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>رابط المنشور الفعلي: {safePublicHref}</span>
                      </a>
                    )}
                    {safeUtmHref && (
                      <span className="text-sky-300/80 font-mono truncate max-w-md" dir="ltr">
                        UTM: {safeUtmHref}
                      </span>
                    )}
                    {sub.aiModelUsed && (
                      <span className="text-slate-400 font-mono">
                        AI ($0): {sub.aiModelUsed} ({sub.aiLatencyMs}ms)
                      </span>
                    )}
                  </div>

                  {sub.errorOrRejectionReason && sub.status !== 'published_verified' && (
                    <div className="text-[11px] text-rose-300 bg-rose-500/10 px-2.5 py-1.5 rounded-lg border border-rose-500/20">
                      السبب: {sub.errorOrRejectionReason}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Discovered Sites & Exact Exclusion Reasons */}
      <div className="glass-panel rounded-2xl p-5 border border-white/10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="text-sm font-bold text-white">
            المواقع المكتشفة ونتائج الفحص الحي وأسباب الاستبعاد ({filteredSites.length})
          </h4>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', `الكل (${sites.length})`],
                ['eligible_auto', `مؤهل تلقائياً (${metrics.eligibleSitesCount})`],
                ['no_login_manual_only', `يدوي بدون تسجيل (${metrics.noLoginManualCount})`],
                ['excluded', `مستبعد (${metrics.excludedCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSiteFilter(key)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] cursor-pointer ${
                  siteFilter === key
                    ? 'neon-btn-primary font-semibold'
                    : 'neon-btn-glass text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5 max-h-[460px] overflow-y-auto">
          {filteredSites.map((site) => {
            const safeSubmitHref = safeHttpsHref(site.submitUrl);
            const safePubHref = safeHttpsHref(site.publishedUrl);
            return (
              <div
                key={site.id}
                className="p-3.5 rounded-xl bg-slate-950/60 border border-white/10 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {site.eligibilityStatus === 'eligible_auto' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : site.eligibilityStatus === 'no_login_manual_only' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    )}
                    <span className="font-bold text-white">{site.name}</span>
                    <span className="text-[11px] text-slate-400 font-mono">({site.domain})</span>
                    <span className="px-2 py-0.5 rounded bg-white/5 text-slate-300 text-[10px]">
                      {formatCategoryAr(site.category)}
                    </span>
                    {site.hasBeenSubmitted && (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 text-[10px] font-semibold">
                        تم النشر مسبقاً (محمي من التكرار)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
                    <span>HTTP: {site.lastHttpStatus ?? '—'}</span>
                    {safeSubmitHref && (
                      <a
                        href={safeSubmitHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sky-300 hover:text-sky-200 inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>صفحة الإرسال</span>
                      </a>
                    )}
                  </div>
                </div>

                {/* 6-Gate Compliance Indicators */}
                {site.lastInspectedAt ? (
                  <div className="flex flex-wrap gap-1.5 text-[10px]">
                    {[
                      ['بدون تسجيل', site.gateChecks.noLoginRequired && site.gateChecks.noAccountRequired],
                      ['مجاني', site.gateChecks.freeNoPayment],
                      ['بدون CAPTCHA', site.gateChecks.noCaptchaOrAntiBot],
                      ['robots.txt', site.gateChecks.robotsTxtAllows],
                      ['بدون موافقة بشرية', site.gateChecks.noHumanModerationOrEmailGate],
                      ['أتمتة صريحة', site.gateChecks.explicitlyAllowsAutomation],
                    ].map(([label, ok]) => (
                      <span
                        key={String(label)}
                        className={`px-2 py-0.5 rounded border ${
                          ok
                            ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-300'
                            : 'bg-rose-500/10 border-rose-400/25 text-rose-300'
                        }`}
                      >
                        {ok ? '✓' : '✕'} {label}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400">بانتظار الفحص الحي الأول...</div>
                )}

                {site.exclusionReasonsAr.length > 0 && (
                  <div className="text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1.5">
                    <span className="font-semibold text-amber-300">سبب الاستبعاد / التوقف: </span>
                    {site.exclusionReasonsAr.join(' · ')}
                  </div>
                )}

                {safePubHref && (
                  <div className="text-[11px]">
                    <a
                      href={safePubHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-emerald-300 hover:text-emerald-200 font-mono underline inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>الرابط المنشور: {safePubHref}</span>
                    </a>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent 15-Minute Scheduler Cycles Log */}
      {cycles.length > 0 && (
        <div className="glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
          <h4 className="text-sm font-bold text-white">
            سجل دورات جدولة الـ 15 دقيقة ({cycles.length})
          </h4>
          <div className="space-y-1.5 max-h-56 overflow-y-auto text-[11px]">
            {cycles.slice(0, 12).map((c) => (
              <div
                key={c.cycleId}
                className="p-2.5 rounded-xl bg-slate-950/60 border border-white/5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 font-mono text-sky-300">
                    <span>{c.trigger}</span>
                    <span className="text-slate-500">·</span>
                    <span>{c.mode.toUpperCase()}</span>
                    <span className="text-slate-500">·</span>
                    <span className="text-emerald-300">{c.outcome}</span>
                  </div>
                  <div className="text-slate-300">{c.summaryAr}</div>
                </div>
                <div className="font-mono text-slate-400">{formatIsoShort(c.finishedAt)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
