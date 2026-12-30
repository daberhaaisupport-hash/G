import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  Fingerprint,
  Info,
  ListChecks,
  Loader2,
  MessageSquare,
  RefreshCw,
  Shield,
  Smartphone,
  Sparkles,
  Tag,
  Tv,
} from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { parseJsonResponse } from '../utils/safeJson';
import { copyCodeSnippet } from '../utils/smartCopyLogic';
import type { PublicAndroidReleasePayload } from '../utils/androidReleaseLogic';
import { BrandLogo } from './BrandLogo';
import { IosReleaseSection } from './IosReleaseSection';
import type { AppRoute } from './Navbar';
import { PWAInstallButton } from './PWAInstallButton';

interface AndroidDownloadViewProps {
  onNavigate: (next: AppRoute) => void;
}

const DOWNLOADER_APP_CODE = '3045734' as const;

const DOWNLOADER_STEPS_AR = [
  {
    step: 1,
    text: 'افتح تطبيق Downloader على التلفزيون أو TV Box.',
    illustration: 'tv' as const,
  },
  {
    step: 2,
    text: 'اكتب الرقم 3045734 في خانة إدخال الكود.',
    illustration: 'input' as const,
  },
  {
    step: 3,
    text: 'اضغط Go.',
    illustration: 'go' as const,
  },
  {
    step: 4,
    text: 'ستُفتح صفحة تنزيل DABERHA AI.',
    illustration: 'page' as const,
  },
] as const;

const DOWNLOADER_STEPS_EN = [
  {
    step: 1,
    text: 'Open the Downloader app on your Android TV or TV Box.',
    illustration: 'tv' as const,
  },
  {
    step: 2,
    text: 'Enter the code 3045734 in the URL / Code input field.',
    illustration: 'input' as const,
  },
  {
    step: 3,
    text: 'Press Go.',
    illustration: 'go' as const,
  },
  {
    step: 4,
    text: 'The official DABERHA AI download page will open.',
    illustration: 'page' as const,
  },
] as const;

function DownloaderAppIcon({ className = 'w-11 h-11' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="downloader-app-bg" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FF7A18" />
          <stop offset="0.55" stopColor="#F95700" />
          <stop offset="1" stopColor="#C83200" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="56" height="56" rx="14" fill="url(#downloader-app-bg)" />
      <rect x="4.75" y="4.75" width="54.5" height="54.5" rx="13.25" stroke="white" strokeOpacity="0.28" strokeWidth="1.5" />
      <path
        d="M32 15V39M32 39L21 28M32 39L43 28"
        stroke="white"
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M18 47H46" stroke="white" strokeWidth="4.8" strokeLinecap="round" />
    </svg>
  );
}

function DownloaderStepGraphic({ type }: { type: 'tv' | 'input' | 'go' | 'page' }) {
  if (type === 'tv') {
    return (
      <svg viewBox="0 0 120 64" fill="none" className="w-full h-16" aria-hidden="true">
        <rect x="14" y="6" width="92" height="46" rx="8" fill="#071329" stroke="#38BDF8" strokeOpacity="0.45" strokeWidth="1.5" />
        <rect x="46" y="54" width="28" height="4" rx="2" fill="#38BDF8" fillOpacity="0.45" />
        <rect x="47" y="16" width="26" height="26" rx="7" fill="#F95700" />
        <path d="M60 22V34M60 34L55 29M60 34L65 29" stroke="white" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M54 37.5H66" stroke="white" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (type === 'input') {
    return (
      <svg viewBox="0 0 120 64" fill="none" className="w-full h-16" aria-hidden="true">
        <rect x="10" y="16" width="100" height="32" rx="8" fill="#071329" stroke="#38BDF8" strokeOpacity="0.55" strokeWidth="1.5" />
        <text
          x="60"
          y="37"
          textAnchor="middle"
          fill="#E0F2FE"
          fontSize="14"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          fontWeight="700"
          letterSpacing="2"
        >
          3045734
        </text>
      </svg>
    );
  }
  if (type === 'go') {
    return (
      <svg viewBox="0 0 120 64" fill="none" className="w-full h-16" aria-hidden="true">
        <rect x="26" y="16" width="68" height="32" rx="9" fill="#0284C7" stroke="#7DD3FC" strokeWidth="1.5" />
        <text
          x="60"
          y="37"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="15"
          fontFamily="system-ui, -apple-system, sans-serif"
          fontWeight="800"
          letterSpacing="1"
        >
          Go
        </text>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 120 64" fill="none" className="w-full h-16" aria-hidden="true">
      <rect x="14" y="6" width="92" height="52" rx="8" fill="#071329" stroke="#38BDF8" strokeOpacity="0.45" strokeWidth="1.5" />
      <rect x="22" y="14" width="76" height="8" rx="3" fill="#0EA5E9" fillOpacity="0.25" />
      <text
        x="60"
        y="37"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="10"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="700"
      >
        DABERHA AI
      </text>
      <rect x="34" y="43" width="52" height="8" rx="4" fill="#38BDF8" fillOpacity="0.35" />
    </svg>
  );
}

function getInstallSteps(isArabic: boolean, fileName: string) {
  if (isArabic) {
    return [
      {
        step: 1,
        title: 'تنزيل ملف APK الرسمي من هذه الصفحة',
        body: `اضغط على زر «تحميل DABERHA AI» أعلاه لبدء التحميل المباشر لملف ${fileName} إلى مجلد التنزيلات (Downloads) في هاتفك.`,
      },
      {
        step: 2,
        title: 'مطابقة بصمة SHA-256 للتحقق من سلامة الملف',
        body: 'انسخ قيمة SHA-256 المعروضة في قسم التحقق وقارنها مع بصمة الملف الذي تم تنزيله على جهازك لضمان اكتمال التحميل وعدم تعرّضه لأي تعديل.',
      },
      {
        step: 3,
        title: 'السماح بتثبيت التطبيقات غير المعروفة',
        body: 'افتح ملف APK؛ وإذا طلب Android إذن التثبيت، اضغط «الإعدادات» (Settings) ثم فعّل خيار «السماح من هذا المصدر» للمتصفح أو مدير الملفات.',
      },
      {
        step: 4,
        title: 'إتمام التثبيت أو التحديث المباشر',
        body: 'عُد للخلف واضغط «تثبيت» أو «تحديث» (Install / Update) وانتظر بضع ثوانٍ حتى يكتمل التثبيت فوق 1.0.4 أو 1.0.3 دون فقدان بياناتك أو إعداداتك.',
      },
      {
        step: 5,
        title: 'تشغيل التطبيق واستخدام الميكروفون والكاميرا وQR Login',
        body: 'افتح DABERHA AI واسمح بصلاحية الميكروفون للإدخال الصوتي العربي في المحادثة وبصلاحية الكاميرا لمسح QR Login عند الطلب لتعمل الميزتان بسلاسة.',
      },
    ];
  }
  return [
    {
      step: 1,
      title: 'Download the official APK from this page',
      body: `Tap the Download button above to download ${fileName} directly to your device Downloads folder.`,
    },
    {
      step: 2,
      title: 'Verify the SHA-256 checksum',
      body: 'Copy the SHA-256 hash shown in the verification card and compare it against your downloaded file to ensure full integrity.',
    },
    {
      step: 3,
      title: 'Allow installing unknown apps',
      body: 'Open the downloaded APK. If Android prompts for permission, tap Settings and enable "Allow from this source" for your browser or file manager.',
    },
    {
      step: 4,
      title: 'Complete installation or direct in-place update',
      body: 'Go back and tap Install or Update. Upgrading from v1.0.4 or v1.0.3 keeps all your user data, session, and app settings intact.',
    },
    {
      step: 5,
      title: 'Launch DABERHA AI & allow Microphone or Camera when needed',
      body: 'Open the app and grant Microphone permission for Arabic voice-to-text chat input or Camera permission for QR Quick Login when prompted.',
    },
  ];
}

function formatReleaseDate(iso: string | null | undefined, isArabic: boolean): string {
  if (!iso) return isArabic ? 'لم يُنشر بعد' : 'Not published yet';
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
      return new Intl.DateTimeFormat(isArabic ? 'ar-IQ' : 'en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }).format(new Date(iso));
    }
    return iso.slice(0, 10);
  } catch {
    return iso.slice(0, 10);
  }
}

function getSafeDownloadHref(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (trimmed === '/api/public/android-release/file') return trimmed;
  if (/^\/api\/public\/android-release\/archive\/[0-9]+\.[0-9]+(\.[0-9]+)?(-[a-zA-Z0-9._-]+)?$/.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('https://')) return trimmed;
  return null;
}

export function AndroidDownloadView({ onNavigate }: AndroidDownloadViewProps) {
  const { dictionaryCode, dir } = useI18n();
  const isArabic = dictionaryCode === 'ar';

  const [release, setRelease] = useState<PublicAndroidReleasePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSha, setCopiedSha] = useState(false);
  const [copiedDownloaderCode, setCopiedDownloaderCode] = useState(false);
  const [copyFallbackHint, setCopyFallbackHint] = useState(false);

  const fetchReleaseStatus = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await fetch('/api/public/android-release', {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        const parsed = await parseJsonResponse<PublicAndroidReleasePayload>(
          res,
          isArabic
            ? 'تعذّر التحقق من توفر ملف APK حالياً.'
            : 'Unable to check APK release availability right now.'
        );
        if (parsed.ok && parsed.data) {
          setRelease(parsed.data);
        } else {
          setError(
            parsed.errorAr ||
              (isArabic ? 'تعذّر جلب معلومات الإصدار.' : 'Unable to load release details.')
          );
        }
      } catch {
        setError(
          isArabic
            ? 'تعذّر الاتصال بالخادم للتحقق من حالة إصدار Android.'
            : 'Could not reach the server to verify the Android release status.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isArabic]
  );

  useEffect(() => {
    void fetchReleaseStatus(false);
  }, [fetchReleaseStatus]);

  const safeDownloadHref = release?.available ? getSafeDownloadHref(release.downloadUrl) : null;
  const isReadyToDownload = Boolean(release?.available && safeDownloadHref && release.sha256);
  const downloaderSteps = isArabic ? DOWNLOADER_STEPS_AR : DOWNLOADER_STEPS_EN;
  const activeFileName = release?.fileName || 'DABERHA_AI_1.0.5.apk';
  const installSteps = getInstallSteps(isArabic, activeFileName);
  const previousReleases = (release?.previousReleases || []).filter((item) =>
    Boolean(getSafeDownloadHref(item.downloadUrl))
  );
  const changelogItems = isArabic
    ? release?.changelog || []
    : release?.changelogEn && release.changelogEn.length > 0
      ? release.changelogEn
      : release?.changelog || [];

  const handleCopySha = async () => {
    if (!release?.sha256) return;
    const res = await copyCodeSnippet(release.sha256);
    if (res.ok) {
      setCopiedSha(true);
      window.setTimeout(() => setCopiedSha(false), 1800);
    }
  };

  const handleCopyDownloaderCode = async () => {
    const res = await copyCodeSnippet(DOWNLOADER_APP_CODE);
    if (res.ok) {
      setCopyFallbackHint(false);
      setCopiedDownloaderCode(true);
      window.setTimeout(() => setCopiedDownloaderCode(false), 2200);
    } else {
      setCopyFallbackHint(true);
      window.setTimeout(() => setCopyFallbackHint(false), 3200);
    }
  };

  const handleOpenDownloadPage = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    onNavigate({ page: 'download' });
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      window.scrollTo(0, 0);
    }
  };

  const exactBytesLabel =
    release?.fileSizeBytes && release.fileSizeBytes > 0
      ? `${release.fileSizeBytes.toLocaleString('en-US')} bytes`
      : null;

  return (
    <main dir={dir} className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6 sm:space-y-8">
      {/* Clear Platform Selector Bar: Android (APK) vs iOS (iPhone & iPad) */}
      <nav
        aria-label={isArabic ? 'اختيار نظام التشغيل' : 'Choose platform'}
        data-testid="download-platform-switcher"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl glass-panel border border-white/10 px-4 py-3"
      >
        <p className="text-xs sm:text-sm font-medium text-slate-300">
          {isArabic
            ? 'اختر نسختك الرسمية من تطبيق DABERHA AI:'
            : 'Choose your official DABERHA AI app platform:'}
        </p>
        <div className="flex items-center gap-2">
          <a
            href="#android-download-section"
            className="daberha-pressable inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-sky-500/15 border border-sky-400/35 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 whitespace-nowrap"
          >
            <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span dir="ltr">Android (APK)</span>
          </a>
          <a
            href="#ios-download-section"
            className="daberha-pressable inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-indigo-500/15 border border-indigo-400/35 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25 whitespace-nowrap"
          >
            <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span dir="ltr">iOS (iPhone &amp; iPad)</span>
          </a>
        </div>
      </nav>

      {/* Hero Release Card (Android APK — 100% preserved) */}
      <section
        id="android-download-section"
        className="relative overflow-hidden rounded-3xl glass-panel p-6 sm:p-8 lg:p-10 border border-sky-400/20"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full bg-sky-500/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -right-24 w-72 h-72 rounded-full bg-violet-500/15 blur-3xl"
        />

        <div className="relative flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 sm:gap-5">
            <div className="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-sky-500/20 via-indigo-500/15 to-violet-500/20 border border-sky-400/35 flex items-center justify-center shadow-[0_0_32px_-8px_rgba(56,189,248,0.55)] shrink-0">
              <BrandLogo size={48} showWordmark={false} />
            </div>

            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-sky-300">
                <Smartphone className="w-4 h-4 shrink-0" />
                <span>
                  {isArabic
                    ? 'مركز تنزيل تطبيق Android الرسمي · APK'
                    : 'Official Android Download Center · Direct APK'}
                </span>
              </div>
              <h1
                data-testid="android-release-heading"
                className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold text-white tracking-tight"
              >
                <span dir="ltr" className="inline-block">
                  <span className="neon-text-gradient">DABERHA AI</span>{' '}
                  Android{release?.version ? ` ${release.version}` : ''}
                </span>
              </h1>
              <p className="text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">
                {isArabic
                  ? 'التطبيق الرسمي لمنصة DABERHA AI على نظام Android — يتضمن إصلاح الميكروفون والتحويل الصوتي للعربية وتوحيد أذونات الكاميرا والميكروفون ودعم QR Login مع بصمة SHA-256 موثّقة.'
                  : 'The official DABERHA AI Android app — featuring Arabic microphone voice-to-text, unified Camera & Microphone runtime permissions, QR Login support, and verified SHA-256 integrity checksums.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void fetchReleaseStatus(true)}
            disabled={refreshing}
            className="daberha-pressable inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl neon-btn-glass text-xs text-slate-200 hover:text-sky-200 shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-sky-300' : ''}`} />
            <span>{isArabic ? 'تحديث الحالة' : 'Refresh status'}</span>
          </button>
        </div>

        {/* Strict Honest Download Action Area */}
        <div className="relative mt-7 pt-6 border-t border-white/10">
          {loading ? (
            <div className="flex items-center gap-3 py-4 text-sm text-slate-300">
              <Loader2 className="w-5 h-5 animate-spin text-sky-400 shrink-0" />
              <span>
                {isArabic
                  ? 'جارٍ التحقق من توفر ملف APK الرسمي ومعلومات الإصدار...'
                  : 'Verifying official APK availability and release metadata...'}
              </span>
            </div>
          ) : error ? (
            <div className="rounded-2xl bg-rose-500/10 border border-rose-400/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-sm text-rose-200">
                <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => void fetchReleaseStatus(true)}
                className="daberha-pressable px-4 py-2 min-h-[44px] rounded-xl neon-btn-glass text-xs text-white shrink-0"
              >
                {isArabic ? 'إعادة المحاولة' : 'Retry'}
              </button>
            </div>
          ) : isReadyToDownload && safeDownloadHref && release ? (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
                    <span>
                      {isArabic
                        ? release.statusMessageAr
                        : 'Verified official release ready for direct download'}
                    </span>
                  </div>
                  <div
                    className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300 font-mono"
                    dir="ltr"
                  >
                    <span className="whitespace-nowrap">{release.fileName}</span>
                    <span aria-hidden="true" className="text-slate-500">·</span>
                    <span className="whitespace-nowrap">
                      v{release.version}
                      {release.versionCode ? ` (Build ${release.versionCode})` : ''}
                    </span>
                    {release.fileSizeFormatted && (
                      <>
                        <span aria-hidden="true" className="text-slate-500">·</span>
                        <span className="whitespace-nowrap">{release.fileSizeFormatted}</span>
                      </>
                    )}
                    {exactBytesLabel && (
                      <>
                        <span aria-hidden="true" className="text-slate-500">·</span>
                        <span className="whitespace-nowrap">{exactBytesLabel}</span>
                      </>
                    )}
                  </div>
                  <p className="text-xs text-sky-200/90">
                    {isArabic
                      ? 'أبرز التحديثات: إصلاح الميكروفون والتحويل الصوتي للعربية وتوحيد أذونات الكاميرا والميكروفون ودعم QR Login'
                      : 'Highlights: Microphone & Arabic voice-to-text fix, unified Camera/Mic permissions & QR Login'}
                  </p>
                </div>

                <a
                  href={safeDownloadHref}
                  download={release.fileName || undefined}
                  rel="noopener noreferrer"
                  data-testid="android-apk-download-btn"
                  className="daberha-pressable inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 px-6 py-3.5 min-h-[48px] rounded-2xl neon-btn-primary text-sm sm:text-base font-bold w-full sm:w-auto shrink-0 text-center"
                >
                  <Download className="w-5 h-5 shrink-0" />
                  <span className="whitespace-nowrap">
                    {isArabic
                      ? `تحميل DABERHA AI ${release.version} (APK)`
                      : `Download DABERHA AI ${release.version} (APK)`}
                  </span>
                  {release.fileSizeFormatted && (
                    <span className="text-xs opacity-90 font-mono whitespace-nowrap" dir="ltr">
                      ({release.fileSizeFormatted})
                    </span>
                  )}
                </a>
              </div>

              {(release.version === '1.0.5' || release.version === '1.0.4') && (
                <div
                  data-testid="android-signing-upgrade-notice"
                  className="rounded-2xl bg-emerald-500/[0.08] border border-emerald-400/30 p-4 flex items-start gap-3 text-xs sm:text-sm text-emerald-100 leading-relaxed"
                >
                  <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="font-bold text-emerald-200">
                      {isArabic
                        ? release.version === '1.0.5'
                          ? 'تحديث مباشر متوافق مع الإصدارين 1.0.4 و1.0.3:'
                          : 'تحديث مباشر متوافق مع الإصدار 1.0.3:'
                        : release.version === '1.0.5'
                          ? 'Seamless in-place upgrade over v1.0.4 & v1.0.3:'
                          : 'Seamless in-place upgrade over v1.0.3:'}
                    </p>
                    <p className="text-slate-200">
                      {isArabic ? (
                        <>
                          الإصدار <span dir="ltr" className="font-mono font-semibold text-white">{release.version}</span>{' '}
                          (رقم البناء <span dir="ltr" className="font-mono text-white">{release.versionCode || 6}</span>) موقّع بنفس شهادة Release الرسمية المستخدمة في{' '}
                          <span dir="ltr" className="font-mono text-white">1.0.4</span> و{' '}
                          <span dir="ltr" className="font-mono text-white">1.0.3</span> — يمكنك التثبيت فوق النسخة الحالية مباشرةً دون حذف التطبيق مع الحفاظ الكامل على حسابك وبياناتك وإعداداتك.
                        </>
                      ) : (
                        <>
                          Version <span dir="ltr" className="font-mono font-semibold text-white">{release.version}</span>{' '}
                          (<span dir="ltr" className="font-mono text-white">versionCode {release.versionCode || 6}</span>) is signed with the exact same RSA 4096-bit release key as{' '}
                          <span dir="ltr" className="font-mono text-white">1.0.4</span> &amp;{' '}
                          <span dir="ltr" className="font-mono text-white">1.0.3</span> — install directly over your existing app without uninstalling or losing any data or settings.
                        </>
                      )}
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div
              data-testid="android-preparing-banner"
              className="rounded-2xl bg-amber-500/[0.08] border border-amber-400/30 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3.5">
                <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/30 shrink-0 mt-0.5">
                  <Clock className="w-5 h-5 text-amber-300" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-display text-base sm:text-lg font-bold text-amber-200">
                    {isArabic
                      ? release?.statusMessageAr || 'التطبيق قيد التجهيز'
                      : 'Android Release In Preparation'}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-2xl">
                    {isArabic
                      ? 'ملف APK الرسمي لم يُنشر للتنزيل العام بعد. لا نعرض أي رابط تنزيل غير حقيقي؛ وسيُفعّل زر التنزيل المباشر مع بصمة SHA-256 الفعلية تلقائياً فور رفع الإصدار والتحقق من وجوده.'
                      : 'No official APK is published yet. We never display placeholder download links; direct download and verified SHA-256 checksum will appear automatically once published.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'tool', slug: 'chat' })}
                  className="daberha-pressable inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl neon-btn-primary text-xs sm:text-sm font-semibold w-full sm:w-auto"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>{isArabic ? 'استخدام منصة الويب الآن' : 'Use Web Platform Now'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'home' })}
                  className="daberha-pressable inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl neon-btn-glass text-xs sm:text-sm text-slate-200 w-full sm:w-auto"
                >
                  <Sparkles className="w-4 h-4 text-sky-300" />
                  <span>{isArabic ? 'استكشاف الأدوات' : 'Explore Tools'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Dedicated Separate iOS Release Card (DABERHA AI for iOS) */}
      <IosReleaseSection onNavigate={onNavigate} />

      {/* Release Metadata Cards */}
      <section
        aria-label={isArabic ? 'معلومات الإصدار' : 'Release metadata'}
        className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
      >
        <div className="rounded-2xl glass-panel p-4 sm:p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Tag className="w-4 h-4 text-sky-400 shrink-0" />
            <span>{isArabic ? 'رقم الإصدار' : 'Version'}</span>
          </div>
          <div
            data-testid="android-meta-version"
            className="font-display text-base sm:text-lg font-bold text-white"
            dir={release?.version ? 'ltr' : dir}
          >
            {release?.version ? `v${release.version}` : isArabic ? 'قيد التجهيز' : 'Preparing'}
          </div>
          {release?.versionCode && (
            <div className="text-[11px] font-mono text-slate-400" dir="ltr">
              versionCode {release.versionCode} · {release.packageName}
            </div>
          )}
        </div>

        <div className="rounded-2xl glass-panel p-4 sm:p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <FileArchive className="w-4 h-4 text-violet-400 shrink-0" />
            <span>{isArabic ? 'حجم الملف' : 'File Size'}</span>
          </div>
          <div
            data-testid="android-meta-size"
            className="font-display text-base sm:text-lg font-bold text-white"
            dir={release?.fileSizeFormatted ? 'ltr' : dir}
          >
            {release?.fileSizeFormatted || (isArabic ? 'غير متوفر بعد' : 'Not available')}
          </div>
          {exactBytesLabel && (
            <div className="text-[11px] font-mono text-slate-400" dir="ltr">
              {exactBytesLabel}
            </div>
          )}
        </div>

        <div className="rounded-2xl glass-panel p-4 sm:p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Calendar className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{isArabic ? 'تاريخ الإصدار' : 'Release Date'}</span>
          </div>
          <div data-testid="android-meta-date" className="font-display text-sm sm:text-base font-bold text-white">
            {formatReleaseDate(release?.updatedAtIso, isArabic)}
          </div>
        </div>

        <div className="rounded-2xl glass-panel p-4 sm:p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Smartphone className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>{isArabic ? 'متطلبات النظام' : 'Requirements'}</span>
          </div>
          <div className="font-display text-base sm:text-lg font-bold text-white" dir="ltr">
            {release?.minAndroidVersion || 'Android 8.0+'}
          </div>
        </div>
      </section>

      {/* SHA-256 Verification + Changelog */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* SHA-256 Verification Card */}
        <section className="lg:col-span-3 rounded-2xl glass-panel p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-xl bg-sky-500/15 border border-sky-400/25 shrink-0">
                <Fingerprint className="w-5 h-5 text-sky-300" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-base sm:text-lg font-bold text-white">
                  {isArabic ? 'التحقق من سلامة الملف (SHA-256)' : 'File Integrity Check (SHA-256)'}
                </h2>
                <p className="text-xs text-slate-400">
                  {isArabic
                    ? 'بصمة التحقق الحقيقية لمطابقة الملف بعد التنزيل'
                    : 'Verified cryptographic digest to confirm your downloaded APK'}
                </p>
              </div>
            </div>

            {release?.sha256 && (
              <button
                type="button"
                onClick={() => void handleCopySha()}
                className={`daberha-pressable inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl text-xs font-medium shrink-0 transition-all ${
                  copiedSha
                    ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                    : 'neon-btn-glass text-sky-200'
                }`}
              >
                {copiedSha ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>
                  {copiedSha
                    ? isArabic
                      ? 'تم النسخ'
                      : 'Copied'
                    : isArabic
                      ? 'نسخ البصمة'
                      : 'Copy SHA-256'}
                </span>
              </button>
            )}
          </div>

          <div className="rounded-xl bg-[#070A14]/80 border border-white/10 p-3.5 sm:p-4">
            {release?.sha256 ? (
              <code
                dir="ltr"
                data-testid="android-sha256-value"
                className="block font-mono text-xs sm:text-[13px] text-sky-300 break-all leading-relaxed select-all text-left"
              >
                {release.sha256}
              </code>
            ) : (
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                {isArabic
                  ? 'لا توجد بصمة SHA-256 حالياً لأن ملف APK ما زال قيد التجهيز. ستظهر البصمة الحقيقية المحسوبة مباشرة من الملف فور توفره.'
                  : 'No SHA-256 checksum is shown yet because the APK release is still being prepared.'}
              </p>
            )}
          </div>

          <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3.5 flex items-start gap-2.5 text-xs text-slate-300 leading-relaxed">
            <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p>
                {isArabic
                  ? release?.integrityNoteAr ||
                    'تُعرض هنا القيم المُتحقَّق منها فعلياً فقط دون أي ادعاءات غير مفحوصة.'
                  : 'The APK package structure (ZIP header & AndroidManifest.xml) and real SHA-256 digest are verified directly on the server before publishing.'}
              </p>
              <p className="text-slate-400">
                {isArabic
                  ? 'ملاحظة شفافية: يقتصر التحقق هنا على التأكد من توفر الملف الفعلي وبنية حزمة Android وبصمة SHA-256، ولا يُعد بديلاً عن فحص الحماية المثبّت على جهازك.'
                  : 'Transparency note: Verification covers file presence, Android APK package integrity, and SHA-256 matching, and does not replace your device security scanner.'}
              </p>
            </div>
          </div>
        </section>

        {/* Changelog Card */}
        <section className="lg:col-span-2 rounded-2xl glass-panel p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-violet-500/15 border border-violet-400/25 shrink-0">
              <ListChecks className="w-5 h-5 text-violet-300" />
            </div>
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-white">
                {isArabic ? 'ملاحظات التحديث' : 'Release Notes'}
              </h2>
              <p className="text-xs text-slate-400">
                {isArabic ? 'أبرز التحسينات في أحدث إصدار' : 'What’s new in the latest build'}
              </p>
            </div>
          </div>

          {release?.available && changelogItems.length > 0 ? (
            <ul data-testid="android-changelog-list" className="space-y-2.5 text-xs sm:text-sm text-slate-200 leading-relaxed">
              {changelogItems.map((item, idx) => (
                <li key={`${idx}-${item.slice(0, 16)}`} className="flex items-start gap-2.5">
                  <span className="mt-2 w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-xl bg-[#070A14]/60 border border-white/[0.08] p-4 text-xs sm:text-sm text-slate-400 leading-relaxed">
              {isArabic
                ? 'سيظهر سجل التغييرات الكامل هنا تلقائياً فور إطلاق الإصدار الرسمي للتطبيق بصيغة APK.'
                : 'The full release changelog will appear here automatically once the APK is published.'}
            </div>
          )}
        </section>
      </div>

      {/* Previous Archived Releases (e.g., v1.0.4 rollback availability) */}
      {previousReleases.length > 0 && (
        <section
          aria-label={isArabic ? 'الإصدارات السابقة المؤرشفة' : 'Archived previous releases'}
          data-testid="android-archived-releases-section"
          className="rounded-2xl glass-panel p-5 sm:p-6 space-y-4 border border-white/10"
        >
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-slate-500/15 border border-slate-400/25 shrink-0">
              <FileArchive className="w-5 h-5 text-slate-300" />
            </div>
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-white">
                {isArabic ? 'الإصدارات السابقة (الأرشيف)' : 'Previous Releases (Archive)'}
              </h2>
              <p className="text-xs text-slate-400">
                {isArabic
                  ? 'النسخ السابقة الموثّقة متاحة للتنزيل عند الحاجة للرجوع أو المقارنة'
                  : 'Verified earlier releases kept available for rollback or comparison'}
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {previousReleases.slice(0, 2).map((archived) => {
              const safeArchivedHref = getSafeDownloadHref(archived.downloadUrl);
              if (!safeArchivedHref) return null;
              return (
                <div
                  key={archived.version}
                  data-testid={`android-archive-item-${archived.version}`}
                  className="rounded-xl bg-[#070A14]/75 border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm font-semibold text-white" dir="ltr">
                      <span className="font-mono">DABERHA AI v{archived.version}</span>
                      {archived.versionCode && (
                        <span className="text-xs font-mono text-slate-400">
                          (Build {archived.versionCode})
                        </span>
                      )}
                      {archived.fileSizeFormatted && (
                        <>
                          <span aria-hidden="true" className="text-slate-500">·</span>
                          <span className="text-xs font-mono text-slate-300">{archived.fileSizeFormatted}</span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-slate-500">·</span>
                      <span className="text-xs font-mono text-slate-400">
                        {archived.fileSizeBytes.toLocaleString('en-US')} bytes
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 break-all text-left" dir="ltr">
                      SHA-256: <span className="text-sky-300/90 select-all">{archived.sha256}</span>
                    </div>
                  </div>

                  <a
                    href={safeArchivedHref}
                    download={archived.fileName}
                    rel="noopener noreferrer"
                    data-testid={`android-archive-download-${archived.version}`}
                    className="daberha-pressable inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl neon-btn-glass text-xs sm:text-sm font-semibold text-sky-200 hover:text-white shrink-0 w-full sm:w-auto"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>
                      {isArabic
                        ? `تنزيل ${archived.version} (أرشيف)`
                        : `Download ${archived.version} (Archive)`}
                    </span>
                  </a>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Download Using Downloader App (Android TV / TV Box) */}
      <section
        aria-labelledby="downloader-app-heading"
        data-testid="downloader-app-section"
        className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#030816] via-[#071631] to-[#020611] border border-sky-400/30 p-6 sm:p-8 lg:p-10 shadow-[0_24px_80px_-24px_rgba(14,165,233,0.35)]"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(56,189,248,0.06)_1px,transparent_1px),linear-gradient(to_bottom,rgba(56,189,248,0.06)_1px,transparent_1px)] bg-[size:36px_36px] [mask-image:radial-gradient(ellipse_at_center,black_45%,transparent_88%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 -right-24 w-80 h-80 rounded-full bg-sky-500/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -left-24 w-80 h-80 rounded-full bg-blue-600/20 blur-3xl"
        />

        <div className="relative space-y-7">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-sky-400/15 pb-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-4">
              <div className="flex items-center gap-2.5 shrink-0">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-300 shadow-[0_0_24px_-6px_rgba(56,189,248,0.55)]">
                  <Tv className="w-6 h-6 sm:w-7 sm:h-7" aria-hidden="true" />
                </div>
                <DownloaderAppIcon className="w-12 h-12 sm:w-14 sm:h-14 shrink-0 drop-shadow-[0_6px_18px_rgba(249,87,0,0.4)]" />
              </div>

              <div className="space-y-1 min-w-0">
                <p className="text-xs font-medium text-sky-300/90">
                  Android TV · Google TV · TV Box
                </p>
                <h2
                  id="downloader-app-heading"
                  className="font-display text-xl sm:text-2xl lg:text-3xl font-extrabold text-white tracking-tight"
                >
                  <span dir="ltr" className="inline-block">
                    Download Using Downloader App
                  </span>
                </h2>
                <p className="text-xs sm:text-sm text-slate-300">
                  {isArabic
                    ? 'الوصول السريع إلى صفحة تنزيل DABERHA AI على التلفزيون الذكي وأجهزة Android TV Box'
                    : 'Quick access to the DABERHA AI download page on Smart TVs and Android TV Boxes'}
                </p>
              </div>
            </div>
          </div>

          <div className="relative rounded-2xl bg-[#040c1d]/90 border border-sky-400/30 p-5 sm:p-7 lg:p-8 shadow-[inset_0_1px_0_rgba(125,211,252,0.18)]">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-3 text-center lg:text-start">
                <div className="text-xs font-medium text-sky-300/85">
                  {isArabic
                    ? 'كود تطبيق Downloader الرقمي الرسمي · DABERHA AI'
                    : 'Official Downloader App Numeric Code · DABERHA AI'}
                </div>

                <div
                  dir="ltr"
                  data-testid="downloader-code-value"
                  aria-label={`Downloader code ${DOWNLOADER_APP_CODE}`}
                  className="font-mono tabular-nums font-black text-4xl sm:text-6xl lg:text-7xl tracking-[0.18em] sm:tracking-[0.22em] text-white select-all drop-shadow-[0_0_28px_rgba(56,189,248,0.45)]"
                >
                  {DOWNLOADER_APP_CODE}
                </div>

                <p className="text-sm sm:text-base text-sky-100/90 font-medium">
                  {isArabic
                    ? 'أدخل هذا الكود داخل تطبيق Downloader لفتح صفحة تنزيل DABERHA AI مباشرة.'
                    : 'Enter this code in the Downloader app to access the official DABERHA AI download page.'}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-stretch justify-center gap-3 shrink-0 lg:min-w-[230px]">
                <button
                  type="button"
                  onClick={() => void handleCopyDownloaderCode()}
                  data-testid="copy-downloader-code-btn"
                  aria-label="COPY CODE 3045734"
                  className={`daberha-pressable inline-flex items-center justify-center gap-2.5 px-6 py-3.5 min-h-[48px] rounded-xl text-sm font-bold tracking-wide whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#040c1d] ${
                    copiedDownloaderCode
                      ? 'bg-emerald-500 text-slate-950 shadow-[0_0_28px_-4px_rgba(16,185,129,0.7)]'
                      : 'bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white shadow-[0_0_30px_-6px_rgba(14,165,233,0.65)]'
                  }`}
                >
                  {copiedDownloaderCode ? (
                    <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span dir="ltr">
                    {copiedDownloaderCode ? 'COPIED · 3045734' : 'COPY CODE'}
                  </span>
                </button>

                <a
                  href="/download"
                  onClick={handleOpenDownloadPage}
                  data-testid="open-download-page-btn"
                  className="daberha-pressable inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[48px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-sky-300/30 text-sky-100 hover:text-white text-sm font-semibold tracking-wide whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#040c1d]"
                >
                  <ExternalLink className="w-4 h-4 text-sky-300 shrink-0" aria-hidden="true" />
                  <span dir="ltr">OPEN DOWNLOAD PAGE</span>
                </a>
              </div>
            </div>

            {copyFallbackHint && (
              <p className="mt-3 text-xs text-sky-200 text-center lg:text-start">
                {isArabic ? (
                  <>
                    تعذّر النسخ التلقائي على متصفح التلفزيون — اكتب الكود{' '}
                    <span className="font-mono font-bold text-white" dir="ltr">
                      {DOWNLOADER_APP_CODE}
                    </span>{' '}
                    مباشرة في تطبيق Downloader.
                  </>
                ) : (
                  <>
                    Clipboard access unavailable on TV browser — type code{' '}
                    <span className="font-mono font-bold text-white" dir="ltr">
                      {DOWNLOADER_APP_CODE}
                    </span>{' '}
                    directly in Downloader.
                  </>
                )}
              </p>
            )}

            <div className="sr-only" aria-live="polite">
              {copiedDownloaderCode
                ? isArabic
                  ? `تم نسخ الكود ${DOWNLOADER_APP_CODE} بنجاح`
                  : `Code ${DOWNLOADER_APP_CODE} copied`
                : ''}
            </div>
          </div>

          <div className="space-y-3.5">
            <h3 className="font-display text-sm sm:text-base font-bold text-sky-100">
              {isArabic
                ? 'خطوات الاستخدام السريعة عبر تطبيق Downloader'
                : 'Quick 4-Step Guide via Downloader App'}
            </h3>

            <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
              {downloaderSteps.map((item) => (
                <li
                  key={item.step}
                  className="rounded-2xl bg-[#061126]/85 border border-sky-400/20 p-4 flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-sky-500/20 border border-sky-400/40 text-sky-200 font-mono tabular-nums text-xs font-bold">
                      {item.step}
                    </span>
                    <span className="text-[11px] font-mono text-sky-300/60" dir="ltr">
                      0{item.step} / 04
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#030916]/90 border border-white/[0.06] p-2">
                    <DownloaderStepGraphic type={item.illustration} />
                  </div>

                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed font-medium">
                    {item.text}
                  </p>
                </li>
              ))}
            </ol>
          </div>

          <div className="flex items-start gap-2.5 pt-2 border-t border-sky-400/15 text-xs text-slate-300 leading-relaxed">
            <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              {isReadyToDownload && release ? (
                isArabic ? (
                  <>
                    الإصدار الرسمي <span className="font-mono text-sky-200" dir="ltr">v{release.version}</span> متوفر حالياً على صفحة <span className="font-mono text-sky-200" dir="ltr">/download</span> ويمكن تنزيله مباشرة بعد إدخال الكود <span className="font-mono text-white font-semibold" dir="ltr">{DOWNLOADER_APP_CODE}</span>.
                  </>
                ) : (
                  <>
                    Official release <span className="font-mono text-sky-200" dir="ltr">v{release.version}</span> is live on <span className="font-mono text-sky-200" dir="ltr">/download</span> and ready to install directly after entering code <span className="font-mono text-white font-semibold" dir="ltr">{DOWNLOADER_APP_CODE}</span>.
                  </>
                )
              ) : isArabic ? (
                <>
                  ملاحظة شفافية: يوصلك الكود <span className="font-mono text-white font-semibold" dir="ltr">{DOWNLOADER_APP_CODE}</span> مباشرة إلى صفحة تنزيل DABERHA AI الرسمية (<span className="font-mono text-sky-200" dir="ltr">/download</span>).
                </>
              ) : (
                <>
                  Code <span className="font-mono text-white font-semibold" dir="ltr">{DOWNLOADER_APP_CODE}</span> opens the official DABERHA AI download page (<span className="font-mono text-sky-200" dir="ltr">/download</span>).
                </>
              )}
            </p>
          </div>
        </div>
      </section>

      {/* Instant Live-Updating App Install Card (PWA Auto-Update) */}
      <PWAInstallButton variant="card" />

      {/* Android APK Installation Guide */}
      <section className="rounded-3xl glass-panel p-5 sm:p-8 space-y-5">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/25 shrink-0">
            <Shield className="w-5 h-5 text-emerald-300" />
          </div>
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white">
              {isArabic ? 'تعليمات تثبيت APK على Android' : 'Android APK Installation Guide'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              {isArabic
                ? 'اتبع هذه الخطوات البسيطة لتثبيت تطبيق DABERHA AI بشكل سليم على هاتفك'
                : 'Follow these quick steps to safely install or update DABERHA AI on your Android device'}
            </p>
          </div>
        </div>

        <ol className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
          {installSteps.map((item) => (
            <li
              key={item.step}
              className={`rounded-2xl bg-[#070A14]/70 border border-white/10 p-4 sm:p-5 flex items-start gap-3.5 ${
                item.step === 5 ? 'md:col-span-2' : ''
              }`}
            >
              <span className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-400/35 text-sky-300 font-display font-bold text-sm flex items-center justify-center shrink-0">
                {item.step}
              </span>
              <div className="space-y-1 min-w-0">
                <h3 className="font-display text-sm sm:text-base font-bold text-white">
                  {item.title}
                </h3>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{item.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
