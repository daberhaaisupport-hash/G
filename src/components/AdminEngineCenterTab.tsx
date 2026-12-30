import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Cpu,
  Loader2,
  Play,
  Power,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { DaberhaEngineId } from '../utils/freeMultiEngineLogic';
import { parseJsonResponse } from '../utils/safeJson';

interface AdminVerifiedModel {
  id: string;
  provider: string;
  allowed: boolean;
  inputPriceUsd: number | null;
  outputPriceUsd: number | null;
  extraFeeUsd: number;
  pricingVerified: boolean;
  contextWindow: number | null;
  avgLatencyMs: number | null;
  onCooldown: boolean;
  reasons: string[];
}

interface AdminEngineEntry {
  id: DaberhaEngineId;
  name: string;
  envVarName: string;
  enabledByAdmin: boolean;
  priorityRank: number;
  configured: boolean;
  connected: boolean;
  freeStatusAr: string;
  models: AdminVerifiedModel[];
  blockedPaidCount: number;
  creditInfo: { usageUsd: number | null; limitUsd: number | null } | null;
  rateLimits: Record<string, unknown> | null;
  stats: {
    requests: number;
    successes: number;
    errors: number;
    failoversTriggered: number;
    avgLatencyMs: number | null;
    lastErrorAt: string | null;
    lastErrorMessage: string | null;
    lastSuccessAt: string | null;
  };
  noteAr: string;
}

interface SelfHealingLogEntry {
  id: number;
  timestamp: string;
  engine: string;
  model: string;
  source: 'site' | 'provider' | 'network' | 'config';
  errorCategory: string;
  httpStatus: number | null;
  errorMessage: string;
  remediationActionAr: string;
  verifiedRecovered: boolean;
  switchedToModel: string | null;
}

interface AdminQuotaAlert {
  id: number;
  timestamp: string;
  severity: 'warning' | 'critical';
  engine: string;
  model: string;
  titleAr: string;
  detailAr: string;
}

interface AdminEngineCenterSnapshot {
  engines: AdminEngineEntry[];
  priorityOrder: DaberhaEngineId[];
  disabledEngines: DaberhaEngineId[];
  lastRefreshedAt: string;
  totalVerifiedFreeModels: number;
  alerts: AdminQuotaAlert[];
  selfHealingLog: SelfHealingLogEntry[];
}

interface EngineTestResult {
  ok: boolean;
  engine: DaberhaEngineId;
  actualModelId: string | null;
  backingProvider: string | null;
  durationMs: number;
  replyPreview: string | null;
  error: string | null;
}

const SOURCE_LABELS: Record<SelfHealingLogEntry['source'], string> = {
  site: 'الموقع',
  provider: 'مزود AI',
  network: 'الشبكة',
  config: 'الإعدادات/المفاتيح',
};

export function AdminEngineCenterTab() {
  const { apiFetch } = useAuth();
  const [snapshot, setSnapshot] = useState<AdminEngineCenterSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingEngine, setTestingEngine] = useState<DaberhaEngineId | null>(null);
  const [testResults, setTestResults] = useState<Record<string, EngineTestResult>>({});
  const [error, setError] = useState<string | null>(null);

  const loadSnapshot = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await apiFetch(
          forceRefresh ? '/api/admin/engine-center/refresh' : '/api/admin/engine-center',
          { method: forceRefresh ? 'POST' : 'GET' }
        );
        const parsed = await parseJsonResponse<AdminEngineCenterSnapshot>(
          res,
          'تعذّر تحميل مركز محركات الذكاء الاصطناعي.'
        );
        if (parsed.ok && parsed.data) {
          setSnapshot(parsed.data);
        } else {
          setError(parsed.errorAr || 'تعذّر تحميل بيانات المحركات.');
        }
      } catch {
        setError('فشل الاتصال بمركز إدارة المحركات.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [apiFetch]
  );

  useEffect(() => {
    void loadSnapshot(false);
  }, [loadSnapshot]);

  const handleTestEngine = async (engineId: DaberhaEngineId) => {
    setTestingEngine(engineId);
    try {
      const res = await apiFetch('/api/admin/engine-center/test', {
        method: 'POST',
        body: JSON.stringify({ engine: engineId }),
      });
      const parsed = await parseJsonResponse<EngineTestResult>(res, 'فشل اختبار الاتصال.');
      if (parsed.data) {
        setTestResults((prev) => ({ ...prev, [engineId]: parsed.data! }));
      }
      await loadSnapshot(false);
    } finally {
      setTestingEngine(null);
    }
  };

  const handleToggleEngine = async (engineId: DaberhaEngineId, currentlyEnabled: boolean) => {
    if (!snapshot || savingConfig) return;
    setSavingConfig(true);
    try {
      const nextDisabled = currentlyEnabled
        ? Array.from(new Set([...snapshot.disabledEngines, engineId]))
        : snapshot.disabledEngines.filter((e) => e !== engineId);

      const res = await apiFetch('/api/admin/engine-center/config', {
        method: 'PATCH',
        body: JSON.stringify({ disabledEngines: nextDisabled }),
      });
      const parsed = await parseJsonResponse<AdminEngineCenterSnapshot>(res, 'تعذّر حفظ إعدادات المحرك.');
      if (parsed.ok && parsed.data) {
        setSnapshot(parsed.data);
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const handleMovePriority = async (engineId: DaberhaEngineId, direction: 'up' | 'down') => {
    if (!snapshot || savingConfig) return;
    const order = [...snapshot.priorityOrder];
    const idx = order.indexOf(engineId);
    if (idx === -1) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= order.length) return;
    [order[idx], order[swapIdx]] = [order[swapIdx], order[idx]];

    setSavingConfig(true);
    try {
      const res = await apiFetch('/api/admin/engine-center/config', {
        method: 'PATCH',
        body: JSON.stringify({ priorityOrder: order }),
      });
      const parsed = await parseJsonResponse<AdminEngineCenterSnapshot>(res, 'تعذّر تحديث أولوية المحركات.');
      if (parsed.ok && parsed.data) {
        setSnapshot(parsed.data);
      }
    } finally {
      setSavingConfig(false);
    }
  };

  if (loading && !snapshot) {
    return (
      <div className="rounded-2xl glass-panel p-8 flex items-center justify-center gap-2 text-sm text-slate-300">
        <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
        <span>جارٍ تحميل مركز محركات الذكاء الاصطناعي والتحقق من الأسعار المجانية...</span>
      </div>
    );
  }

  const totalRequests = snapshot?.engines.reduce((acc, e) => acc + e.stats.requests, 0) ?? 0;
  const totalErrors = snapshot?.engines.reduce((acc, e) => acc + e.stats.errors, 0) ?? 0;
  const totalFailovers = snapshot?.engines.reduce((acc, e) => acc + e.stats.failoversTriggered, 0) ?? 0;
  const connectedCount = snapshot?.engines.filter((e) => e.connected).length ?? 0;

  return (
    <div className="space-y-5" dir="rtl">
      {/* Header & Refresh Action */}
      <div className="rounded-2xl glass-panel p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <Cpu className="w-5 h-5 text-sky-400" />
            <span>مركز محركات DABERHA AI المجانية (2027)</span>
          </h2>
          <p className="text-xs text-slate-400">
            إدارة المحركات المجانية المُتحقَّقة (0.00$)، عرض أسماء النماذج الحقيقية، اختبار الاتصال، ترتيب الأولوية، وسجل الإصلاح الذاتي.
          </p>
        </div>

        <button
          type="button"
          disabled={refreshing}
          onClick={() => void loadSnapshot(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl neon-btn-primary text-xs font-bold disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          <span>تحديث النماذج وإعادة التحقق الحي</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-400/30 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Summary KPIs */}
      {snapshot && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            { label: 'نماذج مجانية مُتحقَّقة (0$)', value: snapshot.totalVerifiedFreeModels, tone: 'text-emerald-300' },
            { label: 'المحركات المتصلة', value: `${connectedCount} / ${snapshot.engines.length}`, tone: 'text-sky-300' },
            { label: 'إجمالي الطلبات', value: totalRequests, tone: 'text-white' },
            { label: 'التحويل التلقائي (Failover)', value: totalFailovers, tone: 'text-violet-300' },
            { label: 'الأخطاء المسجلة', value: totalErrors, tone: totalErrors > 0 ? 'text-amber-300' : 'text-slate-300' },
          ].map((kpi) => (
            <div key={kpi.label} className="rounded-xl bg-[#080E1D] border border-white/10 p-4">
              <div className="text-[11px] text-slate-400">{kpi.label}</div>
              <div className={`font-display text-xl font-extrabold mt-1 tabular-nums ${kpi.tone}`}>
                {kpi.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Engines Detailed Cards */}
      {snapshot && (
        <div className="space-y-4">
          {snapshot.engines.map((eng, idx) => {
            const testRes = testResults[eng.id];
            return (
              <div
                key={eng.id}
                className="rounded-2xl bg-[#070C18] border border-white/10 overflow-hidden"
              >
                <div className="p-4 sm:p-5 border-b border-white/[0.08] flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs px-2 py-0.5 rounded bg-white/5 border border-white/10 text-slate-300 tabular-nums">
                        #{idx + 1}
                      </span>
                      <h3 className="font-bold text-base text-white" dir="ltr">
                        {eng.name}
                      </h3>
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-md ${
                          eng.connected && eng.enabledByAdmin
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/25'
                            : !eng.enabledByAdmin
                              ? 'bg-slate-500/20 text-slate-300 border border-slate-400/20'
                              : 'bg-amber-500/15 text-amber-300 border border-amber-400/25'
                        }`}
                      >
                        {!eng.enabledByAdmin ? 'متوقف من الإدارة' : eng.freeStatusAr}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                      <span className="font-mono text-sky-300" dir="ltr">
                        {eng.envVarName}
                      </span>
                      {eng.blockedPaidCount > 0 && (
                        <span className="text-rose-300 tabular-nums">
                          نماذج مدفوعة محجوبة: {eng.blockedPaidCount}
                        </span>
                      )}
                      {eng.stats.avgLatencyMs !== null && (
                        <span className="font-mono tabular-nums">
                          متوسط السرعة: {(eng.stats.avgLatencyMs / 1000).toFixed(2)}s
                        </span>
                      )}
                      <span className="tabular-nums">
                        طلبات: {eng.stats.requests} · أخطاء: {eng.stats.errors} · تبديل: {eng.stats.failoversTriggered}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-5">{eng.noteAr}</p>
                  </div>

                  {/* Admin Controls */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={testingEngine === eng.id}
                      onClick={() => void handleTestEngine(eng.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-xs font-semibold text-sky-200 disabled:opacity-50"
                    >
                      {testingEngine === eng.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      <span>اختبار الاتصال</span>
                    </button>

                    <button
                      type="button"
                      disabled={savingConfig}
                      onClick={() => void handleToggleEngine(eng.id, eng.enabledByAdmin)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                        eng.enabledByAdmin
                          ? 'bg-rose-500/10 hover:bg-rose-500/20 border-rose-400/30 text-rose-200'
                          : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/35 text-emerald-200'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{eng.enabledByAdmin ? 'إيقاف' : 'تفعيل'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={savingConfig || idx === 0}
                      onClick={() => void handleMovePriority(eng.id, 'up')}
                      title="رفع الأولوية"
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 disabled:opacity-35"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={savingConfig || idx === snapshot.engines.length - 1}
                      onClick={() => void handleMovePriority(eng.id, 'down')}
                      title="خفض الأولوية"
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 disabled:opacity-35"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Live Test Result Strip */}
                {testRes && (
                  <div
                    className={`px-5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] ${
                      testRes.ok
                        ? 'bg-emerald-500/10 text-emerald-200'
                        : 'bg-rose-500/10 text-rose-200'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {testRes.ok ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                      )}
                      <span>
                        {testRes.ok
                          ? `نجح الاختبار الحي (${(testRes.durationMs / 1000).toFixed(2)}s) · الرد: "${testRes.replyPreview}"`
                          : `فشل الاختبار: ${testRes.error}`}
                      </span>
                    </div>
                    {testRes.actualModelId && (
                      <span className="font-mono text-[11px]" dir="ltr">
                        {testRes.backingProvider} / {testRes.actualModelId}
                      </span>
                    )}
                  </div>
                )}

                {/* Real Verified Models Table (Admin-Only Real Model IDs) */}
                {eng.models.length > 0 && (
                  <div className="p-4 overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead>
                        <tr className="border-b border-white/10 text-slate-400">
                          <th className="pb-2">اسم النموذج الحقيقي (Admin)</th>
                          <th className="pb-2">المزوّد</th>
                          <th className="pb-2">سعر الإدخال / الإخراج</th>
                          <th className="pb-2">التحقق</th>
                          <th className="pb-2">متوسط السرعة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06] text-slate-200">
                        {eng.models.map((m) => (
                          <tr key={`${eng.id}-${m.id}`}>
                            <td className="py-2 font-mono text-sky-300" dir="ltr">
                              {m.id}
                            </td>
                            <td className="py-2 font-mono text-slate-300" dir="ltr">
                              {m.provider}
                            </td>
                            <td className="py-2 font-mono text-emerald-300 tabular-nums" dir="ltr">
                              {m.provider === 'nvidia'
                                ? 'NVIDIA Quota'
                                : `$${(m.inputPriceUsd ?? 0).toFixed(2)} / $${(m.outputPriceUsd ?? 0).toFixed(2)}`}
                            </td>
                            <td className="py-2">
                              {m.allowed ? (
                                <span className="inline-flex items-center gap-1 text-emerald-300">
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                  <span>{m.provider === 'nvidia' ? 'ضمن الحصة المتاحة' : 'مجاني مُتحقَّق'}</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-rose-300">
                                  <ShieldAlert className="w-3.5 h-3.5" />
                                  <span>محجوب</span>
                                </span>
                              )}
                            </td>
                            <td className="py-2 font-mono tabular-nums text-slate-400" dir="ltr">
                              {m.avgLatencyMs ? `${(m.avgLatencyMs / 1000).toFixed(2)}s` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Alerts & Self-Healing Log Grid */}
      {snapshot && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Quota / Auth Alerts */}
          <div className="rounded-2xl bg-[#070C18] border border-white/10 p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <span>تنبيهات الحصص والأعطال ({snapshot.alerts.length})</span>
            </h3>
            {snapshot.alerts.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">لا توجد تنبيهات نشطة حالياً — جميع المحركات تعمل بسلاسة.</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {snapshot.alerts.map((a) => (
                  <div
                    key={a.id}
                    className={`rounded-xl p-3 border text-xs space-y-1 ${
                      a.severity === 'critical'
                        ? 'bg-rose-500/10 border-rose-400/30 text-rose-200'
                        : 'bg-amber-500/10 border-amber-400/30 text-amber-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-bold">
                      <span>{a.titleAr}</span>
                      <span className="font-mono text-[10px]" dir="ltr">
                        {a.engine}
                      </span>
                    </div>
                    <p className="text-[11px] opacity-90">{a.detailAr}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Self-Healing Engine Log */}
          <div className="rounded-2xl bg-[#070C18] border border-white/10 p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Wrench className="w-4 h-4 text-sky-400" />
              <span>سجل الإصلاح الذاتي · DABERHA Self-Healing ({snapshot.selfHealingLog.length})</span>
            </h3>
            {snapshot.selfHealingLog.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400" />
                <span>لم تُسجَّل أخطاء تحتاج لإصلاح تلقائي خلال هذه الجلسة.</span>
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {snapshot.selfHealingLog.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl bg-[#0A1124] border border-white/[0.08] p-3 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-sky-300" dir="ltr">
                        {log.engine} / {log.model}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-white/5 text-slate-300">
                        المصدر: {SOURCE_LABELS[log.source]}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300">{log.remediationActionAr}</p>
                    {log.switchedToModel && (
                      <div className="text-[10px] text-emerald-300 font-mono" dir="ltr">
                        تم التحويل الآمن ← {log.switchedToModel}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
