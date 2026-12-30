import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Gauge,
  Play,
  RefreshCw,
  RotateCcw,
  Wrench,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { parseJsonResponse } from '../utils/safeJson';

interface TierMetric {
  tier: string;
  labelAr: string;
  targetMinMs: number;
  targetMaxMs: number;
  totalCount: number;
  successCount: number;
  violationCount: number;
  cacheHitCount: number;
  externalLatencyViolations: number;
  avgDurationMs: number;
  avgTtftMs: number | null;
  complianceRate: number;
}

interface RepairEvent {
  id: number;
  timestamp: string;
  tier: string;
  task: string;
  model: string;
  provider: string;
  action: string;
  rootCause: string;
  beforeMs: number;
  targetMaxMs: number;
  softwareFixable: boolean;
  detailsAr: string;
}

interface SpeedSnapshot {
  summary: {
    totalRequests: number;
    successfulRequests: number;
    totalViolations: number;
    softwareFixableViolations: number;
    externalProviderViolations: number;
    overallComplianceRate: number;
    cacheSize: number;
    totalCacheHits: number;
    totalCoalescedRequests: number;
    activeDemotionsCount: number;
  };
  tierMetrics: TierMetric[];
  activeDemotions: Array<{ tier: string; model: string; expiresInSec: number }>;
  recentRepairs: RepairEvent[];
}

interface BenchmarkCaseOutcome {
  id: string;
  tier: string;
  labelAr: string;
  targetMaxMs: number;
  firstRunMs: number;
  firstRunPassed: boolean;
  provider: string;
  model: string;
  rootCause: string;
  retested: boolean;
  retestMs: number | null;
  retestPassed: boolean | null;
  finalPassed: boolean;
  noteAr: string;
}

interface BenchmarkReport {
  ranAt: string;
  totalCases: number;
  passedFirstRun: number;
  passedAfterRepair: number;
  violationsBeforeRepair: number;
  violationsAfterRepair: number;
  externalLimitCases: number;
  cases: BenchmarkCaseOutcome[];
}

export function AdminSpeedEnforcementSection() {
  const { apiFetch } = useAuth();
  const [snapshot, setSnapshot] = useState<SpeedSnapshot | null>(null);
  const [report, setReport] = useState<BenchmarkReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningBenchmark, setRunningBenchmark] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch('/api/admin/speed-enforcement');
      const parsed = await parseJsonResponse<SpeedSnapshot>(res, 'تعذّر تحميل تقرير رقابة السرعة.');
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر تحميل تقرير رقابة السرعة.');
        return;
      }
      setSnapshot(parsed.data);
    } catch {
      setError('حدث خطأ أثناء الاتصال بخادم مراقبة السرعة.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const handleRunBenchmark = async () => {
    setRunningBenchmark(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/speed-enforcement/run-benchmark', {
        method: 'POST',
      });
      const parsed = await parseJsonResponse<{ report?: BenchmarkReport; snapshot?: SpeedSnapshot }>(
        res,
        'تعذّر تشغيل اختبار السرعة الحي.'
      );
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر تشغيل اختبار السرعة الحي.');
        return;
      }
      if (parsed.data.report) setReport(parsed.data.report);
      if (parsed.data.snapshot) setSnapshot(parsed.data.snapshot);
    } catch {
      setError('فشل تشغيل اختبار السرعة الحي.');
    } finally {
      setRunningBenchmark(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/speed-enforcement/reset', { method: 'POST' });
      const parsed = await parseJsonResponse<{ snapshot?: SpeedSnapshot }>(res);
      if (parsed.ok && parsed.data?.snapshot) {
        setSnapshot(parsed.data.snapshot);
      }
    } catch {
      setError('تعذّر إعادة ضبط محرك التكيّف.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl glass-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300">
              <Gauge className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-sm font-bold text-white">
                رقابة السرعة الصارمة ومحرك الإصلاح التلقائي (Strict Speed Enforcement)
              </h3>
              <p className="text-xs text-slate-400">
                فحص آلي لحدود الزمن الـ 5 (0.10ث إلى 10ث)، تخزين مؤقت آمن، دمج الطلبات المتكررة، وتبديل المحركات البطيئة.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRunBenchmark}
              disabled={runningBenchmark}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-bold text-xs transition"
            >
              <Play className="w-3.5 h-3.5" />
              {runningBenchmark ? 'جارٍ اختبار الفئات الخمس وإصلاحها...' : 'تشغيل اختبار السرعة والإصلاح الآن'}
            </button>
            <button
              type="button"
              onClick={() => void loadSnapshot()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 text-xs transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              تحديث
            </button>
            <button
              type="button"
              onClick={handleReset}
              disabled={resetting}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-slate-300 text-xs transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              إعادة ضبط الكاش
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        {loading || !snapshot ? (
          <div className="py-6 text-center text-xs text-slate-400">جارٍ تحميل بيانات رقابة السرعة...</div>
        ) : (
          <>
            {/* Summary Strip */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="text-[11px] text-slate-400">نسبة الالتزام بالوقت</div>
                <div className="mt-1 font-mono text-lg font-bold text-emerald-300">
                  {snapshot.summary.overallComplianceRate}%
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="text-[11px] text-slate-400">إجمالي الطلبات المراقبة</div>
                <div className="mt-1 font-mono text-lg font-bold text-white">
                  {snapshot.summary.totalRequests}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="text-[11px] text-slate-400">حالات التجاوز</div>
                <div className="mt-1 font-mono text-lg font-bold text-amber-300">
                  {snapshot.summary.totalViolations}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="text-[11px] text-slate-400">تسريع الكاش / الدمج</div>
                <div className="mt-1 font-mono text-lg font-bold text-sky-300">
                  {snapshot.summary.totalCacheHits} / {snapshot.summary.totalCoalescedRequests}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="text-[11px] text-slate-400">قيود مزود خارجي</div>
                <div className="mt-1 font-mono text-lg font-bold text-slate-200">
                  {snapshot.summary.externalProviderViolations}
                </div>
              </div>
            </div>

            {/* 5 Mandatory Tier SLA Cards */}
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              {snapshot.tierMetrics.map((t) => (
                <div
                  key={t.tier}
                  className="rounded-xl border border-white/10 bg-[#070b18]/80 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-white">{t.labelAr}</span>
                    {t.violationCount === 0 ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    )}
                  </div>
                  <div className="font-mono text-base font-bold text-cyan-300" dir="ltr">
                    {t.totalCount > 0 ? `${(t.avgDurationMs / 1000).toFixed(2)}s` : '—'}
                  </div>
                  <div className="text-[11px] text-slate-400 space-y-0.5">
                    <div>
                      الحد الأقصى: <span className="font-mono text-slate-200">{(t.targetMaxMs / 1000).toFixed(2)}s</span>
                    </div>
                    <div>
                      الطلبات: <span className="font-mono text-slate-200">{t.totalCount}</span> · تجاوزات:{' '}
                      <span className="font-mono text-amber-300">{t.violationCount}</span>
                    </div>
                    <div>
                      الالتزام: <span className="font-mono text-emerald-300">{t.complianceRate}%</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Live Benchmark Report (when executed) */}
      {report && (
        <div className="rounded-2xl glass-panel p-5 space-y-3 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-emerald-300" />
              <h4 className="font-display text-sm font-bold text-white">نتيجة اختبار السرعة الحي والإصلاح التلقائي</h4>
            </div>
            <div className="text-xs font-mono text-sky-300">
              ناجح {report.passedAfterRepair}/{report.totalCases} · تجاوزات قبل الإصلاح: {report.violationsBeforeRepair} ·
              بعد الإصلاح: {report.violationsAfterRepair}
            </div>
          </div>

          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="pb-2">الحالة</th>
                <th className="pb-2">الحد</th>
                <th className="pb-2">الاختبار الأول</th>
                <th className="pb-2">بعد الإصلاح</th>
                <th className="pb-2">المحرك</th>
                <th className="pb-2">الحالة النهائية</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-slate-200">
              {report.cases.map((c) => (
                <tr key={c.id}>
                  <td className="py-2 font-medium">{c.labelAr}</td>
                  <td className="py-2 font-mono text-slate-400">{(c.targetMaxMs / 1000).toFixed(2)}s</td>
                  <td className="py-2 font-mono">{(c.firstRunMs / 1000).toFixed(2)}s</td>
                  <td className="py-2 font-mono text-cyan-300">
                    {c.retestMs !== null ? `${(c.retestMs / 1000).toFixed(2)}s` : '—'}
                  </td>
                  <td className="py-2 font-mono text-[11px] text-slate-300" dir="ltr">
                    {c.provider}/{c.model}
                  </td>
                  <td className="py-2">
                    <span className={c.finalPassed ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                      {c.finalPassed ? 'ناجح' : 'قيد خارجي / تجاوز'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Auto-Repair Audit Log */}
      {snapshot && snapshot.recentRepairs.length > 0 && (
        <div className="rounded-2xl glass-panel p-5 space-y-3 overflow-x-auto">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-sky-300" />
            <h4 className="font-display text-sm font-bold text-white">سجل الإصلاحات التلقائية والتشخيصات</h4>
          </div>
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="pb-2">الفئة</th>
                <th className="pb-2">النموذج</th>
                <th className="pb-2">الزمن المسجّل</th>
                <th className="pb-2">السبب / الإجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-slate-200">
              {snapshot.recentRepairs.slice(0, 15).map((r) => (
                <tr key={r.id}>
                  <td className="py-2 font-mono text-sky-300">{r.tier}</td>
                  <td className="py-2 font-mono text-[11px]" dir="ltr">
                    {r.provider}/{r.model}
                  </td>
                  <td className="py-2 font-mono text-amber-300">
                    {(r.beforeMs / 1000).toFixed(2)}s / {(r.targetMaxMs / 1000).toFixed(2)}s
                  </td>
                  <td className="py-2 text-slate-300">{r.detailsAr}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {snapshot && snapshot.activeDemotions.length > 0 && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3.5 text-xs text-amber-200 flex items-center gap-2">
          <Activity className="w-4 h-4 shrink-0" />
          <span>
            النماذج المخفضة مؤقتاً بسبب بطء متكرر:{' '}
            {snapshot.activeDemotions.map((d) => `${d.model} (${d.tier} - ${d.expiresInSec}s)`).join(' · ')}
          </span>
        </div>
      )}
    </div>
  );
}
