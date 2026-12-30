import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Maximize2,
  Radio,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  formatBaghdadDateTimeAr,
  type GiveawayStatusMeta,
  type PublicGiveawayParticipant,
} from '../utils/giveawayLogic';
import { parseJsonResponse } from '../utils/safeJson';
import { BrandLogo } from './BrandLogo';
import { GiveawayWheel } from './GiveawayWheel';
import type { AppRoute } from './Navbar';

interface LiveGiveawayResponse {
  serverNowIso: string;
  giveaway: {
    id: number;
    slug: string;
    title: string;
    headlineAr: string;
    prizeTier: string;
    prizeDurationMonths: number;
    timezone: string;
    registrationStartsAt: string;
    registrationEndsAt: string;
    drawScheduledAt: string;
    isFrozen: boolean;
    entriesFrozenAt: string | null;
    frozenSnapshotHash: string | null;
    prizeGrantedAt: string | null;
  };
  lifecycle: GiveawayStatusMeta;
  participantCount: number;
  participants: PublicGiveawayParticipant[];
  draw: {
    id: number;
    status: 'spinning' | 'completed';
    frozenEntriesCount: number;
    snapshotHash: string;
    winnerIndex: number;
    winnerDisplayName: string;
    wheelSpinDurationMs: number;
    targetRotationDeg: number;
    startedAt: string;
    completedAt: string | null;
    elapsedMs: number;
  } | null;
}

interface GiveawayLiveViewProps {
  onNavigate: (next: AppRoute) => void;
}

export function GiveawayLiveView({ onNavigate }: GiveawayLiveViewProps) {
  const [data, setData] = useState<LiveGiveawayResponse | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [wheelFinishedLocally, setWheelFinishedLocally] = useState(false);

  const loadLiveState = useCallback(async () => {
    try {
      const res = await fetch('/api/giveaway/live', { cache: 'no-store' });
      const parsed = await parseJsonResponse<LiveGiveawayResponse>(res);
      if (parsed.ok && parsed.data) {
        setData(parsed.data);
      }
    } catch {
      // Keep previous frame cleanly on transient network blip
    }
  }, []);

  useEffect(() => {
    loadLiveState();
  }, [loadLiveState]);

  // Real-time server synchronization polling (1.5s while awaiting/drawing, 4s otherwise)
  useEffect(() => {
    const intervalMs =
      data?.lifecycle.status === 'drawing' || data?.lifecycle.status === 'awaiting_draw'
        ? 1500
        : 4000;
    const timer = window.setInterval(loadLiveState, intervalMs);
    return () => window.clearInterval(timer);
  }, [data?.lifecycle.status, loadLiveState]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const drawState: 'idle' | 'spinning' | 'completed' = !data?.draw
    ? 'idle'
    : data.draw.status === 'completed' || wheelFinishedLocally
      ? 'completed'
      : 'spinning';

  const revealWinner =
    Boolean(data?.draw) && (data?.draw?.status === 'completed' || wheelFinishedLocally);

  return (
    <div
      dir="rtl"
      className="relative flex min-h-screen flex-col justify-between overflow-x-hidden bg-[#040712] text-white"
    >
      {/* Ambient neon stage lights */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_22%,rgba(56,189,248,0.18),transparent_46%),radial-gradient(circle_at_80%_75%,rgba(168,85,247,0.16),transparent_48%),radial-gradient(circle_at_20%_75%,rgba(245,158,11,0.12),transparent_48%)]"
      />

      {/* Top Broadcast Bar */}
      <header className="relative z-10 border-b border-white/10 bg-slate-950/70 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <BrandLogo size={30} />
            <span className="h-5 w-px bg-white/15" />
            <div>
              <div className="text-xs font-black tracking-wider text-amber-300">
                {data?.giveaway.title || 'DABERHA AI MEGA GIVEAWAY 2026'}
              </div>
              <div className="text-[11px] text-slate-400">
                شاشة العرض المباشر للسحب (مخصصة للبث عبر شاشة OBS / TikTok Live / YouTube)
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 transition hover:bg-white/10"
            >
              {soundEnabled ? <Volume2 className="h-4 w-4 text-sky-400" /> : <VolumeX className="h-4 w-4 text-slate-400" />}
              <span className="hidden sm:inline">{soundEnabled ? 'الصوت مفعّل' : 'صامت'}</span>
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 transition hover:bg-white/10"
            >
              <Maximize2 className="h-4 w-4 text-amber-300" />
              <span className="hidden sm:inline">ملء الشاشة</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'giveaway' })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-200 transition hover:bg-sky-500/25"
            >
              <ArrowRight className="h-4 w-4" />
              صفحة المسابقة
            </button>
          </div>
        </div>
      </header>

      {/* Main Stage */}
      <main className="relative z-10 mx-auto grid w-full max-w-7xl flex-1 items-center gap-8 px-4 py-8 sm:px-6 lg:grid-cols-12">
        {/* Left/Right Info Panel */}
        <div className="space-y-5 lg:col-span-5">
          <div className="inline-flex items-center gap-2 rounded-lg border border-violet-400/40 bg-violet-500/15 px-3 py-1.5 text-xs font-extrabold text-violet-100">
            <Radio className={`h-4 w-4 ${drawState === 'spinning' ? 'animate-pulse text-rose-400' : 'text-violet-300'}`} />
            <span>{data?.lifecycle.labelAr || 'جاري الاتصال بالسيرفر...'}</span>
          </div>

          <h1 className="text-3xl font-black leading-tight text-white sm:text-4xl">
            اربح اشتراك <span className="text-amber-300">ULTRA</span> مجاناً لمدة 6 أشهر!
          </h1>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-white/10 bg-slate-950/75 p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>المشاركون المؤهلون</span>
                <Users className="h-4 w-4 text-sky-400" />
              </div>
              <div className="mt-1 font-mono text-3xl font-black tabular-nums text-white">
                {(data?.participantCount ?? 0).toLocaleString('en-US')}
              </div>
            </div>
            <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4">
              <div className="flex items-center justify-between text-xs text-amber-200/80">
                <span>الجائزة</span>
                <Sparkles className="h-4 w-4 text-amber-300" />
              </div>
              <div className="mt-1 text-xl font-black text-amber-200">ULTRA · 6 أشهر</div>
            </div>
          </div>

          {data?.giveaway.frozenSnapshotHash && (
            <div className="rounded-2xl border border-emerald-400/25 bg-emerald-950/30 p-4 text-xs">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <ShieldCheck className="h-4 w-4" />
                <span>قائمة المشاركين مجمّدة وموثّقة تشفيرياً</span>
              </div>
              <div className="mt-1.5 break-all font-mono text-[11px] text-emerald-100/80">
                SHA-256: {data.giveaway.frozenSnapshotHash.slice(0, 32)}…
              </div>
            </div>
          )}

          {revealWinner && data?.draw ? (
            <div className="rounded-3xl border-2 border-amber-400/70 bg-gradient-to-br from-amber-500/25 via-violet-500/20 to-sky-500/15 p-6 shadow-[0_0_50px_rgba(245,158,11,0.28)]">
              <div className="flex items-center gap-3">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-400 text-slate-950">
                  <Trophy className="h-7 w-7" />
                </div>
                <div>
                  <div className="text-xs font-extrabold text-amber-200">
                    الفائز الرسمي في DABERHA AI MEGA GIVEAWAY 2026
                  </div>
                  <div className="text-2xl font-black text-white sm:text-3xl">
                    {data.draw.winnerDisplayName}
                  </div>
                  <div className="mt-1 text-xs font-semibold text-amber-200/85">
                    تم التحقق وتوثيق الفوز رسمياً عبر سجل الإدارة
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-white/10 bg-slate-950/70 p-4 text-xs leading-relaxed text-slate-300">
              {drawState === 'spinning'
                ? 'العجلة تدور الآن بتزامن مباشر مع الخادم الرسمي — جاري كشف الفائز...'
                : `موعد السحب المجدول: ${formatBaghdadDateTimeAr(data?.giveaway.drawScheduledAt)} بتوقيت بغداد. تتحدث هذه الشاشة تلقائياً فور بدء السحب.`}
            </div>
          )}
        </div>

        {/* Wheel Stage */}
        <div className="flex flex-col items-center justify-center lg:col-span-7">
          <GiveawayWheel
            participants={data?.participants ?? []}
            totalParticipantsCount={data?.participantCount}
            drawState={drawState}
            winnerIndex={data?.draw?.winnerIndex ?? null}
            winnerDisplayName={data?.draw?.winnerDisplayName ?? null}
            drawStartedAtIso={data?.draw?.startedAt ?? null}
            spinDurationMs={data?.draw?.wheelSpinDurationMs ?? 8500}
            soundEnabled={soundEnabled}
            onSpinAnimationFinished={() => setWheelFinishedLocally(true)}
            size={480}
          />
        </div>
      </main>

      {/* Footer note */}
      <footer className="relative z-10 border-t border-white/10 bg-slate-950/60 px-4 py-3 text-center text-[11px] text-slate-400">
        سحب عشوائي مشفّر من الخادم (crypto.randomInt) · أرقام الاشتراكات والبريد الإلكتروني وسجلات المشاركين محمية ولا تُعرض للجمهور.
      </footer>
    </div>
  );
}
