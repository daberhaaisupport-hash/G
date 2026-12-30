import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import {
  evaluateAdUnitEligibility,
  isSensitiveAdBlockedRoute,
  isValidAdUnitId,
  validateAdsterraScriptUrl,
  type AdsterraConfig,
  type AdTelemetryEvent,
  type AdUnitId,
} from '../utils/adsterraPolicy';

interface AdsterraContextValue {
  config: AdsterraConfig | null;
  loading: boolean;
  pathname: string;
  authModalOpen: boolean;
  viewportWidth: number;
  userPlanTier: string;
  isCurrentRouteSensitive: boolean;
  canRenderUnit: (unitId: AdUnitId) => { allowed: boolean; reason: string };
  recordUnitImpression: (unitId: AdUnitId) => void;
  reportAdEvent: (
    eventType: AdTelemetryEvent['eventType'],
    unitId: AdUnitId,
    message?: string
  ) => void;
  refreshAdsConfig: () => Promise<void>;
  setRuntimeRouteContext: (pathname: string, authModalOpen: boolean) => void;
}

const AdsterraContext = createContext<AdsterraContextValue | null>(null);

const SESSION_COUNT_KEY_PREFIX = 'daberha_ad_session_cnt_v1_';
const LAST_TRIGGER_KEY_PREFIX = 'daberha_ad_last_ts_v1_';

// Module-level deduplication guard so global scripts (Popunder / Social Bar / Native) are never injected twice
const injectedGlobalUnitScripts = new Set<AdUnitId>();

function readSessionCount(unitId: AdUnitId): number {
  try {
    const raw = sessionStorage.getItem(`${SESSION_COUNT_KEY_PREFIX}${unitId}`);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

function incrementSessionCount(unitId: AdUnitId): number {
  const next = readSessionCount(unitId) + 1;
  try {
    sessionStorage.setItem(`${SESSION_COUNT_KEY_PREFIX}${unitId}`, String(next));
  } catch {
    // ignore private browsing quota errors
  }
  return next;
}

function readLastTriggerMs(unitId: AdUnitId): number | null {
  try {
    const raw = localStorage.getItem(`${LAST_TRIGGER_KEY_PREFIX}${unitId}`);
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function writeLastTriggerMs(unitId: AdUnitId, nowMs: number): void {
  try {
    localStorage.setItem(`${LAST_TRIGGER_KEY_PREFIX}${unitId}`, String(nowMs));
  } catch {
    // ignore private browsing quota errors
  }
}

export const AdsterraProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, apiFetch } = useAuth();
  const [config, setConfig] = useState<AdsterraConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  // Prevent flooding telemetry from the same unit in rapid loops
  const sentTelemetryRef = useRef<Set<string>>(new Set());

  const userPlanTier = (user?.planTier || 'free').toLowerCase();

  const refreshAdsConfig = useCallback(async () => {
    try {
      const res = await apiFetch('/api/ads/config');
      if (!res.ok) return;
      const data = (await res.json()) as AdsterraConfig;
      if (data && data.units) {
        setConfig(data);
      }
    } catch {
      // Fail closed — if config cannot load, no ads render and platform stays 100% intact
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void refreshAdsConfig();
  }, [refreshAdsConfig, user?.id, user?.planTier]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;
    const onResize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        setViewportWidth(window.innerWidth);
      });
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const setRuntimeRouteContext = useCallback((nextPathname: string, nextAuthModalOpen: boolean) => {
    setPathname(nextPathname || '/');
    setAuthModalOpen(Boolean(nextAuthModalOpen));
  }, []);

  const reportAdEvent = useCallback(
    (eventType: AdTelemetryEvent['eventType'], unitId: AdUnitId, message?: string) => {
      const dedupeKey = `${eventType}:${unitId}:${pathname}`;
      if (sentTelemetryRef.current.has(dedupeKey)) return;
      sentTelemetryRef.current.add(dedupeKey);
      if (sentTelemetryRef.current.size > 100) {
        sentTelemetryRef.current.clear();
      }

      void fetch('/api/ads/telemetry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          eventType,
          unitId,
          routePath: pathname,
          message: message || '',
        }),
      }).catch(() => {});
    },
    [pathname]
  );

  // Listen for sandboxed iframe banner load error reports
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onMessage = (event: MessageEvent) => {
      const payload = event.data;
      if (!payload || typeof payload !== 'object') return;
      if (payload.type === 'DABERHA_AD_ERROR' && typeof payload.unitId === 'string') {
        if (isValidAdUnitId(payload.unitId)) {
          reportAdEvent('load_error', payload.unitId, 'Iframe banner script failed to load or was blocked');
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [reportAdEvent]);

  const isCurrentRouteSensitive = useMemo(
    () =>
      isSensitiveAdBlockedRoute(pathname, {
        authModalOpen,
        extraExcludedPaths: config?.extraExcludedPaths,
      }),
    [pathname, authModalOpen, config?.extraExcludedPaths]
  );

  const canRenderUnit = useCallback(
    (unitId: AdUnitId) => {
      if (!config) return { allowed: false, reason: 'config_not_loaded' };
      return evaluateAdUnitEligibility({
        config,
        unitId,
        pathname,
        authModalOpen,
        userPlanTier,
        viewportWidth,
        nowMs: Date.now(),
        lastTriggeredMs: readLastTriggerMs(unitId),
        sessionCount: readSessionCount(unitId),
      });
    },
    [config, pathname, authModalOpen, userPlanTier, viewportWidth]
  );

  const recordUnitImpression = useCallback(
    (unitId: AdUnitId) => {
      incrementSessionCount(unitId);
      writeLastTriggerMs(unitId, Date.now());
      reportAdEvent('impression', unitId);
    },
    [reportAdEvent]
  );

  // Singleton Global Script Controller for Popunder & Social Bar ONLY.
  // Both remain strictly DISABLED by default unless explicitly enabled by an admin.
  useEffect(() => {
    if (!config || isCurrentRouteSensitive || typeof document === 'undefined') return;

    const globalUnits: AdUnitId[] = ['popunder', 'social_bar'];
    for (const unitId of globalUnits) {
      if (injectedGlobalUnitScripts.has(unitId)) continue;

      const decision = evaluateAdUnitEligibility({
        config,
        unitId,
        pathname,
        authModalOpen,
        userPlanTier,
        viewportWidth,
        nowMs: Date.now(),
        lastTriggeredMs: readLastTriggerMs(unitId),
        sessionCount: readSessionCount(unitId),
      });

      if (!decision.allowed) {
        if (decision.reason === 'cooldown_active' || decision.reason === 'session_frequency_cap') {
          reportAdEvent('frequency_capped', unitId, decision.reason);
        }
        continue;
      }

      const unit = config.units[unitId];
      const srcCheck = validateAdsterraScriptUrl(unit.scriptSrc);
      if (!srcCheck.valid || !srcCheck.normalized) continue;

      if (document.querySelector(`script[data-adsterra-global="${unitId}"]`)) {
        injectedGlobalUnitScripts.add(unitId);
        continue;
      }

      injectedGlobalUnitScripts.add(unitId);
      incrementSessionCount(unitId);
      writeLastTriggerMs(unitId, Date.now());

      const script = document.createElement('script');
      script.src = srcCheck.normalized;
      script.async = true;
      script.setAttribute('data-cfasync', 'false');
      script.setAttribute('data-adsterra-global', unitId);
      script.onload = () => {
        reportAdEvent('impression', unitId);
      };
      script.onerror = () => {
        reportAdEvent('load_error', unitId, `Failed to load global ${unitId} script`);
      };
      document.body.appendChild(script);
    }
  }, [config, isCurrentRouteSensitive, pathname, authModalOpen, userPlanTier, viewportWidth, reportAdEvent]);

  const value = useMemo<AdsterraContextValue>(
    () => ({
      config,
      loading,
      pathname,
      authModalOpen,
      viewportWidth,
      userPlanTier,
      isCurrentRouteSensitive,
      canRenderUnit,
      recordUnitImpression,
      reportAdEvent,
      refreshAdsConfig,
      setRuntimeRouteContext,
    }),
    [
      config,
      loading,
      pathname,
      authModalOpen,
      viewportWidth,
      userPlanTier,
      isCurrentRouteSensitive,
      canRenderUnit,
      recordUnitImpression,
      reportAdEvent,
      refreshAdsConfig,
      setRuntimeRouteContext,
    ]
  );

  return <AdsterraContext.Provider value={value}>{children}</AdsterraContext.Provider>;
};

export function useAdsterra(): AdsterraContextValue {
  const ctx = useContext(AdsterraContext);
  if (!ctx) {
    throw new Error('useAdsterra must be used within AdsterraProvider');
  }
  return ctx;
}
