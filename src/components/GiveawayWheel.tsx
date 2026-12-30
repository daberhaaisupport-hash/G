import { useEffect, useMemo, useRef } from 'react';
import {
  computeVirtualizedWheelTargetStep,
  MAX_VISIBLE_WHEEL_WEDGES,
  resolveVirtualizedWheelIndex,
  type PublicGiveawayParticipant,
} from '../utils/giveawayLogic';

interface GiveawayWheelProps {
  participants: PublicGiveawayParticipant[];
  totalParticipantsCount?: number;
  drawState: 'idle' | 'spinning' | 'completed';
  winnerIndex: number | null;
  winnerDisplayName?: string | null;
  drawStartedAtIso?: string | null;
  spinDurationMs?: number;
  soundEnabled?: boolean;
  onSpinAnimationFinished?: () => void;
  size?: number;
}

interface WheelSegment {
  label: string;
  isWinner: boolean;
}

const SLICE_PALETTE = [
  { fill: '#0c1528', accent: '#38bdf8' },
  { fill: '#171136', accent: '#a855f7' },
  { fill: '#1b1622', accent: '#f59e0b' },
  { fill: '#0b2038', accent: '#60a5fa' },
  { fill: '#221238', accent: '#c084fc' },
  { fill: '#1f1910', accent: '#fbbf24' },
  { fill: '#0a1f2b', accent: '#2dd4bf' },
  { fill: '#191433', accent: '#818cf8' },
];

function playTickSound(ctx: AudioContext | null) {
  if (!ctx || ctx.state !== 'running') return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(320, ctx.currentTime + 0.032);
    gain.gain.setValueAtTime(0.075, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.038);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.042);
  } catch {
    // Ignore audio context edge errors
  }
}

function playVictoryFanfare(ctx: AudioContext | null) {
  if (!ctx || ctx.state !== 'running') return;
  try {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + idx * 0.11;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.6);
    });
  } catch {
    // Ignore audio context edge errors
  }
}

/**
 * Draws the dynamic virtualized mega-wheel directly at 60fps:
 * - Renders up to 36 crisp, bold, 100% readable wedges around the wheel perimeter.
 * - Every single wedge carries a clear participant name (zero blank slices, zero unreadable 1px slits).
 * - As `stepFloat` advances forward (#1 -> #2 -> #3 -> ... -> #N), wedges smoothly cycle through
 *   ALL participants in the entire giveaway with mathematical continuity and zero stutter.
 */
function drawVirtualizedWheelFrame(params: {
  ctx: CanvasRenderingContext2D;
  size: number;
  dpr: number;
  segments: WheelSegment[];
  realCount: number;
  stepFloat: number;
  effectiveWinnerSlot: number;
  highlightWinner: boolean;
}) {
  const { ctx, size, dpr, segments, realCount, stepFloat, effectiveWinnerSlot, highlightWinner } =
    params;
  const total = Math.max(1, segments.length);
  const visibleWedges = Math.max(1, Math.min(total, MAX_VISIBLE_WHEEL_WEDGES));
  const wedgeRad = (Math.PI * 2) / visibleWedges;
  const halfWedge = wedgeRad / 2;

  const cx = size / 2;
  const cy = size / 2;
  const outerRadius = size / 2 - 14;

  const centerStep = Math.floor(stepFloat + 0.5);
  const fracOffset = stepFloat - centerStep;
  const halfBefore = Math.floor(visibleWedges / 2);

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, size, size);

  // 1) Ambient outer neon aura
  const glowGrad = ctx.createRadialGradient(cx, cy, outerRadius - 6, cx, cy, outerRadius + 12);
  glowGrad.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
  glowGrad.addColorStop(0.5, 'rgba(168, 85, 247, 0.25)');
  glowGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius + 10, 0, Math.PI * 2);
  ctx.fillStyle = glowGrad;
  ctx.fill();

  ctx.save();
  ctx.translate(cx, cy);

  // 2) Draw all visible wedges (each cycling dynamically across ALL N participants!)
  for (let k = 0; k < visibleWedges; k++) {
    const d = k - halfBefore;
    const pIdx = (((centerStep + d) % total) + total) % total;
    const seg = segments[pIdx];
    const palette = SLICE_PALETTE[pIdx % SLICE_PALETTE.length];
    const isLitWinner = highlightWinner && pIdx === effectiveWinnerSlot;

    // Position relative to 12 o'clock (-PI/2): increasing stepFloat moves wedges counter-clockwise
    // so the top pointer walks FORWARD: #1 -> #2 -> #3 -> ... -> #N!
    const midRad = -Math.PI / 2 + (d - fracOffset) * wedgeRad;
    const startRad = midRad - halfWedge;
    const endRad = midRad + halfWedge;

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, outerRadius, startRad, endRad + 0.002);
    ctx.closePath();

    if (isLitWinner) {
      const winGrad = ctx.createRadialGradient(0, 0, 26, 0, 0, outerRadius);
      winGrad.addColorStop(0, '#78350f');
      winGrad.addColorStop(0.6, '#d97706');
      winGrad.addColorStop(1, '#fbbf24');
      ctx.fillStyle = winGrad;
    } else {
      ctx.fillStyle = palette.fill;
    }
    ctx.fill();

    // Neon rim accent
    ctx.beginPath();
    ctx.arc(0, 0, outerRadius - 3.5, startRad, endRad + 0.002);
    ctx.strokeStyle = isLitWinner ? '#fef08a' : palette.accent;
    ctx.lineWidth = 4.5;
    ctx.stroke();

    // Crisp spoke divider
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(startRad) * outerRadius, Math.sin(startRad) * outerRadius);
    ctx.strokeStyle = isLitWinner ? '#fef08a' : 'rgba(255,255,255,0.14)';
    ctx.lineWidth = isLitWinner ? 2 : 1;
    ctx.stroke();

    // Crisp, readable participant name on EVERY SINGLE WEDGE
    if (seg) {
      ctx.save();
      ctx.rotate(midRad);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      const fontSize = isLitWinner
        ? 12
        : visibleWedges <= 10
          ? 14
          : visibleWedges <= 20
            ? 12
            : 10.5;
      ctx.font = `${isLitWinner ? '900' : '700'} ${fontSize}px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = isLitWinner ? '#09090b' : '#f8fafc';

      const maxLen = visibleWedges <= 12 ? 18 : 14;
      const text = seg.label.length > maxLen ? `${seg.label.slice(0, maxLen - 1)}…` : seg.label;
      ctx.fillText(text, outerRadius - 14, 0);
      ctx.restore();
    }
  }

  // 3) Metallic gold outer bezel & precision rim pegs
  ctx.beginPath();
  ctx.arc(0, 0, outerRadius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.82)';
  ctx.lineWidth = 3;
  ctx.stroke();

  for (let k = 0; k < visibleWedges; k++) {
    const d = k - halfBefore;
    const pegRad = -Math.PI / 2 + (d - fracOffset - 0.5) * wedgeRad;
    const px = Math.cos(pegRad) * (outerRadius - 1.5);
    const py = Math.sin(pegRad) * (outerRadius - 1.5);
    ctx.beginPath();
    ctx.arc(px, py, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#fde68a';
    ctx.fill();
  }

  ctx.restore();

  // 4) Center obsidian-gold hub displaying exact FULL DB participant count
  const hubRadius = realCount > 0 ? 48 : 40;
  const hubGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, hubRadius + 2);
  hubGrad.addColorStop(0, '#1e293b');
  hubGrad.addColorStop(0.75, '#090d1a');
  hubGrad.addColorStop(1, '#fbbf24');
  ctx.beginPath();
  ctx.arc(cx, cy, hubRadius, 0, Math.PI * 2);
  ctx.fillStyle = hubGrad;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#fbbf24';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (realCount > 0) {
    ctx.fillStyle = '#fef3c7';
    ctx.font = '900 14px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(realCount.toLocaleString('en-US'), cx, cy - 8);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '800 10px system-ui, sans-serif';
    ctx.fillText('مشارك بالقرعة', cx, cy + 10);
  } else {
    ctx.fillStyle = '#fef3c7';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.fillText('ULTRA', cx, cy - 6);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 9px system-ui, sans-serif';
    ctx.fillText('2026', cx, cy + 9);
  }

  ctx.restore();
}

export function GiveawayWheel({
  participants,
  totalParticipantsCount,
  drawState,
  winnerIndex,
  winnerDisplayName,
  drawStartedAtIso,
  spinDurationMs = 8500,
  soundEnabled = true,
  onSpinAnimationFinished,
  size = 460,
}: GiveawayWheelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const finishNotifiedRef = useRef<string | null>(null);

  // Persistent idle step ref so polling updates NEVER reset the wheel back to #1 or stutter!
  const idleStepRef = useRef<number>(0);

  // Live broadcast spotlight refs (zero React re-renders during 60fps spin!)
  const slotNameRefs = useRef<Array<HTMLSpanElement | null>>([null, null, null, null, null]);

  const { segments, effectiveWinnerSlot } = useMemo(() => {
    if (participants.length === 0) {
      return {
        segments: [
          { label: 'DABERHA AI', isWinner: false },
          { label: 'MEGA 2026', isWinner: false },
          { label: 'DABERHA AI', isWinner: false },
          { label: 'MEGA 2026', isWinner: false },
          { label: 'DABERHA AI', isWinner: false },
          { label: 'MEGA 2026', isWinner: false },
        ] as WheelSegment[],
        effectiveWinnerSlot: 0,
      };
    }

    let resolvedWinnerSlot =
      winnerIndex != null && winnerIndex >= 0 && winnerIndex < participants.length
        ? winnerIndex
        : -1;

    const list: WheelSegment[] = participants.map((p, idx) => ({
      label: p.displayName,
      isWinner: idx === resolvedWinnerSlot,
    }));

    if (resolvedWinnerSlot < 0 && winnerDisplayName) {
      list[0] = {
        label: winnerDisplayName,
        isWinner: true,
      };
      resolvedWinnerSlot = 0;
    }

    return {
      segments: list,
      effectiveWinnerSlot: resolvedWinnerSlot >= 0 ? resolvedWinnerSlot : 0,
    };
  }, [participants, winnerIndex, winnerDisplayName]);

  const realCount =
    typeof totalParticipantsCount === 'number' && totalParticipantsCount > 0
      ? Math.max(totalParticipantsCount, participants.length)
      : participants.length;

  // Keep latest data accessible inside long-lived idle RAF loop without restarting it on poll!
  const segmentsRef = useRef<WheelSegment[]>(segments);
  const realCountRef = useRef<number>(realCount);
  const winnerSlotRef = useRef<number>(effectiveWinnerSlot);
  const hasRealParticipantsRef = useRef<boolean>(participants.length > 0);
  const onFinishRef = useRef(onSpinAnimationFinished);

  segmentsRef.current = segments;
  realCountRef.current = realCount;
  winnerSlotRef.current = effectiveWinnerSlot;
  hasRealParticipantsRef.current = participants.length > 0;
  onFinishRef.current = onSpinAnimationFinished;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;

    const updateSpotlightStrip = (stepFloat: number, forceWinner: boolean) => {
      const list = segmentsRef.current;
      const total = Math.max(1, list.length);
      const centerIdx =
        forceWinner && winnerIndex != null
          ? winnerSlotRef.current
          : resolveVirtualizedWheelIndex(stepFloat, total);

      // Fill visible broadcast slots with participant display names ONLY (zero entry codes or numbers)
      for (let slot = 0; slot < 5; slot++) {
        const offset = slot - 2;
        const idx = (((centerIdx + offset) % total) + total) % total;
        const seg = list[idx];
        const nameEl = slotNameRefs.current[slot];
        if (!seg || !nameEl) continue;
        nameEl.textContent = seg.label;
      }
    };

    // Completed state: lock dead-center on winning slice
    if (drawState === 'completed' && winnerIndex != null) {
      const total = Math.max(1, segmentsRef.current.length);
      const targetStep = computeVirtualizedWheelTargetStep(
        winnerSlotRef.current,
        total,
        Math.min(total, MAX_VISIBLE_WHEEL_WEDGES),
        8
      );
      drawVirtualizedWheelFrame({
        ctx,
        size,
        dpr,
        segments: segmentsRef.current,
        realCount: realCountRef.current,
        stepFloat: targetStep,
        effectiveWinnerSlot: winnerSlotRef.current,
        highlightWinner: true,
      });
      updateSpotlightStrip(targetStep, true);
      return;
    }

    // Idle state: continuous forward flow (#1 -> #2 -> #3 -> ... -> #Total) without poll resets!
    if (drawState === 'idle') {
      let rafId = 0;
      let lastTs = performance.now();
      const STEPS_PER_SECOND = 2.4;

      const tickIdle = (now: number) => {
        const dtSec = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
        lastTs = now;
        idleStepRef.current += dtSec * STEPS_PER_SECOND;

        drawVirtualizedWheelFrame({
          ctx,
          size,
          dpr,
          segments: segmentsRef.current,
          realCount: realCountRef.current,
          stepFloat: idleStepRef.current,
          effectiveWinnerSlot: winnerSlotRef.current,
          highlightWinner: false,
        });
        updateSpotlightStrip(idleStepRef.current, false);
        rafId = requestAnimationFrame(tickIdle);
      };

      rafId = requestAnimationFrame(tickIdle);
      return () => cancelAnimationFrame(rafId);
    }

    // Spinning state: server-synced quartic deceleration landing dead-center on exact winner
    if (drawState === 'spinning' && winnerIndex != null) {
      const total = Math.max(1, segmentsRef.current.length);
      const visibleWedges = Math.max(1, Math.min(total, MAX_VISIBLE_WHEEL_WEDGES));
      const targetStep = computeVirtualizedWheelTargetStep(
        winnerSlotRef.current,
        total,
        visibleWedges,
        8
      );
      const startedAtMs = drawStartedAtIso ? new Date(drawStartedAtIso).getTime() : Date.now();
      const duration = Math.max(3000, spinDurationMs);
      let lastTickStep = -1;
      let lastTickTimeMs = 0;
      let rafId = 0;

      if (soundEnabled && typeof window !== 'undefined') {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx && !audioCtxRef.current) {
          try {
            audioCtxRef.current = new AudioCtx();
          } catch {
            // Audio unavailable
          }
        }
        if (audioCtxRef.current?.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
      }

      const drawKey = `${drawStartedAtIso || 'now'}:${winnerIndex}`;

      const animateSpin = () => {
        const nowMs = Date.now();
        const elapsed = Math.max(0, nowMs - startedAtMs);
        const progress = Math.min(1, elapsed / duration);
        const eased = 1 - Math.pow(1 - progress, 4);
        const currentStep = targetStep * eased;

        const roundedStep = Math.floor(currentStep + 0.5);
        if (roundedStep !== lastTickStep && progress < 0.995) {
          lastTickStep = roundedStep;
          if (soundEnabled && nowMs - lastTickTimeMs >= 42) {
            lastTickTimeMs = nowMs;
            playTickSound(audioCtxRef.current);
          }
        }

        drawVirtualizedWheelFrame({
          ctx,
          size,
          dpr,
          segments: segmentsRef.current,
          realCount: realCountRef.current,
          stepFloat: currentStep,
          effectiveWinnerSlot: winnerSlotRef.current,
          highlightWinner: progress >= 1,
        });
        updateSpotlightStrip(currentStep, progress >= 1);

        if (progress < 1) {
          rafId = requestAnimationFrame(animateSpin);
        } else if (finishNotifiedRef.current !== drawKey) {
          finishNotifiedRef.current = drawKey;
          if (soundEnabled) {
            playVictoryFanfare(audioCtxRef.current);
          }
          onFinishRef.current?.();
        }
      };

      rafId = requestAnimationFrame(animateSpin);
      return () => cancelAnimationFrame(rafId);
    }

    drawVirtualizedWheelFrame({
      ctx,
      size,
      dpr,
      segments: segmentsRef.current,
      realCount: realCountRef.current,
      stepFloat: 0,
      effectiveWinnerSlot: winnerSlotRef.current,
      highlightWinner: false,
    });
    updateSpotlightStrip(0, false);
  }, [drawState, winnerIndex, drawStartedAtIso, spinDurationMs, soundEnabled, size]);

  return (
    <div
      className="mx-auto flex w-full flex-col items-center gap-3.5"
      style={{ maxWidth: Math.max(size, 520) }}
    >
      {/* Live Broadcast Roulette Spotlight — shows ONLY active names spinning under the needle (zero entry codes) */}
      <div
        data-testid="wheel-live-spotlight"
        className="w-full rounded-2xl border border-white/15 bg-slate-950/90 p-2.5 shadow-xl"
      >
        <div className="mb-1.5 flex items-center justify-between px-1.5 text-[11px] text-slate-400">
          <span className="font-bold text-sky-300">الأسماء المباشرة داخل عجلة السحب</span>
          <span className="font-mono text-amber-300">
            {realCount.toLocaleString('en-US')} مشارك مؤهل
          </span>
        </div>

        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[1fr_1.55fr_1fr]">
          {/* Previous spinning name */}
          <div className="hidden items-center justify-center rounded-xl border border-white/5 bg-white/[0.02] px-2.5 py-2.5 text-center opacity-70 sm:flex">
            <span
              ref={(el) => {
                slotNameRefs.current[1] = el;
              }}
              className="max-w-full truncate text-xs font-bold text-slate-300"
            >
              {segments[segments.length - 1]?.label ?? '—'}
            </span>
          </div>

          {/* Active center name directly under 12 o'clock needle */}
          <div
            className={`flex flex-col items-center justify-center rounded-xl border px-3 py-2 text-center shadow-lg transition-colors ${
              drawState === 'completed'
                ? 'border-amber-400/80 bg-amber-500/25 shadow-[0_0_28px_rgba(245,158,11,0.35)]'
                : 'border-sky-400/50 bg-sky-500/15 shadow-[0_0_20px_rgba(56,189,248,0.2)]'
            }`}
          >
            <span
              data-testid="wheel-active-name"
              ref={(el) => {
                slotNameRefs.current[2] = el;
              }}
              className={`max-w-full truncate text-sm font-black ${
                drawState === 'completed' ? 'text-amber-200' : 'text-white'
              }`}
            >
              {segments[0]?.label ?? 'DABERHA AI'}
            </span>
            <span
              data-testid="wheel-active-meta"
              className={`mt-0.5 max-w-full truncate text-[11px] font-bold ${
                drawState === 'completed' ? 'text-amber-300' : 'text-sky-300'
              }`}
            >
              {drawState === 'completed' ? 'الفائز الرسمي في السحب' : 'مشارك مؤهل في العجلة'}
            </span>
          </div>

          {/* Next spinning name */}
          <div className="hidden items-center justify-center rounded-xl border border-white/5 bg-white/[0.02] px-2.5 py-2.5 text-center opacity-70 sm:flex">
            <span
              ref={(el) => {
                slotNameRefs.current[3] = el;
              }}
              className="max-w-full truncate text-xs font-bold text-slate-300"
            >
              {segments[1]?.label ?? '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Wheel Stage */}
      <div
        className="relative flex w-full items-center justify-center"
        style={{ maxWidth: size }}
      >
        {/* Golden 12 o'clock pointer needle */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 left-1/2 z-20 -translate-x-1/2 drop-shadow-[0_4px_12px_rgba(251,191,36,0.75)]"
        >
          <svg width="36" height="42" viewBox="0 0 36 42" fill="none">
            <path
              d="M18 40L4 10C2.8 7.4 4.7 4 7.6 4H28.4C31.3 4 33.2 7.4 32 10L18 40Z"
              fill="url(#giveawayPointerGrad)"
              stroke="#FEF3C7"
              strokeWidth="2"
            />
            <circle cx="18" cy="13" r="4" fill="#090D1A" />
            <defs>
              <linearGradient
                id="giveawayPointerGrad"
                x1="18"
                y1="4"
                x2="18"
                y2="40"
                gradientUnits="userSpaceOnUse"
              >
                <stop stopColor="#FDE68A" />
                <stop offset="0.55" stopColor="#F59E0B" />
                <stop offset="1" stopColor="#B45309" />
              </linearGradient>
            </defs>
          </svg>
        </div>

        <canvas
          ref={canvasRef}
          className="aspect-square w-full rounded-full"
          aria-label="عجلة السحب الرسمية لمسابقة DABERHA AI MEGA GIVEAWAY 2026"
        />
      </div>
    </div>
  );
}
