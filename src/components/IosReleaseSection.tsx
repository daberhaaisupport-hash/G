import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  Fingerprint,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tag,
} from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { parseJsonResponse } from '../utils/safeJson';
import { copyCodeSnippet } from '../utils/smartCopyLogic';
import type { PublicIosReleasePayload } from '../utils/iosReleaseLogic';
import type { AppRoute } from './Navbar';

interface IosReleaseSectionProps {
  onNavigate: (next: AppRoute) => void;
}

function AppleLogoIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
    </svg>
  );
}

function getSafeExternalHttpsUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://')) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function getSafeIpaDownloadHref(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (trimmed === '/api/public/ios-release/file') {
    return trimmed;
  }
  return getSafeExternalHttpsUrl(trimmed);
}

export function IosReleaseSection({ onNavigate }: IosReleaseSectionProps) {
  const { dictionaryCode, dir } = useI18n();
  const isArabic = dictionaryCode === 'ar';

  const [release, setRelease] = useState<PublicIosReleasePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSha, setCopiedSha] = useState(false);

  const fetchIosStatus = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await fetch('/api/public/ios-release', {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        const parsed = await parseJsonResponse<PublicIosReleasePayload>(
          res,
          isArabic
            ? 'تعذّر التحقق من حالة إصدار iOS حالياً.'
            : 'Unable to check iOS release availability right now.'
        );
        if (parsed.ok && parsed.data) {
          setRelease(parsed.data);
        } else {
          setError(
            parsed.errorAr ||
              (isArabic ? 'تعذّر جلب معلومات إصدار iOS.' : 'Unable to load iOS release details.')
          );
        }
      } catch {
        setError(
          isArabic
            ? 'تعذّر الاتصال بالخادم للتحقق من حالة إصدار iOS.'
            : 'Could not reach the server to verify the iOS release status.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isArabic]
  );

  useEffect(() => {
    void fetchIosStatus(false);
  }, [fetchIosStatus]);

  const safeIpaHref = release?.available ? getSafeIpaDownloadHref(release.downloadUrl) : null;
  const safeReleasePageHref = getSafeExternalHttpsUrl(release?.releasePageUrl);
  const isReady = Boolean(release?.available && safeIpaHref && release.sha256 && release.fileSizeFormatted);
  const isUnsignedKSign = (release?.signingMode || 'unsigned_ksign') === 'unsigned_ksign';

  const displayVersion = release?.version || release?.targetVersion || '1.0.1';
  const displayBuild = release?.buildNumber || release?.targetBuildNumber || 2;
  const displayBundleId = release?.bundleId || 'ai.daberha.ios';
  const displayMinIos = release?.minIosVersion || 'iOS 15.0+';
  const displayFileName = release?.fileName || 'DABERHA-AI.ipa';
  const exactBytesLabel =
    release?.fileSizeBytes && release.fileSizeBytes > 0
      ? `${release.fileSizeBytes.toLocaleString('en-US')} bytes`
      : null;

  const highlights = isArabic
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

  return (
    <section
      id="ios-download-section"
      aria-labelledby="ios-release-heading"
      data-testid="ios-release-section"
      dir={dir}
      className="relative overflow-hidden rounded-3xl glass-panel p-6 sm:p-8 lg:p-10 border border-indigo-400/25 shadow-[0_24px_70px_-28px_rgba(99,102,241,0.32)]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-indigo-500/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-sky-500/12 blur-3xl"
      />

      {/* Header Row */}
      <div className="relative flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 sm:gap-5">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-slate-100/15 via-indigo-400/20 to-sky-400/15 border border-indigo-300/35 flex items-center justify-center text-white shadow-[0_0_28px_-8px_rgba(129,140,248,0.5)] shrink-0">
            <AppleLogoIcon className="w-8 h-8 sm:w-10 sm:h-10 text-white" />
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-indigo-200/90">
              {isUnsignedKSign
                ? isArabic
                  ? 'تطبيق iPhone وiPad الرسمي · حزمة IPA غير موقّعة (تتطلب التوقيع عبر KSign)'
                  : 'Official iPhone & iPad App · Unsigned IPA (Requires KSign Signing)'
                : isArabic
                  ? 'تطبيق iPhone وiPad الرسمي · حزمة IPA موقّعة'
                  : 'Official iPhone & iPad App · Signed IPA'}
            </p>
            <h2
              id="ios-release-heading"
              data-testid="ios-release-heading"
              className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight"
            >
              <span dir="ltr" className="inline-block">
                <span className="neon-text-gradient">DABERHA AI</span> for iOS
              </span>
            </h2>
            <p className="text-sm text-slate-300 max-w-2xl leading-relaxed">
              {isArabic
                ? 'التطبيق الأصلي لأجهزة iPhone وiPad — مزوّد بتسجيل دخول Google الآمن عبر Apple ASWebAuthenticationSession، وماسح QR أصلي بكاميرا AVFoundation مع الفلاش، وحفظ الجلسة، ومحفظة DABERHA WALLET.'
                : 'Native iPhone & iPad app featuring Apple ASWebAuthenticationSession for Google OAuth, native AVFoundation QR scanner with torch toggle, persistent login sessions, and DABERHA WALLET.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void fetchIosStatus(true)}
          disabled={refreshing}
          className="daberha-pressable inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl neon-btn-glass text-xs text-slate-200 hover:text-indigo-200 shrink-0 disabled:opacity-60 whitespace-nowrap"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-indigo-300' : ''}`} />
          <span>{isArabic ? 'تحديث حالة iOS' : 'Refresh iOS status'}</span>
        </button>
      </div>

      {/* Key Specs Row (Unboxed Typographic Grid with Tabular Figures) */}
      <div className="relative mt-6 pt-6 border-t border-white/10 grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Tag className="w-3.5 h-3.5 text-indigo-300 shrink-0" aria-hidden="true" />
            <span>{isArabic ? 'الإصدار ورقم البناء' : 'Version & Build'}</span>
          </div>
          <div
            data-testid="ios-meta-version"
            dir="ltr"
            className="font-mono tabular-nums text-sm sm:text-base font-bold text-white whitespace-nowrap"
          >
            Version {displayVersion}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-400" dir="ltr">
            Build {displayBuild}
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <FileArchive className="w-3.5 h-3.5 text-sky-300 shrink-0" aria-hidden="true" />
            <span>{isArabic ? 'حجم ملف IPA' : 'IPA File Size'}</span>
          </div>
          <div
            data-testid="ios-meta-size"
            dir={isReady ? 'ltr' : dir}
            className={`${isReady ? 'font-mono tabular-nums' : 'font-display'} text-sm sm:text-base font-bold text-white`}
          >
            {isReady && release?.fileSizeFormatted
              ? release.fileSizeFormatted
              : isUnsignedKSign
                ? isArabic
                  ? 'بانتظار رفع IPA غير الموقّع'
                  : 'Pending Unsigned IPA'
                : isArabic
                  ? 'بانتظار التوقيع والنشر'
                  : 'Pending signed IPA'}
          </div>
          {isReady && exactBytesLabel ? (
            <div className="text-[11px] font-mono tabular-nums text-slate-400" dir="ltr">
              {exactBytesLabel}
            </div>
          ) : (
            <div className="text-[11px] text-slate-400">
              {isArabic ? 'يُعرض الحجم الحقيقي فور النشر' : 'Real size shown upon release'}
            </div>
          )}
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Smartphone className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
            <span>{isArabic ? 'النظام المدعوم' : 'Minimum iOS'}</span>
          </div>
          <div dir="ltr" className="font-mono tabular-nums text-sm sm:text-base font-bold text-white">
            {displayMinIos}
          </div>
          <div className="text-[11px] text-slate-400">iPhone &amp; iPad</div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-violet-300 shrink-0" aria-hidden="true" />
            <span>Bundle ID</span>
          </div>
          <div dir="ltr" className="font-mono text-sm sm:text-base font-bold text-white">
            {displayBundleId}
          </div>
          <div className="text-[11px] font-mono text-slate-400" dir="ltr">
            {displayFileName}
          </div>
        </div>
      </div>

      {/* Action Area (Strict Honesty Gate: Live Download when verified, clear status when awaiting GitHub Actions IPA) */}
      <div className="relative mt-6 pt-6 border-t border-white/10 space-y-5">
        {loading ? (
          <div className="flex items-center gap-3 py-3 text-sm text-slate-300">
            <Loader2 className="w-5 h-5 animate-spin text-indigo-400 shrink-0" />
            <span>
              {isArabic
                ? 'جارٍ التحقق من توفر حزمة IPA الرسمية...'
                : 'Checking official iOS IPA availability...'}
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
              onClick={() => void fetchIosStatus(true)}
              className="daberha-pressable px-4 py-2 min-h-[44px] rounded-xl neon-btn-glass text-xs text-white shrink-0 whitespace-nowrap"
            >
              {isArabic ? 'إعادة المحاولة' : 'Retry'}
            </button>
          </div>
        ) : isReady && safeIpaHref && release ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <p className={`text-xs font-semibold ${isUnsignedKSign ? 'text-amber-300' : 'text-emerald-300'}`}>
                  {isArabic ? release.statusMessageAr : release.statusMessageEn}
                </p>
                <div
                  dir="ltr"
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300 font-mono tabular-nums"
                >
                  <span>{displayFileName}</span>
                  <span aria-hidden="true" className="text-slate-500">·</span>
                  <span>v{displayVersion} (Build {displayBuild})</span>
                  <span aria-hidden="true" className="text-slate-500">·</span>
                  <span>{release.fileSizeFormatted}</span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
                <a
                  href={safeIpaHref}
                  download={displayFileName}
                  rel="noopener noreferrer"
                  data-testid="ios-ipa-download-btn"
                  className="daberha-pressable inline-flex items-center justify-center gap-2 px-6 py-3.5 min-h-[48px] rounded-2xl bg-gradient-to-r from-indigo-500 via-blue-600 to-sky-500 hover:from-indigo-400 hover:to-sky-400 text-white text-sm sm:text-base font-bold shadow-[0_14px_34px_-12px_rgba(99,102,241,0.65)] whitespace-nowrap"
                >
                  <Download className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>{isArabic ? 'تحميل لنظام iOS (IPA)' : 'Download for iOS'}</span>
                  {release.fileSizeFormatted && (
                    <span dir="ltr" className="text-xs font-mono opacity-90">
                      ({release.fileSizeFormatted})
                    </span>
                  )}
                </a>

                {safeReleasePageHref && (
                  <a
                    href={safeReleasePageHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="ios-github-release-link"
                    className="daberha-pressable inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[48px] rounded-2xl neon-btn-glass text-xs sm:text-sm font-semibold text-indigo-100 hover:text-white whitespace-nowrap"
                  >
                    <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>GitHub Release</span>
                  </a>
                )}
              </div>
            </div>

            {isUnsignedKSign && (
              <div
                data-testid="ios-unsigned-ksign-notice"
                className="rounded-2xl bg-amber-500/[0.09] border border-amber-400/30 p-4 flex items-start gap-3 text-xs sm:text-sm text-amber-100 leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                <p>
                  {isArabic
                    ? 'تنبيه مهم: هذه حزمة IPA غير موقّعة (Unsigned IPA) وليست موقّعة بشهادة Apple ولا تُثبّت مباشرة من Safari. يلزم تنزيل الملف ثم توقيعه لاحقاً عبر KSign قبل التثبيت على iPhone أو iPad.'
                    : 'Important: This is an Unsigned IPA — it is NOT Apple-signed and cannot be installed directly from Safari. Download the IPA file and sign it using KSign before installing on iPhone or iPad.'}
                </p>
              </div>
            )}

            {/* Verified iOS SHA-256 Checksum */}
            <div className="rounded-2xl bg-[#070A14]/80 border border-white/10 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <Fingerprint className="w-4 h-4 text-indigo-300 shrink-0" aria-hidden="true" />
                  <span>
                    {isArabic
                      ? 'بصمة التحقق الموثّقة لملف IPA (SHA-256)'
                      : 'Verified IPA Checksum (SHA-256)'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopySha()}
                  className={`daberha-pressable inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-medium whitespace-nowrap ${
                    copiedSha
                      ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                      : 'neon-btn-glass text-indigo-200'
                  }`}
                >
                  {copiedSha ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>
                    {copiedSha
                      ? isArabic
                        ? 'تم النسخ'
                        : 'Copied'
                      : isArabic
                        ? 'نسخ SHA-256'
                        : 'Copy SHA-256'}
                  </span>
                </button>
              </div>
              <code
                dir="ltr"
                data-testid="ios-sha256-value"
                className="block font-mono text-xs text-indigo-200 break-all select-all text-left"
              >
                {release.sha256}
              </code>
            </div>
          </div>
        ) : (
          <div
            data-testid="ios-awaiting-ipa-banner"
            className="rounded-2xl bg-indigo-500/[0.08] border border-indigo-400/30 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3.5">
              <div className="p-2.5 rounded-xl bg-indigo-500/15 border border-indigo-400/30 shrink-0 mt-0.5">
                <Clock className="w-5 h-5 text-indigo-300" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-display text-base font-bold text-indigo-100">
                  {isUnsignedKSign
                    ? isArabic
                      ? 'إصدار iOS 1.0.1 (Build 2) — بانتظار رفع Unsigned IPA (يتطلب KSign)'
                      : 'iOS v1.0.1 (Build 2) — Awaiting Unsigned IPA Release (Requires KSign)'
                    : isArabic
                      ? 'إصدار iOS 1.0.1 (Build 2) جاهز للبناء والتوقيع عبر macOS 15'
                      : 'iOS v1.0.1 (Build 2) Ready for Signed macOS 15 IPA Release'}
                </h3>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-2xl">
                  {isArabic
                    ? release?.integrityNoteAr ||
                      'لا نعرض أي رابط IPA غير حقيقي أو حجم تقديري. فور تشغيل GitHub Actions على macOS 15 ورفع DABERHA-AI-unsigned.ipa إلى GitHub Release وربطه، يُفعّل زر Download for iOS مع الحجم الحقيقي وبصمة SHA-256. ملاحظة: الحزمة غير موقّعة ولا تُثبّت مباشرة من Safari، وتحتاج توقيعاً لاحقاً عبر KSign.'
                    : release?.integrityNoteEn ||
                      'We never show placeholder IPA links or estimated file sizes. Once DABERHA-AI-unsigned.ipa is built on GitHub Actions (macOS 15), published to GitHub Release, and linked, Download for iOS activates with verified size and SHA-256. Note: this IPA is unsigned, cannot be installed directly from Safari, and requires signing via KSign.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate({ page: 'tool', slug: 'chat' })}
                className="daberha-pressable inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl neon-btn-glass text-xs sm:text-sm font-semibold text-white whitespace-nowrap w-full sm:w-auto"
              >
                <span>{isArabic ? 'استخدام DABERHA AI على Safari الآن' : 'Open DABERHA AI in Safari Now'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Highlights + Transparency Footer */}
        {highlights.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            {highlights.slice(0, 3).map((item, idx) => (
              <div
                key={`ios-highlight-${idx}`}
                className="rounded-xl bg-[#070A14]/65 border border-white/[0.08] p-3.5 text-xs text-slate-300 leading-relaxed"
              >
                {item}
              </div>
            ))}
          </div>
        )}

        <div className="flex items-start gap-2 text-xs text-slate-400 leading-relaxed">
          <Info className="w-4 h-4 text-indigo-300 shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            {isArabic
              ? 'خيار iOS منفصل بالكامل عن نسخة Android APK أعلاه ولا يؤثر على روابط أو إصدارات Android.'
              : 'DABERHA AI for iOS is fully separate from the Android APK release above and never alters existing Android download links or versions.'}
          </p>
        </div>
      </div>
    </section>
  );
}
