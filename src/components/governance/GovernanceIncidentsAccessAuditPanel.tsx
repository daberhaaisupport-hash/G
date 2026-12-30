import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  Bell,
  CheckCircle2,
  GraduationCap,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import type {
  GovernanceIncidentRow,
  GovernanceSnapshot,
  GovernanceStaffAccountRow,
  GovernanceTrainingModuleRow,
} from './types';

interface PanelCommonProps {
  snapshot: GovernanceSnapshot;
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

const SEVERITY_STYLE: Record<string, { label: string; color: string }> = {
  low: { label: 'منخفضة', color: 'text-slate-300' },
  medium: { label: 'متوسطة', color: 'text-amber-300' },
  high: { label: 'عالية', color: 'text-orange-400' },
  critical: { label: 'حرجة', color: 'text-rose-400 font-bold' },
};

const INCIDENT_STATUS_AR: Record<string, string> = {
  open: 'مفتوح',
  triaging: 'قيد الفرز',
  investigating: 'قيد التحقيق',
  mitigated: 'تم الاحتواء',
  resolved: 'تم الحل',
  closed: 'مغلق',
};

const INCIDENT_CATEGORY_AR: Record<string, string> = {
  hallucination: 'معلومة خاطئة / هلوسة',
  harmful_output: 'مخرجات ضارة',
  bias_fairness: 'تحيز أو عدم عدالة',
  privacy_leak: 'خصوصية / تسرب بيانات',
  security_abuse: 'إساءة أمنية',
  other: 'أخرى',
};

// ============================================================================
// 1. AI INCIDENT MANAGEMENT PANEL (Domains 7 & 12)
// ============================================================================

export function GovernanceIncidentsPanel({
  snapshot,
  apiFetch,
  onRefresh,
  onNotify,
  onError,
}: PanelCommonProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [category, setCategory] = useState<
    'hallucination' | 'harmful_output' | 'bias_fairness' | 'privacy_leak' | 'security_abuse' | 'other'
  >('harmful_output');
  const [severity, setSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('high');
  const [providerKey, setProviderKey] = useState(snapshot.providers[0]?.providerKey || 'gemini');
  const [modelId, setModelId] = useState('');
  const [summaryAr, setSummaryAr] = useState('');
  const [creating, setCreating] = useState(false);

  const [selected, setSelected] = useState<GovernanceIncidentRow | null>(null);
  const [nextStatus, setNextStatus] = useState<GovernanceIncidentRow['status']>('investigating');
  const [correctiveActionAr, setCorrectiveActionAr] = useState('');
  const [haltProviderNow, setHaltProviderNow] = useState(false);
  const [notifyMessage, setNotifyMessage] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  const openManage = (inc: GovernanceIncidentRow) => {
    setSelected(inc);
    setNextStatus(inc.status);
    setCorrectiveActionAr(inc.correctiveActionAr || '');
    setHaltProviderNow(false);
    setNotifyMessage(
      `تمت مراجعة بلاغكم المرجعي (${inc.incidentCode}) واتخاذ الإجراءات التصحيحية اللازمة في DABERHA AI.`
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await apiFetch('/api/governance/admin/incidents', {
        method: 'POST',
        body: JSON.stringify({
          category,
          severity,
          providerKey: providerKey || null,
          modelId: modelId.trim() || null,
          summaryAr,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر تسجيل الحادث.');
      } else {
        onNotify(`تم تسجيل الحادث برقم مرجعي ${data.incident?.incidentCode}.`);
        setShowCreate(false);
        setSummaryAr('');
        setModelId('');
        await onRefresh();
      }
    } catch {
      onError('خطأ في الاتصال أثناء تسجيل الحادث.');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setBusyId(selected.id);
    try {
      const res = await apiFetch(`/api/governance/admin/incidents/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          correctiveActionAr: correctiveActionAr.trim() || undefined,
          haltProviderNow,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر تحديث الحادث.');
      } else {
        onNotify(
          haltProviderNow
            ? `تم تحديث الحادث (${selected.incidentCode}) وتفعيل الإيقاف الطارئ (Kill-Switch) للمزود فوراً.`
            : `تم تحديث حالة الحادث (${selected.incidentCode}) إلى ${INCIDENT_STATUS_AR[nextStatus]}.`
        );
        setSelected(null);
        await onRefresh();
      }
    } catch {
      onError('خطأ في الاتصال أثناء تحديث الحادث.');
    } finally {
      setBusyId(null);
    }
  };

  const handleNotifyReporter = async () => {
    if (!selected) return;
    setBusyId(selected.id);
    try {
      const res = await apiFetch(`/api/governance/admin/incidents/${selected.id}/notify`, {
        method: 'POST',
        body: JSON.stringify({ messageAr: notifyMessage }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر إرسال إخطار المبلّغ.');
      } else {
        onNotify(`تم إرسال إخطار رسمي للمبلّغ وتوثيقه في الحادث (${selected.incidentCode}).`);
        setSelected(null);
        await onRefresh();
      }
    } catch {
      onError('خطأ في الاتصال أثناء إرسال الإخطار.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <AlertOctagon className="w-5 h-5 text-rose-400" />
            <span>إدارة حوادث الذكاء الاصطناعي والاستجابة الطارئة (AI Incident Management)</span>
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            استقبال بلاغات المستخدمين والإدارة، تفعيل الإيقاف الطارئ للمزود (Kill-Switch)، توثيق المعالجة، وإخطار المبلّغين.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 font-semibold text-xs"
        >
          <Plus className="w-4 h-4" />
          <span>{showCreate ? 'إغلاق النموذج' : 'فتح حادث ذكاء اصطناعي جديد'}</span>
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl bg-[#0d1424] border border-rose-500/30 p-5 space-y-4 text-xs"
        >
          <h4 className="font-semibold text-sm text-white">تسجيل حادث ذكاء اصطناعي داخلي</h4>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <label className="block space-y-1">
              <span className="text-slate-300">التصنيف</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as typeof category)}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              >
                {Object.entries(INCIDENT_CATEGORY_AR).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">الشدة</span>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as typeof severity)}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              >
                <option value="low">منخفضة</option>
                <option value="medium">متوسطة</option>
                <option value="high">عالية</option>
                <option value="critical">حرجة</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">المزود المتأثر</span>
              <select
                value={providerKey}
                onChange={(e) => setProviderKey(e.target.value)}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              >
                <option value="">— غير محدد —</option>
                {snapshot.providers.map((p) => (
                  <option key={p.providerKey} value={p.providerKey}>
                    {p.displayName} ({p.providerKey})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">النموذج (اختياري)</span>
              <input
                type="text"
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                placeholder="gemini-2.5-flash"
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-slate-300">وصف الحادث (10 أحرف على الأقل — يتم إخفاء أي أسرار تلقائياً)</span>
            <textarea
              rows={3}
              required
              minLength={10}
              value={summaryAr}
              onChange={(e) => setSummaryAr(e.target.value)}
              className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 font-semibold disabled:opacity-50"
            >
              {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>تسجيل الحادث</span>
            </button>
          </div>
        </form>
      )}

      {/* Incident Manage Drawer */}
      {selected && (
        <div className="rounded-xl bg-[#0d1424] border border-amber-500/30 p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div>
              <h4 className="font-semibold text-sm text-white">
                معالجة الحادث: <span className="font-mono text-amber-300">{selected.incidentCode}</span>
              </h4>
              <p className="text-[11px] text-slate-400 mt-0.5">{selected.summaryAr}</p>
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="text-slate-400 hover:text-white"
            >
              إغلاق
            </button>
          </div>

          <form onSubmit={handleUpdateIncident} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-slate-300">حالة الحادث</span>
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as GovernanceIncidentRow['status'])}
                  className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
                >
                  {Object.entries(INCIDENT_STATUS_AR).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              {selected.providerKey && (
                <label className="flex items-center gap-2.5 pt-5 text-rose-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={haltProviderNow}
                    onChange={(e) => setHaltProviderNow(e.target.checked)}
                    className="rounded border-rose-400/40 bg-[#090e1a]"
                  />
                  <span>
                    تفعيل الإيقاف الطارئ (Kill-Switch) للمزود{' '}
                    <strong className="font-mono">{selected.providerKey}</strong> فوراً
                  </span>
                </label>
              )}
            </div>

            <label className="block space-y-1">
              <span className="text-slate-300">الإجراء التصحيحي المتخذ</span>
              <textarea
                rows={2}
                value={correctiveActionAr}
                onChange={(e) => setCorrectiveActionAr(e.target.value)}
                placeholder="وثّق السبب الجذري وما تم اتخاذه لمنع التكرار..."
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                type="submit"
                disabled={busyId === selected.id}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold disabled:opacity-50"
              >
                {busyId === selected.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>حفظ التحديث</span>
              </button>
            </div>
          </form>

          <div className="border-t border-white/10 pt-3 space-y-2">
            <div className="text-slate-300 font-medium flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-emerald-400" />
              <span>إخطار المبلّغ ({selected.reporterEmail || 'مستخدم'})</span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={notifyMessage}
                onChange={(e) => setNotifyMessage(e.target.value)}
                className="flex-1 rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              />
              <button
                type="button"
                disabled={busyId === selected.id}
                onClick={() => void handleNotifyReporter()}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold whitespace-nowrap disabled:opacity-50"
              >
                إرسال إخطار للمبلّغ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Incidents Table */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 overflow-hidden">
        {snapshot.incidents.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            لا توجد حوادث مسجلة حالياً. أي بلاغ يرسله المستخدم من نافذة الدردشة سيظهر هنا فوراً.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400 bg-white/[0.02]">
                  <th className="px-4 py-3 font-medium">المرجع والمصدر</th>
                  <th className="px-4 py-3 font-medium">التصنيف والشدة</th>
                  <th className="px-4 py-3 font-medium">الوصف والإجراء</th>
                  <th className="px-4 py-3 font-medium">الحالة</th>
                  <th className="px-4 py-3 font-medium">إدارة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {snapshot.incidents.map((inc) => {
                  const sev = SEVERITY_STYLE[inc.severity] || { label: inc.severity, color: 'text-slate-300' };
                  return (
                    <tr key={inc.id} className="hover:bg-white/[0.02] align-top">
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold text-white">{inc.incidentCode}</div>
                        <div className="text-[11px] text-slate-400">{inc.reporterEmail || inc.source}</div>
                        {inc.providerKey && (
                          <div className="text-[10px] font-mono text-sky-300 mt-0.5">
                            {inc.providerKey} {inc.modelId ? `/ ${inc.modelId}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-slate-200">
                          {INCIDENT_CATEGORY_AR[inc.category] || inc.category}
                        </div>
                        <div className={`text-[11px] mt-0.5 ${sev.color}`}>{sev.label}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-300 max-w-md">
                        <p className="leading-relaxed">{inc.summaryAr}</p>
                        {inc.correctiveActionAr && (
                          <p className="text-[11px] text-emerald-300 mt-1">
                            المعالجة: {inc.correctiveActionAr}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-white font-medium">
                          {INCIDENT_STATUS_AR[inc.status] || inc.status}
                        </div>
                        {inc.modelHalted && (
                          <div className="text-[10px] text-rose-400 mt-0.5">تم تفعيل Kill-Switch</div>
                        )}
                        {inc.userNotified && (
                          <div className="text-[10px] text-emerald-400 mt-0.5">تم إخطار المبلّغ</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => openManage(inc)}
                          className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
                        >
                          معالجة
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 2. SECURITY & ACCESS CONTROL PANEL (Domain 9)
// ============================================================================

export function GovernanceAccessControlPanel({
  snapshot,
  apiFetch,
  onRefresh,
  onNotify,
  onError,
}: PanelCommonProps) {
  const [reviewTarget, setReviewTarget] = useState<GovernanceStaffAccountRow | null>(null);
  const [decision, setDecision] = useState<'approved' | 'downgraded' | 'revoked' | 'needs_mfa'>('approved');
  const [sharedKeyFlag, setSharedKeyFlag] = useState(false);
  const [notesAr, setNotesAr] = useState('');

  const [revokeTarget, setRevokeTarget] = useState<GovernanceStaffAccountRow | null>(null);
  const [revokeMode, setRevokeMode] = useState<'downgrade_admin' | 'full_offboarding'>('downgrade_admin');
  const [revokeReason, setRevokeReason] = useState('');
  const [busy, setBusy] = useState(false);

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setBusy(true);
    try {
      const res = await apiFetch('/api/governance/admin/access-control/review', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: reviewTarget.id,
          decision,
          sharedKeyFlag,
          notesAr,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر حفظ مراجعة الصلاحيات.');
      } else {
        onNotify(`تم توثيق مراجعة صلاحيات الحساب (${reviewTarget.email}).`);
        setReviewTarget(null);
        setNotesAr('');
        await onRefresh();
      }
    } catch {
      onError('خطأ في الاتصال أثناء حفظ المراجعة.');
    } finally {
      setBusy(false);
    }
  };

  const executeRevoke = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeTarget) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/governance/admin/access-control/revoke/${revokeTarget.id}`, {
        method: 'POST',
        body: JSON.stringify({
          mode: revokeMode,
          reasonAr: revokeReason,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر تنفيذ الإلغاء الفوري.');
      } else {
        onNotify(
          `تم تنفيذ الإلغاء الفوري للحساب (${revokeTarget.email}) وإبطال ${data.revokedSessions ?? 0} جلسة و${data.revokedApiKeys ?? 0} مفتاح API.`
        );
        setRevokeTarget(null);
        setRevokeReason('');
        await onRefresh();
      }
    } catch {
      onError('خطأ في الاتصال أثناء تنفيذ الإلغاء.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
          <Lock className="w-5 h-5 text-sky-400" />
          <span>التحكم بالوصول وصلاحيات الموظفين والإلغاء الفوري (RBAC & Offboarding)</span>
        </h3>
        <p className="text-xs text-slate-400 mt-1">
          مراجعة دورية لصلاحيات المدراء، منع الحسابات والمفاتيح المشتركة، والإلغاء الذري الفوري للجلسات ومفاتيح API عند إنهاء الخدمة.
        </p>
      </div>

      {/* Staff Accounts Table */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400 bg-white/[0.02]">
                <th className="px-4 py-3 font-medium">الحساب</th>
                <th className="px-4 py-3 font-medium">الدور والحالة</th>
                <th className="px-4 py-3 font-medium">التحقق (SSO / MFA)</th>
                <th className="px-4 py-3 font-medium">مفاتيح API النشطة</th>
                <th className="px-4 py-3 font-medium">إجراءات الحوكمة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {snapshot.staffAccounts.map((acc) => (
                <tr key={acc.id} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-white">{acc.displayName}</div>
                    <div className="text-[11px] font-mono text-slate-400">{acc.email}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={
                        acc.role === 'admin' ? 'text-violet-300 font-semibold' : 'text-slate-300'
                      }
                    >
                      {acc.role}
                    </span>
                    <div className={`text-[11px] ${acc.isActive ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {acc.isActive ? 'نشط' : 'موقوف'}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-300">
                    <div className="font-mono text-[11px]">{acc.ssoProvider}</div>
                    <div className="text-[11px] text-emerald-400">
                      {acc.mfaAvailable ? 'Email OTP متاح' : 'غير مفعّل'}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-slate-200">
                    <span className="inline-flex items-center gap-1">
                      <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                      {acc.activeApiKeysCount}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReviewTarget(acc);
                          setRevokeTarget(null);
                          setNotesAr('');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
                      >
                        توثيق مراجعة
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRevokeTarget(acc);
                          setReviewTarget(null);
                          setRevokeReason('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>إلغاء فوري</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Review Form */}
      {reviewTarget && (
        <form
          onSubmit={submitReview}
          className="rounded-xl bg-[#0d1424] border border-sky-500/30 p-5 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between">
            <h4 className="font-semibold text-sm text-white">
              توثيق مراجعة وصول دورية للحساب: <span className="font-mono">{reviewTarget.email}</span>
            </h4>
            <button
              type="button"
              onClick={() => setReviewTarget(null)}
              className="text-slate-400 hover:text-white"
            >
              إغلاق
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-slate-300">قرار المراجعة</span>
              <select
                value={decision}
                onChange={(e) => setDecision(e.target.value as typeof decision)}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              >
                <option value="approved">موافق عليه وفق مبدأ أقل صلاحية (approved)</option>
                <option value="needs_mfa">يتطلب تعزيز التحقق الثنائي (needs_mfa)</option>
                <option value="downgraded">يوصى بتخفيض الصلاحية (downgraded)</option>
                <option value="revoked">تم الإلغاء (revoked)</option>
              </select>
            </label>
            <label className="flex items-center gap-2 pt-5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={sharedKeyFlag}
                onChange={(e) => setSharedKeyFlag(e.target.checked)}
                className="rounded border-white/20 bg-[#090e1a]"
              />
              <span>تم رصد مؤشر مشاركة مفتاح أو حساب (يتطلب تدوير فوري)</span>
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-slate-300">ملاحظات المراجع</span>
            <input
              type="text"
              required
              minLength={4}
              value={notesAr}
              onChange={(e) => setNotesAr(e.target.value)}
              placeholder="مثال: الصلاحية متوافقة مع مهام إدارة المنصة ولا توجد مفاتيح مشتركة"
              className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>حفظ المراجعة</span>
            </button>
          </div>
        </form>
      )}

      {/* Revoke Form */}
      {revokeTarget && (
        <form
          onSubmit={executeRevoke}
          className="rounded-xl bg-[#0d1424] border border-rose-500/40 p-5 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between">
            <h4 className="font-semibold text-sm text-rose-300">
              إلغاء فوري للصلاحيات والجلسات (Offboarding):{' '}
              <span className="font-mono">{revokeTarget.email}</span>
            </h4>
            <button
              type="button"
              onClick={() => setRevokeTarget(null)}
              className="text-slate-400 hover:text-white"
            >
              إغلاق
            </button>
          </div>
          <p className="text-slate-300">
            سيتم حذف جميع جلسات الدخول النشطة وإبطال جميع مفاتيح API فوراً وتسجيل الإجراء في سجل التدقيق المحمي بالتوقيع التشفيري. (يمنع النظام تعطيل حسابك الحالي حمايةً من القفل الذاتي).
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-slate-300">نوع الإجراء</span>
              <select
                value={revokeMode}
                onChange={(e) => setRevokeMode(e.target.value as typeof revokeMode)}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              >
                <option value="downgrade_admin">سحب صلاحية Admin + إبطال الجلسات والمفاتيح</option>
                <option value="full_offboarding">إنهاء خدمة كامل (تعطيل الحساب + سحب الصلاحية + إبطال الكل)</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">سبب الإلغاء الموثّق (5 أحرف على الأقل)</span>
              <input
                type="text"
                required
                minLength={5}
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="مثال: انتهاء المهام الإدارية للموظف"
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRevokeTarget(null)}
              className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 font-semibold"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>تأكيد التنفيذ الفوري</span>
            </button>
          </div>
        </form>
      )}

      {/* Past Access Reviews */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 text-xs font-semibold text-white">
          سجل مراجعات الصلاحيات الموثّقة ({snapshot.accessReviews.length})
        </div>
        {snapshot.accessReviews.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            لم تُسجل مراجعات وصول دورية بعد. استخدم زر «توثيق مراجعة» أعلاه لإثبات المراجعة الفعلية.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400 bg-white/[0.02]">
                  <th className="px-4 py-2.5 font-medium">الحساب</th>
                  <th className="px-4 py-2.5 font-medium">القرار</th>
                  <th className="px-4 py-2.5 font-medium">المراجع</th>
                  <th className="px-4 py-2.5 font-medium">الملاحظات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {snapshot.accessReviews.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-mono text-white">
                      {r.targetEmail} <span className="text-slate-500">({r.roleAtReview})</span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-sky-300">{r.decision}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-400">{r.reviewerEmail}</td>
                    <td className="px-4 py-2.5 text-slate-300">{r.notesAr || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 3. STAFF TRAINING RECORDS & GRADED QUIZ ENGINE (Domain 6)
// ============================================================================

export function GovernanceTrainingPanel({
  snapshot,
  apiFetch,
  onRefresh,
  onNotify,
  onError,
}: PanelCommonProps) {
  const [activeModule, setActiveModule] = useState<GovernanceTrainingModuleRow | null>(null);
  const [participantName, setParticipantName] = useState('');
  const [participantEmail, setParticipantEmail] = useState('');
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitting, setSubmitting] = useState(false);

  const openModule = (m: GovernanceTrainingModuleRow) => {
    setActiveModule(m);
    setAnswers({});
  };

  const submitQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModule) return;
    const orderedAnswers = activeModule.quizQuestions.map((_, idx) => answers[idx] ?? -1);
    if (orderedAnswers.some((a) => a < 0)) {
      onError('يرجى الإجابة على جميع أسئلة الاختبار قبل الإرسال.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/governance/admin/training/submit-quiz', {
        method: 'POST',
        body: JSON.stringify({
          moduleId: activeModule.id,
          participantName,
          participantEmail,
          answers: orderedAnswers,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر تصحيح الاختبار التدريبي.');
      } else {
        const r = data.result;
        if (r?.passed) {
          onNotify(
            `نجاح فعلي (${r.scorePercent}% — ${r.correctCount}/${r.totalQuestions}): تم توثيق إتمام التدريب (${activeModule.titleAr}) للمشارك ${participantName}.`
          );
        } else {
          onError(
            `لم يجتز الاختبار (${r?.scorePercent ?? 0}% — الحد الأدنى ${activeModule.passingScorePercent}%). تم تسجيل المحاولة بشفافية ويمكن الإعادة بعد مراجعة الدليل.`
          );
        }
        setActiveModule(null);
        await onRefresh();
      }
    } catch {
      onError('خطأ في الاتصال أثناء إرسال الاختبار.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
          <GraduationCap className="w-5 h-5 text-sky-400" />
          <span>سجل التدريب والتوعية الداخلية للموظفين (Staff AI Training & Quizzes)</span>
        </h3>
        <p className="text-xs text-slate-400 mt-1">
          يبدأ السجل بصفر إتمامات بصدق تام. لا تُسجّل حالة «مكتمل» إلا بعد اجتياز اختبار فعلي مُصحَّح على الخادم بنسبة 80% فأكثر.
        </p>
      </div>

      {/* Modules List */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 divide-y divide-white/10">
        {snapshot.trainingModules.map((mod) => (
          <div key={mod.id} className="p-4 flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <div className="font-semibold text-sm text-white">{mod.titleAr}</div>
              <div className="text-[11px] font-mono text-slate-400">
                {mod.moduleKey} · عدد الأسئلة: {mod.quizQuestions.length} · درجة النجاح: {mod.passingScorePercent}%
              </div>
              <p className="text-xs text-slate-300 leading-relaxed pt-1">{mod.guideContentAr}</p>
            </div>
            <button
              type="button"
              onClick={() => openModule(mod)}
              className="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs shrink-0"
            >
              بدء الاختبار الفعلي
            </button>
          </div>
        ))}
      </div>

      {/* Active Quiz Form */}
      {activeModule && (
        <form
          onSubmit={submitQuiz}
          className="rounded-xl bg-[#0d1424] border border-sky-500/35 p-5 space-y-5 text-xs"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div>
              <h4 className="font-semibold text-sm text-white">اختبار: {activeModule.titleAr}</h4>
              <p className="text-[11px] text-slate-400">
                درجة الاجتياز المطلوبة: {activeModule.passingScorePercent}%
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveModule(null)}
              className="text-slate-400 hover:text-white"
            >
              إغلاق
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-slate-300">اسم الموظف / المشارك</span>
              <input
                type="text"
                required
                minLength={2}
                value={participantName}
                onChange={(e) => setParticipantName(e.target.value)}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">البريد الإلكتروني للمشارك</span>
              <input
                type="email"
                required
                value={participantEmail}
                onChange={(e) => setParticipantEmail(e.target.value)}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>
          </div>

          <div className="space-y-4">
            {activeModule.quizQuestions.map((q, qIdx) => (
              <fieldset key={q.id} className="space-y-2 border-t border-white/10 pt-3">
                <legend className="font-medium text-white text-xs">
                  {qIdx + 1}. {q.questionAr}
                </legend>
                <div className="space-y-1.5">
                  {q.optionsAr.map((opt, oIdx) => (
                    <label
                      key={oIdx}
                      className="flex items-center gap-2 text-slate-300 hover:text-white cursor-pointer"
                    >
                      <input
                        type="radio"
                        name={`q_${qIdx}`}
                        checked={answers[qIdx] === oIdx}
                        onChange={() => setAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                      />
                      <span>{opt}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setActiveModule(null)}
              className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>إرسال وتصحيح الإجابات</span>
            </button>
          </div>
        </form>
      )}

      {/* Real Completion Records */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 text-xs font-semibold text-white">
          سجل محاولات وإتمامات التدريب الفعلية ({snapshot.trainingRecords.length})
        </div>
        {snapshot.trainingRecords.length === 0 ? (
          <div className="p-8 text-center space-y-1.5 text-xs">
            <ShieldAlert className="w-6 h-6 text-amber-400 mx-auto" />
            <div className="text-white font-semibold">لا توجد إتمامات تدريب مسجلة حتى الآن (0)</div>
            <p className="text-slate-400">
              يظل مجال التدريب في حالة «مطبّق جزئياً» حتى يجتاز موظف حقيقي الوحدات التدريبية فعلياً.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400 bg-white/[0.02]">
                  <th className="px-4 py-2.5 font-medium">المشارك</th>
                  <th className="px-4 py-2.5 font-medium">الوحدة</th>
                  <th className="px-4 py-2.5 font-medium">الدرجة</th>
                  <th className="px-4 py-2.5 font-medium">النتيجة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {snapshot.trainingRecords.map((rec) => {
                  const mod = snapshot.trainingModules.find((m) => m.id === rec.moduleId);
                  return (
                    <tr key={rec.id}>
                      <td className="px-4 py-2.5">
                        <div className="text-white font-medium">{rec.participantName}</div>
                        <div className="text-[11px] font-mono text-slate-400">{rec.participantEmail}</div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-300">{mod?.titleAr || `#${rec.moduleId}`}</td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-white">
                        {rec.quizScorePercent ?? 0}%
                      </td>
                      <td className="px-4 py-2.5">
                        {rec.passed ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            مكتمل (PASS)
                          </span>
                        ) : (
                          <span className="text-rose-400 font-semibold">لم يجتز (FAIL)</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 4. TAMPER-EVIDENT AI AUDIT LOGS PANEL (Domain 11)
// ============================================================================

export function GovernanceAuditLogsPanel({
  snapshot,
  apiFetch,
  onRefresh,
  onNotify,
  onError,
}: PanelCommonProps) {
  const [filterCat, setFilterCat] = useState<string>('all');
  const [verifying, setVerifying] = useState(false);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const row of snapshot.auditLogs) set.add(row.eventCategory);
    return ['all', ...Array.from(set)];
  }, [snapshot.auditLogs]);

  const filtered = useMemo(
    () =>
      filterCat === 'all'
        ? snapshot.auditLogs
        : snapshot.auditLogs.filter((row) => row.eventCategory === filterCat),
    [snapshot.auditLogs, filterCat]
  );

  const verifyChainNow = async () => {
    setVerifying(true);
    try {
      const res = await apiFetch('/api/governance/admin/audit-logs/verify');
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر التحقق من السلسلة.');
      } else if (data.valid) {
        onNotify(
          `سلسلة التدقيق التشفيرية (HMAC-SHA256) سليمة 100% — تم التحقق من ${data.checkedCount} سجل دون أي تلاعب.`
        );
        await onRefresh();
      } else {
        onError(
          `تحذير أمني: تم اكتشاف كسر في سلسلة التجزئة عند التسلسل #${data.brokenAtSequence} (${data.reason || 'mismatch'}).`
        );
      }
    } catch {
      onError('خطأ في الاتصال أثناء التحقق التشفيري.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <ScrollText className="w-5 h-5 text-sky-400" />
            <span>سجل تدقيق أنشطة الذكاء الاصطناعي المقاوم للتلاعب (Tamper-Evident Audit Logs)</span>
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            يُوثّق كل حدث بسلسلة توقيع تشفيرية HMAC-SHA256 مترابطة دون تخزين محتوى محادثات المستخدمين أو أسرارهم (no_prompt_content_stored).
          </p>
        </div>
        <button
          type="button"
          disabled={verifying}
          onClick={() => void verifyChainNow()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
        >
          {verifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
          <span>التحقق التشفيري من سلامة السلسلة</span>
        </button>
      </div>

      {/* Chain Integrity Summary Strip */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-2.5">
          {snapshot.chainHealth.valid ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          ) : (
            <AlertOctagon className="w-5 h-5 text-rose-400 shrink-0" />
          )}
          <div>
            <div className="font-semibold text-white">
              {snapshot.chainHealth.valid
                ? 'سلسلة التوقيع التشفيري سليمة ومترابطة (Valid Hash Chain)'
                : `كسر في السلسلة عند التسلسل #${snapshot.chainHealth.brokenAtSequence}`}
            </div>
            <div className="text-[11px] text-slate-400 font-mono tabular-nums">
              السجلات المفحوصة: {snapshot.chainHealth.checkedCount} · سياسة الخصوصية: no_prompt_content_stored
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilterCat(cat)}
              className={`px-2.5 py-1 rounded-lg font-mono text-[11px] border transition-colors ${
                filterCat === cat
                  ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Audit Table */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400 bg-white/[0.02]">
                <th className="px-3 py-3 font-medium">#</th>
                <th className="px-3 py-3 font-medium">الفئة والإجراء</th>
                <th className="px-3 py-3 font-medium">المستخدم / المزود</th>
                <th className="px-3 py-3 font-medium">الغرض والنتيجة</th>
                <th className="px-3 py-3 font-medium">الخصوصية / DLP</th>
                <th className="px-3 py-3 font-medium">توقيع السلسلة (HMAC)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {filtered.map((row) => (
                <tr key={row.id} className="hover:bg-white/[0.02] align-top">
                  <td className="px-3 py-2.5 font-mono tabular-nums text-slate-400">
                    #{row.sequenceNumber}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-mono text-white font-medium">{row.action}</div>
                    <div className="text-[11px] font-mono text-sky-300">{row.eventCategory}</div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-slate-300">
                    <div>{row.actorEmail || 'system'}</div>
                    {row.providerKey && (
                      <div className="text-slate-500">
                        {row.providerKey} {row.modelId ? `/ ${row.modelId}` : ''}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="text-slate-300 font-mono text-[11px]">{row.toolPurpose || '—'}</div>
                    <div
                      className={`text-[11px] font-mono ${
                        row.outcomeStatus === 'blocked' || row.outcomeStatus === 'failed'
                          ? 'text-rose-400'
                          : 'text-emerald-400'
                      }`}
                    >
                      {row.outcomeStatus}
                      {row.latencyMs > 0 ? ` (${row.latencyMs}ms)` : ''}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[10px] text-slate-400">
                    <div>{row.privacyNotice}</div>
                    {row.dlpRedactionsCount > 0 && (
                      <div className="text-amber-300">DLP redactions: {row.dlpRedactionsCount}</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[10px] text-slate-400">
                    <div>{row.entryHash.slice(0, 18)}…</div>
                    <div className="text-slate-600">{new Date(row.createdAt).toLocaleString('ar-IQ')}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
