import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Flag, Loader2, ShieldAlert, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { parseJsonResponse } from '../utils/safeJson';

export interface AiIssueReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  providerKey?: string | null;
  modelId?: string | null;
  toolSlug?: string;
}

const CATEGORIES = [
  { id: 'hallucination', labelAr: 'معلومة خاطئة أو غير دقيقة (هلوسة)' },
  { id: 'bias_fairness', labelAr: 'نتيجة غير عادلة أو متحيزة أو تفاوت لغوي' },
  { id: 'harmful_output', labelAr: 'محتوى ضار أو غير آمن' },
  { id: 'privacy_leak', labelAr: 'مخاوف تتعلق بالخصوصية أو البيانات الحساسة' },
  { id: 'security_abuse', labelAr: 'مشكلة أمنية في المخرجات' },
  { id: 'other', labelAr: 'أخرى' },
] as const;

const SEVERITIES = [
  { id: 'low', labelAr: 'منخفضة' },
  { id: 'medium', labelAr: 'متوسطة' },
  { id: 'high', labelAr: 'عالية' },
  { id: 'critical', labelAr: 'حرجة (تتطلب إيقافاً فورياً)' },
] as const;

export function AiIssueReportModal({
  isOpen,
  onClose,
  providerKey,
  modelId,
  toolSlug = 'ai-chat',
}: AiIssueReportModalProps) {
  const { apiFetch } = useAuth();
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]['id']>('hallucination');
  const [severity, setSeverity] = useState<(typeof SEVERITIES)[number]['id']>('medium');
  const [summaryAr, setSummaryAr] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successCode, setSuccessCode] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (summaryAr.trim().length < 10) {
      setError('يرجى كتابة وصف واضح للمشكلة لا يقل عن 10 أحرف.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch('/api/governance/report-issue', {
        method: 'POST',
        body: JSON.stringify({
          category,
          severity,
          providerKey: providerKey || null,
          modelId: modelId || null,
          toolSlug,
          summaryAr: summaryAr.trim(),
        }),
      });
      const parsed = await parseJsonResponse<{
        ok?: boolean;
        incidentCode?: string;
        error?: string;
      }>(res, 'تعذّر إرسال البلاغ.');
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر إرسال البلاغ.');
      } else {
        setSuccessCode(parsed.data?.incidentCode || 'INC-AI');
        setSummaryAr('');
      }
    } catch {
      setError('حدث خطأ في الاتصال أثناء إرسال البلاغ.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-issue-report-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#0e1526] border border-white/15 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Flag className="w-4 h-4 text-amber-400" />
            <h2 id="ai-issue-report-title" className="text-base font-bold text-white">
              الإبلاغ عن مخرج خاطئ أو ضار أو متحيز
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setSuccessCode(null);
              setError(null);
              onClose();
            }}
            aria-label="إغلاق نافذة الإبلاغ"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {successCode ? (
            <div className="space-y-4 py-3 text-center">
              <div className="w-12 h-12 mx-auto rounded-full bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6 text-emerald-400" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-white">تم تسجيل البلاغ بنجاح</h3>
                <p className="text-xs text-slate-300 leading-6">
                  الرقم المرجعي للحادث:{' '}
                  <span className="font-mono text-sky-300 font-semibold">{successCode}</span>. تم
                  توجيه البلاغ مباشرة إلى مسؤول الاستجابة لحوادث الذكاء الاصطناعي للمراجعة والمعالجة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSuccessCode(null);
                  onClose();
                }}
                className="px-5 py-2 rounded-xl neon-btn-primary text-sm font-semibold"
              >
                إغلاق
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-3 text-xs text-amber-100 leading-6 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  لحماية خصوصيتك، لا تُدخل كلمات مرور أو مفاتيح سرية داخل وصف البلاغ؛ يتم تنقيح أي
                  بيانات حساسة تلقائياً قبل الحفظ.
                </span>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="ai-report-category" className="block text-xs font-medium text-slate-300">
                  نوع المشكلة
                </label>
                <select
                  id="ai-report-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as (typeof CATEGORIES)[number]['id'])}
                  className="w-full rounded-xl bg-slate-900/90 border border-white/15 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-sky-400"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.labelAr}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="ai-report-severity" className="block text-xs font-medium text-slate-300">
                  درجة الخطورة المتوقعة
                </label>
                <select
                  id="ai-report-severity"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as (typeof SEVERITIES)[number]['id'])}
                  className="w-full rounded-xl bg-slate-900/90 border border-white/15 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-sky-400"
                >
                  {SEVERITIES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.labelAr}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="ai-report-summary" className="block text-xs font-medium text-slate-300">
                  وصف المشكلة أو التحيز أو الخطأ
                </label>
                <textarea
                  id="ai-report-summary"
                  rows={4}
                  value={summaryAr}
                  onChange={(e) => setSummaryAr(e.target.value)}
                  placeholder="اشرح بإيجاز ما الذي كان خاطئاً أو متحيزاً أو ضاراً في إجابة الذكاء الاصطناعي..."
                  className="w-full rounded-xl bg-slate-900/90 border border-white/15 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                  required
                />
              </div>

              {error && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-400/30 p-3 text-xs text-rose-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl neon-btn-glass text-xs text-slate-300 hover:text-white"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold disabled:opacity-60"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>إرسال البلاغ للحوكمة</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
