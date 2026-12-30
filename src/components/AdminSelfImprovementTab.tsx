import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  FlaskConical,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { parseJsonResponse } from '../utils/safeJson';

interface RegressionCheckItem {
  nameAr: string;
  passed: boolean;
  detailAr: string;
}

interface ImprovementSuggestionRow {
  id: number;
  fingerprint: string;
  category: string;
  severity: string;
  titleAr: string;
  diagnosisAr: string;
  proposedActionAr: string;
  affectedTarget: string;
  metrics: Record<string, unknown>;
  regressionCheckStatus: string;
  regressionReport: {
    checkedAtIso?: string;
    passedCount?: number;
    totalCount?: number;
    checks?: RegressionCheckItem[];
    autoApplied?: boolean;
  } | null;
  status: string;
  reviewedByAdminEmail: string | null;
  adminNote: string | null;
  updatedAt: string;
}

interface SelfImprovementSnapshot {
  guardrailNoticeAr: string;
  windowDays: number;
  summary: {
    totalRequests: number;
    errorCount: number;
    errorRatePercent: number;
    avgLatencyMs: number;
    totalTasks: number;
    failedOrPausedTasks: number;
    openSuggestions: number;
  };
  slowModels: Array<{
    modelName: string;
    totalRequests: number;
    errorCount: number;
    avgLatencyMs: number;
  }>;
  toolHealth: Array<{
    toolSlug: string;
    totalRequests: number;
    errorCount: number;
    avgLatencyMs: number;
  }>;
  suggestions: ImprovementSuggestionRow[];
}

const STATUS_LABELS: Record<string, { label: string; colorClass: string }> = {
  open: { label: 'مفتوح للمراجعة', colorClass: 'text-amber-300' },
  approved_for_manual_action: { label: 'معتمد للتنفيذ اليدوي', colorClass: 'text-sky-300' },
  resolved: { label: 'تم الحل', colorClass: 'text-emerald-300' },
  dismissed: { label: 'تم التجاهل', colorClass: 'text-slate-400' },
};

export function AdminSelfImprovementTab() {
  const { apiFetch } = useAuth();
  const [windowDays, setWindowDays] = useState(7);
  const [snapshot, setSnapshot] = useState<SelfImprovementSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSnapshot = useCallback(
    async (days = windowDays) => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiFetch(
          `/api/admin/intelligence/self-improvement?windowDays=${days}`
        );
        const parsed = await parseJsonResponse<SelfImprovementSnapshot>(
          res,
          'تعذّر تحميل بيانات محرك التطوير الذاتي.'
        );
        if (parsed.ok && parsed.data) {
          setSnapshot(parsed.data);
        } else {
          setError(parsed.errorAr || 'تعذّر تحميل البيانات.');
        }
      } catch {
        setError('تعذّر الاتصال بالخادم.');
      } finally {
        setLoading(false);
      }
    },
    [apiFetch, windowDays]
  );

  useEffect(() => {
    void loadSnapshot(windowDays);
  }, [loadSnapshot, windowDays]);

  const handleRunAnalysis = async () => {
    setBusyId('analyze');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/admin/intelligence/self-improvement/analyze', {
        method: 'POST',
        body: JSON.stringify({ windowDays }),
      });
      const parsed = await parseJsonResponse<{
        snapshot?: SelfImprovementSnapshot;
        message?: string;
      }>(res, 'تعذّر تشغيل التحليل.');
      if (parsed.ok && parsed.data?.snapshot) {
        setSnapshot(parsed.data.snapshot);
        setNotice(parsed.data.message || 'تم تشغيل التحليل بنجاح.');
      } else {
        setError(parsed.errorAr || 'تعذّر تشغيل التحليل.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleRunRegression = async (id: number) => {
    setBusyId(`reg-${id}`);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/admin/intelligence/self-improvement/${id}/regression`, {
        method: 'POST',
      });
      const parsed = await parseJsonResponse<{
        snapshot?: SelfImprovementSnapshot;
        message?: string;
      }>(res, 'تعذّر تشغيل اختبارات الانحدار.');
      if (parsed.ok && parsed.data?.snapshot) {
        setSnapshot(parsed.data.snapshot);
        setNotice(parsed.data.message || 'تم إتمام اختبارات الانحدار.');
      } else {
        setError(parsed.errorAr || 'تعذّر تشغيل اختبارات الانحدار.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewStatus = async (
    id: number,
    status: 'open' | 'approved_for_manual_action' | 'dismissed' | 'resolved'
  ) => {
    setBusyId(`rev-${id}`);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/admin/intelligence/self-improvement/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          adminNote: noteDrafts[id] || undefined,
        }),
      });
      const parsed = await parseJsonResponse<{
        snapshot?: SelfImprovementSnapshot;
        message?: string;
      }>(res, 'تعذّر حفظ قرار المراجعة.');
      if (parsed.ok && parsed.data?.snapshot) {
        setSnapshot(parsed.data.snapshot);
        setNotice(parsed.data.message || 'تم تسجيل قرار المدير في سجل التدقيق.');
      } else {
        setError(parsed.errorAr || 'تعذّر حفظ قرار المراجعة.');
      }
    } finally {
      setBusyId(null);
    }
  };

  if (loading && !snapshot) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-slate-400 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
        <span>جارٍ تحميل لوحة محرك التطوير الذاتي...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Strict Security Guardrail Banner */}
      <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/[0.07] p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="font-display text-base font-bold text-white">
              محرك التطوير الذاتي المحترم للخصوصية (مراجعة إدارية فقط)
            </h2>
            <p className="text-xs text-emerald-100/85 leading-6">
              {snapshot?.guardrailNoticeAr ||
                'ضمان أمني إلزامي: يقرأ إحصاءات مجمّعة فقط دون أي بيانات شخصية أو محادثات، ولا يملك أي صلاحية لتعديل كود الإنتاج أو قاعدة البيانات أو المفاتيح السرية أو الفوترة أو الأمان تلقائياً.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={windowDays}
            onChange={(e) => setWindowDays(Number(e.target.value))}
            aria-label="الفترة الزمنية للتحليل"
            className="px-3 py-2 rounded-xl bg-[#07090F] border border-white/15 text-xs text-white"
          >
            <option value={1}>آخر 24 ساعة</option>
            <option value={7}>آخر 7 أيام</option>
            <option value={30}>آخر 30 يوماً</option>
          </select>
          <button
            type="button"
            disabled={busyId === 'analyze'}
            onClick={() => void handleRunAnalysis()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold disabled:opacity-50"
          >
            {busyId === 'analyze' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>تشغيل تحليل الأداء الآن</span>
          </button>
          <button
            type="button"
            onClick={() => void loadSnapshot(windowDays)}
            className="p-2 rounded-xl neon-btn-glass text-slate-300 hover:text-white"
            aria-label="تحديث"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* 5 Privacy-Safe Telemetry KPIs */}
      {snapshot && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5">
          <div className="rounded-2xl glass-panel p-4">
            <div className="text-xs text-slate-400">إجمالي الطلبات</div>
            <div className="font-display text-2xl font-bold text-white mt-1.5 tabular-nums">
              {snapshot.summary.totalRequests}
            </div>
          </div>
          <div className="rounded-2xl glass-panel p-4">
            <div className="text-xs text-slate-400">معدل الأخطاء</div>
            <div
              className={`font-display text-2xl font-bold mt-1.5 tabular-nums ${
                snapshot.summary.errorRatePercent > 10 ? 'text-rose-400' : 'text-emerald-300'
              }`}
            >
              {snapshot.summary.errorRatePercent}%
            </div>
          </div>
          <div className="rounded-2xl glass-panel p-4">
            <div className="text-xs text-slate-400">متوسط الاستجابة</div>
            <div className="font-display text-2xl font-bold text-sky-300 mt-1.5 tabular-nums">
              {snapshot.summary.avgLatencyMs}ms
            </div>
          </div>
          <div className="rounded-2xl glass-panel p-4">
            <div className="text-xs text-slate-400">مهام متوقفة/متعثرة</div>
            <div className="font-display text-2xl font-bold text-amber-300 mt-1.5 tabular-nums">
              {snapshot.summary.failedOrPausedTasks}
              <span className="text-xs font-normal text-slate-500 mr-1">
                / {snapshot.summary.totalTasks}
              </span>
            </div>
          </div>
          <div className="rounded-2xl glass-panel p-4">
            <div className="text-xs text-slate-400">اقتراحات مفتوحة</div>
            <div className="font-display text-2xl font-bold text-violet-300 mt-1.5 tabular-nums">
              {snapshot.summary.openSuggestions}
            </div>
          </div>
        </div>
      )}

      {/* Slow Models & Tool Health Tables */}
      {snapshot && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-2xl glass-panel p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-sky-300" />
              <h3 className="font-display text-base font-bold text-white">أداء النماذج وزمن الاستجابة</h3>
            </div>
            {snapshot.slowModels.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">لا توجد سجلات استخدام في الفترة المحددة.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="pb-2 font-medium">النموذج</th>
                      <th className="pb-2 font-medium">الطلبات</th>
                      <th className="pb-2 font-medium">الأخطاء</th>
                      <th className="pb-2 font-medium">المتوسط</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {snapshot.slowModels.map((m) => (
                      <tr key={m.modelName} className="text-slate-200">
                        <td className="py-2 font-mono text-[11px] max-w-[200px] truncate" dir="ltr">
                          {m.modelName}
                        </td>
                        <td className="py-2 font-mono tabular-nums">{m.totalRequests}</td>
                        <td
                          className={`py-2 font-mono tabular-nums ${
                            m.errorCount > 0 ? 'text-rose-400' : 'text-slate-400'
                          }`}
                        >
                          {m.errorCount}
                        </td>
                        <td className="py-2 font-mono tabular-nums text-sky-300">
                          {m.avgLatencyMs}ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-2xl glass-panel p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-violet-300" />
              <h3 className="font-display text-base font-bold text-white">استقرار الأدوات والمسارات</h3>
            </div>
            {snapshot.toolHealth.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">لا توجد بيانات أدوات في الفترة المحددة.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="pb-2 font-medium">الأداة</th>
                      <th className="pb-2 font-medium">الطلبات</th>
                      <th className="pb-2 font-medium">الأخطاء</th>
                      <th className="pb-2 font-medium">المتوسط</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {snapshot.toolHealth.map((t) => (
                      <tr key={t.toolSlug} className="text-slate-200">
                        <td className="py-2 font-mono text-[11px]" dir="ltr">
                          {t.toolSlug}
                        </td>
                        <td className="py-2 font-mono tabular-nums">{t.totalRequests}</td>
                        <td
                          className={`py-2 font-mono tabular-nums ${
                            t.errorCount > 0 ? 'text-rose-400' : 'text-slate-400'
                          }`}
                        >
                          {t.errorCount}
                        </td>
                        <td className="py-2 font-mono tabular-nums text-slate-300">
                          {t.avgLatencyMs}ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Proposals & Regression Gates */}
      <div className="rounded-2xl glass-panel p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-white">
              اقتراحات التحسين الهندسية وبوابة اختبارات الانحدار
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              يخضع كل اقتراح لـ 5 اختبارات انحدار أساسية (عزل الذاكرة، فهم اللهجات، منع التحويل الصامت، مكافحة الاختلاق، استكمال المهام) قبل مراجعته يدوياً.
            </p>
          </div>
        </div>

        {!snapshot?.suggestions.length ? (
          <div className="py-10 text-center text-xs sm:text-sm text-slate-400 border border-dashed border-white/10 rounded-xl">
            لا توجد اقتراحات تحسين مسجّلة حالياً. اضغط «تشغيل تحليل الأداء الآن» لفحص الإحصاءات المجمّعة.
          </div>
        ) : (
          <div className="space-y-4">
            {snapshot.suggestions.map((s) => {
              const st = STATUS_LABELS[s.status] || STATUS_LABELS.open;
              return (
                <div
                  key={s.id}
                  className="rounded-xl bg-[#07090F] border border-white/10 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className={`font-semibold ${st.colorClass}`}>{st.label}</span>
                        <span className="text-slate-600">·</span>
                        <span
                          className={
                            s.severity === 'high'
                              ? 'text-rose-400 font-semibold'
                              : s.severity === 'medium'
                              ? 'text-amber-300'
                              : 'text-slate-400'
                          }
                        >
                          أولوية: {s.severity}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className="font-mono text-slate-400" dir="ltr">
                          {s.affectedTarget}
                        </span>
                      </div>
                      <h4 className="font-display text-sm sm:text-base font-bold text-white">
                        {s.titleAr}
                      </h4>
                    </div>

                    <button
                      type="button"
                      disabled={busyId === `reg-${s.id}`}
                      onClick={() => void handleRunRegression(s.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-500/15 border border-violet-400/35 text-violet-200 hover:bg-violet-500/25 text-xs font-semibold disabled:opacity-50"
                    >
                      {busyId === `reg-${s.id}` ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FlaskConical className="w-3.5 h-3.5" />
                      )}
                      <span>تشغيل اختبارات الانحدار (5 فحوصات)</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-[#0D1018] border border-white/[0.06]">
                      <div className="text-slate-400 font-semibold mb-1">التشخيص</div>
                      <p className="text-slate-200 leading-5">{s.diagnosisAr}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-[#0D1018] border border-white/[0.06]">
                      <div className="text-slate-400 font-semibold mb-1">الإجراء الهندسي المقترح</div>
                      <p className="text-sky-200/95 leading-5">{s.proposedActionAr}</p>
                    </div>
                  </div>

                  {s.regressionReport && Array.isArray(s.regressionReport.checks) && (
                    <div className="p-3 rounded-lg bg-emerald-500/[0.05] border border-emerald-400/20 space-y-1.5">
                      <div className="text-xs font-semibold text-emerald-300 tabular-nums">
                        نتيجة اختبارات الانحدار: {s.regressionReport.passedCount}/
                        {s.regressionReport.totalCount} (تطبيق تلقائي: معطّل دائماً)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                        {s.regressionReport.checks.map((c, idx) => (
                          <div key={idx} className="text-slate-300">
                            <span className={c.passed ? 'text-emerald-400 ml-1' : 'text-rose-400 ml-1'}>
                              {c.passed ? '✓' : '✗'}
                            </span>
                            <span className="font-medium text-white">{c.nameAr}:</span>{' '}
                            <span className="text-slate-400">{c.detailAr}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Admin human review actions */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-white/[0.06]">
                    <input
                      type="text"
                      value={noteDrafts[s.id] ?? s.adminNote ?? ''}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({ ...prev, [s.id]: e.target.value }))
                      }
                      placeholder="ملاحظة المدير قبل تسجيل القرار (اختياري)..."
                      className="flex-1 px-3 py-1.5 rounded-lg bg-[#0D1018] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyId === `rev-${s.id}`}
                        onClick={() => void handleReviewStatus(s.id, 'approved_for_manual_action')}
                        className="px-3 py-1.5 rounded-lg bg-sky-500/20 border border-sky-400/40 text-sky-200 hover:bg-sky-500/30 text-xs font-semibold"
                      >
                        اعتماد للمعالجة اليدوية
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `rev-${s.id}`}
                        onClick={() => void handleReviewStatus(s.id, 'resolved')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/30 text-xs"
                      >
                        تم الحل
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `rev-${s.id}`}
                        onClick={() => void handleReviewStatus(s.id, 'dismissed')}
                        className="px-3 py-1.5 rounded-lg border border-white/10 text-slate-400 hover:text-white text-xs"
                      >
                        تجاهل
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
