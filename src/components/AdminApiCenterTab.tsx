import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Cpu,
  KeyRound,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { parseJsonResponse } from '../utils/safeJson';

interface AdminPlanLimitRow {
  planTier: string;
  displayNameEn: string;
  displayNameAr: string;
  maxKeys: number;
  dailyRequestLimit: number;
  rpmLimit: number;
}

interface AdminApiOverview {
  todayBaghdad: string;
  summary: {
    totalApiUsers: number;
    activeKeys: number;
    revokedKeys: number;
    todayRequests: number;
    todaySuccess: number;
    todayFailed: number;
    totalRequests: number;
    avgLatencyMs: number;
  };
  planLimits: AdminPlanLimitRow[];
  models: Array<{
    id: string;
    displayName: string;
    provider: string;
    backingEngine: string;
    available: boolean;
    isEnabledByAdmin: boolean;
    isFreeVerified: boolean;
    liveModelCount: number;
    statusLabelAr: string;
  }>;
  providerBreakdown: Array<{
    provider: string;
    requests: number;
    successes: number;
    errors: number;
    avgLatencyMs: number;
  }>;
  recentErrors: Array<{
    id: number;
    requestId: string;
    userEmail: string | null;
    requestedModel: string;
    provider: string | null;
    httpStatus: number;
    errorCode: string | null;
    latencyMs: number;
    createdAt: string;
  }>;
  keys: Array<{
    id: number;
    userId: number;
    userEmail: string;
    userName: string;
    userPlanTier: string;
    name: string;
    maskedKey: string;
    status: string;
    totalRequests: number;
    lastUsedAt: string | null;
    createdAt: string;
    isApiSuspended: boolean;
  }>;
  auditLogs: Array<{
    id: number;
    actorEmail: string | null;
    action: string;
    details: string;
    ipAddress: string | null;
    createdAt: string;
  }>;
}

export function AdminApiCenterTab() {
  const { apiFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AdminApiOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [planEdits, setPlanEdits] = useState<
    Record<string, { maxKeys: number; dailyRequestLimit: number; rpmLimit: number }>
  >({});
  const [savingTier, setSavingTier] = useState<string | null>(null);
  const [busyModel, setBusyModel] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/api-center/admin/overview');
      const parsed = await parseJsonResponse<AdminApiOverview>(res);
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر تحميل بيانات إدارة API Center.');
        return;
      }
      setData(parsed.data);
      const nextEdits: Record<string, { maxKeys: number; dailyRequestLimit: number; rpmLimit: number }> = {};
      for (const p of parsed.data.planLimits) {
        nextEdits[p.planTier] = {
          maxKeys: p.maxKeys,
          dailyRequestLimit: p.dailyRequestLimit,
          rpmLimit: p.rpmLimit,
        };
      }
      setPlanEdits(nextEdits);
    } catch {
      setError('خطأ في الاتصال بالخادم أثناء تحميل بيانات API Center.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const savePlanLimit = async (planTier: string) => {
    const edit = planEdits[planTier];
    if (!edit) return;
    setSavingTier(planTier);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/api-center/admin/plan-limits/${encodeURIComponent(planTier)}`, {
        method: 'PATCH',
        body: JSON.stringify(edit),
      });
      const parsed = await parseJsonResponse<{ error?: string }>(res);
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر حفظ حدود الباقة.');
        return;
      }
      setNotice(`تم تحديث حدود باقة ${planTier.toUpperCase()} بنجاح وتطبيقها فوراً.`);
      await loadOverview();
    } finally {
      setSavingTier(null);
    }
  };

  const toggleModel = async (modelSlug: string, nextEnabled: boolean, isFreeVerified: boolean) => {
    setBusyModel(modelSlug);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/api-center/admin/models/${encodeURIComponent(modelSlug)}`, {
        method: 'PATCH',
        body: JSON.stringify({ isEnabled: nextEnabled, isFreeVerified }),
      });
      const parsed = await parseJsonResponse<{ error?: string }>(res);
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر تحديث حالة النموذج.');
        return;
      }
      setNotice(`تم ${nextEnabled ? 'تفعيل' : 'إيقاف'} النموذج ${modelSlug} بنجاح.`);
      await loadOverview();
    } finally {
      setBusyModel(null);
    }
  };

  const revokeKeyAsAdmin = async (keyId: number) => {
    setBusyActionId(`key-${keyId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/api-center/admin/keys/${keyId}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'تم الإلغاء من لوحة تحكم الإدارة' }),
      });
      const parsed = await parseJsonResponse<{ error?: string }>(res);
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر تعطيل المفتاح.');
        return;
      }
      setNotice('تم إلغاء مفتاح API فوراً.');
      await loadOverview();
    } finally {
      setBusyActionId(null);
    }
  };

  const toggleUserApiSuspend = async (userId: number, suspend: boolean) => {
    setBusyActionId(`user-${userId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/api-center/admin/users/${userId}/suspend`, {
        method: 'POST',
        body: JSON.stringify({
          suspended: suspend,
          reason: suspend ? 'تعليق إداري لصلاحية API بسبب إساءة الاستخدام' : undefined,
        }),
      });
      const parsed = await parseJsonResponse<{ error?: string }>(res);
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر تحديث حالة الحساب.');
        return;
      }
      setNotice(suspend ? 'تم تعليق صلاحية API للحساب فوراً.' : 'تمت إعادة تفعيل صلاحية API للحساب.');
      await loadOverview();
    } finally {
      setBusyActionId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-white">
            إدارة DABERHA AI API CENTER (المنصة المجانية للمطورين)
          </h2>
          <p className="text-xs text-slate-400">
            تحكم مركزي بحدود الباقات والنماذج المجانية والمفاتيح النشطة دون كشف أي مفاتيح أصلية (Hash فقط).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث بيانات API</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-200 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {data && (
        <>
          {/* KPI Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="rounded-2xl glass-panel p-4">
              <div className="text-[11px] text-slate-400">مستخدمو API</div>
              <div className="font-mono text-2xl font-extrabold text-white mt-1">{data.summary.totalApiUsers}</div>
            </div>
            <div className="rounded-2xl glass-panel p-4">
              <div className="text-[11px] text-slate-400">المفاتيح النشطة</div>
              <div className="font-mono text-2xl font-extrabold text-emerald-300 mt-1">{data.summary.activeKeys}</div>
              <div className="text-[10px] text-slate-500">ملغاة: {data.summary.revokedKeys}</div>
            </div>
            <div className="rounded-2xl glass-panel p-4">
              <div className="text-[11px] text-slate-400">طلبات اليوم ({data.todayBaghdad})</div>
              <div className="font-mono text-2xl font-extrabold text-cyan-300 mt-1">
                {data.summary.todayRequests.toLocaleString('en-US')}
              </div>
              <div className="text-[10px] text-slate-400">
                نجاح: {data.summary.todaySuccess} · أخطاء: {data.summary.todayFailed}
              </div>
            </div>
            <div className="rounded-2xl glass-panel p-4">
              <div className="text-[11px] text-slate-400">إجمالي الطلبات</div>
              <div className="font-mono text-2xl font-extrabold text-violet-300 mt-1">
                {data.summary.totalRequests.toLocaleString('en-US')}
              </div>
            </div>
            <div className="rounded-2xl glass-panel p-4">
              <div className="text-[11px] text-slate-400">متوسط الاستجابة</div>
              <div className="font-mono text-2xl font-extrabold text-white mt-1">
                {data.summary.avgLatencyMs ? `${data.summary.avgLatencyMs}ms` : '—'}
              </div>
            </div>
          </div>

          {/* Central Plan Limits Editor */}
          <div className="rounded-2xl glass-panel p-5 space-y-4 overflow-x-auto">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-cyan-400" />
              <h3 className="font-display text-sm font-bold text-white">
                تعديل حدود الباقات مركزياً (تُطبَّق فوراً دون تعديل الكود)
              </h3>
            </div>
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="pb-2.5">الباقة</th>
                  <th className="pb-2.5">الحد الأقصى للمفاتيح</th>
                  <th className="pb-2.5">الطلبات اليومية المشتركة</th>
                  <th className="pb-2.5">حد الدقيقة (RPM)</th>
                  <th className="pb-2.5">حفظ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {data.planLimits.map((p) => {
                  const edit = planEdits[p.planTier] || {
                    maxKeys: p.maxKeys,
                    dailyRequestLimit: p.dailyRequestLimit,
                    rpmLimit: p.rpmLimit,
                  };
                  return (
                    <tr key={p.planTier}>
                      <td className="py-2.5 font-bold text-white">
                        {p.displayNameAr} <span className="text-slate-500 font-mono">({p.planTier})</span>
                      </td>
                      <td className="py-2.5">
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={edit.maxKeys}
                          onChange={(e) =>
                            setPlanEdits((prev) => ({
                              ...prev,
                              [p.planTier]: { ...edit, maxKeys: Number(e.target.value) },
                            }))
                          }
                          className="w-24 px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-white/15 font-mono text-white"
                        />
                      </td>
                      <td className="py-2.5">
                        <input
                          type="number"
                          min={0}
                          max={500000}
                          value={edit.dailyRequestLimit}
                          onChange={(e) =>
                            setPlanEdits((prev) => ({
                              ...prev,
                              [p.planTier]: { ...edit, dailyRequestLimit: Number(e.target.value) },
                            }))
                          }
                          className="w-32 px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-white/15 font-mono text-white"
                        />
                      </td>
                      <td className="py-2.5">
                        <input
                          type="number"
                          min={5}
                          max={600}
                          value={edit.rpmLimit}
                          onChange={(e) =>
                            setPlanEdits((prev) => ({
                              ...prev,
                              [p.planTier]: { ...edit, rpmLimit: Number(e.target.value) },
                            }))
                          }
                          className="w-24 px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-white/15 font-mono text-white"
                        />
                      </td>
                      <td className="py-2.5">
                        <button
                          type="button"
                          disabled={savingTier === p.planTier}
                          onClick={() => void savePlanLimit(p.planTier)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg neon-btn-primary text-[11px] font-semibold cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>{savingTier === p.planTier ? 'حفظ...' : 'حفظ'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Free Models Control Panel */}
          <div className="rounded-2xl glass-panel p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-violet-300" />
              <h3 className="font-display text-sm font-bold text-white">
                إدارة النماذج المجانية المتاحة في API Gateway (إيقاف فوري عند نفاد الحصة)
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {data.models.map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl bg-white/[0.03] border border-white/10 p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-white">{m.displayName}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          m.isEnabledByAdmin && m.available
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {m.statusLabelAr}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-cyan-300" dir="ltr">
                      {m.id} · live: {m.liveModelCount}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                    <span className="text-[10px] text-slate-400">
                      {m.isFreeVerified ? 'سياسة $0 موثّقة' : 'يتطلب توثيق مجاني صريح'}
                    </span>
                    <button
                      type="button"
                      disabled={busyModel === m.id}
                      onClick={() => void toggleModel(m.id, !m.isEnabledByAdmin, m.isFreeVerified)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                        m.isEnabledByAdmin
                          ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-200'
                          : 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200'
                      }`}
                    >
                      {m.isEnabledByAdmin ? 'إيقاف النموذج' : 'تفعيل النموذج'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Provider Consumption & Recent Errors */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl glass-panel p-5 overflow-x-auto space-y-3">
              <h3 className="font-display text-sm font-bold text-white">استهلاك مزودي النماذج (آخر 24 ساعة)</h3>
              {data.providerBreakdown.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">لا توجد طلبات مسجلة خلال آخر 24 ساعة.</p>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="pb-2">المزود</th>
                      <th className="pb-2">الطلبات</th>
                      <th className="pb-2">ناجح</th>
                      <th className="pb-2">أخطاء</th>
                      <th className="pb-2">متوسط الزمن</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] font-mono text-slate-200">
                    {data.providerBreakdown.map((p) => (
                      <tr key={p.provider}>
                        <td className="py-2 text-cyan-300">{p.provider}</td>
                        <td className="py-2">{p.requests}</td>
                        <td className="py-2 text-emerald-400">{p.successes}</td>
                        <td className="py-2 text-rose-400">{p.errors}</td>
                        <td className="py-2">{p.avgLatencyMs}ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="rounded-2xl glass-panel p-5 overflow-x-auto space-y-3">
              <h3 className="font-display text-sm font-bold text-white">مراقبة أحدث أخطاء API</h3>
              {data.recentErrors.length === 0 ? (
                <p className="text-xs text-emerald-300 py-4 text-center">لا توجد أخطاء مسجّلة حالياً.</p>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="pb-2">الحساب</th>
                      <th className="pb-2">النموذج</th>
                      <th className="pb-2">الكود</th>
                      <th className="pb-2">التوقيت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-slate-300">
                    {data.recentErrors.slice(0, 10).map((e) => (
                      <tr key={e.id}>
                        <td className="py-2 font-mono text-[11px]" dir="ltr">
                          {e.userEmail || '—'}
                        </td>
                        <td className="py-2 font-mono text-cyan-300" dir="ltr">
                          {e.requestedModel}
                        </td>
                        <td className="py-2 font-mono text-rose-400">
                          {e.httpStatus} · {e.errorCode || 'error'}
                        </td>
                        <td className="py-2 text-slate-500">
                          {new Date(e.createdAt).toLocaleString('ar-IQ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Keys & Account Abuse Control (Masked Keys ONLY — Never Plaintext!) */}
          <div className="rounded-2xl glass-panel p-5 overflow-x-auto space-y-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-amber-300" />
              <h3 className="font-display text-sm font-bold text-white">
                مفاتيح API وحماية إساءة الاستخدام (تُعرض مقنّعة فقط — ممنوع عرض المفتاح الأصلي)
              </h3>
            </div>
            {data.keys.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">لم ينشئ أي مستخدم مفتاح API بعد.</p>
            ) : (
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="pb-2">الحساب</th>
                    <th className="pb-2">الباقة</th>
                    <th className="pb-2">اسم المفتاح</th>
                    <th className="pb-2">المفتاح (مقنّع)</th>
                    <th className="pb-2">الحالة</th>
                    <th className="pb-2">الطلبات</th>
                    <th className="pb-2">إجراءات الإدارة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-slate-200">
                  {data.keys.map((k) => (
                    <tr key={k.id}>
                      <td className="py-2.5 font-mono text-[11px]" dir="ltr">
                        {k.userEmail}
                      </td>
                      <td className="py-2.5 uppercase font-mono text-cyan-300">{k.userPlanTier}</td>
                      <td className="py-2.5 font-semibold text-white">{k.name}</td>
                      <td className="py-2.5 font-mono text-slate-300" dir="ltr">
                        {k.maskedKey}
                      </td>
                      <td className="py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            k.status === 'active' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {k.status}
                        </span>
                      </td>
                      <td className="py-2.5 font-mono">{k.totalRequests}</td>
                      <td className="py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {k.status === 'active' && (
                            <button
                              type="button"
                              disabled={busyActionId === `key-${k.id}`}
                              onClick={() => void revokeKeyAsAdmin(k.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-[11px] font-semibold cursor-pointer"
                            >
                              <Ban className="w-3 h-3" />
                              <span>إيقاف المفتاح</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyActionId === `user-${k.userId}`}
                            onClick={() => void toggleUserApiSuspend(k.userId, !k.isApiSuspended)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                              k.isApiSuspended
                                ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200'
                                : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-200'
                            }`}
                          >
                            {k.isApiSuspended ? (
                              <>
                                <ShieldCheck className="w-3 h-3" />
                                <span>رفع تعليق الحساب</span>
                              </>
                            ) : (
                              <>
                                <ShieldAlert className="w-3 h-3" />
                                <span>تعليق API للحساب</span>
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* API Audit Logs */}
          <div className="rounded-2xl glass-panel p-5 overflow-x-auto space-y-3">
            <h3 className="font-display text-sm font-bold text-white">سجلات تدقيق API Center</h3>
            {data.auditLogs.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">لا توجد سجلات تدقيق بعد.</p>
            ) : (
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="pb-2">العملية</th>
                    <th className="pb-2">الفاعل</th>
                    <th className="pb-2">التفاصيل</th>
                    <th className="pb-2">التوقيت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-slate-300">
                  {data.auditLogs.slice(0, 25).map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 font-mono text-sky-300">{log.action}</td>
                      <td className="py-2 font-mono text-[11px]" dir="ltr">
                        {log.actorEmail || '—'}
                      </td>
                      <td className="py-2 text-slate-300">{log.details}</td>
                      <td className="py-2 text-slate-500">
                        {new Date(log.createdAt).toLocaleString('ar-IQ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
