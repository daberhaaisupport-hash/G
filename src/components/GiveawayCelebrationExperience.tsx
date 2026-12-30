import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Crown,
  Maximize2,
  Minimize2,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCelebration } from '../context/CelebrationContext';
import {
  CELEBRATION_COPY,
  computeCountdownParts,
  shouldPlayDramaticRevealSequence,
} from '../utils/celebrationLogic';
import { CelebrationCanvasFX } from './CelebrationCanvasFX';
import type { AppRoute } from './Navbar';

interface GiveawayCelebrationExperienceProps {
  currentPage: AppRoute['page'];
  onNavigate: (next: AppRoute) => void;
}

type RevealStage = 'idle' | 'decelerating' | 'dimming' | 'flashing' | 'celebrating';

const FALLBACK_NAMES = [
  'محمد علي السعدي',
  'مروان الحمداني',
  'سيف الحسن',
  'جعفر الساعدي',
  'نور الهدى كريم',
  'زينب الشمري',
  'علي الكاظمي',
  'مصطفى العبيدي',
];

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export function GiveawayCelebrationExperience({
  currentPage,
  onNavigate,
}: GiveawayCelebrationExperienceProps) {
  const {
    state,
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
  } = useCelebration();

  const [bannerCollapsed, setBannerCollapsed] = useState(false);
  const [stageMinimized, setStageMinimized] = useState(false);
  const [countdownNowMs, setCountdownNowMs] = useState(() => Date.now());
  const [reelIndex, setReelIndex] = useState(0);
  const [revealStage, setRevealStage] = useState<RevealStage>('idle');
  const [fireworksBurstNonce, setFireworksBurstNonce] = useState(0);
  const [replaySuppressed, setReplaySuppressed] = useState(false);

  const lastPhaseRef = useRef<string>('inactive');
  const playedRevealIdsInMountRef = useRef<Set<string>>(new Set());

  const phase = state?.phase ?? 'inactive';
  // Never cover Admin management screens so Admins can control the live broadcast smoothly
  const isAdminRoute = currentPage === 'admin' || currentPage === 'admin-giveaway-draw';

  // Auto-expand overlay whenever Admin pushes a major live stage transition
  useEffect(() => {
    if (phase !== lastPhaseRef.current) {
      if (phase === 'live_draw' || phase === 'winner_revealed') {
        setStageMinimized(false);
      }
      if (phase === 'celebration') {
        setBannerCollapsed(false);
      }
      lastPhaseRef.current = phase;
    }
  }, [phase]);

  // Synchronized 1s countdown ticker during Pre-Draw Celebration Mode
  useEffect(() => {
    if (phase !== 'celebration') return;
    setCountdownNowMs(getSynchronizedNowMs());
    const timer = window.setInterval(() => {
      setCountdownNowMs(getSynchronizedNowMs());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, getSynchronizedNowMs]);

  const tickerPool = useMemo(() => {
    const names = state?.tickerNames?.length ? state.tickerNames : FALLBACK_NAMES;
    return names.length >= 3 ? names : [...names, ...FALLBACK_NAMES];
  }, [state?.tickerNames]);

  // Fast suspenseful participant cycling during LIVE DRAW
  useEffect(() => {
    if (phase !== 'live_draw' || isAdminRoute || stageMinimized) return;
    if (prefersReducedMotion) {
      const slow = window.setInterval(() => {
        setReelIndex((i) => (i + 1) % tickerPool.length);
      }, 900);
      return () => window.clearInterval(slow);
    }

    const intervalMs = 82;
    let step = 0;
    const timer = window.setInterval(() => {
      step += 1;
      setReelIndex((i) => (i + 1) % tickerPool.length);
      if (step % 2 === 0) {
        playDrawTickSound(0.65);
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [phase, isAdminRoute, stageMinimized, prefersReducedMotion, tickerPool.length, playDrawTickSound]);

  // Orchestrate cinematic Winner Reveal sequence (with strict replay suppression on refresh / late arrival)
  useEffect(() => {
    if (phase !== 'winner_revealed' && phase !== 'winner_shown') {
      setRevealStage('idle');
      setReplaySuppressed(false);
      return;
    }

    const revealId = state?.revealEventId ?? null;
    const alreadySeen =
      hasSeenRevealId(revealId) || (revealId ? playedRevealIdsInMountRef.current.has(revealId) : false);

    const shouldPlay = shouldPlayDramaticRevealSequence({
      phase,
      revealEventId: revealId,
      revealedAtIso: state?.revealedAtIso ?? null,
      serverNowMs: getSynchronizedNowMs(),
      alreadySeenRevealId: alreadySeen,
      prefersReducedMotion,
      transitionedLiveFromDraw,
    });

    if (!shouldPlay) {
      setRevealStage('celebrating');
      setReplaySuppressed(true);
      if (revealId) {
        markRevealIdSeen(revealId);
        playedRevealIdsInMountRef.current.add(revealId);
      }
      return;
    }

    // Play the cinematic sequence ONCE for this revealEventId
    setReplaySuppressed(false);
    if (revealId) {
      playedRevealIdsInMountRef.current.add(revealId);
    }

    setRevealStage('decelerating');
    const timeouts: number[] = [];

    // Decelerating tick schedule (smoothly slows down over ~1.95s)
    const tickDelays = [95, 200, 320, 460, 620, 810, 1030, 1290, 1590, 1920];
    tickDelays.forEach((delay, idx) => {
      const id = window.setTimeout(() => {
        setReelIndex((prev) => (prev + 1) % tickerPool.length);
        playDrawTickSound(Math.max(0.15, 0.9 - idx * 0.075));
      }, delay);
      timeouts.push(id);
    });

    // Stage 2: Lights dim briefly for dramatic suspense
    timeouts.push(
      window.setTimeout(() => {
        setRevealStage('dimming');
        playRevealDimSound();
      }, 2100)
    );

    // Stage 3: Radiant Golden Flash + Fireworks & Confetti explosion + Winner Fanfare
    timeouts.push(
      window.setTimeout(() => {
        setRevealStage('flashing');
        setFireworksBurstNonce((n) => n + 1);
        playWinnerFanfareSound();
      }, 2560)
    );

    // Stage 4: Settle into grand Winner 2026 showcase and mark reveal seen so reloads never replay
    timeouts.push(
      window.setTimeout(() => {
        setRevealStage('celebrating');
        if (revealId) {
          markRevealIdSeen(revealId);
        }
      }, 3060)
    );

    return () => {
      timeouts.forEach((id) => window.clearTimeout(id));
    };
  }, [
    phase,
    state?.revealEventId,
    state?.revealedAtIso,
    prefersReducedMotion,
    transitionedLiveFromDraw,
    hasSeenRevealId,
    markRevealIdSeen,
    getSynchronizedNowMs,
    tickerPool.length,
    playDrawTickSound,
    playRevealDimSound,
    playWinnerFanfareSound,
  ]);

  if (!state || phase === 'inactive') {
    return null;
  }

  // Keep Admin views completely unobstructed — Admin sees controls & status inside AdminCelebrationControlPanel
  if (isAdminRoute) {
    return null;
  }

  const countdown = computeCountdownParts(state.drawScheduledAtIso, countdownNowMs);

  // =========================================================================
  // 1. PRE-DRAW CELEBRATION MODE (Festive Gold/Obsidian/Royal-Blue Atmosphere)
  // =========================================================================
  if (phase === 'celebration') {
    return (
      <>
        {/* Ambient 3D golden/sapphire spotlight beams & particles behind site content */}
        <div
          aria-hidden="true"
          className="celebration-ambient-stage pointer-events-none fixed inset-0 z-0 overflow-hidden"
        >
          <div className="celebration-beam celebration-beam-left" />
          <div className="celebration-beam celebration-beam-right" />
          <CelebrationCanvasFX mode="ambient" prefersReducedMotion={prefersReducedMotion} />
        </div>

        {/* Awards-ceremony Pre-Draw Ribbon positioned smoothly in flow below Navbar */}
        <section
          dir="rtl"
          data-testid="celebration-predraw-banner"
          aria-label={CELEBRATION_COPY.eventTitle}
          className="relative z-20 border-b border-amber-300/25 bg-gradient-to-l from-[#0a1026]/95 via-[#130e07]/92 to-[#081228]/95 backdrop-blur-xl"
        >
          <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
            {bannerCollapsed ? (
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Trophy className="h-4 w-4 shrink-0 text-amber-300" />
                  <span className="truncate text-xs font-black tracking-wide text-amber-200 sm:text-sm">
                    {state.eventTitle}
                  </span>
                  <span className="hidden text-xs text-slate-300 sm:inline">·</span>
                  <span className="hidden truncate text-xs text-amber-100/90 sm:inline">
                    {CELEBRATION_COPY.preDrawHeadlineAr}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-mono text-xs font-bold tabular-nums text-amber-300" dir="ltr">
                    {pad2(countdown.days)}d {pad2(countdown.hours)}:{pad2(countdown.minutes)}:
                    {pad2(countdown.seconds)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setBannerCollapsed(false)}
                    aria-label="توسيع شريط الاحتفال"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-300/30 bg-amber-400/10 px-2.5 text-xs font-bold text-amber-200 transition hover:bg-amber-400/20"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">توسيع</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                {/* Event Identity & Arabic Copy */}
                <div className="flex min-w-0 items-start gap-3 sm:items-center">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-300/40 bg-gradient-to-br from-amber-300/25 via-amber-500/15 to-blue-600/25 shadow-[0_0_24px_rgba(245,158,11,0.28)]">
                    <Trophy className="h-5 w-5 text-amber-300" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-extrabold tracking-wider text-amber-300">
                      <span>{state.eventTitle}</span>
                      {state.eligiblePoolCount > 0 && (
                        <>
                          <span aria-hidden="true" className="text-amber-300/40">
                            ·
                          </span>
                          <span className="font-mono tabular-nums text-blue-200/90">
                            {state.eligiblePoolCount.toLocaleString('en-US')} مشارك
                          </span>
                        </>
                      )}
                    </div>
                    <p className="mt-0.5 text-sm font-black text-white sm:text-base">
                      {CELEBRATION_COPY.preDrawHeadlineAr}{' '}
                      <span className="font-semibold text-amber-100/90">
                        {CELEBRATION_COPY.preDrawSubheadlineAr}
                      </span>
                    </p>
                  </div>
                </div>

                {/* Live Synchronized Countdown + Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 lg:justify-end">
                  <div
                    className="flex items-center gap-1.5 rounded-xl border border-amber-300/25 bg-black/45 px-3 py-1.5"
                    dir="ltr"
                    aria-label="العد التنازلي لموعد السحب"
                  >
                    {[
                      { label: 'يوم', val: countdown.days },
                      { label: 'ساعة', val: countdown.hours },
                      { label: 'دقيقة', val: countdown.minutes },
                      { label: 'ثانية', val: countdown.seconds },
                    ].map((unit, idx) => (
                      <div key={unit.label} className="flex items-center gap-1.5">
                        <div className="min-w-[36px] text-center">
                          <div className="font-mono text-sm font-black leading-none tabular-nums text-amber-200 sm:text-base">
                            {pad2(unit.val)}
                          </div>
                          <div className="mt-0.5 text-[10px] font-medium text-slate-400">
                            {unit.label}
                          </div>
                        </div>
                        {idx < 3 && (
                          <span className="pb-2.5 font-mono text-xs font-bold text-amber-400/50">
                            :
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate({ page: 'giveaway' })}
                      className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-l from-amber-300 via-amber-400 to-yellow-500 px-3.5 text-xs font-black text-slate-950 shadow-[0_0_20px_rgba(245,158,11,0.35)] transition hover:brightness-105"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>صفحة المسابقة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBannerCollapsed(true)}
                      aria-label="تصغير شريط الاحتفال"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-300 transition hover:bg-white/10 hover:text-white"
                    >
                      <ChevronUp className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </>
    );
  }

  // =========================================================================
  // MINIMIZED FLOATING LAUNCHER (Lets users keep chatting/coding while live!)
  // =========================================================================
  if (stageMinimized) {
    const isWinnerPhase = phase === 'winner_revealed' || phase === 'winner_shown';
    return (
      <div
        dir="rtl"
        data-testid="celebration-minimized-bar"
        className="fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-xl sm:left-6 sm:right-auto sm:mx-0"
      >
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-300/40 bg-[#0b0e19]/95 px-4 py-3 shadow-[0_14px_45px_rgba(0,0,0,0.85),0_0_28px_rgba(245,158,11,0.22)] backdrop-blur-xl">
          <div className="flex min-w-0 items-center gap-2.5">
            {isWinnerPhase ? (
              <Crown className="h-5 w-5 shrink-0 text-amber-300" />
            ) : (
              <Trophy className="h-5 w-5 shrink-0 text-amber-300" />
            )}
            <div className="min-w-0">
              <div className="truncate text-[11px] font-extrabold text-amber-300">
                {isWinnerPhase ? CELEBRATION_COPY.winnerBadge : state.eventTitle}
              </div>
              <div className="truncate text-sm font-black text-white">
                {isWinnerPhase && state.winner
                  ? `${CELEBRATION_COPY.winnerCongratsAr} ${state.winner.displayName}`
                  : CELEBRATION_COPY.liveDrawHeadlineAr}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setStageMinimized(false)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 text-xs font-black text-slate-950 transition hover:bg-amber-300"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>عرض الشاشة</span>
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. LIVE DRAW & REVEAL DECELERATION STAGE
  // =========================================================================
  const showDrawStage =
    phase === 'live_draw' ||
    (phase === 'winner_revealed' && (revealStage === 'decelerating' || revealStage === 'dimming'));

  if (showDrawStage) {
    const prevName = tickerPool[(reelIndex - 1 + tickerPool.length) % tickerPool.length];
    const currentName =
      revealStage === 'dimming' && state.winner
        ? state.winner.displayName
        : tickerPool[reelIndex % tickerPool.length];
    const nextName = tickerPool[(reelIndex + 1) % tickerPool.length];

    return (
      <div
        dir="rtl"
        role="dialog"
        aria-modal="true"
        aria-label={CELEBRATION_COPY.eventTitle}
        data-testid="celebration-live-draw-stage"
        data-phase={phase}
        data-reveal-stage={revealStage}
        className="fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto bg-[#04060d]/96 text-white backdrop-blur-xl transition-opacity duration-500"
      >
        {/* 3D Awards Spotlights + Rising Golden Particles */}
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
          <div className="celebration-beam celebration-beam-left" />
          <div className="celebration-beam celebration-beam-right" />
          <div className="celebration-center-halo" />
          <CelebrationCanvasFX mode="draw" prefersReducedMotion={prefersReducedMotion} />
        </div>

        {/* Dramatic Dim Curtain just before Golden Flash */}
        <div
          aria-hidden="true"
          className={`pointer-events-none fixed inset-0 z-20 bg-black transition-opacity duration-400 ${
            revealStage === 'dimming' ? 'opacity-80' : 'opacity-0'
          }`}
        />

        {/* Top Ceremonial Header */}
        <header className="relative z-30 mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-300/40 bg-amber-400/15">
              <Trophy className="h-5 w-5 text-amber-300" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-black tracking-wider text-amber-300 sm:text-sm">
                {state.eventTitle}
              </div>
              <div className="truncate text-xs text-slate-300">
                البث الاحتفالي المتزامن للسحب الكبير
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={toggleSound}
              aria-label={soundEnabled ? 'كتم المؤثرات الصوتية' : 'تشغيل المؤثرات الصوتية'}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-amber-300/30 bg-white/5 px-3 text-xs font-bold text-amber-100 transition hover:bg-white/10"
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4 text-amber-300" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-400" />
              )}
              <span className="hidden sm:inline">
                {soundEnabled ? 'الصوت مفعّل' : 'تشغيل الصوت'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setStageMinimized(true)}
              aria-label="تصغير شاشة السحب مؤقتاً"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-bold text-slate-200 transition hover:bg-white/10"
            >
              <Minimize2 className="h-4 w-4" />
              <span className="hidden sm:inline">تصغير مؤقت</span>
            </button>
          </div>
        </header>

        {/* Central Glassmorphism Live Draw Vault */}
        <main className="relative z-30 mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-4 py-8 text-center sm:px-6">
          <p className="text-xs font-extrabold tracking-[0.22em] text-amber-300/90 uppercase">
            LIVE DRAW · السحب المباشر
          </p>

          <h2 className="mt-3 text-2xl font-black text-white sm:text-4xl">
            {CELEBRATION_COPY.liveDrawHeadlineAr}
          </h2>

          {/* Glassmorphism Name Reel Stage */}
          <div className="celebration-glass-vault relative mt-8 w-full max-w-2xl overflow-hidden rounded-3xl border border-amber-300/35 px-5 py-8 sm:px-10 sm:py-11">
            {/* Subtle Gold Spotlight Frame */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-6 top-1/2 h-20 -translate-y-1/2 rounded-2xl border border-amber-300/50 bg-gradient-to-l from-amber-400/10 via-amber-300/18 to-blue-500/10 shadow-[0_0_45px_rgba(245,158,11,0.22)] sm:h-24"
            />

            <div className="relative z-10 flex flex-col items-center justify-center gap-4">
              {/* Previous name (muted depth) */}
              <div
                dir="auto"
                className="max-w-full truncate text-base font-bold text-slate-400/45 select-none sm:text-xl"
              >
                {prevName}
              </div>

              {/* Active Center Highlighted Name */}
              <div
                dir="auto"
                data-testid="celebration-ticker-active-name"
                className="flex min-h-[3.5rem] max-w-full items-center justify-center px-3 text-center text-2xl font-black tracking-tight text-amber-100 drop-shadow-[0_0_24px_rgba(251,191,36,0.45)] sm:min-h-[4.5rem] sm:text-4xl md:text-5xl"
              >
                <span className="truncate">{currentName}</span>
              </div>

              {/* Next name (muted depth) */}
              <div
                dir="auto"
                className="max-w-full truncate text-base font-bold text-slate-400/45 select-none sm:text-xl"
              >
                {nextName}
              </div>
            </div>
          </div>

          {/* Unboxed Metadata Line */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-slate-300 sm:text-sm">
            <span>الاختيار العشوائي الموثّق من المشاركين المؤهلين</span>
            {state.eligiblePoolCount > 0 && (
              <>
                <span aria-hidden="true" className="text-amber-300/50">
                  ·
                </span>
                <span className="font-mono font-bold tabular-nums text-amber-200">
                  {state.eligiblePoolCount.toLocaleString('en-US')} مشارك مؤهل
                </span>
              </>
            )}
          </div>
        </main>

        {/* Quiet Bottom Bar */}
        <footer className="relative z-30 mx-auto w-full max-w-6xl px-4 pb-5 text-center text-xs text-slate-400">
          {state.prizeSummaryAr}
        </footer>
      </div>
    );
  }

  // =========================================================================
  // 3. WINNER REVEAL & SETTLED WINNER 2026 SHOWCASE
  // =========================================================================
  const winnerName = state.winner?.displayName || 'الفائز المحظوظ';

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label={`${CELEBRATION_COPY.winnerBadge} - ${winnerName}`}
      data-testid="celebration-winner-stage"
      data-phase={phase}
      data-reveal-stage={revealStage}
      data-replay-suppressed={replaySuppressed ? 'true' : 'false'}
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto bg-[#070503]/96 text-white backdrop-blur-xl"
    >
      {/* Radiant Golden Celebration Backdrop + Fireworks/Confetti Canvas */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="celebration-winner-aura" />
        <div className="celebration-beam celebration-beam-left celebration-beam-gold" />
        <div className="celebration-beam celebration-beam-right celebration-beam-gold" />
        <CelebrationCanvasFX
          mode="fireworks"
          prefersReducedMotion={prefersReducedMotion}
          burstNonce={fireworksBurstNonce}
        />
      </div>

      {/* Radiant Golden Flash Overlay (plays ONLY once during live reveal) */}
      {revealStage === 'flashing' && !prefersReducedMotion && (
        <div
          aria-hidden="true"
          className="celebration-gold-flash pointer-events-none fixed inset-0 z-40"
        />
      )}

      {/* Top Controls Bar */}
      <header className="relative z-30 mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-300/50 bg-amber-400/20 shadow-[0_0_24px_rgba(245,158,11,0.35)]">
            <Crown className="h-5 w-5 text-amber-200" />
          </div>
          <span
            dir="ltr"
            className="hidden truncate text-xs font-black tracking-wider text-amber-200 sm:inline sm:text-sm"
          >
            {state.eventTitle}
          </span>
          <span
            dir="ltr"
            className="truncate text-xs font-black tracking-wider text-amber-200 sm:hidden"
          >
            DABERHA 2026
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={toggleSound}
            aria-label={soundEnabled ? 'كتم الصوت' : 'تشغيل الصوت'}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-amber-300/30 bg-white/5 px-3 text-xs font-bold text-amber-100 transition hover:bg-white/10"
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4 text-amber-300" />
            ) : (
              <VolumeX className="h-4 w-4 text-slate-400" />
            )}
            <span className="hidden sm:inline">
              {soundEnabled ? 'الصوت مفعّل' : 'تشغيل الصوت'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setStageMinimized(true)}
            aria-label="العودة لتصفح الموقع"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-bold text-slate-100 transition hover:bg-white/10"
          >
            <X className="h-4 w-4" />
            <span>العودة للموقع</span>
          </button>
        </div>
      </header>

      {/* Grand Center Winner Spotlight */}
      <main className="relative z-30 mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-4 py-6 text-center sm:px-6">
        <div
          className={`celebration-winner-card relative w-full max-w-3xl rounded-3xl border border-amber-300/45 px-5 py-9 sm:px-12 sm:py-14 ${
            !prefersReducedMotion && !replaySuppressed ? 'celebration-winner-entrance' : ''
          }`}
        >
          {/* Golden Crown Emblem */}
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-200/55 bg-gradient-to-br from-amber-300/35 via-amber-500/20 to-yellow-700/25 shadow-[0_0_45px_rgba(245,158,11,0.45)] sm:h-20 sm:w-20">
            <Trophy className="h-8 w-8 text-amber-200 sm:h-10 sm:w-10" />
          </div>

          {/* WINNER 2026 Title */}
          <div className="mt-5 text-sm font-black tracking-[0.28em] text-amber-300 sm:text-base">
            {state.winner?.badge || CELEBRATION_COPY.winnerBadge}
          </div>

          {/* Giant Clear Arabic / English Winner Name */}
          <h1
            dir="auto"
            data-testid="celebration-winner-name"
            className="celebration-winner-name-text mt-4 break-words px-2 font-black leading-tight"
          >
            {winnerName}
          </h1>

          {/* Celebratory Bilingual Congratulations */}
          <p className="mt-5 text-xl font-black text-amber-100 sm:text-3xl">
            {CELEBRATION_COPY.winnerCongratsAr}
          </p>
          <p className="mt-1.5 text-sm font-bold tracking-[0.16em] text-amber-300/90 sm:text-lg" dir="ltr">
            {CELEBRATION_COPY.winnerCongratsEn}
          </p>

          {/* Subtle Hairline Divider */}
          <div className="mx-auto my-6 h-px w-40 bg-gradient-to-r from-transparent via-amber-300/55 to-transparent" />

          {/* Event Title & Prize Summary */}
          <p className="text-xs font-extrabold tracking-[0.14em] text-amber-200/90 sm:text-sm" dir="ltr">
            {state.eventTitle}
          </p>
          <p className="mt-2 text-xs text-slate-300 sm:text-sm">{state.prizeSummaryAr}</p>

          {/* Clean Action Row */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setStageMinimized(true);
                onNavigate({ page: 'giveaway' });
              }}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-l from-amber-300 via-amber-400 to-yellow-500 px-6 text-sm font-black text-slate-950 shadow-[0_0_28px_rgba(245,158,11,0.4)] transition hover:brightness-105"
            >
              <Sparkles className="h-4 w-4" />
              <span>عرض صفحة المسابقة الرسمية</span>
            </button>
            <button
              type="button"
              onClick={() => setStageMinimized(true)}
              className="inline-flex h-11 items-center gap-2 rounded-xl border border-amber-200/30 bg-white/5 px-5 text-sm font-bold text-amber-100 transition hover:bg-white/10"
            >
              <span>متابعة تصفح DABERHA AI</span>
            </button>
          </div>
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="relative z-30 mx-auto w-full max-w-6xl px-4 pb-5 text-center text-xs text-amber-100/60">
        النتيجة الرسمية الموحدة لجميع الزوار والأجهزة
      </footer>
    </div>
  );
}
