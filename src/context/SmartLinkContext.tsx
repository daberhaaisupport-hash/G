import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { parseJsonResponse } from '../utils/safeJson';
import {
  createDefaultSmartLinkConfig,
  evaluateSmartLinkEligibility,
  isDuplicateClickWithinWindow,
  validateSmartLinkUrl,
  type SmartLinkPageKey,
  type SmartLinkPublicRuntimeConfig,
} from '../utils/smartLinkPolicy';

interface SmartLinkContextValue {
  config: SmartLinkPublicRuntimeConfig | null;
  loading: boolean;
  pathname: string;
  authModalOpen: boolean;
  chatActive: boolean;
  isAndroidTv: boolean;
  setRouteContext: (pathname: string, authModalOpen: boolean, chatActive?: boolean) => void;
  refreshSmartLinkConfig: () => Promise<void>;
  canRenderPlacement: (pageKey: SmartLinkPageKey) => { allowed: boolean; reason: string; url: string };
  recordLegitimateClick: (pageKey: SmartLinkPageKey) => boolean;
}

const SmartLinkContext = createContext<SmartLinkContextValue | null>(null);

const SESSION_COUNT_KEY = 'daberha_smartlink_session_clicks_v1';
const LAST_CLICK_KEY = 'daberha_smartlink_last_click_ms_v1';

function detectAndroidTvBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  try {
    if (document.documentElement.getAttribute('data-tv-mode') === 'true') return true;
    const ua = navigator.userAgent || '';
    return /\b(Android TV|GoogleTV|AFTB|AFTT|AFTS|AFTM|AFTN|AFTK|MiBOX|BRAVIA|SMART-TV|SmartTV|TV Box)\b/i.test(
      ua
    );
  } catch {
    return false;
  }
}

function detectDeviceType(isTv: boolean): 'desktop' | 'tablet' | 'mobile' | 'tv' {
  if (isTv) return 'tv';
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth || 1280;
  if (w < 640) return 'mobile';
  if (w < 1024) return 'tablet';
  return 'desktop';
}

function readSessionCount(): number {
  try {
    const raw = window.sessionStorage.getItem(SESSION_COUNT_KEY);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

function readLastClickMs(): number | null {
  try {
    const raw = window.sessionStorage.getItem(LAST_CLICK_KEY);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function writeSessionClickState(count: number, nowMs: number): void {
  try {
    window.sessionStorage.setItem(SESSION_COUNT_KEY, String(count));
    window.sessionStorage.setItem(LAST_CLICK_KEY, String(nowMs));
  } catch {
    // ignore storage restrictions
  }
}

export const SmartLinkProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, apiFetch } = useAuth();
  const [config, setConfig] = useState<SmartLinkPublicRuntimeConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [chatActive, setChatActive] = useState(false);
  const [isAndroidTv] = useState<boolean>(() => detectAndroidTvBrowser());
  const [, setStateVersion] = useState(0);

  // In-memory burst lock to block accidental double-clicks within 10 seconds
  const lastBurstClickRef = useRef<number>(0);

  const refreshSmartLinkConfig = useCallback(async () => {
    try {
      const res = await apiFetch('/api/smartlink/config', { cache: 'no-store' });
      const parsed = await parseJsonResponse<SmartLinkPublicRuntimeConfig>(res);
      if (parsed.ok && parsed.data && typeof parsed.data.enabled === 'boolean') {
        setConfig(parsed.data);
      } else {
        const def = createDefaultSmartLinkConfig();
        setConfig({
          enabled: false,
          emergencyDisabled: false,
          active: false,
          smartLinkUrl: '',
          eligiblePages: [],
          cooldownMinutes: def.cooldownMinutes,
          maxClicksPerSession: def.maxClicksPerSession,
          hideForPaidPlans: def.hideForPaidPlans,
          allowOnAndroidTv: def.allowOnAndroidTv,
          hardBlockedPrefixes: [],
          titleAr: def.titleAr,
          titleEn: def.titleEn,
          descriptionAr: def.descriptionAr,
          descriptionEn: def.descriptionEn,
          ctaLabelAr: def.ctaLabelAr,
          ctaLabelEn: def.ctaLabelEn,
          userPlanTier: (user?.planTier || 'free').toLowerCase(),
          updatedAt: def.updatedAt,
        });
      }
    } catch {
      setConfig(null);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, user?.planTier]);

  useEffect(() => {
    void refreshSmartLinkConfig();
  }, [refreshSmartLinkConfig, user?.id, user?.planTier]);

  const setRouteContext = useCallback(
    (nextPathname: string, nextAuthModalOpen: boolean, nextChatActive = false) => {
      setPathname(nextPathname || '/');
      setAuthModalOpen(Boolean(nextAuthModalOpen));
      setChatActive(Boolean(nextChatActive));
    },
    []
  );

  const canRenderPlacement = useCallback(
    (pageKey: SmartLinkPageKey): { allowed: boolean; reason: string; url: string } => {
      if (!config || !config.active) {
        return { allowed: false, reason: 'provider_disabled', url: '' };
      }
      const urlCheck = validateSmartLinkUrl(config.smartLinkUrl);
      if (!urlCheck.valid || !urlCheck.normalized) {
        return { allowed: false, reason: 'invalid_url', url: '' };
      }

      const decision = evaluateSmartLinkEligibility({
        config: {
          enabled: config.enabled,
          emergencyDisabled: config.emergencyDisabled,
          smartLinkUrl: urlCheck.normalized,
          eligiblePages: config.eligiblePages,
          cooldownMinutes: config.cooldownMinutes,
          maxClicksPerSession: config.maxClicksPerSession,
          hideForPaidPlans: config.hideForPaidPlans,
          allowOnAndroidTv: config.allowOnAndroidTv,
        },
        pageKey,
        pathname,
        authModalOpen,
        chatActive,
        userPlanTier: user?.planTier || config.userPlanTier || 'free',
        isAndroidTv,
        sessionClicks: readSessionCount(),
        lastClickMs: readLastClickMs(),
        nowMs: Date.now(),
      });

      return {
        allowed: decision.allowed,
        reason: decision.reason,
        url: decision.allowed ? urlCheck.normalized : '',
      };
    },
    [config, pathname, authModalOpen, chatActive, user?.planTier, isAndroidTv]
  );

  const recordLegitimateClick = useCallback(
    (pageKey: SmartLinkPageKey): boolean => {
      const nowMs = Date.now();

      // Immediate client-side rapid double-click lock (10 seconds)
      if (isDuplicateClickWithinWindow(lastBurstClickRef.current, nowMs, 10_000)) {
        return false;
      }

      const check = canRenderPlacement(pageKey);
      if (!check.allowed) {
        return false;
      }

      lastBurstClickRef.current = nowMs;
      const nextCount = readSessionCount() + 1;
      writeSessionClickState(nextCount, nowMs);
      setStateVersion((v) => v + 1);

      const payload = JSON.stringify({
        pageKey,
        routePath: pathname,
        deviceType: detectDeviceType(isAndroidTv),
        userInitiated: true,
      });

      try {
        void fetch('/api/smartlink/click', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true,
          credentials: 'same-origin',
        });
      } catch {
        // Non-blocking analytics beacon
      }

      return true;
    },
    [canRenderPlacement, pathname, isAndroidTv]
  );

  return (
    <SmartLinkContext.Provider
      value={{
        config,
        loading,
        pathname,
        authModalOpen,
        chatActive,
        isAndroidTv,
        setRouteContext,
        refreshSmartLinkConfig,
        canRenderPlacement,
        recordLegitimateClick,
      }}
    >
      {children}
    </SmartLinkContext.Provider>
  );
};

export function useSmartLink(): SmartLinkContextValue {
  const ctx = useContext(SmartLinkContext);
  if (!ctx) {
    throw new Error('useSmartLink must be used within SmartLinkProvider');
  }
  return ctx;
}
