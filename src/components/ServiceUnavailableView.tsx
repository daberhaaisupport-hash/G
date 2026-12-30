import { AlertTriangle, CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { AppRoute } from './Navbar';

interface ServiceUnavailableViewProps {
  onNavigate: (next: AppRoute) => void;
}

export function ServiceUnavailableView({ onNavigate }: ServiceUnavailableViewProps) {
  const { aiStatus, refreshPublicConfig } = useAuth();

  const items = [
    {
      name: 'محرك الذكاء الاصطناعي النصي والتحليلي (DABERHA AI)',
      ready: Boolean(aiStatus?.geminiReady),
      detail: aiStatus?.geminiReady
        ? 'متصل ويعمل فعلياً لجميع أدوات المحادثة والبرمجة والتشخيص والتعليم والمحتوى عبر أوضاع DABERHA AI.'
        : 'خدمة المحرك النصي في DABERHA AI غير مهيأة على الخادم حالياً.',
    },
    {
      name: 'التوليد المرئي المباشر للصور (Direct Image Rendering)',
      ready: Boolean(aiStatus?.directImageRenderReady),
      detail: aiStatus?.directImageRenderReady
        ? 'مفعّل لإنشاء وتعديل الصور مباشرة.'
        : 'غير مفعّل حالياً (يتطلب ربط مفتاح مزود صور مدفوع). لا يتم عرض صور وهمية؛ وتتوفر أدوات تحليل الصور وتجهيز البرومبتات مجاناً.',
    },
    {
      name: 'التصيير المباشر للفيديو (Text/Image to Video)',
      ready: Boolean(aiStatus?.directVideoRenderReady),
      detail: aiStatus?.directVideoRenderReady
        ? 'مفعّل لإنتاج مقاطع الفيديو المباشرة.'
        : 'غير مفعّل حالياً (يتطلب ربط مزود فيديو مدفوع). يتوفر استوديو كتابة السيناريو والمشاهد والـ Storyboard بالكامل.',
    },
    {
      name: 'بوابة الدفع الإلكتروني الرسمية (Qi Card Payment Gateway)',
      ready: Boolean(aiStatus?.qicard?.configured),
      detail: aiStatus?.qicard?.configured
        ? `مرتبطة بالخادم عبر (${aiStatus.qicard.apiHost}) بعملة ${aiStatus.qicard.currency}، وحالة التحقق من Webhook: ${
            aiStatus.qicard.webhookVerificationConfigured ? 'مفعّلة وموقّعة' : 'بانتظار مفتاح التوقيع'
          }.`
        : `جاهزة للربط وبانتظار إدخال بيانات التاجر الرسمية في إعدادات الخادم (Secrets): ${
            aiStatus?.qicard?.missingEnvKeys?.join('، ') ||
            'QICARD_API_BASE_URL، QICARD_TERMINAL_ID، QICARD_API_KEY، QICARD_WEBHOOK_PUBLIC_KEY'
          }. لا يتم تنفيذ أي دفع وهمي مطلقاً.`,
    },
  ];

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="font-display text-3xl font-bold text-white mb-2">حالة خدمات DABERHA AI والبوابات الخارجية</h1>
          <p className="text-slate-400 text-sm">
            تلتزم منصة DABERHA AI بالشفافية التامة: نعرض الحالة الحقيقية لكل خدمة تعمل خلف الكواليس دون محاكاة أو نتائج وهمية.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refreshPublicConfig()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl neon-btn-glass text-sm text-slate-200 whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-4 h-4" />
          <span>تحديث الحالة</span>
        </button>
      </div>

      <div className="space-y-4">
        {items.map((item) => (
          <div
            key={item.name}
            className="rounded-2xl glass-panel p-5 flex items-start gap-4"
          >
            <div className="mt-0.5 shrink-0">
              {item.ready ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-400" />
              )}
            </div>
            <div className="space-y-1 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-white">{item.name}</h2>
                <span
                  className={`text-xs font-medium ${
                    item.ready ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {item.ready ? 'مفعّلة وجاهزة' : 'بانتظار بيانات الربط'}
                </span>
              </div>
              <p className="text-sm text-slate-300/85 leading-relaxed">{item.detail}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-8 rounded-2xl glass-panel p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
          <div>
            <h3 className="font-display text-sm font-bold text-white">توثيق ربط بوابة Qi Card في إعدادات الخادم</h3>
            <p className="text-xs text-slate-400 mt-1 leading-6">
              تُحفظ جميع بيانات التاجر حصراً في متغيرات بيئة الخادم (Secrets) وفق ملف <span className="font-mono text-sky-300">.env.example</span> مع تسجيل رابط الإشعارات الموقّع <span className="font-mono text-sky-300" dir="ltr">/api/payments/qicard/webhook</span> ولا تُكشف أي بيانات سرية في المتصفح.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate({ page: 'pricing' })}
          className="px-4 py-2.5 rounded-xl neon-btn-primary font-semibold text-sm whitespace-nowrap shrink-0"
        >
          عرض الباقات
        </button>
      </div>
    </main>
  );
}
