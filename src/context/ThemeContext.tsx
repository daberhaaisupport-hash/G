import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { parseJsonResponse } from '../utils/safeJson';
import {
  getGtaCampaignStatus,
  GTA_CAMPAIGN_EXPIRY_UTC_MS,
  resolveEffectiveTheme,
  sanitizeThemePreference,
  type AppThemeId,
  type GtaCampaignStatus,
} from '../utils/themeCampaignLogic';

const LOCAL_STORAGE_KEY = 'daberha_theme_preference';

interface ThemeContextValue {
  /** Saved theme preference (default | light | gta-vi) */
  savedTheme: AppThemeId;
  /** Currently rendered theme (accounts for temporary live preview & server expiry enforcement) */
  activeTheme: AppThemeId;
  /** Temporary preview theme if user is previewing before activating */
  previewingTheme: AppThemeId | null;
  /** Authoritative server-synced campaign status (Asia/Baghdad) */
  campaign: GtaCampaignStatus;
  /** True while syncing theme choice to server DB */
  savingTheme: boolean;
  /** Optional status/error message */
  themeError: string | null;
  /** Persist and immediately apply theme choice */
  selectTheme: (next: AppThemeId) => Promise<{ ok: boolean; error?: string }>;
  /** Start/clear temporary live preview without saving */
  setPreviewTheme: (next: AppThemeId | null) => void;
  /** Refresh authoritative server time/status */
  refreshCampaignStatus: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStoredLocalTheme(): AppThemeId {
  try {
    return sanitizeThemePreference(window.localStorage.getItem(LOCAL_STORAGE_KEY));
  } catch {
    return 'default';
  }
}

function writeStoredLocalTheme(theme: AppThemeId): void {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, theme);
  } catch {
    // ignore private browsing restrictions
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { user, settings, publicThemeCampaign, apiFetch } = useAuth();

  const [savedTheme, setSavedTheme] = useState<AppThemeId>(() => readStoredLocalTheme());
  const [previewingTheme, setPreviewingTheme] = useState<AppThemeId | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [tickNowMs, setTickNowMs] = useState<number>(() => Date.now());
  const [savingTheme, setSavingTheme] = useState(false);
  const [themeError, setThemeError] = useState<string | null>(null);
  const syncedUserIdRef = useRef<number | null>(null);

  const authoritativeNowMs = tickNowMs + serverOffsetMs;

  // Sync authoritative server clock offset from /api/public/config (avoids duplicate startup request)
  useEffect(() => {
    if (publicThemeCampaign && typeof publicThemeCampaign.serverNowMs === 'number') {
      const localNow = Date.now();
      setServerOffsetMs(publicThemeCampaign.serverNowMs - localNow);
      setTickNowMs(localNow);
    }
  }, [publicThemeCampaign]);

  const refreshCampaignStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/public/theme-status', {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      const parsed = await parseJsonResponse<GtaCampaignStatus>(res, '');
      if (parsed.ok && parsed.data && typeof parsed.data.serverNowMs === 'number') {
        const localNow = Date.now();
        setServerOffsetMs(parsed.data.serverNowMs - localNow);
        setTickNowMs(localNow);
      }
    } catch {
      // Keep current offset gracefully if offline
    }
  }, []);

  // Poll server time only while the temporary campaign is still active (zero polling once expired)
  useEffect(() => {
    if (Date.now() + serverOffsetMs >= GTA_CAMPAIGN_EXPIRY_UTC_MS) {
      return undefined;
    }
    const interval = window.setInterval(() => {
      setTickNowMs(Date.now());
      void refreshCampaignStatus();
    }, 300_000);
    return () => window.clearInterval(interval);
  }, [refreshCampaignStatus, serverOffsetMs]);

  // Schedule exact auto-expiry trigger when campaign expiry is within 24 hours
  useEffect(() => {
    const remaining = GTA_CAMPAIGN_EXPIRY_UTC_MS - authoritativeNowMs;
    if (remaining > 0 && remaining <= 24 * 60 * 60 * 1000) {
      const timer = window.setTimeout(() => {
        setTickNowMs(Date.now());
        void refreshCampaignStatus();
      }, remaining + 250);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [authoritativeNowMs, refreshCampaignStatus]);

  // Sync saved theme from authenticated user's database settings upon login
  useEffect(() => {
    if (!user) {
      syncedUserIdRef.current = null;
      return;
    }
    if (settings?.themePreference && syncedUserIdRef.current !== user.id) {
      syncedUserIdRef.current = user.id;
      const dbTheme = sanitizeThemePreference(settings.themePreference);
      setSavedTheme(dbTheme);
      writeStoredLocalTheme(dbTheme);
    }
  }, [user, settings?.themePreference]);

  const campaign = useMemo(
    () => getGtaCampaignStatus(authoritativeNowMs),
    [authoritativeNowMs]
  );

  // If campaign expires while user is on GTA VI (or previewing it), revert automatically
  useEffect(() => {
    if (campaign.expired) {
      if (previewingTheme === 'gta-vi') {
        setPreviewingTheme(null);
      }
      if (savedTheme === 'gta-vi') {
        setSavedTheme('default');
        writeStoredLocalTheme('default');
      }
    }
  }, [campaign.expired, previewingTheme, savedTheme]);

  const desiredTheme = previewingTheme ?? savedTheme;
  const resolved = useMemo(
    () =>
      resolveEffectiveTheme({
        userChoice: desiredTheme,
        serverNowMs: authoritativeNowMs,
      }),
    [desiredTheme, authoritativeNowMs]
  );

  const activeTheme = resolved.effectiveTheme;

  // Apply data-theme directly on <html> immediately with zero reload
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = activeTheme;
    root.classList.toggle('theme-gta-vi', activeTheme === 'gta-vi');
    root.classList.toggle('theme-light', activeTheme === 'light');
  }, [activeTheme]);

  const selectTheme = useCallback(
    async (next: AppThemeId): Promise<{ ok: boolean; error?: string }> => {
      const cleanNext = sanitizeThemePreference(next);
      setThemeError(null);

      // Re-verify against server-offset clock before activating GTA VI
      if (cleanNext === 'gta-vi' && getGtaCampaignStatus(Date.now() + serverOffsetMs).expired) {
        const msg = 'انتهت فترة ثيم GTA VI SPECIAL EDITION بتاريخ 10 ديسمبر 2026 (بتوقيت بغداد) ولا يمكن تفعيله بعد انتهاء المدة.';
        setThemeError(msg);
        return { ok: false, error: msg };
      }

      // Immediate UI update + localStorage persistence
      setPreviewingTheme(null);
      setSavedTheme(cleanNext);
      writeStoredLocalTheme(cleanNext);

      if (!user) {
        return { ok: true };
      }

      setSavingTheme(true);
      try {
        const res = await apiFetch('/api/auth/theme', {
          method: 'PATCH',
          body: JSON.stringify({ themePreference: cleanNext }),
        });
        const parsed = await parseJsonResponse<{
          ok?: boolean;
          themePreference?: AppThemeId;
          campaign?: GtaCampaignStatus;
        }>(res, 'تعذّر حفظ إعداد المظهر.');

        if (parsed.data?.campaign && typeof parsed.data.campaign.serverNowMs === 'number') {
          const localNow = Date.now();
          setServerOffsetMs(parsed.data.campaign.serverNowMs - localNow);
          setTickNowMs(localNow);
        }

        if (!parsed.ok) {
          const fallbackTheme: AppThemeId = cleanNext === 'gta-vi' ? 'default' : savedTheme;
          setSavedTheme(fallbackTheme);
          writeStoredLocalTheme(fallbackTheme);
          const err = parsed.errorAr || 'تعذّر حفظ إعداد المظهر.';
          setThemeError(err);
          return { ok: false, error: err };
        }

        return { ok: true };
      } finally {
        setSavingTheme(false);
      }
    },
    [apiFetch, savedTheme, serverOffsetMs, user]
  );

  const setPreviewTheme = useCallback(
    (next: AppThemeId | null) => {
      if (next === 'gta-vi' && campaign.expired) return;
      setPreviewingTheme(next);
    },
    [campaign.expired]
  );

  return (
    <ThemeContext.Provider
      value={{
        savedTheme,
        activeTheme,
        previewingTheme,
        campaign,
        savingTheme,
        themeError,
        selectTheme,
        setPreviewTheme,
        refreshCampaignStatus,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
