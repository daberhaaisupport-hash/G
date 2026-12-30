import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  PlayCircle,
  Plus,
  Scale,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type { GovernanceMaturityLevel } from '../../utils/aiGovernanceLogic';
import {
  LEGAL_STATUS_LABELS,
  MATURITY_LABELS,
  type GovernanceComplianceRow,
  type GovernanceDomainRow,
  type GovernanceSnapshot,
} from './types';

interface PanelCommonProps {
  snapshot: GovernanceSnapshot;
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

export function GovernanceDashboardPanel({
  snapshot,
  apiFetch,
  onRefresh,
  onNotify,
  onError,
}: PanelCommonProps) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [editingDomain, setEditingDomain] = useState<GovernanceDomainRow | null>(null);
  const [editLevel, setEditLevel] = useState<GovernanceMaturityLevel>('partially_implemented');
  const [editSignedOff, setEditSignedOff] = useState(false);
  const [editOpenGaps, setEditOpenGaps] = useState(0);
  const [editGapsText, setEditGapsText] = useState('');

  const { maturityReport, liveCounters, chainHealth } = snapshot;

  const runSingleVerification = async (domainKey: string) => {
    setBusyKey(domainKey);
    try {
      const res = await apiFetch(`/api/governance/admin/domains/${domainKey}/verify`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر تنفيذ التحقق.');
      } else {
        onNotify(
          `نتيجة فحص المجال (${domainKey}): ${data.status === 'passed' ? 'PASS — اجتاز جميع الاختبارات' : 'FAIL — توجد نواقص متبقية لم تُغلق بعد'}`
        );
        await onRefresh();
      }
    } catch {
      onError('خطأ في الاتصال أثناء تشغيل الفحص.');
    } finally {
      setBusyKey(null);
    }
  };

  const runAllVerifications = async () => {
    setBusyKey('all');
    try {
      const res = await apiFetch('/api/governance/admin/domains/verify-all', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر تنفيذ الفحص الشامل.');
      } else {
        const passed = (data.results || []).filter((r: { status: string }) => r.status === 'passed').length;
        onNotify(`اكتمل الفحص الشامل للمجالات الـ12: اجتاز ${passed} من 12 مجالاً الاختبار الآلي المباشر.`);
        await onRefresh();
      }
    } catch {
      onError('حدث خطأ أثناء الفحص الشامل.');
    } finally {
      setBusyKey(null);
    }
  };

  const openEditor = (d: GovernanceDomainRow) => {
    setEditingDomain(d);
    setEditLevel(d.maturityLevel);
    setEditSignedOff(d.ownerSignedOff);
    setEditOpenGaps(d.openGapsCount);
    setEditGapsText(d.gapsSummaryAr);
  };

  const saveDomainUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDomain) return;
    setBusyKey(editingDomain.domainKey);
    try {
      const res = await apiFetch(`/api/governance/admin/domains/${editingDomain.domainKey}`, {
        method: 'PATCH',
        body: JSON.stringify({
          maturityLevel: editLevel,
          ownerSignedOff: editSignedOff,
          openGapsCount: Number(editOpenGaps),
          gapsSummaryAr: editGapsText,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'رفض النظام تغيير الحالة لعدم استيفاء شروط التحقق.');
      } else {
        onNotify(`تم تحديث حالة المجال #${editingDomain.domainOrder} بنجاح.`);
        setEditingDomain(null);
        await onRefresh();
      }
    } catch {
      onError('تعذّر حفظ تحديث المجال.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Single Primary Action */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h2 className="text-lg font-bold text-white">لوحة نضج حوكمة الذكاء الاصطناعي (12 مجالاً)</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            تقييم حقيقي مرتبط بقاعدة البيانات · لا يُسمح بالتحول إلى Verified إلا بعد دليل فعلي واختبار ناجح وموافقة المسؤول
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runAllVerifications()}
          disabled={busyKey !== null}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          {busyKey === 'all' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <PlayCircle className="w-3.5 h-3.5" />
          )}
          <span>تشغيل فحص التحقق للمجالات الـ12</span>
        </button>
      </div>

      {/* KPI Summary Grid (Clean single-elevation flat containers, tabular numerals) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-xl bg-[#0d1424] border border-white/10 p-4 space-y-1">
          <div className="text-xs text-slate-400">نسبة التقدم الموزونة</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-sky-300">
            {maturityReport.progressPercent}%
          </div>
          <div className="text-[11px] text-slate-500">
            المُتحقَّق منه بالكامل: <span className="font-mono">{maturityReport.strictVerifiedPercent}%</span>
          </div>
        </div>

        <div className="rounded-xl bg-[#0d1424] border border-white/10 p-4 space-y-1">
          <div className="text-xs text-slate-400">مكتملة / مطبّقة فعلياً</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
            {maturityReport.completedCount} / {maturityReport.totalDomains}
          </div>
          <div className="text-[11px] text-slate-500">
            Verified: {maturityReport.verifiedCount} · Implemented: {maturityReport.implementedCount}
          </div>
        </div>

        <div className="rounded-xl bg-[#0d1424] border border-white/10 p-4 space-y-1">
          <div className="text-xs text-slate-400">جزئية / غير مطبّقة</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-300">
            {maturityReport.partiallyImplementedCount} / {maturityReport.notImplementedCount}
          </div>
          <div className="text-[11px] text-slate-500">
            النواقص المفتوحة: <span className="font-mono">{maturityReport.totalOpenGaps}</span>
          </div>
        </div>

        <div className="rounded-xl bg-[#0d1424] border border-white/10 p-4 space-y-1">
          <div className="text-xs text-slate-400">الأدلة وسلامة التدقيق</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-white">
            {maturityReport.totalEvidenceCount}
          </div>
          <div className={`text-[11px] ${chainHealth.valid ? 'text-emerald-400' : 'text-rose-400'}`}>
            سلسلة التدقيق: {chainHealth.valid ? `سليمة (${chainHealth.checkedCount})` : 'تحتاج فحصاً'}
          </div>
        </div>

        <div className="rounded-xl bg-[#0d1424] border border-white/10 p-4 space-y-1 col-span-2 lg:col-span-1">
          <div className="text-xs text-slate-400">الحوادث والمزودون الموقوفون</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-white">
            {liveCounters.openIncidentsCount}
          </div>
          <div className="text-[11px] text-slate-500">
            مزودون موقوفون: {liveCounters.haltedProvidersCount} · تدريب مكتمل: {liveCounters.completedTrainingCount}
          </div>
        </div>
      </div>

      {/* 12 Domains Institutional Matrix Table */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">مصفوفة المجالات الـ12 وحالة الأدلة والاختبارات</h3>
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            PASS: {maturityReport.passedTestsCount} · FAIL: {maturityReport.failedTestsCount} · NOT TESTED:{' '}
            {maturityReport.notTestedCount}
          </span>
        </div>

        <div className="divide-y divide-white/[0.06]">
          {snapshot.domains.map((d) => {
            const mat = MATURITY_LABELS[d.maturityLevel] || MATURITY_LABELS.partially_implemented;
            return (
              <div key={d.domainKey} className="p-4 space-y-2.5 hover:bg-white/[0.02] transition-colors">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
                      <span className="font-mono text-xs text-slate-400">
                        {String(d.domainOrder).padStart(2, '0')}.
                      </span>
                      <span>{d.titleAr}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className={`font-semibold ${mat.textClass}`}>{mat.ar}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        الاختبار:{' '}
                        <strong
                          className={`font-mono ${
                            d.latestTestStatus === 'passed'
                              ? 'text-emerald-400'
                              : d.latestTestStatus === 'failed'
                                ? 'text-rose-400'
                                : 'text-slate-300'
                          }`}
                        >
                          {d.latestTestStatus === 'passed'
                            ? 'PASS'
                            : d.latestTestStatus === 'failed'
                              ? 'FAIL'
                              : 'NOT TESTED'}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">أدلة: {d.evidenceCount}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">نواقص مفتوحة: {d.openGapsCount}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        توقيع المسؤول:{' '}
                        {d.ownerSignedOff ? (
                          <strong className="text-emerald-400">موقّع ({d.signedOffByEmail})</strong>
                        ) : (
                          <span className="text-slate-400">غير موقّع</span>
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void runSingleVerification(d.domainKey)}
                      disabled={busyKey !== null}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 border border-white/10 text-xs text-sky-200 whitespace-nowrap inline-flex items-center gap-1.5"
                    >
                      {busyKey === d.domainKey ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ClipboardCheck className="w-3.5 h-3.5" />
                      )}
                      <span>فحص فعلي</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditor(d)}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 border border-white/10 text-xs text-slate-200 whitespace-nowrap"
                    >
                      تحديث واعتماد
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs leading-6">
                  <div className="text-slate-300">
                    <span className="text-slate-500">الوضع الحالي: </span>
                    {d.currentStateAr}
                  </div>
                  <div className="text-amber-200/90">
                    <span className="text-slate-500">النواقص المتبقية: </span>
                    {d.gapsSummaryAr}
                  </div>
                </div>

                {d.latestTestSummaryAr && (
                  <div className="text-[11px] font-mono text-slate-400 bg-slate-950/60 border border-white/[0.06] rounded-lg px-3 py-2 break-words">
                    {d.latestTestSummaryAr}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Inline Gated Maturity Update Modal */}
      {editingDomain && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="تحديث نضج مجال الحوكمة"
        >
          <form
            onSubmit={saveDomainUpdate}
            className="w-full max-w-lg rounded-2xl bg-[#0e1526] border border-white/15 p-5 space-y-4"
          >
            <h3 className="text-base font-bold text-white">
              تحديث المجال {editingDomain.domainOrder}: {editingDomain.titleAr}
            </h3>
            <p className="text-xs text-slate-400 leading-5">
              قاعدة صارمة: يرفض الخادم التحويل إلى Verified &amp; Continuously Monitored ما لم يكن
              الاختبار الفعلي PASS والنواقص المفتوحة = 0 وتوقيع المسؤول مفعّلاً.
            </p>

            <div className="space-y-1.5">
              <label className="block text-xs text-slate-300">مستوى النضج المستهدف</label>
              <select
                value={editLevel}
                onChange={(e) => setEditLevel(e.target.value as GovernanceMaturityLevel)}
                className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-sm text-white"
              >
                <option value="not_implemented">Not Implemented — غير مطبّق</option>
                <option value="partially_implemented">Partially Implemented — مطبّق جزئياً</option>
                <option value="implemented">Implemented — مطبّق فعلياً</option>
                <option value="verified_monitored">Verified &amp; Continuously Monitored — مُتحقَّق منه</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs text-slate-300">عدد النواقص الحرجة المفتوحة</label>
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={editOpenGaps}
                  onChange={(e) => setEditOpenGaps(Number(e.target.value))}
                  className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-sm text-white font-mono"
                />
              </div>
              <label className="flex items-center gap-2 pt-6 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editSignedOff}
                  onChange={(e) => setEditSignedOff(e.target.checked)}
                  className="rounded border-white/20"
                />
                <span>توقيع وموافقة المسؤول المختص</span>
              </label>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs text-slate-300">ملخص النواقص المتبقية أو ملاحظات الاعتماد</label>
              <textarea
                rows={3}
                value={editGapsText}
                onChange={(e) => setEditGapsText(e.target.value)}
                className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-sm text-white"
                required
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingDomain(null)}
                className="px-4 py-2 rounded-xl neon-btn-glass text-xs text-slate-300"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busyKey !== null}
                className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold"
              >
                حفظ التحديث الموثّق
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// AI RISK MANAGEMENT + DOMAIN 1 ACCOUNTABILITY ROLES
// ============================================================================

export function GovernanceRisksAndRolesPanel({
  snapshot,
  apiFetch,
  onRefresh,
  onNotify,
  onError,
}: PanelCommonProps) {
  const [titleAr, setTitleAr] = useState('');
  const [assigneeName, setAssigneeName] = useState('');
  const [assigneeEmail, setAssigneeEmail] = useState('');
  const [responsibilitiesAr, setResponsibilitiesAr] = useState('');
  const [slaHours, setSlaHours] = useState(24);
  const [saving, setSaving] = useState(false);

  const highRiskProviders = snapshot.providers.filter(
    (p) => p.riskLevel === 'high' || p.riskLevel === 'critical' || p.isHalted
  );
  const criticalIncidents = snapshot.incidents.filter(
    (i) => (i.severity === 'high' || i.severity === 'critical') && !['resolved', 'closed'].includes(i.status)
  );

  const addRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch('/api/governance/admin/roles', {
        method: 'POST',
        body: JSON.stringify({
          titleAr,
          assigneeName,
          assigneeEmail,
          responsibilitiesAr,
          escalationSlaHours: Number(slaHours),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر حفظ الدور.');
      } else {
        setTitleAr('');
        setAssigneeName('');
        setAssigneeEmail('');
        setResponsibilitiesAr('');
        onNotify('تمت إضافة الدور إلى سجل المسؤوليات والصلاحيات.');
        await onRefresh();
      }
    } catch {
      onError('تعذّر حفظ الدور.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-white/10 pb-4">
        <h2 className="text-lg font-bold text-white">إدارة مخاطر الذكاء الاصطناعي وسجل المسؤوليات</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          تحديد مسؤولي الحوكمة والاستجابة للحوادث مع SLA واضح ومتابعة المخاطر المفتوحة عبر المزودين والاختبارات
        </p>
      </div>

      {/* Live Risk Exposure Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="rounded-xl bg-[#0d1424] border border-white/10 p-4 space-y-1">
          <div className="text-xs text-slate-400">مزودون بمخاطر عالية أو موقوفون</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-300">
            {highRiskProviders.length}
          </div>
          <div className="text-[11px] text-slate-500">
            من أصل {snapshot.providers.length} مزودين مسجلين
          </div>
        </div>
        <div className="rounded-xl bg-[#0d1424] border border-white/10 p-4 space-y-1">
          <div className="text-xs text-slate-400">حوادث عالية/حرجة مفتوحة</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-rose-400">
            {criticalIncidents.length}
          </div>
          <div className="text-[11px] text-slate-500">تتطلب تحقيقاً وتوثيق إجراء تصحيحي</div>
        </div>
        <div className="rounded-xl bg-[#0d1424] border border-white/10 p-4 space-y-1">
          <div className="text-xs text-slate-400">اختبارات نماذج حرجة فاشلة</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-white">
            {snapshot.liveCounters.failedModelTestsCount}
          </div>
          <div className="text-[11px] text-slate-500">تمنع اعتماد النموذج المتأثر تلقائياً</div>
        </div>
      </div>

      {/* Domain 1: Accountability Roles Table */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-white">سجل المسؤوليات والصلاحيات (المجال 1)</h3>
        </div>
        <div className="divide-y divide-white/[0.06]">
          {snapshot.roles.map((r) => (
            <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-white">{r.titleAr}</div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <span>المسؤول: <strong className="text-slate-200">{r.assigneeName}</strong></span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-sky-300" dir="ltr">{r.assigneeEmail}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">SLA: {r.escalationSlaHours}h</span>
                </div>
                <p className="text-xs text-slate-300 leading-6 pt-1">{r.responsibilitiesAr}</p>
              </div>
              <span className={`text-xs font-medium shrink-0 ${r.isActive ? 'text-emerald-400' : 'text-slate-500'}`}>
                {r.isActive ? 'نشط ومعتمد' : 'غير نشط'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Add Governance Role Form */}
      <form
        onSubmit={addRole}
        className="rounded-xl bg-[#0d1424] border border-white/10 p-4 space-y-3"
      >
        <h3 className="text-sm font-semibold text-white flex items-center gap-2">
          <Plus className="w-4 h-4 text-sky-400" />
          <span>إضافة مسؤول جديد إلى سجل حوكمة الذكاء الاصطناعي</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            value={titleAr}
            onChange={(e) => setTitleAr(e.target.value)}
            placeholder="المسمى الوظيفي للدور"
            required
            className="rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            value={assigneeName}
            onChange={(e) => setAssigneeName(e.target.value)}
            placeholder="اسم المسؤول"
            required
            className="rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
          />
          <input
            type="email"
            value={assigneeEmail}
            onChange={(e) => setAssigneeEmail(e.target.value)}
            placeholder="البريد الإلكتروني الرسمي"
            required
            className="rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
          />
          <input
            type="number"
            min={1}
            max={720}
            value={slaHours}
            onChange={(e) => setSlaHours(Number(e.target.value))}
            placeholder="ساعات SLA"
            required
            className="rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white font-mono"
          />
        </div>
        <textarea
          rows={2}
          value={responsibilitiesAr}
          onChange={(e) => setResponsibilitiesAr(e.target.value)}
          placeholder="نطاق الصلاحيات والمسؤوليات الدقيقة..."
          required
          className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
        />
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold"
          >
            {saving ? 'جارٍ الحفظ...' : 'تسجيل الدور'}
          </button>
        </div>
      </form>
    </div>
  );
}

// ============================================================================
// DOMAIN 4: COMPLIANCE PROGRESS TRACKER (ZERO FABRICATED LEGAL CLAIMS)
// ============================================================================

export function GovernanceCompliancePanel({
  snapshot,
  apiFetch,
  onRefresh,
  onNotify,
  onError,
}: PanelCommonProps) {
  const [editing, setEditing] = useState<GovernanceComplianceRow | null>(null);
  const [status, setStatus] = useState<GovernanceComplianceRow['legalReviewStatus']>('in_review');
  const [evidenceNotes, setEvidenceNotes] = useState('');
  const [reviewedByName, setReviewedByName] = useState('');
  const [saving, setSaving] = useState(false);

  const openEdit = (item: GovernanceComplianceRow) => {
    setEditing(item);
    setStatus(item.legalReviewStatus);
    setEvidenceNotes(item.evidenceNotesAr || '');
    setReviewedByName(item.reviewedByName || '');
  };

  const saveCompliance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      const res = await apiFetch(`/api/governance/admin/compliance/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          legalReviewStatus: status,
          evidenceNotesAr: evidenceNotes,
          reviewedByName: reviewedByName || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر تحديث السجل القانوني.');
      } else {
        onNotify(`تم تحديث حالة الإطار (${editing.frameworkCode}) بنجاح.`);
        setEditing(null);
        await onRefresh();
      }
    } catch {
      onError('خطأ أثناء حفظ التحديث.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-white/10 pb-4">
        <h2 className="text-lg font-bold text-white">متتبع الامتثال واللوائح القانونية (المجال 4)</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          سجل صادق للالتزامات حسب الدول والأسواق المستهدفة · يمنع الخادم تسجيل (معتمد قانونياً) دون أدلة ومراجعة موثقة
        </p>
      </div>

      <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-3.5 text-xs text-amber-100 flex items-start gap-2.5 leading-6">
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <span>
          إفصاح مهني: هذا السجل أداة تتبع جاهزية داخلية ولا يمثل شهادة امتثال قانوني أو ISO ما لم
          يتم توثيق مراجعة قانونية معتمدة وإرفاق أدلتها الفعلية.
        </span>
      </div>

      <div className="rounded-xl bg-[#0d1424] border border-white/10 divide-y divide-white/[0.06]">
        {snapshot.compliance.map((c) => {
          const st = LEGAL_STATUS_LABELS[c.legalReviewStatus] || LEGAL_STATUS_LABELS.not_reviewed;
          return (
            <div key={c.id} className="p-4 space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Scale className="w-4 h-4 text-sky-400" />
                    <span className="text-sm font-semibold text-white">{c.titleAr}</span>
                    <span className="font-mono text-xs text-slate-500">{c.frameworkCode}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span>النطاق الجغرافي: {c.jurisdictionAr}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold ${st.textClass}`}>{st.ar}</span>
                    {c.reviewedByName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>المراجع: {c.reviewedByName}</span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openEdit(c)}
                  className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 border border-white/10 text-xs text-slate-200 whitespace-nowrap"
                >
                  تحديث المراجعة القانونية
                </button>
              </div>
              <p className="text-xs text-slate-300 leading-6">
                <span className="text-slate-500">الالتزامات: </span>
                {c.obligationsAr}
              </p>
              {c.evidenceNotesAr && (
                <p className="text-xs text-slate-400 leading-6">
                  <span className="text-slate-500">الأدلة والملاحظات: </span>
                  {c.evidenceNotesAr}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={saveCompliance}
            className="w-full max-w-lg rounded-2xl bg-[#0e1526] border border-white/15 p-5 space-y-4"
          >
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-sky-400" />
              <span>تحديث الإطار: {editing.titleAr}</span>
            </h3>
            <div className="space-y-1.5">
              <label className="block text-xs text-slate-300">حالة المراجعة القانونية</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as GovernanceComplianceRow['legalReviewStatus'])}
                className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-sm text-white"
              >
                <option value="not_reviewed">لم يُراجع قانونياً بعد</option>
                <option value="in_review">قيد المراجعة</option>
                <option value="documented_gap">فجوة موثقة (غير مكتمل)</option>
                <option value="counsel_approved">معتمد بمراجعة قانونية موثقة (يتطلب أدلة)</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs text-slate-300">اسم المراجع أو المستشار القانوني</label>
              <input
                type="text"
                value={reviewedByName}
                onChange={(e) => setReviewedByName(e.target.value)}
                placeholder="مثال: مكتب الاستشارات القانونية / مسؤول الامتثال"
                className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-sm text-white"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs text-slate-300">الأدلة الموثقة وملاحظات المراجعة</label>
              <textarea
                rows={4}
                value={evidenceNotes}
                onChange={(e) => setEvidenceNotes(e.target.value)}
                placeholder="وثّق رابط الاتفاقية أو رقم المراجعة القانونية أو الفجوات المتبقية..."
                className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-sm text-white"
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-xl neon-btn-glass text-xs text-slate-300"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>حفظ</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
