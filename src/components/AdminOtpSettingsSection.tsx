import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { parseJsonResponse } from '../utils/safeJson';

interface OtpPolicyState {
  otpEnabled: boolean;
  expiryMinutes: number;
  resendCooldownSeconds: number;
  maxAttempts: number;
  sessionDurationDays: number;
}

interface OtpEmailStatusState {
  configured: boolean;
  provider: 'smtp' | 'none';
  providerLabelAr: string;
  fromAddress: string | null;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpSecure: boolean | null;
  missingEnvVars: string[];
  setupHintAr: string;
}

interface OtpDeliveryLogRow {
  id: number;
  recipientEmail: string;
  eventType: string;
  status: string;
  provider: string;
  errorMessage: string | null;
  ipAddress: string | null;
  createdAt: string;
}

interface AdminOtpOverviewResponse {
  policy: OtpPolicyState;
  emailService: OtpEmailStatusState;
  stats: {
    totalSent: number;
    totalFailed: number;
    totalVerified: number;
    totalRejected: number;
  };
  recentLogs: OtpDeliveryLogRow[];
}

const EVENT_LABELS: Record<string, string> = {
  send: 'إرسال رمز دخول',
  resend: 'إعادة إرسال رمز',
  verify_success: 'تحقق ناجح',
  verify_failed: 'محاولة تحقق فاشلة',
  blocked: 'قفل لتجاوز المحاولات',
  config_error: 'خطأ تهيئة البريد',
};

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  sent: { label: 'تم الإرسال', cls: 'bg-sky-500/15 text-sky-300 border-sky-400/25' },
  verified: { label: 'مُتحقَّق', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25' },
  failed: { label: 'فشل الإرسال', cls: 'bg-rose-500/15 text-rose-300 border-rose-400/25' },
  not_configured: { label: 'غير مهيأ', cls: 'bg-amber-500/15 text-amber-300 border-amber-400/25' },
  rejected: { label: 'مرفوض', cls: 'bg-rose-500/15 text-rose-300 border-rose-400/25' },
};

export function AdminOtpSettingsSection() {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<AdminOtpOverviewResponse | null>(null);
  const [form, setForm] = useState<OtpPolicyState>({
    otpEnabled: true,
    expiryMinutes: 5,
    resendCooldownSeconds: 60,
    maxAttempts: 5,
    sessionDurationDays: 30,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [testEmail, setTestEmail] = useState('');
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/otp-settings');
      const parsed = await parseJsonResponse<AdminOtpOverviewResponse>(
        res,
        'تعذّر جلب إعدادات التحقق عبر البريد الإلكتروني.'
      );
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر جلب إعدادات التحقق عبر البريد الإلكتروني.');
      } else {
        setData(parsed.data);
        setForm(parsed.data.policy);
      }
    } catch {
      setError('تعذّر الاتصال بالخادم لجلب إعدادات OTP.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/admin/otp-settings', {
        method: 'PATCH',
        body: JSON.stringify(form),
      });
      const parsed = await parseJsonResponse<AdminOtpOverviewResponse>(
        res,
        'تعذّر حفظ إعدادات التحقق OTP.'
      );
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر حفظ إعدادات التحقق OTP.');
      } else {
        setData(parsed.data);
        setForm(parsed.data.policy);
        setNotice('تم حفظ إعدادات التحقق الثنائي عبر البريد الإلكتروني (OTP) وسياسة الجلسات بنجاح.');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم أثناء حفظ الإعدادات.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = testEmail.trim();
    if (!cleaned) {
      setTestResult({ ok: false, text: 'يرجى إدخال بريد إلكتروني مستلم لاختبار إرسال Gmail SMTP.' });
      return;
    }
    setTestingSmtp(true);
    setTestResult(null);
    try {
      const res = await apiFetch('/api/admin/otp-settings/test-smtp', {
        method: 'POST',
        body: JSON.stringify({ toEmail: cleaned }),
      });
      const parsed = await parseJsonResponse<{ ok?: boolean; message?: string; error?: string }>(
        res,
        'تعذّر إرسال رسالة الاختبار عبر Gmail SMTP.'
      );
      if (!parsed.ok || !parsed.data?.ok) {
        setTestResult({
          ok: false,
          text: parsed.errorAr || parsed.data?.error || 'فشل إرسال رسالة الاختبار عبر Gmail SMTP.',
        });
      } else {
        setTestResult({
          ok: true,
          text: parsed.data.message || 'تم إرسال رسالة الاختبار عبر Gmail SMTP بنجاح.',
        });
      }
      await loadOverview();
    } catch {
      setTestResult({
        ok: false,
        text: 'تعذّر الاتصال بالخادم أثناء اختبار Gmail SMTP.',
      });
    } finally {
      setTestingSmtp(false);
    }
  };

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center gap-2 text-slate-400 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
        <span>جارٍ تحميل مركز أمان التحقق عبر البريد (OTP)...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-sky-500/15 border border-sky-400/30">
            <KeyRound className="w-5 h-5 text-sky-300" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              نظام التحقق عبر البريد الإلكتروني (Email OTP) وحفظ الجلسات
            </h2>
            <p className="text-xs text-slate-400">
              إدارة التحقق الثنائي، مدة صلاحية الرموز، حالة مزود البريد، وسجل الإرسال الآمن (بدون عرض أي رمز OTP)
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>تحديث الحالة</span>
        </button>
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

      {/* Email Provider Status + Delivery KPIs */}
      {data && (
        <>
          <div
            className={`rounded-2xl glass-panel p-5 border ${
              data.emailService.configured
                ? 'border-emerald-400/30 bg-emerald-500/[0.04]'
                : 'border-amber-400/35 bg-amber-500/[0.05]'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div
                  className={`p-2.5 rounded-xl border ${
                    data.emailService.configured
                      ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-400/30 text-amber-300'
                  }`}
                >
                  <Mail className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-sm font-bold text-white">
                      حالة خدمة إرسال البريد الإلكتروني
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                        data.emailService.configured
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                          : 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                      }`}
                    >
                      {data.emailService.configured ? 'مفعّلة وجاهزة' : 'غير مهيأة على الخادم'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {data.emailService.setupHintAr}
                  </p>
                  {data.emailService.configured && (
                    <div className="text-[11px] text-slate-400 font-mono" dir="ltr">
                      Provider: {data.emailService.providerLabelAr} · Host:{' '}
                      {data.emailService.smtpHost || '—'}:{data.emailService.smtpPort ?? '—'} (
                      {data.emailService.smtpSecure ? 'SSL/TLS' : 'STARTTLS'}) · Sender:{' '}
                      {data.emailService.fromAddress || '—'}
                    </div>
                  )}
                  {!data.emailService.configured && data.emailService.missingEnvVars.length > 0 && (
                    <div className="text-[11px] text-amber-200 font-mono pt-1" dir="ltr">
                      Required Secrets: {data.emailService.missingEnvVars.join(' | ')}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Real Gmail SMTP Connectivity & Delivery Test */}
            <form
              onSubmit={handleTestSmtp}
              className="mt-4 pt-4 border-t border-white/10 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
            >
              <div className="flex-1 space-y-1">
                <label htmlFor="smtp-test-recipient" className="block text-xs font-medium text-slate-300">
                  اختبار إرسال فعلي عبر Gmail SMTP (إلى بريد مستلم مختلف)
                </label>
                <input
                  id="smtp-test-recipient"
                  type="email"
                  dir="ltr"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="recipient@example.com"
                  className="w-full px-3.5 py-2 rounded-xl bg-[#070B14] border border-white/15 text-xs sm:text-sm text-white font-mono focus:outline-none focus:border-sky-400"
                />
              </div>
              <button
                type="submit"
                disabled={testingSmtp}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl neon-btn-glass text-xs font-semibold text-sky-200 border border-sky-400/30 disabled:opacity-50"
              >
                {testingSmtp ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{testingSmtp ? 'جارٍ اختبار الإرسال...' : 'إرسال رسالة اختبار'}</span>
              </button>
            </form>

            {testResult && (
              <div
                className={`mt-3 p-3 rounded-xl text-xs border flex items-center gap-2 ${
                  testResult.ok
                    ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                    : 'bg-rose-500/10 border-rose-400/30 text-rose-200'
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span>{testResult.text}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'رسائل OTP مرسلة بنجاح', value: data.stats.totalSent, color: 'text-sky-300' },
              { label: 'عمليات تحقق ناجحة', value: data.stats.totalVerified, color: 'text-emerald-300' },
              { label: 'عمليات إرسال فاشلة', value: data.stats.totalFailed, color: 'text-amber-300' },
              { label: 'محاولات تحقق مرفوضة', value: data.stats.totalRejected, color: 'text-rose-300' },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-2xl glass-panel p-4">
                <div className="text-xs text-slate-400">{kpi.label}</div>
                <div className={`font-display text-2xl font-bold mt-1.5 tabular-nums ${kpi.color}`}>
                  {kpi.value}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* OTP Policy Configuration Form */}
      <form onSubmit={handleSave} className="rounded-2xl glass-panel p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            {form.otpEnabled ? (
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            ) : (
              <ShieldOff className="w-5 h-5 text-amber-400" />
            )}
            <div>
              <h3 className="font-display text-sm font-bold text-white">
                تفعيل التحقق الثنائي عبر البريد الإلكتروني (Email OTP)
              </h3>
              <p className="text-xs text-slate-400">
                عند التفعيل، لا يُسمح بتسجيل الدخول بالبريد وكلمة المرور قبل إدخال رمز التحقق المكوّن من 6 أرقام.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={form.otpEnabled}
            onClick={() => setForm((prev) => ({ ...prev, otpEnabled: !prev.otpEnabled }))}
            className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors ${
              form.otpEnabled
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                : 'bg-slate-800 text-slate-300 border-white/15'
            }`}
          >
            {form.otpEnabled ? 'مفعّل (إلزامي عند الدخول)' : 'معطّل حالياً'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="otp-expiry-min" className="block text-xs font-medium text-slate-300">
              مدة صلاحية الرمز (دقائق)
            </label>
            <input
              id="otp-expiry-min"
              type="number"
              min={1}
              max={30}
              value={form.expiryMinutes}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, expiryMinutes: Number(e.target.value) || 5 }))
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070B14] border border-white/15 text-sm text-white font-mono focus:outline-none focus:border-sky-400"
            />
            <p className="text-[11px] text-slate-500">الافتراضي: 5 دقائق (1 إلى 30)</p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="otp-resend-sec" className="block text-xs font-medium text-slate-300">
              مهلة إعادة الإرسال (ثانية)
            </label>
            <input
              id="otp-resend-sec"
              type="number"
              min={30}
              max={300}
              value={form.resendCooldownSeconds}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  resendCooldownSeconds: Number(e.target.value) || 60,
                }))
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070B14] border border-white/15 text-sm text-white font-mono focus:outline-none focus:border-sky-400"
            />
            <p className="text-[11px] text-slate-500">الافتراضي: 60 ثانية (30 إلى 300)</p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="otp-max-attempts" className="block text-xs font-medium text-slate-300">
              الحد الأقصى لمحاولات الإدخال
            </label>
            <input
              id="otp-max-attempts"
              type="number"
              min={3}
              max={10}
              value={form.maxAttempts}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, maxAttempts: Number(e.target.value) || 5 }))
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070B14] border border-white/15 text-sm text-white font-mono focus:outline-none focus:border-sky-400"
            />
            <p className="text-[11px] text-slate-500">الافتراضي: 5 محاولات (3 إلى 10)</p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="otp-session-days" className="block text-xs font-medium text-slate-300">
              مدة حفظ الجلسة (أيام)
            </label>
            <input
              id="otp-session-days"
              type="number"
              min={1}
              max={90}
              value={form.sessionDurationDays}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, sessionDurationDays: Number(e.target.value) || 30 }))
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070B14] border border-white/15 text-sm text-white font-mono focus:outline-none focus:border-sky-400"
            />
            <p className="text-[11px] text-slate-500">الافتراضي: 30 يوماً (HttpOnly Cookie)</p>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl neon-btn-primary text-xs sm:text-sm font-semibold disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>حفظ إعدادات التحقق والأمان</span>
          </button>
        </div>
      </form>

      {/* Sanitized Delivery & Failure Audit Log */}
      {data && (
        <div className="rounded-2xl glass-panel p-5 overflow-x-auto space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white">
              سجل إرسال وتحقق OTP (آخر {data.recentLogs.length} عملية)
            </h3>
            <span className="text-[11px] text-slate-400">
              لأمان المستخدمين: لا يتم تسجيل أو عرض أي رمز OTP مطلقاً في هذا السجل
            </span>
          </div>

          {data.recentLogs.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">لا توجد عمليات إرسال أو تحقق مسجلة حتى الآن.</p>
          ) : (
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="pb-2.5">الحدث</th>
                  <th className="pb-2.5">البريد الإلكتروني</th>
                  <th className="pb-2.5">الحالة</th>
                  <th className="pb-2.5">المزود</th>
                  <th className="pb-2.5">ملاحظة / خطأ</th>
                  <th className="pb-2.5">الوقت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {data.recentLogs.map((log) => {
                  const badge = STATUS_BADGE[log.status] || {
                    label: log.status,
                    cls: 'bg-slate-800 text-slate-300 border-white/10',
                  };
                  return (
                    <tr key={log.id} className="text-slate-200">
                      <td className="py-2.5 font-medium">
                        {EVENT_LABELS[log.eventType] || log.eventType}
                      </td>
                      <td className="py-2.5 font-mono text-slate-300" dir="ltr">
                        {log.recipientEmail}
                      </td>
                      <td className="py-2.5">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold border ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-2.5 font-mono text-slate-400">{log.provider}</td>
                      <td className="py-2.5 text-slate-400 max-w-xs truncate">
                        {log.errorMessage || '—'}
                      </td>
                      <td className="py-2.5 font-mono text-slate-500 whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString('ar-IQ')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
