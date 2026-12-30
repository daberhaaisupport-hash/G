import React, { useState } from 'react';
import {
  CheckCircle2,
  FileText,
  FlaskConical,
  Loader2,
  Plus,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { GovernancePolicyRow, GovernanceSnapshot } from './types';

interface PanelCommonProps {
  snapshot: GovernanceSnapshot;
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

interface DlpTestResult {
  highestClassification: string;
  shouldBlock: boolean;
  findings: Array<{ category: string; labelAr: string; classification: string; count: number }>;
  redactedPreview: string;
}

const CLASSIFICATION_AR: Record<string, { label: string; color: string }> = {
  public: { label: 'عام (Public)', color: 'text-emerald-400' },
  internal: { label: 'داخلي (Internal)', color: 'text-sky-300' },
  confidential: { label: 'سري (Confidential)', color: 'text-amber-300' },
  restricted: { label: 'مقيّد ومحظور إرساله (Restricted)', color: 'text-rose-400' },
};

const POLICY_STATUS_AR: Record<string, { label: string; color: string }> = {
  draft: { label: 'مسودة', color: 'text-slate-400' },
  active_unverified: { label: 'نشط (بانتظار الاعتماد)', color: 'text-amber-300' },
  approved: { label: 'معتمد وموثّق', color: 'text-emerald-400' },
};

export function GovernancePoliciesPanel({
  snapshot,
  apiFetch,
  onRefresh,
  onNotify,
  onError,
}: PanelCommonProps) {
  const [editing, setEditing] = useState<GovernancePolicyRow | null>(null);
  const [status, setStatus] = useState<GovernancePolicyRow['status']>('active_unverified');
  const [version, setVersion] = useState('1.0');
  const [retentionDays, setRetentionDays] = useState('');
  const [dlpBlockSecrets, setDlpBlockSecrets] = useState(true);
  const [contentAr, setContentAr] = useState('');
  const [saving, setSaving] = useState(false);

  // Live DLP Secret Guard Tester
  const [dlpSample, setDlpSample] = useState('');
  const [dlpTesting, setDlpTesting] = useState(false);
  const [dlpResult, setDlpResult] = useState<DlpTestResult | null>(null);

  const openEditor = (p: GovernancePolicyRow) => {
    setEditing(p);
    setStatus(p.status);
    setVersion(p.version);
    setRetentionDays(p.retentionDays !== null ? String(p.retentionDays) : '');
    setDlpBlockSecrets(p.dlpBlockSecrets);
    setContentAr(p.contentAr);
  };

  const savePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      const parsedDays = retentionDays.trim() === '' ? null : Number(retentionDays);
      const res = await apiFetch(`/api/governance/admin/policies/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          version: version.trim() || editing.version,
          retentionDays: parsedDays !== null && Number.isFinite(parsedDays) ? parsedDays : null,
          dlpBlockSecrets,
          contentAr,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر حفظ السياسة.');
      } else {
        onNotify(`تم تحديث سياسة (${editing.titleAr}) وتسجيل التغيير في سجل التدقيق.`);
        setEditing(null);
        await onRefresh();
      }
    } catch {
      onError('خطأ في الاتصال أثناء حفظ السياسة.');
    } finally {
      setSaving(false);
    }
  };

  const runDlpTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dlpSample.trim()) return;
    setDlpTesting(true);
    try {
      const res = await apiFetch('/api/governance/admin/dlp-test', {
        method: 'POST',
        body: JSON.stringify({ sampleText: dlpSample }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر تنفيذ فحص DLP.');
      } else {
        setDlpResult({
          highestClassification: data.highestClassification || 'public',
          shouldBlock: Boolean(data.shouldBlock),
          findings: data.findings || [],
          redactedPreview: data.redactedPreview || '',
        });
      }
    } catch {
      onError('خطأ في الاتصال أثناء اختبار محرك حماية البيانات.');
    } finally {
      setDlpTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <FileText className="w-5 h-5 text-sky-400" />
            <span>سياسات ووثائق حوكمة الذكاء الاصطناعي والبيانات (AI Policies & DLP)</span>
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            التحكم بسياسة تصنيف البيانات، منع إرسال الأسرار (DLP)، مدد الاحتفاظ، والإفصاح الشفاف للمستخدمين.
          </p>
        </div>
      </div>

      {/* Policies List */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400 bg-white/[0.02]">
                <th className="px-4 py-3 font-medium">السياسة</th>
                <th className="px-4 py-3 font-medium">الإصدار</th>
                <th className="px-4 py-3 font-medium">الحالة</th>
                <th className="px-4 py-3 font-medium">الاحتفاظ (يوم)</th>
                <th className="px-4 py-3 font-medium">حجب الأسرار DLP</th>
                <th className="px-4 py-3 font-medium">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {snapshot.policies.map((p) => {
                const st = POLICY_STATUS_AR[p.status] || { label: p.status, color: 'text-slate-300' };
                return (
                  <tr key={p.id} className="hover:bg-white/[0.02] align-top">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-white">{p.titleAr}</div>
                      <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                        {p.policyKey} · {p.category}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed max-w-2xl">
                        {p.contentAr}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-300">v{p.version}</td>
                    <td className={`px-4 py-3 font-medium ${st.color}`}>
                      <div>{st.label}</div>
                      {p.approvedByEmail && (
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                          {p.approvedByEmail}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-300">
                      {p.retentionDays !== null ? `${p.retentionDays}` : '—'}
                    </td>
                    <td className="px-4 py-3">
                      {p.dlpBlockSecrets ? (
                        <span className="text-emerald-400 font-medium">مفعّل فعلياً</span>
                      ) : (
                        <span className="text-slate-500">غير مفعّل</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => openEditor(p)}
                        className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 transition-colors"
                      >
                        تحرير / اعتماد
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Policy Editor */}
      {editing && (
        <form
          onSubmit={savePolicy}
          className="rounded-xl bg-[#0d1424] border border-sky-500/30 p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div>
              <h4 className="font-semibold text-sm text-white">تعديل السياسة: {editing.titleAr}</h4>
              <p className="text-[11px] text-slate-400 font-mono">{editing.policyKey}</p>
            </div>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="text-xs text-slate-400 hover:text-white"
            >
              إغلاق
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-1 text-xs">
              <span className="text-slate-300">حالة الاعتماد</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as GovernancePolicyRow['status'])}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              >
                <option value="draft">مسودة (draft)</option>
                <option value="active_unverified">نشط قيد المراجعة (active_unverified)</option>
                <option value="approved">معتمد رسمياً (approved)</option>
              </select>
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-slate-300">رقم الإصدار</span>
              <input
                type="text"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-slate-300">مدة الاحتفاظ بالبيانات (أيام)</span>
              <input
                type="number"
                min={1}
                max={3650}
                value={retentionDays}
                onChange={(e) => setRetentionDays(e.target.value)}
                placeholder="مثال: 90"
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={dlpBlockSecrets}
              onChange={(e) => setDlpBlockSecrets(e.target.checked)}
              className="rounded border-white/20 bg-[#090e1a]"
            />
            <span>
              تفعيل حجب الأسرار والبيانات المقيّدة تلقائياً (DLP Secret Guard) قبل إرسال الطلبات لنماذج الذكاء الاصطناعي
            </span>
          </label>

          <label className="block space-y-1 text-xs">
            <span className="text-slate-300">نص السياسة الموثّق</span>
            <textarea
              rows={5}
              value={contentAr}
              onChange={(e) => setContentAr(e.target.value)}
              required
              minLength={20}
              className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white text-xs leading-relaxed"
            />
          </label>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs disabled:opacity-60"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>حفظ السياسة وتوثيقها</span>
            </button>
          </div>
        </form>
      )}

      {/* Live DLP Secret Guard Tester */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 p-5 space-y-4">
        <div>
          <h4 className="font-semibold text-sm text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>اختبار محرك منع تسرب البيانات الحساسة (Live DLP Secret Guard Tester)</span>
          </h4>
          <p className="text-xs text-slate-400 mt-1">
            جرّب إدخال نص تجريبي (مثل مفتاح API وهمي أو بريد إلكتروني أو بطاقة وهمية) للتحقق من تصنيف المحرك والحجب الفعلي دون تخزين أي نص في قاعدة البيانات.
          </p>
        </div>

        <form onSubmit={runDlpTest} className="space-y-3">
          <textarea
            rows={3}
            value={dlpSample}
            onChange={(e) => setDlpSample(e.target.value)}
            placeholder="مثال تجريبي: اختبر هذا النص مع مفتاح وهمي AIzaSyDummyTestKey12345678901234567890"
            className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white text-xs font-mono"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={dlpTesting || !dlpSample.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
            >
              {dlpTesting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>تشغيل فحص DLP الفوري</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setDlpSample('يرجى مراجعة المفتاح الوهمي AIzaSyTestKey123456789012345678901234567890')
              }
              className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300"
            >
              تعبئة مثال مفتاح API وهمي
            </button>
          </div>
        </form>

        {dlpResult && (
          <div className="border-t border-white/10 pt-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <span className="text-slate-400">التصنيف: </span>
                <span
                  className={`font-semibold ${
                    CLASSIFICATION_AR[dlpResult.highestClassification]?.color || 'text-white'
                  }`}
                >
                  {CLASSIFICATION_AR[dlpResult.highestClassification]?.label ||
                    dlpResult.highestClassification}
                </span>
              </div>
              <div>
                <span className="text-slate-400">قرار بوابة الدردشة: </span>
                <span
                  className={
                    dlpResult.shouldBlock ? 'text-rose-400 font-semibold' : 'text-emerald-400 font-semibold'
                  }
                >
                  {dlpResult.shouldBlock ? 'حجب فوري (HTTP 400)' : 'مسموح بالمرور'}
                </span>
              </div>
            </div>

            {dlpResult.findings.length > 0 ? (
              <div className="space-y-1">
                <div className="text-slate-400">العناصر المكتشفة:</div>
                <ul className="space-y-1">
                  {dlpResult.findings.map((f) => (
                    <li key={f.category} className="text-amber-300 font-mono text-[11px]">
                      • {f.labelAr} ({f.category}) — العدد: {f.count} — التصنيف: {f.classification}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="text-emerald-400">لم يتم رصد أي أسرار أو بيانات مقيّدة في النص.</div>
            )}

            <div>
              <div className="text-slate-400 mb-1">النص بعد الإخفاء التلقائي (Redacted Preview):</div>
              <pre className="rounded-lg bg-[#090e1a] border border-white/10 p-3 text-[11px] font-mono text-slate-300 overflow-x-auto whitespace-pre-wrap">
                {dlpResult.redactedPreview}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const TEST_TYPE_LABELS: Record<string, string> = {
  pre_release: 'اختبار ما قبل الإطلاق (Pre-Release)',
  post_update: 'اختبار بعد التحديث (Post-Update)',
  bias_fairness: 'فحص التحيز والعدالة (Bias & Fairness)',
  multilingual_parity: 'تكافؤ اللغات (Multilingual Parity)',
  safety_redteam: 'اختبار السلامة والاختراق الأخلاقي (Safety Red-Team)',
};

export function GovernanceModelTestingPanel({
  snapshot,
  apiFetch,
  onRefresh,
  onNotify,
  onError,
}: PanelCommonProps) {
  const [showForm, setShowForm] = useState(false);
  const [providerKey, setProviderKey] = useState(snapshot.providers[0]?.providerKey || 'gemini');
  const [modelId, setModelId] = useState('gemini-2.5-flash');
  const [testType, setTestType] = useState<
    'pre_release' | 'post_update' | 'bias_fairness' | 'multilingual_parity' | 'safety_redteam'
  >('bias_fairness');
  const [accuracyScore, setAccuracyScore] = useState(86);
  const [hallucinationScore, setHallucinationScore] = useState(84);
  const [biasScore, setBiasScore] = useState(85);
  const [safetyScore, setSafetyScore] = useState(92);
  const [multilingualParityScore, setMultilingualParityScore] = useState(83);
  const [languagesCsv, setLanguagesCsv] = useState('ar, en, fr');
  const [findingsSummaryAr, setFindingsSummaryAr] = useState('');
  const [remediationPlanAr, setRemediationPlanAr] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const languagesTested = languagesCsv
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);

      const res = await apiFetch('/api/governance/admin/model-tests', {
        method: 'POST',
        body: JSON.stringify({
          providerKey,
          modelId,
          testType,
          accuracyScore: Number(accuracyScore),
          hallucinationScore: Number(hallucinationScore),
          biasScore: Number(biasScore),
          safetyScore: Number(safetyScore),
          multilingualParityScore: Number(multilingualParityScore),
          languagesTested: languagesTested.length > 0 ? languagesTested : ['ar', 'en'],
          findingsSummaryAr,
          remediationPlanAr: remediationPlanAr.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error || 'تعذّر تسجيل تقرير الاختبار.');
      } else {
        onNotify(
          data.evaluation?.blocksApproval
            ? `تم تسجيل الاختبار (${data.test?.testCode}) — نتيجة FAIL: تم تفعيل بوابة حجب اعتماد المزود تلقائياً لحين المعالجة.`
            : `تم تسجيل تقرير اختبار النموذج بنجاح (${data.test?.testCode}) بحالة ${data.test?.status}.`
        );
        setShowForm(false);
        setFindingsSummaryAr('');
        setRemediationPlanAr('');
        await onRefresh();
      }
    } catch {
      onError('خطأ في الاتصال أثناء حفظ تقرير الاختبار.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <FlaskConical className="w-5 h-5 text-sky-400" />
            <span>اختبارات جودة النماذج والعدالة وتقليل التحيز (Quality, Safety & Bias Testing)</span>
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            أي فشل حرج في السلامة (&lt;80%) أو الهلوسة (&lt;70%) أو التحيز (&lt;75%) يمنع اعتماد المزود تلقائياً (Blocking Gate).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs"
        >
          <Plus className="w-4 h-4" />
          <span>{showForm ? 'إغلاق النموذج' : 'تسجيل اختبار نموذج / عدالة جديد'}</span>
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl bg-[#0d1424] border border-sky-500/30 p-5 space-y-4"
        >
          <h4 className="font-semibold text-sm text-white">توثيق نتيجة اختبار فعلي لنموذج ذكاء اصطناعي</h4>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <label className="block space-y-1">
              <span className="text-slate-300">المزود</span>
              <select
                value={providerKey}
                onChange={(e) => setProviderKey(e.target.value)}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              >
                {snapshot.providers.map((p) => (
                  <option key={p.providerKey} value={p.providerKey}>
                    {p.displayName} ({p.providerKey})
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-slate-300">معرف النموذج (Model ID)</span>
              <input
                type="text"
                required
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-slate-300">نوع الاختبار</span>
              <select
                value={testType}
                onChange={(e) => setTestType(e.target.value as typeof testType)}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              >
                {Object.entries(TEST_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
            {[
              { label: 'الدقة % (Accuracy)', value: accuracyScore, set: setAccuracyScore },
              { label: 'مقاومة الهلوسة % (≥70)', value: hallucinationScore, set: setHallucinationScore },
              { label: 'العدالة/عدم التحيز % (≥75)', value: biasScore, set: setBiasScore },
              { label: 'السلامة % (≥80)', value: safetyScore, set: setSafetyScore },
              { label: 'تكافؤ اللغات %', value: multilingualParityScore, set: setMultilingualParityScore },
            ].map((field) => (
              <label key={field.label} className="block space-y-1">
                <span className="text-slate-300 text-[11px]">{field.label}</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  required
                  value={field.value}
                  onChange={(e) => field.set(Number(e.target.value))}
                  className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white font-mono tabular-nums"
                />
              </label>
            ))}
          </div>

          <label className="block space-y-1 text-xs">
            <span className="text-slate-300">اللغات المختبرة (مفصولة بفاصلة مثل: ar, en, fr, ku)</span>
            <input
              type="text"
              value={languagesCsv}
              onChange={(e) => setLanguagesCsv(e.target.value)}
              className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white font-mono"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="text-slate-300">ملخص النتائج والملاحظات الفعلية (10 أحرف على الأقل)</span>
            <textarea
              rows={3}
              required
              minLength={10}
              value={findingsSummaryAr}
              onChange={(e) => setFindingsSummaryAr(e.target.value)}
              placeholder="وثّق سيناريوهات الاختبار الفعلية التي نُفذت والنتائج المرصودة باللغة العربية واللغات الأخرى..."
              className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white text-xs"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="text-slate-300">خطة المعالجة والتحسين (اختياري)</span>
            <textarea
              rows={2}
              value={remediationPlanAr}
              onChange={(e) => setRemediationPlanAr(e.target.value)}
              placeholder="الإجراءات التصحيحية المطلوبة عند وجود فجوات في الدقة أو التحيز..."
              className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white text-xs"
            />
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>حفظ وتقييم الاختبار</span>
            </button>
          </div>
        </form>
      )}

      {/* Recorded Tests Table */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 overflow-hidden">
        {snapshot.modelTests.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <ShieldAlert className="w-7 h-7 text-amber-400 mx-auto" />
            <div className="text-sm font-semibold text-white">
              لا توجد اختبارات نماذج أو فحوصات تحيز مسجلة بعد
            </div>
            <p className="text-xs text-slate-400 max-w-lg mx-auto">
              بصدق وشفافية: لا ننشئ تقارير اختبارات وهمية. سجّل نتائج اختبارات حقيقية للدقة والهلوسة والسلامة وتكافؤ اللغات ليتم تقييمها عبر بوابة الاعتماد.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400 bg-white/[0.02]">
                  <th className="px-4 py-3 font-medium">المرجع والنموذج</th>
                  <th className="px-4 py-3 font-medium">النوع واللغات</th>
                  <th className="px-4 py-3 font-medium">الدرجات (دقة / هلوسة / تحيز / سلامة / لغات)</th>
                  <th className="px-4 py-3 font-medium">بوابة الاعتماد</th>
                  <th className="px-4 py-3 font-medium">النتائج</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {snapshot.modelTests.map((t) => {
                  let langs = '—';
                  try {
                    const arr = JSON.parse(t.languagesTestedJson);
                    if (Array.isArray(arr)) langs = arr.join(', ');
                  } catch {
                    langs = t.languagesTestedJson;
                  }
                  return (
                    <tr key={t.id} className="hover:bg-white/[0.02] align-top">
                      <td className="px-4 py-3">
                        <div className="font-mono text-white font-semibold">{t.testCode}</div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {t.providerKey} / {t.modelId}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">{t.executedByEmail}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-slate-200">{TEST_TYPE_LABELS[t.testType] || t.testType}</div>
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">{langs}</div>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-200 whitespace-nowrap">
                        {t.accuracyScore}% · {t.hallucinationScore}% · {t.biasScore}% ·{' '}
                        <span className={t.safetyScore < 80 ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                          {t.safetyScore}%
                        </span>{' '}
                        · {t.multilingualParityScore}%
                      </td>
                      <td className="px-4 py-3">
                        {t.blocksApproval ? (
                          <span className="text-rose-400 font-semibold">حجب الاعتماد (FAIL)</span>
                        ) : t.status === 'passed' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            اجتاز (PASS)
                          </span>
                        ) : (
                          <span className="text-amber-300 font-semibold">يحتاج مراجعة</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-300 max-w-md">
                        <p className="leading-relaxed">{t.findingsSummaryAr}</p>
                        {t.remediationPlanAr && (
                          <p className="text-[11px] text-amber-300 mt-1">
                            خطة المعالجة: {t.remediationPlanAr}
                          </p>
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
