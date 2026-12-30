import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useAuth } from './AuthContext';
import { parseJsonResponse } from '../utils/safeJson';
import {
  evaluateExtendedAdEligibility,
  isDuplicateExtendedEvent,
  type ExtendedAdEntryId,
  type ExtendedAdPlacementKey,
  type ExtendedAdPublicEntry,
  type ExtendedAdPublicRuntimeConfig,
} from '../utils/adNetworkExtensionPolicy';

interface EntrySessionState {
  count: number;
  lastEventMs: number | null;
}

interface AdNetworkExtensionContextValue {
  config: ExtendedAdPublicRuntimeConfig | null;
  loading: boolean;
  pathname: string;
  authModalOpen: boolean;
  chatActive: boolean;
  viewportWidth: number;
  isAndroidTv: boolean;
  setRouteContext: (pathname: string, authModalOpen: boolean, chatActive?: boolean) => void;
  refreshExtendedAdConfig: () => Promise<void>;
  canRenderEntry: (
    entryId: ExtendedAdEntryId,
    placementKey: ExtendedAdPlacementKey
  ) => { allowed: boolean; reason: string; entry: ExtendedAdPublicEntry | null };
  claimSlotInstance: (slotInstanceKey: string) => boolean;
  releaseSlotInstance: (slotInstanceKey: string) => void;
  recordImpression: (entryId: ExtendedAdEntryId, placementKey: ExtendedAdPlacementKey) => void;
  recordClick: (entryId: ExtendedAdEntryId, placementKey: ExtendedAdPlacementKey) => boolean;
}

const AdNetworkExtensionContext = createContext<AdNetworkExtensionContextValue | null>(null);

const SESSION_STATE_KEY = 'daberha_ext_ad_network_session_v1';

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

function detectDeviceType(isTv: boolean, width: number): 'desktop' | 'tablet' | 'mobile' | 'tv' {
  if (isTv) return 'tv';
  if (width < 640) return 'mobile';
  if (width < 1024) return 'tablet';
  return 'desktop';
}

function readAllSessionState(): Partial<Record<ExtendedAdEntryId, EntrySessionState>> {
  try {
    const raw = window.sessionStorage.getItem(SESSION_STATE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function readEntrySessionState(entryId: ExtendedAdEntryId): EntrySessionState {
  const all = readAllSessionState();
  const row = all[entryId];
  return {
    count:
      row && typeof row.count === 'number' && Number.isFinite(row.count) && row.count >= 0
        ? Math.floor(row.count)
        : 0,
    lastEventMs:
      row && typeof row.lastEventMs === 'number' && Number.isFinite(row.lastEventMs)
        ? row.lastEventMs
        : null,
  };
}

function writeEntrySessionState(entryId: ExtendedAdEntryId, next: EntrySessionState): void {
  try {
    const all = readAllSessionState();
    all[entryId] = next;
    window.sessionStorage.setItem(SESSION_STATE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota / privacy mode restrictions
  }
}

export const AdNetworkExtensionProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, apiFetch } = useAuth();
  const [config, setConfig] = useState<ExtendedAdPublicRuntimeConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [chatActive, setChatActive] = useState(false);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280
  );
  const [isAndroidTv] = useState<boolean>(() => detectAndroidTvBrowser());
  const [, setStateTick] = useState(0);

  // Prevents duplicate mounted script/iframe instances for the same entry + placement
  const mountedSlotsRef = useRef<Set<string>>(new Set());
  // Prevents burst duplicate impressions / clicks in-memory
  const lastImpressionRef = useRef<Map<string, number>>(new Map());
  const lastClickRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId: number | null = null;
    const onResize = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        setViewportWidth(window.innerWidth || 1280);
      });
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const refreshExtendedAdConfig = useCallback(async () => {
    try {
      const res = await apiFetch('/api/ad-network/config', { cache: 'no-store' });
      const parsed = await parseJsonResponse<ExtendedAdPublicRuntimeConfig>(res);
      if (parsed.ok && parsed.data && parsed.data.entries) {
        setConfig(parsed.data);
      } else {
        setConfig(null);
      }
    } catch {
      setConfig(null);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void refreshExtendedAdConfig();
  }, [refreshExtendedAdConfig, user?.id, user?.planTier]);

  const setRouteContext = useCallback(
    (nextPathname: string, nextAuthModalOpen: boolean, nextChatActive = false) => {
      setPathname(nextPathname || '/');
      setAuthModalOpen(Boolean(nextAuthModalOpen));
      setChatActive(Boolean(nextChatActive));
    },
    []
  );

  const canRenderEntry = useCallback(
    (
      entryId: ExtendedAdEntryId,
      placementKey: ExtendedAdPlacementKey
    ): { allowed: boolean; reason: string; entry: ExtendedAdPublicEntry | null } => {
      if (!config || !config.entries) {
        return { allowed: false, reason: 'config_unavailable', entry: null };
      }
      const entry = config.entries[entryId];
      if (!entry || !entry.active) {
        return { allowed: false, reason: 'entry_inactive', entry: null };
      }

      const sessionState = readEntrySessionState(entryId);
      const decision = evaluateExtendedAdEligibility({
        entry,
        placementKey,
        pathname,
        viewportWidth,
        authModalOpen,
        chatActive,
        userPlanTier: user?.planTier || config.userPlanTier || 'free',
        isAndroidTv,
        sessionCount: entry.kind === 'smartlink' ? sessionState.count : 0,
        lastEventMs: entry.kind === 'smartlink' ? sessionState.lastEventMs : null,
        nowMs: Date.now(),
      });

      return {
        allowed: decision.allowed,
        reason: decision.reason,
        entry: decision.allowed ? entry : null,
      };
    },
    [config, pathname, viewportWidth, authModalOpen, chatActive, user?.planTier, isAndroidTv]
  );

  const claimSlotInstance = useCallback((slotInstanceKey: string): boolean => {
    if (mountedSlotsRef.current.has(slotInstanceKey)) {
      return false;
    }
    mountedSlotsRef.current.add(slotInstanceKey);
    return true;
  }, []);

  const releaseSlotInstance = useCallback((slotInstanceKey: string): void => {
    mountedSlotsRef.current.delete(slotInstanceKey);
  }, []);

  const recordImpression = useCallback(
    (entryId: ExtendedAdEntryId, placementKey: ExtendedAdPlacementKey) => {
      const nowMs = Date.now();
      const dedupKey = `${entryId}:${placementKey}:${pathname}`;
      if (isDuplicateExtendedEvent(lastImpressionRef.current.get(dedupKey), nowMs, 60_000)) {
        return;
      }

      const check = canRenderEntry(entryId, placementKey);
      if (!check.allowed) return;

      lastImpressionRef.current.set(dedupKey, nowMs);

      try {
        void fetch('/api/ad-network/event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            entryId,
            eventType: 'impression',
            placementKey,
            routePath: pathname,
            deviceType: detectDeviceType(isAndroidTv, viewportWidth),
            userInitiated: false,
          }),
          keepalive: true,
          credentials: 'same-origin',
        });
      } catch {
        // Non-blocking analytics beacon
      }
    },
    [canRenderEntry, pathname, isAndroidTv, viewportWidth]
  );

  const recordClick = useCallback(
    (entryId: ExtendedAdEntryId, placementKey: ExtendedAdPlacementKey): boolean => {
      const nowMs = Date.now();
      const dedupKey = `${entryId}:${placementKey}`;
      if (isDuplicateExtendedEvent(lastClickRef.current.get(dedupKey), nowMs, 10_000)) {
        return false;
      }

      const check = canRenderEntry(entryId, placementKey);
      if (!check.allowed) {
        return false;
      }

      lastClickRef.current.set(dedupKey, nowMs);
      const prev = readEntrySessionState(entryId);
      writeEntrySessionState(entryId, { count: prev.count + 1, lastEventMs: nowMs });
      setStateTick((t) => t + 1);

      try {
        void fetch('/api/ad-network/event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            entryId,
            eventType: 'click',
            placementKey,
            routePath: pathname,
            deviceType: detectDeviceType(isAndroidTv, viewportWidth),
            userInitiated: true,
          }),
          keepalive: true,
          credentials: 'same-origin',
        });
      } catch {
        // Non-blocking analytics beacon
      }

      return true;
    },
    [canRenderEntry, pathname, isAndroidTv, viewportWidth]
  );

  return (
    <AdNetworkExtensionContext.Provider
      value={{
        config,
        loading,
        pathname,
        authModalOpen,
        chatActive,
        viewportWidth,
        isAndroidTv,
        setRouteContext,
        refreshExtendedAdConfig,
        canRenderEntry,
        claimSlotInstance,
        releaseSlotInstance,
        recordImpression,
        recordClick,
      }}
    >
      {children}
    </AdNetworkExtensionContext.Provider>
  );
};

export function useAdNetworkExtension(): AdNetworkExtensionContextValue {
  const ctx = useContext(AdNetworkExtensionContext);
  if (!ctx) {
    throw new Error('useAdNetworkExtension must be used within AdNetworkExtensionProvider');
  }
  return ctx;
}
