import React from 'react';
import { Globe, Hand, Info, X } from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { getCuratedLanguageByCode } from '../i18n/languageRegistry';

/**
 * Transparent, non-silent language notice banner.
 * Appears ONLY when the user selects a partial-UI ISO 639-3 language or Sign Language,
 * ensuring the platform NEVER switches UI language silently without telling the user.
 */
export const LanguageTransparencyBanner: React.FC = () => {
  const {
    activeEntry,
    dictionaryCode,
    isPartialUiFallback,
    isSignLanguage,
    bannerDismissedFor,
    dismissBanner,
    openSelectorWithTab,
    t,
  } = useI18n();

  if (!isPartialUiFallback && !isSignLanguage) return null;
  if (bannerDismissedFor === activeEntry.code) return null;

  const fallbackLangEntry = getCuratedLanguageByCode(dictionaryCode);
  const fallbackLabel = fallbackLangEntry?.nativeName || dictionaryCode.toUpperCase();

  return (
    <div
      data-testid="language-transparency-banner"
      className={`border-b ${
        isSignLanguage
          ? 'bg-violet-950/55 border-violet-500/30 text-violet-100'
          : 'bg-sky-950/50 border-sky-500/25 text-sky-100'
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3 text-xs">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          {isSignLanguage ? (
            <Hand className="w-4 h-4 text-violet-300 shrink-0 mt-0.5 sm:mt-0" />
          ) : (
            <Info className="w-4 h-4 text-sky-300 shrink-0 mt-0.5 sm:mt-0" />
          )}
          <div className="min-w-0">
            <span className="font-bold me-1.5">
              {isSignLanguage
                ? t('lang.signBannerTitle', {
                    language: activeEntry.nativeName,
                    iso: activeEntry.iso6393.toUpperCase(),
                  })
                : t('lang.partialUiBannerTitle', {
                    language: activeEntry.nativeName,
                    iso: activeEntry.iso6393.toUpperCase(),
                  })}
            </span>
            <span className="text-slate-300">
              {isSignLanguage
                ? t('lang.signBannerBody', {
                    language: activeEntry.nativeName,
                    fallback: fallbackLabel,
                  })
                : t('lang.partialUiBannerBody', {
                    language: activeEntry.nativeName,
                    fallback: fallbackLabel,
                    dir: activeEntry.dir.toUpperCase(),
                  })}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isSignLanguage ? (
            <button
              type="button"
              onClick={() => openSelectorWithTab('sign-study')}
              className="px-2.5 py-1 rounded-lg bg-violet-500/25 border border-violet-400/40 text-violet-200 hover:bg-violet-500/35 font-semibold transition cursor-pointer whitespace-nowrap"
            >
              {t('lang.signStudyButton')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openSelectorWithTab('full')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/20 border border-sky-400/35 text-sky-200 hover:bg-sky-500/30 font-semibold transition cursor-pointer whitespace-nowrap"
            >
              <Globe className="w-3 h-3" />
              <span>{t('lang.filterFullUi')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={dismissBanner}
            aria-label={t('common.close')}
            className="p-1 rounded-lg text-slate-400 hover:text-white transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
