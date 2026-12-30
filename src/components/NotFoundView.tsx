import type { MouseEvent as ReactMouseEvent } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Compass, Headphones, Home, SearchX } from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { isSpaPrimaryClick } from '../utils/seoMetaLogic';
import { BrandLogo } from './BrandLogo';
import type { AppRoute } from './Navbar';

interface NotFoundViewProps {
  requestedPath?: string;
  statusCode?: 404 | 410;
  onNavigate: (next: AppRoute) => void;
}

export function NotFoundView({
  requestedPath,
  statusCode = 404,
  onNavigate,
}: NotFoundViewProps) {
  const { locale, dir } = useI18n();
  const isArabic = locale === 'ar';
  const safePath = (requestedPath || (typeof window !== 'undefined' ? window.location.pathname : '/404'))
    .slice(0, 140);

  const handleLinkClick = (e: ReactMouseEvent<HTMLAnchorElement>, target: AppRoute) => {
    if (!isSpaPrimaryClick(e)) return;
    e.preventDefault();
    onNavigate(target);
  };

  const title =
    statusCode === 410
      ? isArabic
        ? 'تمت إزالة هذه الصفحة نهائياً'
        : 'This Page Is No Longer Available'
      : isArabic
        ? 'الصفحة التي تبحث عنها غير موجودة'
        : 'Page Not Found';

  const subtitle =
    statusCode === 410
      ? isArabic
        ? 'هذا الرابط تمت إزالته نهائياً من منصة دبّرها\u00A0AI ولم يعد متاحاً.'
        : 'This URL has been permanently removed from DABERHA\u00A0AI.'
      : isArabic
        ? 'يبدو أن الرابط الذي حاولت فتحه غير صحيح أو تم نقله أو لم يعد متاحاً داخل منصة دبّرها\u00A0AI.'
        : 'The link you followed may be broken, mistyped, or no longer available on DABERHA\u00A0AI.';

  return (
    <main
      dir={dir}
      data-testid="daberha-not-found-page"
      data-http-status={String(statusCode)}
      className="min-h-[72vh] w-full flex items-center justify-center px-4 py-12 sm:py-16"
    >
      <section className="w-full max-w-2xl glass-panel rounded-3xl border border-sky-400/20 bg-slate-950/75 p-6 sm:p-10 shadow-2xl shadow-sky-950/40">
        <div className="flex flex-col items-center text-center">
          <div className="mb-5 flex items-center gap-3">
            <BrandLogo size={36} />
          </div>

          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-sky-400/25 bg-sky-500/10 text-sky-300">
            <SearchX className="h-8 w-8" aria-hidden="true" />
          </div>

          <p className="font-mono text-5xl sm:text-6xl font-extrabold tracking-tight text-sky-300">
            {statusCode}
          </p>

          <h1 className="mt-3 text-2xl sm:text-3xl font-bold text-slate-50 leading-snug">
            {title}
          </h1>

          <p className="mt-3 max-w-xl text-sm sm:text-base text-slate-300 leading-relaxed">
            {subtitle}
          </p>

          <div className="mt-5 w-full max-w-md rounded-xl border border-slate-700/70 bg-slate-900/80 px-4 py-2.5 text-xs text-slate-400">
            <span className="block text-[11px] text-slate-500 mb-1">
              {isArabic ? 'المسار المطلوب' : 'Requested URL'}
            </span>
            <code
              dir="ltr"
              className="block truncate font-mono text-sky-200/90"
              data-testid="not-found-requested-path"
            >
              {safePath}
            </code>
          </div>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3 w-full">
            <a
              href="/"
              onClick={(e) => handleLinkClick(e, { page: 'home' })}
              data-testid="not-found-home-btn"
              className="neon-btn-primary inline-flex items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-bold text-white shadow-lg shadow-sky-600/25 transition-all cursor-pointer"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              <span>{isArabic ? 'العودة إلى الصفحة الرئيسية' : 'Back to Home'}</span>
              {isArabic ? (
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              )}
            </a>
          </div>

          <div className="mt-8 w-full border-t border-slate-800/80 pt-6">
            <p className="mb-3 text-xs font-medium text-slate-400">
              {isArabic ? 'أو انتقل مباشرة إلى أحد الأقسام الرئيسية:' : 'Or explore key sections:'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <a
                href="/discover"
                onClick={(e) => handleLinkClick(e, { page: 'discover' })}
                className="flex items-center justify-center gap-2 rounded-xl border border-slate-700/70 bg-slate-900/60 px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-200 hover:border-sky-400/40 hover:bg-slate-800/80 hover:text-white transition-colors"
              >
                <Compass className="h-4 w-4 text-sky-400" aria-hidden="true" />
                <span>{isArabic ? 'استكشاف الأدوات' : 'Explore Tools'}</span>
              </a>
              <a
                href="/guides"
                onClick={(e) => handleLinkClick(e, { page: 'guides', slug: null })}
                className="flex items-center justify-center gap-2 rounded-xl border border-slate-700/70 bg-slate-900/60 px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-200 hover:border-sky-400/40 hover:bg-slate-800/80 hover:text-white transition-colors"
              >
                <BookOpen className="h-4 w-4 text-sky-400" aria-hidden="true" />
                <span>{isArabic ? 'الأدلة التعليمية' : 'Guides'}</span>
              </a>
              <a
                href="/support"
                onClick={(e) => handleLinkClick(e, { page: 'support', ticketId: null })}
                className="flex items-center justify-center gap-2 rounded-xl border border-slate-700/70 bg-slate-900/60 px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-200 hover:border-sky-400/40 hover:bg-slate-800/80 hover:text-white transition-colors"
              >
                <Headphones className="h-4 w-4 text-sky-400" aria-hidden="true" />
                <span>{isArabic ? 'الدعم الفني' : 'Support'}</span>
              </a>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
