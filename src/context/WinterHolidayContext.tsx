import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { WinterHolidayAudioEngine } from '../utils/winterHolidayAudio';
import {
  DEFAULT_WINTER_AUDIO_PREFS,
  getSnowflakeBudget,
  getWinterHolidayStatus,
  parseSeasonalPreviewOverride,
  sanitizeWinterAudioPrefs,
  WINTER_AUDIO_STORAGE_KEY,
  type SeasonalPreviewOverride,
  type WinterAudioPrefs,
  type WinterHolidayStatus,
} from '../utils/winterHolidaySchedule';

interface WinterHolidayContextValue {
  /** True only between 2026-12-29 00:00:00 and 2027-01-04 23:59:59 Asia/Baghdad */
  isHolidayActive: boolean;
  /** Detailed Baghdad schedule status */
  status: WinterHolidayStatus;
  /** True only after explicit user Play click while holiday is active */
  musicPlaying: boolean;
  /** Master volume 0..1 */
  volume: number;
  /** Master mute for both Christmas music and festive interaction chimes */
  muted: boolean;
  /** Whether subtle festive interaction chimes are enabled (requires prior audio consent) */
  effectsEnabled: boolean;
  /** True once user explicitly interacts with holiday audio controls */
  audioConsented: boolean;
  /** Respects OS prefers-reduced-motion */
  prefersReducedMotion: boolean;
  /** Adaptive snowflake count for current viewport & device */
  snowflakeCount: number;
  toggleMusic: () => void;
  setVolume: (next: number) => void;
  toggleMuteAll: () => void;
  toggleEffects: () => void;
  playFestiveChime: (kind?: 'click' | 'success') => void;
}

const DEFAULT_INACTIVE_STATUS = getWinterHolidayStatus(Date.now(), 'off');

const DEFAULT_CONTEXT_VALUE: WinterHolidayContextValue = {
  isHolidayActive: false,
  status: DEFAULT_INACTIVE_STATUS,
  musicPlaying: false,
  volume: DEFAULT_WINTER_AUDIO_PREFS.volume,
  muted: false,
  effectsEnabled: true,
  audioConsented: false,
  prefersReducedMotion: false,
  snowflakeCount: 0,
  toggleMusic: () => undefined,
  setVolume: () => undefined,
  toggleMuteAll: () => undefined,
  toggleEffects: () => undefined,
  playFestiveChime: () => undefined,
};

const WinterHolidayContext = createContext<WinterHolidayContextValue>(DEFAULT_CONTEXT_VALUE);

function readStoredAudioPrefs(): WinterAudioPrefs {
  try {
    const raw = window.localStorage.getItem(WINTER_AUDIO_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WINTER_AUDIO_PREFS };
    return sanitizeWinterAudioPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_WINTER_AUDIO_PREFS };
  }
}

function writeStoredAudioPrefs(prefs: WinterAudioPrefs): void {
  try {
    window.localStorage.setItem(WINTER_AUDIO_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private browsing
  }
}

function detectReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function detectLiteGraphics(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.getAttribute('data-lite-graphics') === 'true';
}

export function WinterHolidayProvider({ children }: { children: React.ReactNode }) {
  const { publicThemeCampaign } = useAuth();

  const [previewOverride] = useState<SeasonalPreviewOverride>(() =>
    typeof window !== 'undefined' ? parseSeasonalPreviewOverride(window.location.search) : null
  );
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [tickNowMs, setTickNowMs] = useState<number>(() => Date.now());
  const [prefs, setPrefs] = useState<WinterAudioPrefs>(() => readStoredAudioPrefs());
  // STRICT NO-AUTOPLAY: always starts false until explicit user click
  const [musicPlaying, setMusicPlaying] = useState<boolean>(false);
  const [audioConsented, setAudioConsented] = useState<boolean>(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    detectReducedMotion()
  );
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [liteGraphics, setLiteGraphics] = useState<boolean>(() => detectLiteGraphics());

  const engineRef = useRef<WinterHolidayAudioEngine | null>(null);
  const lastChimeAtRef = useRef<number>(0);

  const getEngine = useCallback((): WinterHolidayAudioEngine => {
    if (!engineRef.current) {
      const engine = new WinterHolidayAudioEngine();
      engine.setVolume(prefs.volume);
      engine.setMuted(prefs.muted);
      engineRef.current = engine;
    }
    return engineRef.current;
  }, [prefs.muted, prefs.volume]);

  // Sync authoritative server clock offset when available from public config
  useEffect(() => {
    if (publicThemeCampaign && typeof publicThemeCampaign.serverNowMs === 'number') {
      const localNow = Date.now();
      setServerOffsetMs(publicThemeCampaign.serverNowMs - localNow);
      setTickNowMs(localNow);
    }
  }, [publicThemeCampaign]);

  const authoritativeNowMs = tickNowMs + serverOffsetMs;

  const status = useMemo(
    () => getWinterHolidayStatus(authoritativeNowMs, previewOverride),
    [authoritativeNowMs, previewOverride]
  );

  const isHolidayActive = status.active;

  // Periodic schedule tick + exact auto-deactivation timer at 2027-01-04 23:59:59.999 Asia/Baghdad
  useEffect(() => {
    if (previewOverride !== null) return undefined;

    const interval = window.setInterval(() => {
      setTickNowMs(Date.now());
    }, 60_000);

    let exactTimer: number | null = null;
    if (status.phase === 'active' && status.msUntilEnd > 0 && status.msUntilEnd <= 24 * 60 * 60 * 1000) {
      exactTimer = window.setTimeout(() => {
        setTickNowMs(Date.now());
      }, status.msUntilEnd + 300);
    } else if (
      status.phase === 'before' &&
      status.msUntilStart > 0 &&
      status.msUntilStart <= 24 * 60 * 60 * 1000
    ) {
      exactTimer = window.setTimeout(() => {
        setTickNowMs(Date.now());
      }, status.msUntilStart + 300);
    }

    return () => {
      window.clearInterval(interval);
      if (exactTimer !== null) window.clearTimeout(exactTimer);
    };
  }, [previewOverride, status.msUntilEnd, status.msUntilStart, status.phase]);

  // Apply / remove orthogonal html[data-seasonal="winter-holidays"] attribute
  useEffect(() => {
    const root = document.documentElement;
    if (isHolidayActive) {
      root.setAttribute('data-seasonal', 'winter-holidays');
    } else {
      root.removeAttribute('data-seasonal');
    }
    return () => {
      root.removeAttribute('data-seasonal');
    };
  }, [isHolidayActive]);

  // Immediately stop & release audio if seasonal window expires
  useEffect(() => {
    if (!isHolidayActive && engineRef.current) {
      engineRef.current.pause();
      setMusicPlaying(false);
    }
  }, [isHolidayActive]);

  // Cleanup audio engine on unmount
  useEffect(() => {
    return () => {
      if (engineRef.current) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
    };
  }, []);

  // Track reduced-motion, viewport width & TV lite-graphics flag
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    const onMotionChange = () => setPrefersReducedMotion(Boolean(mq?.matches));
    mq?.addEventListener?.('change', onMotionChange);

    const onResize = () => {
      setViewportWidth(window.innerWidth);
      setLiteGraphics(detectLiteGraphics());
    };
    window.addEventListener('resize', onResize, { passive: true });
    setLiteGraphics(detectLiteGraphics());

    return () => {
      mq?.removeEventListener?.('change', onMotionChange);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const toggleMusic = useCallback(() => {
    if (!isHolidayActive) return;
    const engine = getEngine();
    setAudioConsented(true);

    if (musicPlaying) {
      engine.pause();
      setMusicPlaying(false);
      return;
    }

    // If user clicks Play while muted, unmute cleanly so music is audible
    if (prefs.muted) {
      setPrefs((prev) => {
        const next = { ...prev, muted: false };
        writeStoredAudioPrefs(next);
        return next;
      });
      engine.setMuted(false);
    }

    engine.setVolume(prefs.volume);
    const started = engine.play();
    setMusicPlaying(started);
  }, [getEngine, isHolidayActive, musicPlaying, prefs.muted, prefs.volume]);

  const setVolume = useCallback(
    (nextVolume: number) => {
      const clamped = Math.min(1, Math.max(0, Math.round(nextVolume * 100) / 100));
      setPrefs((prev) => {
        const next: WinterAudioPrefs = {
          ...prev,
          volume: clamped,
          muted: clamped === 0 ? true : false,
        };
        writeStoredAudioPrefs(next);
        return next;
      });
      if (engineRef.current) {
        engineRef.current.setVolume(clamped);
        engineRef.current.setMuted(clamped === 0);
      }
    },
    []
  );

  const toggleMuteAll = useCallback(() => {
    setAudioConsented(true);
    setPrefs((prev) => {
      const nextMuted = !prev.muted;
      const next: WinterAudioPrefs = { ...prev, muted: nextMuted };
      writeStoredAudioPrefs(next);
      if (engineRef.current) {
        engineRef.current.setMuted(nextMuted);
      }
      return next;
    });
  }, []);

  const toggleEffects = useCallback(() => {
    setAudioConsented(true);
    setPrefs((prev) => {
      const nextEnabled = !prev.effectsEnabled;
      const next: WinterAudioPrefs = { ...prev, effectsEnabled: nextEnabled };
      writeStoredAudioPrefs(next);
      if (nextEnabled && !prev.muted && isHolidayActive) {
        const engine = getEngine();
        engine.setVolume(prev.volume);
        engine.setMuted(false);
        engine.playFestiveChime('success');
      }
      return next;
    });
  }, [getEngine, isHolidayActive]);

  const playFestiveChime = useCallback(
    (kind: 'click' | 'success' = 'click') => {
      if (!isHolidayActive || !audioConsented || prefs.muted || !prefs.effectsEnabled || prefersReducedMotion) {
        return;
      }
      const now = performance.now();
      if (now - lastChimeAtRef.current < 120) return;
      lastChimeAtRef.current = now;
      const engine = getEngine();
      engine.setVolume(prefs.volume);
      engine.setMuted(prefs.muted);
      engine.playFestiveChime(kind);
    },
    [audioConsented, getEngine, isHolidayActive, prefersReducedMotion, prefs.effectsEnabled, prefs.muted, prefs.volume]
  );

  // Subtle festive interaction chimes ONLY after explicit user audio consent and when unmuted
  useEffect(() => {
    if (!isHolidayActive || !audioConsented || prefs.muted || !prefs.effectsEnabled || prefersReducedMotion) {
      return undefined;
    }

    const handleFestiveClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const interactive = target.closest('button, a[href], [role="tab"]');
      if (!interactive || interactive.hasAttribute('disabled')) return;
      if (interactive.getAttribute('data-winter-audio-silent') === 'true') return;
      playFestiveChime('click');
    };

    document.addEventListener('click', handleFestiveClick, { passive: true });
    return () => document.removeEventListener('click', handleFestiveClick);
  }, [audioConsented, isHolidayActive, playFestiveChime, prefersReducedMotion, prefs.effectsEnabled, prefs.muted]);

  const snowflakeCount = useMemo(
    () =>
      isHolidayActive
        ? getSnowflakeBudget({
            viewportWidth,
            reducedMotion: prefersReducedMotion,
            liteGraphics,
          })
        : 0,
    [isHolidayActive, liteGraphics, prefersReducedMotion, viewportWidth]
  );

  const value = useMemo<WinterHolidayContextValue>(
    () => ({
      isHolidayActive,
      status,
      musicPlaying,
      volume: prefs.volume,
      muted: prefs.muted,
      effectsEnabled: prefs.effectsEnabled,
      audioConsented,
      prefersReducedMotion,
      snowflakeCount,
      toggleMusic,
      setVolume,
      toggleMuteAll,
      toggleEffects,
      playFestiveChime,
    }),
    [
      isHolidayActive,
      status,
      musicPlaying,
      prefs.volume,
      prefs.muted,
      prefs.effectsEnabled,
      audioConsented,
      prefersReducedMotion,
      snowflakeCount,
      toggleMusic,
      setVolume,
      toggleMuteAll,
      toggleEffects,
      playFestiveChime,
    ]
  );

  return (
    <WinterHolidayContext.Provider value={value}>
      {children}
    </WinterHolidayContext.Provider>
  );
}

export function useWinterHoliday(): WinterHolidayContextValue {
  return useContext(WinterHolidayContext);
}
