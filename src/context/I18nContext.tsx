import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { TRANSLATION_DICTIONARIES, translateKey } from '../i18n/dictionaries';
import { detectBrowserPreferredLanguageCode } from '../i18n/languageDetector';
import {
  CURATED_LANGUAGES,
  getCuratedLanguageByCode,
  getScriptFontStylesheetUrl,
} from '../i18n/languageRegistry';
import type {
  AiLanguageMode,
  FullUiLanguageCode,
  LanguageEntry,
  TextDirection,
  TranslationKey,
} from '../i18n/types';
import { useAuth } from './AuthContext';

const STORAGE_KEY = 'daberha_i18n_v1';

interface PersistedI18nState {
  code: string;
  aiLanguageMode: AiLanguageMode;
  customEntry?: LanguageEntry | null;
}

const DEFAULT_ENTRY: LanguageEntry =
  getCuratedLanguageByCode('ar') || CURATED_LANGUAGES[0];

function readPersistedState(): PersistedI18nState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedI18nState>;
    if (!parsed || typeof parsed.code !== 'string' || !parsed.code.trim()) return null;
    return {
      code: parsed.code.trim(),
      aiLanguageMode: parsed.aiLanguageMode === 'manual' ? 'manual' : 'auto',
      customEntry: parsed.customEntry ?? null,
    };
  } catch {
    return null;
  }
}

function writePersistedState(state: PersistedI18nState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore private storage restrictions
  }
}

function resolveInitialEntry(): {
  entry: LanguageEntry;
  aiLanguageMode: AiLanguageMode;
  hadStoredPref: boolean;
} {
  const stored = readPersistedState();
  if (stored) {
    const curated = getCuratedLanguageByCode(stored.code);
    if (curated) {
      return {
        entry: curated,
        aiLanguageMode: stored.aiLanguageMode,
        hadStoredPref: true,
      };
    }
    if (stored.customEntry && stored.customEntry.code) {
      return {
        entry: stored.customEntry,
        aiLanguageMode: stored.aiLanguageMode,
        hadStoredPref: true,
      };
    }
  }
  return {
    entry: DEFAULT_ENTRY,
    aiLanguageMode: 'auto',
    hadStoredPref: false,
  };
}

export interface I18nContextValue {
  /** Active BCP-47 / ISO 639-3 code (e.g. 'ar', 'en', 'ar-IQ', 'ja', 'ckb', 'sux', 'ase') */
  language: string;
  /** Alias for language (BCP-47 / ISO 639-3 code) */
  locale: string;
  /** Full metadata entry for active language */
  activeEntry: LanguageEntry;
  /** Which full UI dictionary pack renders the interface */
  dictionaryCode: FullUiLanguageCode;
  /** Active text direction ('rtl' or 'ltr') */
  dir: TextDirection;
  isRtl: boolean;
  /** Whether the selected language falls back to another UI dictionary with transparent notice */
  isPartialUiFallback: boolean;
  /** Whether the selected language is a visual/gesture sign language */
  isSignLanguage: boolean;
  /** AI response language policy: 'auto' (match user message) or 'manual' (force activeEntry) */
  aiLanguageMode: AiLanguageMode;
  setAiLanguageMode: (mode: AiLanguageMode) => void;
  /** Switch active language immediately without reloading page or losing chat history */
  setLanguage: (codeOrEntry: string | LanguageEntry) => void;
  /** Auto-detect and switch to the user's browser language */
  detectBrowserLanguage: () => LanguageEntry;
  /** Translate a dictionary key with optional {var} interpolation */
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  /** Locale-aware date formatting */
  formatDate: (date: Date | string | number, options?: Intl.DateTimeFormatOptions) => string;
  /** Locale-aware number formatting */
  formatNumber: (value: number) => string;
  /** Global Language Selector modal state */
  selectorOpen: boolean;
  setSelectorOpen: (open: boolean) => void;
  selectorInitialTab: 'all' | 'full' | 'regional' | 'dialect' | 'indigenous' | 'historical' | 'sign' | 'sign-study';
  openSelectorWithTab: (
    tab?: 'all' | 'full' | 'regional' | 'dialect' | 'indigenous' | 'historical' | 'sign' | 'sign-study'
  ) => void;
  /** Transparency banner dismissal state per language code */
  bannerDismissedFor: string | null;
  dismissBanner: () => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, settings, apiFetch } = useAuth();
  const initialRef = useRef<ReturnType<typeof resolveInitialEntry> | null>(null);
  if (!initialRef.current) {
    initialRef.current = resolveInitialEntry();
  }

  const [activeEntry, setActiveEntry] = useState<LanguageEntry>(initialRef.current.entry);
  const [aiLanguageMode, setAiLanguageModeState] = useState<AiLanguageMode>(
    initialRef.current.aiLanguageMode
  );
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [selectorInitialTab, setSelectorInitialTab] = useState<
    'all' | 'full' | 'regional' | 'dialect' | 'indigenous' | 'historical' | 'sign' | 'sign-study'
  >('all');
  const [bannerDismissedFor, setBannerDismissedFor] = useState<string | null>(null);

  const syncedServerUserRef = useRef<number | null>(null);

  // Sync user's saved DB language preference on login (only if they haven't explicitly picked one locally in this browser)
  useEffect(() => {
    if (!user || !settings?.preferredLanguage) return;
    if (syncedServerUserRef.current === user.id) return;
    syncedServerUserRef.current = user.id;

    const stored = readPersistedState();
    if (stored) return; // Honor explicit client choice first

    const serverCode = settings.preferredLanguage.trim();
    if (!serverCode || serverCode === activeEntry.code) return;

    const curated = getCuratedLanguageByCode(serverCode);
    if (curated) {
      setActiveEntry(curated);
      writePersistedState({ code: curated.code, aiLanguageMode });
      return;
    }

    // Lookup non-curated ISO 639-3 code from server catalog
    void fetch(`/api/languages/${encodeURIComponent(serverCode)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { language?: LanguageEntry } | null) => {
        if (data?.language) {
          setActiveEntry(data.language);
          writePersistedState({
            code: data.language.code,
            aiLanguageMode,
            customEntry: data.language,
          });
        }
      })
      .catch(() => {});
  }, [user, settings?.preferredLanguage, activeEntry.code, aiLanguageMode]);

  // Apply lang, dir, script data attribute, and on-demand script font stylesheet to <html>
  useEffect(() => {
    const html = document.documentElement;
    html.lang = activeEntry.code;
    html.dir = activeEntry.dir;
    html.dataset.script = activeEntry.script;
    html.dataset.langCode = activeEntry.code;

    const fontUrl = getScriptFontStylesheetUrl(activeEntry.script);
    if (fontUrl) {
      const linkId = `daberha-script-font-${activeEntry.script}`;
      if (!document.getElementById(linkId)) {
        const link = document.createElement('link');
        link.id = linkId;
        link.rel = 'stylesheet';
        link.href = fontUrl;
        document.head.appendChild(link);
      }
    }
  }, [activeEntry]);

  const persistToServerIfLoggedIn = useCallback(
    (entry: LanguageEntry) => {
      if (!user) return;
      const body: Record<string, string> = {
        preferredLanguage: entry.code.slice(0, 24),
      };
      if (entry.legacyDialectSlug) {
        body.preferredDialect = entry.legacyDialectSlug;
      }
      void apiFetch('/api/auth/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => {});
    },
    [user, apiFetch]
  );

  const setLanguage = useCallback(
    (codeOrEntry: string | LanguageEntry) => {
      let resolved: LanguageEntry | null = null;
      if (typeof codeOrEntry === 'string') {
        resolved = getCuratedLanguageByCode(codeOrEntry);
        if (!resolved) {
          // Attempt live lookup from full ISO 639-3 backend registry
          void fetch(`/api/languages/${encodeURIComponent(codeOrEntry)}`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data: { language?: LanguageEntry } | null) => {
              if (data?.language) {
                setActiveEntry(data.language);
                setBannerDismissedFor(null);
                writePersistedState({
                  code: data.language.code,
                  aiLanguageMode,
                  customEntry: data.language,
                });
                persistToServerIfLoggedIn(data.language);
              }
            })
            .catch(() => {});
          return;
        }
      } else {
        resolved = codeOrEntry;
      }

      if (!resolved) return;
      setActiveEntry(resolved);
      setBannerDismissedFor(null);
      const isCurated = Boolean(getCuratedLanguageByCode(resolved.code));
      writePersistedState({
        code: resolved.code,
        aiLanguageMode,
        customEntry: isCurated ? null : resolved,
      });
      persistToServerIfLoggedIn(resolved);
    },
    [aiLanguageMode, persistToServerIfLoggedIn]
  );

  const setAiLanguageMode = useCallback(
    (mode: AiLanguageMode) => {
      setAiLanguageModeState(mode);
      const isCurated = Boolean(getCuratedLanguageByCode(activeEntry.code));
      writePersistedState({
        code: activeEntry.code,
        aiLanguageMode: mode,
        customEntry: isCurated ? null : activeEntry,
      });
    },
    [activeEntry]
  );

  const detectBrowserLanguage = useCallback((): LanguageEntry => {
    const langs =
      typeof navigator !== 'undefined'
        ? navigator.languages && navigator.languages.length > 0
          ? navigator.languages
          : [navigator.language]
        : ['ar'];
    const detectedCode = detectBrowserPreferredLanguageCode(langs);
    const entry = getCuratedLanguageByCode(detectedCode) || DEFAULT_ENTRY;
    setLanguage(entry);
    return entry;
  }, [setLanguage]);

  const dictionaryCode: FullUiLanguageCode = useMemo(() => {
    const candidate = activeEntry.uiDictionaryCode;
    return TRANSLATION_DICTIONARIES[candidate] ? candidate : 'en';
  }, [activeEntry.uiDictionaryCode]);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) =>
      translateKey(dictionaryCode, key, vars),
    [dictionaryCode]
  );

  const formatDate = useCallback(
    (date: Date | string | number, options?: Intl.DateTimeFormatOptions) => {
      try {
        const d = date instanceof Date ? date : new Date(date);
        if (Number.isNaN(d.getTime())) return String(date);
        return new Intl.DateTimeFormat(activeEntry.code, options).format(d);
      } catch {
        try {
          return new Intl.DateTimeFormat(dictionaryCode, options).format(new Date(date));
        } catch {
          return String(date);
        }
      }
    },
    [activeEntry.code, dictionaryCode]
  );

  const formatNumber = useCallback(
    (value: number) => {
      try {
        return new Intl.NumberFormat(activeEntry.code).format(value);
      } catch {
        return new Intl.NumberFormat('en').format(value);
      }
    },
    [activeEntry.code]
  );

  const openSelectorWithTab = useCallback(
    (
      tab:
        | 'all'
        | 'full'
        | 'regional'
        | 'dialect'
        | 'indigenous'
        | 'historical'
        | 'sign'
        | 'sign-study' = 'all'
    ) => {
      setSelectorInitialTab(tab);
      setSelectorOpen(true);
    },
    []
  );

  const dismissBanner = useCallback(() => {
    setBannerDismissedFor(activeEntry.code);
  }, [activeEntry.code]);

  const isPartialUiFallback =
    activeEntry.supportTier === 'ai_partial_ui' || activeEntry.supportTier === 'ai_limited';
  const isSignLanguage = activeEntry.supportTier === 'sign_visual';

  const value = useMemo<I18nContextValue>(
    () => ({
      language: activeEntry.code,
      locale: activeEntry.code,
      activeEntry,
      dictionaryCode,
      dir: activeEntry.dir,
      isRtl: activeEntry.dir === 'rtl',
      isPartialUiFallback,
      isSignLanguage,
      aiLanguageMode,
      setAiLanguageMode,
      setLanguage,
      detectBrowserLanguage,
      t,
      formatDate,
      formatNumber,
      selectorOpen,
      setSelectorOpen,
      selectorInitialTab,
      openSelectorWithTab,
      bannerDismissedFor,
      dismissBanner,
    }),
    [
      activeEntry,
      dictionaryCode,
      isPartialUiFallback,
      isSignLanguage,
      aiLanguageMode,
      setAiLanguageMode,
      setLanguage,
      detectBrowserLanguage,
      t,
      formatDate,
      formatNumber,
      selectorOpen,
      selectorInitialTab,
      openSelectorWithTab,
      bannerDismissedFor,
      dismissBanner,
    ]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}
