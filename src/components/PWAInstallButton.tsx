import { useState } from 'react';
import { CheckCircle2, Download, RefreshCw, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'navbar' | 'drawer' | 'card';
}

export function PWAInstallButton({ variant = 'navbar' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  // Navbar compact button: only appear when native prompt is ready (or iOS) and not installed
  if (variant === 'navbar') {
    if (isInstalled) return null;
    if (!isInstallable && !isIOS) return null;

    return (
      <>
        <button
          type="button"
          onClick={() => {
            if (isInstallable) {
              void install();
            } else {
              setShowGuideModal(true);
            }
          }}
          title="تثبيت تطبيق DABERHA AI الفوري (يتحدث تلقائياً)"
          className="daberha-pressable inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl neon-btn-glass text-xs font-medium text-emerald-300 border-emerald-400/35 hover:text-emerald-200 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>تثبيت</span>
        </button>

        {showGuideModal && (
          <InstallGuideModal isIOS={isIOS} onClose={() => setShowGuideModal(false)} />
        )}
      </>
    );
  }

  // Mobile drawer full-width button
  if (variant === 'drawer') {
    if (isInstalled) return null;
    if (!isInstallable && !isIOS) return null;

    return (
      <>
        <button
          type="button"
          onClick={() => {
            if (isInstallable) {
              void install();
            } else {
              setShowGuideModal(true);
            }
          }}
          className="w-full py-2.5 px-4 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-sm font-semibold text-emerald-200 flex items-center justify-center gap-2"
        >
          <Smartphone className="w-4 h-4" />
          <span>{isIOS ? 'تثبيت التطبيق على iPhone / iPad' : 'تثبيت تطبيق DABERHA AI الآن'}</span>
        </button>

        {showGuideModal && (
          <InstallGuideModal isIOS={isIOS} onClose={() => setShowGuideModal(false)} />
        )}
      </>
    );
  }

  // Full Card variant (used prominently on /download page)
  return (
    <section className="rounded-3xl glass-panel p-5 sm:p-7 border border-emerald-400/25 space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="p-2.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 shrink-0 mt-0.5">
            <RefreshCw className="w-5 h-5 text-emerald-300" />
          </div>
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
              <span>متاح الآن · تحديثات تلقائية فورية</span>
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white">
              تثبيت التطبيق الفوري على هاتفك (يتحدث تلقائياً مع كل تحديث للموقع)
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-2xl">
              يُثبّت DABERHA AI مباشرة على شاشة هاتفك الأندرويد كأيقونة تطبيق مستقلة بملء الشاشة دون شريط متصفح، وكل تحديث جديد نضيفه للموقع يصلك تلقائياً دون الحاجة لإعادة التنزيل.
            </p>
          </div>
        </div>

        <div className="shrink-0">
          {isInstalled ? (
            <div className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs sm:text-sm font-semibold text-emerald-200">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>التطبيق مثبّت ويستقبل التحديثات تلقائياً</span>
            </div>
          ) : isInstallable ? (
            <button
              type="button"
              onClick={() => void install()}
              className="daberha-pressable inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[46px] rounded-xl neon-btn-primary text-sm font-bold w-full md:w-auto"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>تثبيت التطبيق الآن (ضغطة واحدة)</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowGuideModal(true)}
              className="daberha-pressable inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[46px] rounded-xl neon-btn-primary text-sm font-bold w-full md:w-auto"
            >
              <Smartphone className="w-4 h-4 shrink-0" />
              <span>{isIOS ? 'خطوات التثبيت على iPhone' : 'طريقة التثبيت الفوري على Android'}</span>
            </button>
          )}
        </div>
      </div>

      {showGuideModal && (
        <InstallGuideModal isIOS={isIOS} onClose={() => setShowGuideModal(false)} />
      )}
    </section>
  );
}

function InstallGuideModal({ isIOS, onClose }: { isIOS: boolean; onClose: () => void }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="خطوات تثبيت تطبيق DABERHA AI"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#070B16] border border-sky-400/30 p-6 shadow-2xl space-y-4 text-right"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {isIOS ? (
              <Share className="w-5 h-5 text-sky-400" />
            ) : (
              <Smartphone className="w-5 h-5 text-emerald-400" />
            )}
            <h3 className="font-display text-base font-bold text-white">
              {isIOS ? 'تثبيت DABERHA AI على iPhone / iPad' : 'تثبيت DABERHA AI الفوري على Android'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isIOS ? (
          <ol className="space-y-2.5 text-xs sm:text-sm text-slate-300 leading-relaxed list-decimal list-inside">
            <li>افتح الموقع باستخدام متصفح <strong>Safari</strong>.</li>
            <li>اضغط على زر <strong>المشاركة (Share)</strong> في الشريط السفلي.</li>
            <li>اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong> ثم اضغط <strong>إضافة</strong>.</li>
          </ol>
        ) : (
          <ol className="space-y-2.5 text-xs sm:text-sm text-slate-300 leading-relaxed list-decimal list-inside">
            <li>افتح الموقع في متصفح <strong>Google Chrome</strong> على هاتف Android.</li>
            <li>اضغط على قائمة النقاط الثلاث <strong>(⋮)</strong> في أعلى المتصفح.</li>
            <li>اختر <strong>تثبيت التطبيق (Install app)</strong> أو <strong>إضافة إلى الشاشة الرئيسية</strong>.</li>
            <li>سيظهر التطبيق كأيقونة كاملة على هاتفك ويستقبل جميع تحديثات الموقع تلقائياً.</li>
          </ol>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 min-h-[44px] rounded-xl neon-btn-glass text-sm font-medium text-white"
        >
          حسناً، فهمت
        </button>
      </div>
    </div>
  );
}
