import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  shouldAcceptIncomingCelebrationState,
  type CelebrationPhase,
  type PublicCelebrationState,
} from '../utils/celebrationLogic';

interface CelebrationContextValue {
  state: PublicCelebrationState | null;
  connected: boolean;
  prefersReducedMotion: boolean;
  soundEnabled: boolean;
  toggleSound: () => void;
  playDrawTickSound: (intensity?: number) => void;
  playRevealDimSound: () => void;
  playWinnerFanfareSound: () => void;
  getSynchronizedNowMs: () => number;
  hasSeenRevealId: (revealEventId: string | null) => boolean;
  markRevealIdSeen: (revealEventId: string | null) => void;
  transitionedLiveFromDraw: boolean;
  refreshNow: () => Promise<void>;
}

const CelebrationContext = createContext<CelebrationContextValue | null>(null);

const SEEN_REVEAL_STORAGE_KEY = 'daberha_celebration_seen_reveals_v1';

function readSeenRevealIds(): Set<string> {
  try {
    const raw = window.sessionStorage.getItem(SEEN_REVEAL_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((v): v is string => typeof v === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

function persistSeenRevealIds(ids: Set<string>): void {
  try {
    const trimmed = Array.from(ids).slice(-20);
    window.sessionStorage.setItem(SEEN_REVEAL_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors in private browsing modes
  }
}

export function CelebrationProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PublicCelebrationState | null>(null);
  const [connected, setConnected] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false); // Strictly OFF by default (no autoplay!)
  const [transitionedLiveFromDraw, setTransitionedLiveFromDraw] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const stateRef = useRef<PublicCelebrationState | null>(null);
  const prevPhaseRef = useRef<CelebrationPhase | null>(null);
  const serverClockOffsetMsRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const soundEnabledRef = useRef<boolean>(false);
  const seenRevealIdsRef = useRef<Set<string>>(
    typeof window !== 'undefined' ? readSeenRevealIds() : new Set()
  );

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    setPrefersReducedMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const applyIncomingState = useCallback((incoming: PublicCelebrationState) => {
    const serverMs = new Date(incoming.serverNowIso).getTime();
    if (Number.isFinite(serverMs)) {
      serverClockOffsetMsRef.current = serverMs - Date.now();
    }

    if (!shouldAcceptIncomingCelebrationState(stateRef.current, incoming)) {
      return;
    }

    const previousPhase = prevPhaseRef.current;
    const isLiveDrawToReveal =
      previousPhase === 'live_draw' && incoming.phase === 'winner_revealed';

    if (isLiveDrawToReveal) {
      setTransitionedLiveFromDraw(true);
    } else if (incoming.phase !== 'winner_revealed') {
      setTransitionedLiveFromDraw(false);
    }

    prevPhaseRef.current = incoming.phase;
    stateRef.current = incoming;
    setState(incoming);
  }, []);

  const refreshNow = useCallback(async () => {
    try {
      const res = await fetch('/api/giveaway/celebration/state', {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return;
      const json = (await res.json()) as PublicCelebrationState;
      if (json && typeof json.phase === 'string') {
        applyIncomingState(json);
      }
    } catch {
      // Keep last known good state on transient network failure
    }
  }, [applyIncomingState]);

  // Connect to Server-Sent Events stream for instant multi-device push + auto-reconnect
  useEffect(() => {
    let active = true;
    let eventSource: EventSource | null = null;
    let fallbackPollTimer: number | null = null;
    let reconnectTimer: number | null = null;

    // Immediate initial REST snapshot for fast first paint
    void refreshNow();

    const clearFallbackPoll = () => {
      if (fallbackPollTimer !== null) {
        window.clearInterval(fallbackPollTimer);
        fallbackPollTimer = null;
      }
    };

    const startFallbackPoll = () => {
      if (fallbackPollTimer !== null) return;
      fallbackPollTimer = window.setInterval(() => {
        if (!document.hidden) {
          void refreshNow();
        }
      }, 4000);
    };

    const connectSse = () => {
      if (!active) return;
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      if (typeof EventSource === 'undefined') {
        startFallbackPoll();
        return;
      }

      const es = new EventSource('/api/giveaway/celebration/stream');
      eventSource = es;

      es.addEventListener('celebration:state', (evt: MessageEvent) => {
        if (!active) return;
        setConnected(true);
        clearFallbackPoll();
        try {
          const parsed = JSON.parse(evt.data) as PublicCelebrationState;
          if (parsed && typeof parsed.phase === 'string') {
            applyIncomingState(parsed);
          }
        } catch {
          // Ignore malformed frame
        }
      });

      es.onopen = () => {
        if (!active) return;
        setConnected(true);
        clearFallbackPoll();
      };

      es.onerror = () => {
        if (!active) return;
        setConnected(false);
        es.close();
        eventSource = null;
        startFallbackPoll();
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
        }
        reconnectTimer = window.setTimeout(() => {
          if (active) connectSse();
        }, 3000);
      };
    };

    connectSse();

    const onVisibilityChange = () => {
      if (!document.hidden && active) {
        void refreshNow();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      active = false;
      clearFallbackPoll();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (eventSource) eventSource.close();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [applyIncomingState, refreshNow]);

  // Synchronize root HTML attribute for global Celebration Mode luxury backdrop
  useEffect(() => {
    const html = document.documentElement;
    const phase = state?.phase ?? 'inactive';
    if (phase === 'inactive') {
      html.removeAttribute('data-celebration');
    } else {
      html.setAttribute('data-celebration', phase);
    }
    return () => {
      html.removeAttribute('data-celebration');
    };
  }, [state?.phase]);

  // User-initiated Web Audio sound helpers (zero external audio dependencies, never autoplays!)
  const ensureAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new Ctx();
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      if (next) {
        const ctx = ensureAudioContext();
        if (ctx) {
          // Subtle confirmation chime on explicit user click
          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(660, now);
          osc.frequency.exponentialRampToValueAtTime(880, now + 0.09);
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.exponentialRampToValueAtTime(0.06, now + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.16);
        }
      }
      return next;
    });
  }, [ensureAudioContext]);

  const playDrawTickSound = useCallback((intensity = 0.5) => {
    if (!soundEnabledRef.current) return;
    const ctx = audioCtxRef.current;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const baseFreq = 340 + Math.min(1, Math.max(0, intensity)) * 280;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.72, now + 0.045);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.045, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    } catch {
      // Ignore audio scheduling errors
    }
  }, []);

  const playRevealDimSound = useCallback(() => {
    if (!soundEnabledRef.current) return;
    const ctx = audioCtxRef.current;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(196, now);
      osc.frequency.exponentialRampToValueAtTime(392, now + 0.42);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.07, now + 0.25);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.5);
    } catch {
      // Ignore audio scheduling errors
    }
  }, []);

  const playWinnerFanfareSound = useCallback(() => {
    if (!soundEnabledRef.current) return;
    const ctx = audioCtxRef.current;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      // Warm major-9th ceremonial fanfare arpeggio (C5 - E5 - G5 - B5 - D6)
      const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.085;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx === notes.length - 1 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.075, start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.75);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.8);
      });
    } catch {
      // Ignore audio scheduling errors
    }
  }, []);

  const getSynchronizedNowMs = useCallback(() => {
    return Date.now() + serverClockOffsetMsRef.current;
  }, []);

  const hasSeenRevealId = useCallback((revealEventId: string | null) => {
    if (!revealEventId) return false;
    return seenRevealIdsRef.current.has(revealEventId);
  }, []);

  const markRevealIdSeen = useCallback((revealEventId: string | null) => {
    if (!revealEventId) return;
    seenRevealIdsRef.current.add(revealEventId);
    persistSeenRevealIds(seenRevealIdsRef.current);
  }, []);

  const value = useMemo<CelebrationContextValue>(
    () => ({
      state,
      connected,
      prefersReducedMotion,
      soundEnabled,
      toggleSound,
      playDrawTickSound,
      playRevealDimSound,
      playWinnerFanfareSound,
      getSynchronizedNowMs,
      hasSeenRevealId,
      markRevealIdSeen,
      transitionedLiveFromDraw,
      refreshNow,
    }),
    [
      state,
      connected,
      prefersReducedMotion,
      soundEnabled,
      toggleSound,
      playDrawTickSound,
      playRevealDimSound,
      playWinnerFanfareSound,
      getSynchronizedNowMs,
      hasSeenRevealId,
      markRevealIdSeen,
      transitionedLiveFromDraw,
      refreshNow,
    ]
  );

  return <CelebrationContext.Provider value={value}>{children}</CelebrationContext.Provider>;
}

export function useCelebration(): CelebrationContextValue {
  const ctx = useContext(CelebrationContext);
  if (!ctx) {
    throw new Error('useCelebration must be used within a CelebrationProvider');
  }
  return ctx;
}
