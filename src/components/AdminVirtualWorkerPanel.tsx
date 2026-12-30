import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertOctagon,
  CalendarClock,
  CheckCircle2,
  Database,
  Gauge,
  Pause,
  Play,
  RefreshCw,
  Save,
  ScrollText,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatBaghdadDateTimeAr } from '../utils/giveawayLogic';
import { requireJsonResponse } from '../utils/safeJson';

interface WorkerSnapshot {
  serverNowIso: string;
  limits: {
    minIntervalMs: number;
    maxIntervalMs: number;
    minBatchSize: number;
    maxBatchSize: number;
    hardMaxRecords: number;
    maxConsecutiveErrors: number;
    deadlineIso: string;
  };
  officialGiveawayStats: {
    totalEligibleInDraw: number;
    realParticipantsInDraw: number;
    virtualParticipantsInDraw: number;
    autoWorkerParticipantsInDraw: number;
    registrationEndsAt: string;
  };
  state: {
    workerKey: string;
    status: 'stopped' | 'running' | 'emergency_stopped' | 'completed' | 'error';
    isLoopActive: boolean;
    intervalMs: number;
    batchSize: number;
    effectivePerSecond: number;
    maxCount: number;
    addedCount: number;
    remainingCount: number;
    progressPercent: number;
    lastGeneratedId: number | null;
    lastGeneratedUid: string | null;
    lastGeneratedSequence: number;
    lastGeneratedAt: string | null;
    emergencyStopped: boolean;
    consecutiveErrors: number;
    lastError: string | null;
    includeInOfficialDraw: boolean;
    startedByAdminEmail: string | null;
    startedAt: string | null;
    stoppedAt: string | null;
    updatedAt: string;
  };
  recentParticipants: Array<{
    id: number;
    participantKey: string;
    entryCode: string;
    displayName: string;
    email: string;
    isEligible: boolean;
    createdAt: string;
  }>;
  logs: Array<{
    id: number;
    eventType: string;
    actorEmail: string | null;
    messageAr: string;
    metadataJson: string | null;
    createdAt: string;
  }>;
}

const RATE_PRESETS = [
  { label: '5 كل 5ث (1/ث — افتراضي)', batchSize: 5, intervalMs: 5000 },
  { label: '1 كل 1ث', batchSize: 1, intervalMs: 1000 },
  { label: '10 كل 10ث', batchSize: 10, intervalMs: 10000 },
  { label: '5 كل 2ث (سريع)', batchSize: 5, intervalMs: 2000 },
] as const;

function getStatusMeta(status: WorkerSnapshot['state']['status']): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'running':
      return {
        label: 'يعمل تلقائياً على الخادم',
        className: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
      };
    case 'emergency_stopped':
      return {
        label: 'إيقاف فوري (Emergency Stop)',
        className: 'border-rose-400/50 bg-rose-500/20 text-rose-200',
      };
    case 'completed':
      return {
        label: 'مكتمل / انتهى الموعد',
        className: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
      };
    case 'error':
      return {
        label: 'توقف تلقائياً (حماية الخادم)',
        className: 'border-amber-400/50 bg-amber-500/20 text-amber-200',
      };
    default:
      return {
        label: 'متوقف',
        className: 'border-slate-500/40 bg-slate-800/70 text-slate-300',
      };
  }
}

function getLogBadgeStyle(eventType: string): string {
  switch (eventType) {
    case 'START':
    case 'SERVER_RESUMED':
    case 'BATCH_ADDED':
      return 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30';
    case 'EMERGENCY_STOP':
    case 'ERROR':
      return 'bg-rose-500/20 text-rose-200 border-rose-400/35';
    case 'STOP':
    case 'RESET':
      return 'bg-amber-500/20 text-amber-200 border-amber-400/30';
    case 'MAX_REACHED':
    case 'DEADLINE_REACHED':
    case 'GIVEAWAY_CLOSED':
      return 'bg-sky-500/20 text-sky-200 border-sky-400/30';
    default:
      return 'bg-indigo-500/15 text-indigo-200 border-indigo-400/25';
  }
}

/**
 * Admin Control Panel for the Server-Side Automated Virtual Participant Generator.
 * Strictly ZERO `setInterval` in React — receives live pushes directly from the
 * Node.js Background Worker via Server-Sent Events (`/api/giveaway/admin/virtual-worker/stream`).
 */
export function AdminVirtualWorkerPanel() {
  const { apiFetch } = useAuth();
  const [snapshot, setSnapshot] = useState<WorkerSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [batchSizeInput, setBatchSizeInput] = useState('5');
  const [intervalInput, setIntervalInput] = useState('5000');
  const [maxCountInput, setMaxCountInput] = useState('100000000');
  const [configDirty, setConfigDirty] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [activeSubView, setActiveSubView] = useState<'logs' | 'participants'>('logs');

  const applySnapshot = useCallback((next: WorkerSnapshot, syncInputs = false) => {
    setSnapshot(next);
    setLoading(false);
    if (syncInputs) {
      setBatchSizeInput(String(next.state.batchSize));
      setIntervalInput(String(next.state.intervalMs));
      setMaxCountInput(String(next.state.maxCount));
      setConfigDirty(false);
    }
  }, []);

  const fetchSnapshotOnce = useCallback(
    async (syncInputs = false) => {
      try {
        setError(null);
        const res = await apiFetch('/api/giveaway/admin/virtual-worker', { cache: 'no-store' });
        const json = await requireJsonResponse<WorkerSnapshot>(
          res,
          'تعذّر تحميل حالة المولّد التلقائي.'
        );
        applySnapshot(json, syncInputs);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذّر تحميل حالة المولّد التلقائي.');
        setLoading(false);
      }
    },
    [apiFetch, applySnapshot]
  );

  // Server-pushed SSE live subscription (NO setInterval in React!)
  useEffect(() => {
    const abortController = new AbortController();
    let isMounted = true;
    let inputsInitialized = false;

    const connectStream = async () => {
      try {
        const res = await apiFetch('/api/giveaway/admin/virtual-worker/stream', {
          method: 'GET',
          headers: { Accept: 'text/event-stream' },
          cache: 'no-store',
          signal: abortController.signal,
        });

        if (!res.ok || !res.body) {
          if (isMounted) {
            await fetchSnapshotOnce(true);
          }
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (isMounted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const lines = frame.split('\n');
            for (const line of lines) {
              if (!line.startsWith('data:')) continue;
              const rawJson = line.slice(5).trim();
              if (!rawJson) continue;
              try {
                const parsed = JSON.parse(rawJson) as WorkerSnapshot;
                if (isMounted && parsed?.state) {
                  applySnapshot(parsed, !inputsInitialized);
                  inputsInitialized = true;
                }
              } catch {
                // Ignore malformed partial SSE frame
              }
            }
          }
        }
      } catch (err) {
        if (abortController.signal.aborted || !isMounted) return;
        console.warn('Worker SSE stream closed, falling back to snapshot load:', err);
        await fetchSnapshotOnce(!inputsInitialized);
      }
    };

    void connectStream();

    return () => {
      isMounted = false;
      abortController.abort();
    };
  }, [apiFetch, applySnapshot, fetchSnapshotOnce]);

  const parseInputs = (): { batchSize: number; intervalMs: number; maxCount: number } | null => {
    const batchSize = Number.parseInt(batchSizeInput, 10);
    const intervalMs = Number.parseInt(intervalInput, 10);
    const maxCount = Number.parseInt(maxCountInput, 10);
    const minBatch = snapshot?.limits.minBatchSize ?? 1;
    const maxBatch = snapshot?.limits.maxBatchSize ?? 25;
    const minMs = snapshot?.limits.minIntervalMs ?? 500;
    const maxMs = snapshot?.limits.maxIntervalMs ?? 60_000;
    const hardMax = snapshot?.limits.hardMaxRecords ?? 100_000_000;

    if (!Number.isInteger(batchSize) || batchSize < minBatch || batchSize > maxBatch) {
      setError(`حجم الدفعة يجب أن يكون بين ${minBatch} و ${maxBatch} مشاركين.`);
      return null;
    }
    if (!Number.isInteger(intervalMs) || intervalMs < minMs || intervalMs > maxMs) {
      setError(`الفاصل الزمني يجب أن يكون بين ${minMs} و ${maxMs} ملي ثانية.`);
      return null;
    }
    if (!Number.isInteger(maxCount) || maxCount < 1 || maxCount > hardMax) {
      setError(`العدد الأقصى يجب أن يكون بين 1 و ${hardMax.toLocaleString('en-US')}.`);
      return null;
    }
    return { batchSize, intervalMs, maxCount };
  };

  const handleStart = async () => {
    setError(null);
    setNotice(null);
    const parsed = parseInputs();
    if (!parsed) return;
    setBusyAction('start');
    try {
      const res = await apiFetch('/api/giveaway/admin/virtual-worker/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const json = await requireJsonResponse<{
        ok?: boolean;
        messageAr?: string;
        snapshot?: WorkerSnapshot;
      }>(res, 'تعذّر تشغيل الإضافة التلقائية.');
      if (json.snapshot) applySnapshot(json.snapshot, true);
      setNotice(json.messageAr || 'تم تشغيل الإضافة التلقائية المباشرة إلى القرعة الرسمية.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تشغيل الإضافة التلقائية.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleStop = async () => {
    setError(null);
    setNotice(null);
    setBusyAction('stop');
    try {
      const res = await apiFetch('/api/giveaway/admin/virtual-worker/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await requireJsonResponse<{
        ok?: boolean;
        messageAr?: string;
        snapshot?: WorkerSnapshot;
      }>(res, 'تعذّر إيقاف الإضافة.');
      if (json.snapshot) applySnapshot(json.snapshot, false);
      setNotice(json.messageAr || 'تم إيقاف الإضافة التلقائية.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إيقاف الإضافة.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleEmergencyStop = async () => {
    setError(null);
    setNotice(null);
    setBusyAction('emergency');
    try {
      const res = await apiFetch('/api/giveaway/admin/virtual-worker/emergency-stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await requireJsonResponse<{
        ok?: boolean;
        messageAr?: string;
        snapshot?: WorkerSnapshot;
      }>(res, 'تعذّر تنفيذ الإيقاف الفوري.');
      if (json.snapshot) applySnapshot(json.snapshot, false);
      setNotice(json.messageAr || 'تم تنفيذ الإيقاف الفوري.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تنفيذ الإيقاف الفوري.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveConfig = async () => {
    setError(null);
    setNotice(null);
    const parsed = parseInputs();
    if (!parsed) return;
    setBusyAction('config');
    try {
      const res = await apiFetch('/api/giveaway/admin/virtual-worker/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const json = await requireJsonResponse<{
        ok?: boolean;
        messageAr?: string;
        snapshot?: WorkerSnapshot;
      }>(res, 'تعذّر حفظ الإعدادات.');
      if (json.snapshot) applySnapshot(json.snapshot, true);
      setNotice(json.messageAr || 'تم حفظ إعدادات الدفعة والسرعة والحد الأقصى.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ الإعدادات.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearAutoGenerated = async () => {
    setConfirmClearOpen(false);
    setError(null);
    setNotice(null);
    setBusyAction('clear');
    try {
      const res = await apiFetch('/api/giveaway/admin/virtual-worker/participants', {
        method: 'DELETE',
      });
      const json = await requireJsonResponse<{
        ok?: boolean;
        messageAr?: string;
        snapshot?: WorkerSnapshot;
      }>(res, 'تعذّر حذف المشاركين المضافين تلقائياً.');
      if (json.snapshot) applySnapshot(json.snapshot, false);
      setNotice(json.messageAr || 'تم حذف المشاركين المضافين تلقائياً بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حذف المشاركين المضافين تلقائياً.');
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !snapshot) {
    return (
      <div className="rounded-2xl border border-cyan-400/20 bg-[#0b1126] p-5 text-xs text-slate-400">
        جاري الاتصال بعامل الخلفية (Background Worker) على الخادم...
      </div>
    );
  }

  const st = snapshot?.state;
  const stats = snapshot?.officialGiveawayStats;
  const statusMeta = getStatusMeta(st?.status ?? 'stopped');
  const isRunning = st?.status === 'running';
  const deadlineFormatted = stats?.registrationEndsAt
    ? formatBaghdadDateTimeAr(stats.registrationEndsAt)
    : 'الخميس 17 ديسمبر 2026 · 11:59 م';

  return (
    <section
      aria-label="المولّد التلقائي المباشر للقرعة الرسمية على الخادم"
      data-testid="admin-virtual-worker-panel"
      className="min-w-0 space-y-4 overflow-hidden rounded-2xl border border-cyan-400/25 bg-[#0b1126] p-5"
    >
      {/* Header + Status Badge */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-sm font-black text-white">
            <Activity className="h-4 w-4 text-cyan-300" />
            <span>الإضافة التلقائية للقرعة الرسمية (Background Worker على الخادم)</span>
            <span
              data-testid="worker-status-badge"
              className={`rounded-lg border px-2.5 py-0.5 text-[11px] font-bold ${statusMeta.className}`}
            >
              {statusMeta.label}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            يعمل تلقائياً من الخادم بدفعات PostgreSQL ذرّية (+{st?.batchSize ?? 5} مشاركين كل{' '}
            {((st?.intervalMs ?? 5000) / 1000).toFixed(1)} ثوانٍ بمعدل{' '}
            {st?.effectivePerSecond ?? 1} مشارك/ثانية) دون الاعتماد على المتصفح، ويستأنف تلقائياً بعد
            إعادة تشغيل الخادم دون أي تكرار.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchSnapshotOnce(false)}
          disabled={busyAction !== null}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/10 disabled:opacity-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>تحديث الحالة</span>
        </button>
      </div>

      {/* Official Draw Integration & Schedule Banner */}
      <div className="flex items-start gap-2.5 rounded-xl border border-cyan-400/25 bg-cyan-500/10 p-3 text-xs text-cyan-100">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
        <div className="leading-relaxed">
          <span className="font-bold text-cyan-200">مربوط مباشرة بالقرعة الرسمية والعجلة: </span>
          يدخل كل مشارك جديد فوراً في العداد العام للجميع، عجلة السحب، القائمة المجمّدة (Snapshot)،
          ومحرك السحب المشفّر. يتوقف تلقائياً عند إغلاق التسجيل يوم{' '}
          <span className="font-bold text-white">{deadlineFormatted} (بتوقيت بغداد)</span> مع سقف
          حتى <span className="font-mono text-white">100,000,000</span> ودون إنشاء أي حسابات مصادقة
          أو إرسال OTP أو المساس بحسابات المستخدمين الحقيقيين.
        </div>
      </div>

      {/* Alerts */}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3.5 py-2.5 text-xs font-medium text-emerald-100">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-xs font-medium text-rose-100">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
          <span>{error}</span>
        </div>
      )}
      {st?.lastError && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-100">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-300" />
          <span>آخر خطأ مسجّل على الخادم: {st.lastError}</span>
        </div>
      )}

      {/* Live Metrics Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-white/10 bg-slate-950/70 p-3.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>إجمالي المؤهلين في القرعة الرسمية</span>
            <Users className="h-3.5 w-3.5 text-cyan-300" />
          </div>
          <div
            data-testid="worker-official-total"
            className="mt-1.5 font-mono text-2xl font-black text-white"
          >
            {(stats?.totalEligibleInDraw ?? 0).toLocaleString('en-US')}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            حقيقيون:{' '}
            <span className="font-mono text-emerald-300">
              {(stats?.realParticipantsInDraw ?? 0).toLocaleString('en-US')}
            </span>{' '}
            · تلقائيون:{' '}
            <span data-testid="worker-added-count" className="font-mono text-cyan-200">
              {(stats?.autoWorkerParticipantsInDraw ?? 0).toLocaleString('en-US')}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-slate-950/70 p-3.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>السرعة ونظام الدفعات</span>
            <Gauge className="h-3.5 w-3.5 text-indigo-300" />
          </div>
          <div
            data-testid="worker-batch-rate"
            className="mt-1.5 text-lg font-black text-indigo-200"
          >
            <span className="font-mono">{st?.batchSize ?? 5}</span> مشاركين كل{' '}
            <span className="font-mono">{((st?.intervalMs ?? 5000) / 1000).toFixed(0)}</span> ثوانٍ
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            المعدل الفعلي:{' '}
            <span className="font-mono text-slate-200">{st?.effectivePerSecond ?? 1}</span>{' '}
            مشارك في الثانية
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-slate-950/70 p-3.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>آخر معرّف وتسلسل محفوظ</span>
            <Database className="h-3.5 w-3.5 text-emerald-300" />
          </div>
          <div
            data-testid="worker-last-id"
            className="mt-1.5 truncate font-mono text-sm font-bold text-emerald-200"
            dir="ltr"
          >
            {st?.lastGeneratedUid
              ? `#${st.lastGeneratedSequence} · ${st.lastGeneratedUid.slice(0, 18)}…`
              : 'بانتظار أول دفعة...'}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            ID قاعدة البيانات:{' '}
            <span className="font-mono text-slate-200">{st?.lastGeneratedId ?? '—'}</span>
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-slate-950/70 p-3.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>موعد التوقف التلقائي</span>
            <CalendarClock className="h-3.5 w-3.5 text-amber-300" />
          </div>
          <div className="mt-1.5 text-xs font-bold text-amber-200">{deadlineFormatted}</div>
          <div className="mt-1 text-[11px] text-slate-400">
            آخر إضافة:{' '}
            <span className="text-slate-200">
              {st?.lastGeneratedAt ? formatBaghdadDateTimeAr(st.lastGeneratedAt) : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Controls & Configuration Bar */}
      <div className="space-y-4 rounded-xl border border-white/10 bg-slate-950/55 p-4">
        {/* Quick Rate Presets */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-300">سرعات جاهزة:</span>
          {RATE_PRESETS.map((preset) => {
            const active =
              Number(batchSizeInput) === preset.batchSize &&
              Number(intervalInput) === preset.intervalMs;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setBatchSizeInput(String(preset.batchSize));
                  setIntervalInput(String(preset.intervalMs));
                  setConfigDirty(true);
                }}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                  active
                    ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Batch Size */}
          <div>
            <label
              htmlFor="virtual-worker-batch-input"
              className="mb-1.5 block text-xs font-bold text-slate-200"
            >
              عدد المشاركين في كل دفعة ({snapshot?.limits.minBatchSize ?? 1} –{' '}
              {snapshot?.limits.maxBatchSize ?? 25})
            </label>
            <input
              id="virtual-worker-batch-input"
              type="number"
              min={snapshot?.limits.minBatchSize ?? 1}
              max={snapshot?.limits.maxBatchSize ?? 25}
              step={1}
              value={batchSizeInput}
              onChange={(e) => {
                setBatchSizeInput(e.target.value);
                setConfigDirty(true);
              }}
              className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
              dir="ltr"
            />
          </div>

          {/* Interval ms */}
          <div>
            <label
              htmlFor="virtual-worker-interval-input"
              className="mb-1.5 block text-xs font-bold text-slate-200"
            >
              الفاصل بين كل دفعة بالملي ثانية (5000 = 5 ثوانٍ)
            </label>
            <input
              id="virtual-worker-interval-input"
              type="number"
              min={snapshot?.limits.minIntervalMs ?? 500}
              max={snapshot?.limits.maxIntervalMs ?? 60_000}
              step={500}
              value={intervalInput}
              onChange={(e) => {
                setIntervalInput(e.target.value);
                setConfigDirty(true);
              }}
              className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
              dir="ltr"
            />
          </div>

          {/* Max Count Config */}
          <div>
            <label
              htmlFor="virtual-worker-max-input"
              className="mb-1.5 block text-xs font-bold text-slate-200"
            >
              الحد الأقصى (حتى{' '}
              {(snapshot?.limits.hardMaxRecords ?? 100_000_000).toLocaleString('en-US')})
            </label>
            <div className="flex items-center gap-2">
              <input
                id="virtual-worker-max-input"
                type="number"
                min={1}
                max={snapshot?.limits.hardMaxRecords ?? 100_000_000}
                step={1}
                value={maxCountInput}
                onChange={(e) => {
                  setMaxCountInput(e.target.value);
                  setConfigDirty(true);
                }}
                className="min-w-0 flex-1 rounded-xl border border-white/15 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
                dir="ltr"
              />
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={busyAction !== null || !configDirty}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-100 hover:bg-sky-500/25 disabled:opacity-45"
              >
                <Save className="h-3.5 w-3.5" />
                <span>حفظ</span>
              </button>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 border-t border-white/10 pt-3.5">
          <button
            type="button"
            onClick={handleStart}
            disabled={busyAction !== null || isRunning}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/20 px-4 py-2.5 text-xs font-black text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-45"
          >
            <Play className="h-3.5 w-3.5" />
            <span>{busyAction === 'start' ? 'جاري التشغيل...' : 'تشغيل الإضافة التلقائية'}</span>
          </button>

          <button
            type="button"
            onClick={handleStop}
            disabled={busyAction !== null || !isRunning}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-2.5 text-xs font-bold text-amber-100 hover:bg-amber-500/25 disabled:opacity-45"
          >
            <Pause className="h-3.5 w-3.5" />
            <span>{busyAction === 'stop' ? 'جاري الإيقاف...' : 'إيقاف الإضافة'}</span>
          </button>

          <button
            type="button"
            onClick={handleEmergencyStop}
            disabled={busyAction === 'emergency'}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/60 bg-rose-600/25 px-4 py-2.5 text-xs font-black text-rose-100 hover:bg-rose-600/40 disabled:opacity-45"
          >
            <AlertOctagon className="h-4 w-4 text-rose-300" />
            <span>{busyAction === 'emergency' ? 'جاري الإيقاف الفوري...' : 'إيقاف فوري'}</span>
          </button>

          <div className="mr-auto">
            {!confirmClearOpen ? (
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                disabled={busyAction !== null || (stats?.autoWorkerParticipantsInDraw ?? 0) === 0}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-slate-300 hover:border-rose-400/35 hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>مسح المضافين تلقائياً فقط</span>
              </button>
            ) : (
              <div className="inline-flex flex-wrap items-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-xs">
                <span className="text-rose-100">
                  تأكيد حذف المضافين تلقائياً فقط (دون المساس بالحسابات الحقيقية)؟
                </span>
                <button
                  type="button"
                  onClick={handleClearAutoGenerated}
                  disabled={busyAction !== null}
                  className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-500"
                >
                  نعم، حذف
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(false)}
                  className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:bg-white/10"
                >
                  إلغاء
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Sub-Tabs: Operation Logs vs Recent Auto-Added Official Participants */}
      <div className="space-y-3">
        <div
          className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-2.5"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubView === 'logs'}
            onClick={() => setActiveSubView('logs')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              activeSubView === 'logs'
                ? 'border border-cyan-400/40 bg-cyan-500/15 text-cyan-100'
                : 'border border-transparent bg-white/5 text-slate-400 hover:text-white'
            }`}
          >
            <ScrollText className="h-3.5 w-3.5" />
            <span>سجل العمليات ({snapshot?.logs.length ?? 0})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubView === 'participants'}
            onClick={() => setActiveSubView('participants')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              activeSubView === 'participants'
                ? 'border border-cyan-400/40 bg-cyan-500/15 text-cyan-100'
                : 'border border-transparent bg-white/5 text-slate-400 hover:text-white'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>أحدث المضافين للقرعة الرسمية ({snapshot?.recentParticipants.length ?? 0})</span>
          </button>
        </div>

        {activeSubView === 'logs' ? (
          <div className="max-h-72 overflow-x-auto overflow-y-auto rounded-xl border border-white/10 bg-slate-950/60">
            {snapshot && snapshot.logs.length > 0 ? (
              <table className="w-full text-right text-xs">
                <thead className="sticky top-0 bg-slate-950 text-[11px] text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5 font-bold">الحدث</th>
                    <th className="px-3 py-2.5 font-bold">التفاصيل</th>
                    <th className="px-3 py-2.5 font-bold">المنفّذ</th>
                    <th className="px-3 py-2.5 font-bold">التوقيت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {snapshot.logs.map((log) => (
                    <tr key={log.id} className="hover:bg-white/[0.02]">
                      <td className="whitespace-nowrap px-3 py-2">
                        <span
                          className={`inline-block rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold ${getLogBadgeStyle(
                            log.eventType
                          )}`}
                        >
                          {log.eventType}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-200">{log.messageAr}</td>
                      <td
                        className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-slate-400"
                        dir="ltr"
                      >
                        {log.actorEmail || 'system-worker'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-[11px] text-slate-400">
                        {formatBaghdadDateTimeAr(log.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-6 text-center text-xs text-slate-400">
                لا توجد عمليات مسجّلة بعد.
              </div>
            )}
          </div>
        ) : (
          <div className="max-h-72 overflow-x-auto overflow-y-auto rounded-xl border border-white/10 bg-slate-950/60">
            {snapshot && snapshot.recentParticipants.length > 0 ? (
              <table className="w-full text-right text-xs">
                <thead className="sticky top-0 bg-slate-950 text-[11px] text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5 font-bold">رقم المشاركة</th>
                    <th className="px-3 py-2.5 font-bold">الاسم</th>
                    <th className="px-3 py-2.5 font-bold">البريد التجريبي</th>
                    <th className="px-3 py-2.5 font-bold">المعرّف</th>
                    <th className="px-3 py-2.5 font-bold">حالة القرعة</th>
                    <th className="px-3 py-2.5 font-bold">تاريخ الإضافة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {snapshot.recentParticipants.map((p) => (
                    <tr key={p.id} className="hover:bg-white/[0.02]">
                      <td
                        className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-amber-200"
                        dir="ltr"
                      >
                        {p.entryCode}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-bold text-white">
                        {p.displayName}
                      </td>
                      <td
                        className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-cyan-200"
                        dir="ltr"
                      >
                        {p.email}
                      </td>
                      <td
                        className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-slate-400"
                        dir="ltr"
                      >
                        {p.participantKey.slice(0, 18)}…
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span className="rounded-md border border-cyan-400/35 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-bold text-cyan-100">
                          {p.isEligible ? 'داخل القرعة الرسمية' : 'غير مؤهل'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-[11px] text-slate-400">
                        {formatBaghdadDateTimeAr(p.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-6 text-center text-xs text-slate-400">
                لا توجد سجلات مضافة تلقائياً حالياً.
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
