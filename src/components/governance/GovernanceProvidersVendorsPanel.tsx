import React, { useState } from 'react';
import {
  AlertOctagon,
  Building2,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Play,
  Plus,
  Server,
} from 'lucide-react';
import type { GovernanceProviderRow, GovernanceSnapshot } from './types';

interface Props {
  mode: 'providers' | 'vendors';
  snapshot: GovernanceSnapshot;
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

export function GovernanceProvidersVendorsPanel({
  mode,
  snapshot,
  apiFetch,
  onRefresh,
  onNotify,
  onError,
}: Props) {
  const [busyId, setBusyId] = useState<number | string | null>(null);
  const [editing, setEditing] = useState<GovernanceProviderRow | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  // Add new provider state
  const [newKey, setNewKey] = useState('');
  const [newName, setNewName] = useState('');
  const [newModels, setNewModels] = useState('');
  const [newPurpose, setNewPurpose] = useState('');
  const [newData, setNewData] = useState('');
  const [newRisk, setNewRisk] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');

  // Edit vendor/provider state
  const [approvalStatus, setApprovalStatus] = useState<GovernanceProviderRow['approvalStatus']>('conditional');
  const [vendorReviewStatus, setVendorReviewStatus] =
    useState<GovernanceProviderRow['vendorReviewStatus']>('in_review');
  const [trainsOnUserData, setTrainsOnUserData] =
    useState<GovernanceProviderRow['trainsOnUserData']>('unknown');
  const [privacyPolicyUrl, setPrivacyPolicyUrl] = useState('');
  const [dataRetentionSummary, setDataRetentionSummary] = useState('');
  const [serviceTermsSummary, setServiceTermsSummary] = useState('');
  const [riskNotesAr, setRiskNotesAr] = useState('');

  const openEditor = (p: GovernanceProviderRow) => {
    setEditing(p);
    setApprovalStatus(p.approvalStatus);
    setVendorReviewStatus(p.vendorReviewStatus);
    setTrainsOnUserData(p.trainsOnUserData);
    setPrivacyPolicyUrl(p.privacyPolicyUrl || '');
    setDataRetentionSummary(p.dataRetentionSummary || '');
    setServiceTermsSummary(p.serviceTermsSummary || '');
    setRiskNotesAr(p.riskNotesAr || '');
  };

  const toggleKillSwitch = async (p: GovernanceProviderRow) => {
    setBusyId(p.id);
    try {
      const nextHalt = !p.isHalted;
      const res = await apiFetch(`/api/governance/admin/providers/${p.id}/halt`, {
        method: 'POST',
        body: JSON.stringify({
          isHalted: nextHalt,
          haltReason: nextHalt
            ? `إيقاف طارئ (Kill-Switch) من مركز الحوكمة للمزود ${p.displayName}`
            : 'إعادة تفعيل بعد التحقق',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر تنفيذ الإيقاف الطارئ.');
      } else {
        onNotify(
          nextHalt
            ? `تم تفعيل الإيقاف الطارئ للمزود (${p.displayName}) فوراً في بوابة التشغيل.`
            : `تم رفع الإيقاف الطارئ وإعادة تفعيل المزود (${p.displayName}).`
        );
        await onRefresh();
      }
    } catch {
      onError('خطأ أثناء تبديل حالة الإيقاف الطارئ.');
    } finally {
      setBusyId(null);
    }
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setBusyId(editing.id);
    try {
      const res = await apiFetch(`/api/governance/admin/providers/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          approvalStatus,
          vendorReviewStatus,
          trainsOnUserData,
          privacyPolicyUrl,
          dataRetentionSummary,
          serviceTermsSummary,
          riskNotesAr,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'رفض النظام الاعتماد لعدم استكمال تقييم المورد.');
      } else {
        onNotify(`تم حفظ تقييم وحالة المزود (${editing.displayName}) بنجاح.`);
        setEditing(null);
        await onRefresh();
      }
    } catch {
      onError('تعذّر حفظ بيانات المورد.');
    } finally {
      setBusyId(null);
    }
  };

  const createProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('new');
    try {
      const res = await apiFetch('/api/governance/admin/providers', {
        method: 'POST',
        body: JSON.stringify({
          providerKey: newKey,
          displayName: newName,
          modelsSummary: newModels,
          purposeAr: newPurpose,
          dataExchangedAr: newData,
          riskLevel: newRisk,
          approvalStatus: 'pending_review',
          vendorReviewStatus: 'not_reviewed',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر إضافة المزود.');
      } else {
        setShowAdd(false);
        setNewKey('');
        setNewName('');
        setNewModels('');
        setNewPurpose('');
        setNewData('');
        onNotify('تم تسجيل المزود الجديد بحالة (pending_review) لحين استكمال فحص الموردين.');
        await onRefresh();
      }
    } catch {
      onError('خطأ أثناء تسجيل المزود.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h2 className="text-lg font-bold text-white">
            {mode === 'providers'
              ? 'سجل مزودي ونماذج الذكاء الاصطناعي (المجال 2)'
              : 'نظام فحص مخاطر الموردين (المجال 8)'}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {mode === 'providers'
              ? 'جرد مركزي للنماذج والمزودين، البيانات المتبادلة، وحالة الموافقة مع مفتاح الإيقاف الطارئ (Kill-Switch)'
              : 'تقييم الخصوصية، التدريب على بيانات المستخدمين، والاحتفاظ بالبيانات — يُمنع اعتماد أي مورد قبل اكتمال المراجعة'}
          </p>
        </div>
        {mode === 'providers' && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>تسجيل مزود جديد</span>
          </button>
        )}
      </div>

      {showAdd && mode === 'providers' && (
        <form
          onSubmit={createProvider}
          className="rounded-xl bg-[#0d1424] border border-white/15 p-4 space-y-3"
        >
          <div className="text-sm font-semibold text-white">إضافة مزود AI جديد إلى السجل المركزي</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              placeholder="المعرف التقني (مثال: mistral)"
              required
              className="rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white font-mono"
            />
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="اسم المزود"
              required
              className="rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
            />
            <select
              value={newRisk}
              onChange={(e) => setNewRisk(e.target.value as typeof newRisk)}
              className="rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
            >
              <option value="low">مخاطر منخفضة (Low)</option>
              <option value="medium">مخاطر متوسطة (Medium)</option>
              <option value="high">مخاطر عالية (High)</option>
              <option value="critical">مخاطر حرجة (Critical)</option>
            </select>
          </div>
          <input
            type="text"
            value={newModels}
            onChange={(e) => setNewModels(e.target.value)}
            placeholder="النماذج المستخدمة (مثال: mistral-large-latest)"
            required
            className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <textarea
              rows={2}
              value={newPurpose}
              onChange={(e) => setNewPurpose(e.target.value)}
              placeholder="الغرض من الاستخدام داخل DABERHA AI"
              required
              className="rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
            />
            <textarea
              rows={2}
              value={newData}
              onChange={(e) => setNewData(e.target.value)}
              placeholder="البيانات المتبادلة مع المزود"
              required
              className="rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-3.5 py-1.5 rounded-lg neon-btn-glass text-xs text-slate-300"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={busyId === 'new'}
              className="px-4 py-1.5 rounded-lg neon-btn-primary text-xs font-semibold"
            >
              تسجيل بحالة قيد المراجعة
            </button>
          </div>
        </form>
      )}

      {/* Providers / Vendors List */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 divide-y divide-white/[0.06]">
        {snapshot.providers.map((p) => (
          <div key={p.id} className="p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {mode === 'providers' ? (
                    <Server className="w-4 h-4 text-sky-400" />
                  ) : (
                    <Building2 className="w-4 h-4 text-sky-400" />
                  )}
                  <span className="text-sm font-bold text-white">{p.displayName}</span>
                  <span className="font-mono text-xs text-slate-500">({p.providerKey})</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <span>
                    الموافقة:{' '}
                    <strong
                      className={
                        p.approvalStatus === 'approved'
                          ? 'text-emerald-400'
                          : p.approvalStatus === 'suspended' || p.approvalStatus === 'rejected'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                      }
                    >
                      {p.approvalStatus}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    فحص المورد:{' '}
                    <strong
                      className={
                        p.vendorReviewStatus === 'approved'
                          ? 'text-emerald-400'
                          : p.vendorReviewStatus === 'rejected'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                      }
                    >
                      {p.vendorReviewStatus}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    المخاطر: <strong className="font-mono uppercase text-slate-200">{p.riskLevel}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    التدريب على بيانات المستخدمين:{' '}
                    <strong
                      className={
                        p.trainsOnUserData === 'no'
                          ? 'text-emerald-400'
                          : p.trainsOnUserData === 'yes'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                      }
                    >
                      {p.trainsOnUserData === 'no'
                        ? 'لا (مؤكد)'
                        : p.trainsOnUserData === 'yes'
                          ? 'نعم (خطر عالٍ)'
                          : p.trainsOnUserData === 'opt_out'
                            ? 'مُعطّل (Opt-out)'
                            : 'غير مؤكد بعد'}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    مفتاح البيئة:{' '}
                    <strong className={p.runtimeConfigured ? 'text-emerald-400' : 'text-slate-500'}>
                      {p.runtimeConfigured ? 'مضبوط بالخادم' : 'غير مضبوط'}
                    </strong>
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditor(p)}
                  className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 border border-white/10 text-xs text-slate-200 whitespace-nowrap"
                >
                  {mode === 'vendors' ? 'استكمال فحص المورد' : 'تعديل التقييم'}
                </button>
                <button
                  type="button"
                  onClick={() => void toggleKillSwitch(p)}
                  disabled={busyId === p.id}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 ${
                    p.isHalted
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300 hover:bg-emerald-500/25'
                      : 'bg-rose-500/15 border-rose-400/35 text-rose-300 hover:bg-rose-500/25'
                  }`}
                >
                  {busyId === p.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : p.isHalted ? (
                    <Play className="w-3.5 h-3.5" />
                  ) : (
                    <AlertOctagon className="w-3.5 h-3.5" />
                  )}
                  <span>{p.isHalted ? 'رفع الإيقاف الطارئ' : 'إيقاف طارئ (Kill-Switch)'}</span>
                </button>
              </div>
            </div>

            {p.isHalted && (
              <div className="rounded-lg bg-rose-500/15 border border-rose-400/30 px-3 py-2 text-xs text-rose-200">
                المزود موقوف حالياً على مستوى الخادم (Kill-Switch نشط): {p.haltReason}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-300 leading-6">
              <div>
                <span className="text-slate-500">النماذج والغرض: </span>
                <span className="font-mono text-sky-200">{p.modelsSummary}</span> — {p.purposeAr}
              </div>
              <div>
                <span className="text-slate-500">البيانات المتبادلة: </span>
                {p.dataExchangedAr}
              </div>
              <div>
                <span className="text-slate-500">الاحتفاظ بالبيانات: </span>
                {p.dataRetentionSummary || 'لم يُوثّق بعد'}
              </div>
              <div>
                <span className="text-slate-500">سياسة الخصوصية والشروط: </span>
                {p.privacyPolicyUrl ? (
                  <a
                    href={p.privacyPolicyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sky-300 underline inline-flex items-center gap-1"
                  >
                    <span>عرض السياسة</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ) : (
                  <span className="text-amber-300">غير موثق</span>
                )}
                {p.serviceTermsSummary ? ` — ${p.serviceTermsSummary}` : ''}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Vendor / Provider Review Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={saveEdit}
            className="w-full max-w-xl rounded-2xl bg-[#0e1526] border border-white/15 p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <h3 className="text-base font-bold text-white">
              تقييم المورد واعتماد المزود: {editing.displayName}
            </h3>
            <p className="text-xs text-slate-400">
              بوابة الحوكمة ترفض تحويل الموافقة إلى (approved) قبل توثيق رابط سياسة الخصوصية HTTPS،
              وسياسة الاحتفاظ، وحالة التدريب على بيانات المستخدمين، وشروط الخدمة، ومراجعة المورد.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="block text-xs text-slate-300">حالة الموافقة التشغيلية</label>
                <select
                  value={approvalStatus}
                  onChange={(e) => setApprovalStatus(e.target.value as GovernanceProviderRow['approvalStatus'])}
                  className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
                >
                  <option value="pending_review">pending_review</option>
                  <option value="conditional">conditional</option>
                  <option value="approved">approved (يتطلب مراجعة كاملة)</option>
                  <option value="suspended">suspended (موقوف)</option>
                  <option value="rejected">rejected (مرفوض)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs text-slate-300">حالة فحص المورد</label>
                <select
                  value={vendorReviewStatus}
                  onChange={(e) =>
                    setVendorReviewStatus(e.target.value as GovernanceProviderRow['vendorReviewStatus'])
                  }
                  className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
                >
                  <option value="not_reviewed">not_reviewed</option>
                  <option value="in_review">in_review</option>
                  <option value="approved">approved</option>
                  <option value="rejected">rejected</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs text-slate-300">التدريب على بيانات المستخدمين</label>
                <select
                  value={trainsOnUserData}
                  onChange={(e) =>
                    setTrainsOnUserData(e.target.value as GovernanceProviderRow['trainsOnUserData'])
                  }
                  className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
                >
                  <option value="unknown">unknown (غير مؤكد)</option>
                  <option value="no">no (لا يستخدمها للتدريب)</option>
                  <option value="opt_out">opt_out (تم تعطيل التدريب)</option>
                  <option value="yes">yes (يستخدمها للتدريب)</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs text-slate-300">رابط سياسة الخصوصية الرسمية (HTTPS)</label>
              <input
                type="url"
                value={privacyPolicyUrl}
                onChange={(e) => setPrivacyPolicyUrl(e.target.value)}
                placeholder="https://..."
                dir="ltr"
                className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs text-slate-300">توثيق تخزين البيانات والاحتفاظ بها</label>
              <textarea
                rows={2}
                value={dataRetentionSummary}
                onChange={(e) => setDataRetentionSummary(e.target.value)}
                className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs text-slate-300">شروط الخدمة والمسؤوليات وحدود الاستخدام</label>
              <textarea
                rows={2}
                value={serviceTermsSummary}
                onChange={(e) => setServiceTermsSummary(e.target.value)}
                className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs text-slate-300">ملاحظات المخاطر والإجراءات المخففة</label>
              <textarea
                rows={2}
                value={riskNotesAr}
                onChange={(e) => setRiskNotesAr(e.target.value)}
                className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-xl neon-btn-glass text-xs text-slate-300"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busyId === editing.id}
                className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>حفظ التقييم الموثّق</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
