import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Crown,
  Gift,
  Lock,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trophy,
  Users,
} from 'lucide-react';
import prizeArtwork from '../assets/images/giveaway_ultra_prize_1796937353700.webp';
import { useAuth } from '../context/AuthContext';
import {
  computeCountdownParts,
  formatBaghdadDateTimeAr,
  type EntryEligibilityResult,
  type GiveawayStatusMeta,
} from '../utils/giveawayLogic';
import { requireJsonResponse } from '../utils/safeJson';
import { BrandLogo } from './BrandLogo';
import type { AppRoute } from './Navbar';

interface PublicGiveawayResponse {
  serverNowIso: string;
  giveaway: {
    id: number;
    slug: string;
    title: string;
    headlineAr: string;
    descriptionAr: string;
    prizeTier: string;
    prizeDurationMonths: number;
    prizeDurationDays: number;
    timezone: string;
    registrationStartsAt: string;
    registrationEndsAt: string;
    drawScheduledAt: string;
    registrationManuallyClosed: boolean;
    isFrozen: boolean;
    entriesFrozenAt: string | null;
    frozenParticipantsCount: number | null;
    frozenSnapshotHash: string | null;
    dbStatus: string;
  };
  lifecycle: GiveawayStatusMeta;
  participantCount: number;
  ultraFeatures: string[];
  myEntry: {
    id: number;
    entryCode: string;
    displayName: string;
    frozenRank: number | null;
    joinedAt: string;
  } | null;
  eligibility: EntryEligibilityResult;
  winner: {
    displayName: string;
    announcedAt: string | null;
    prizeGrantedAt: string | null;
    prizeTier: string;
    prizeDurationMonths: number;
    isCurrentUserWinner: boolean;
  } | null;
}

interface GiveawayPageViewProps {
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

function statusBadgeTone(tone: GiveawayStatusMeta['tone']): string {
  switch (tone) {
    case 'emerald':
      return 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200';
    case 'violet':
      return 'border-violet-400/50 bg-violet-500/20 text-violet-100';
    case 'gold':
      return 'border-amber-400/50 bg-amber-500/20 text-amber-100';
    case 'amber':
      return 'border-amber-400/35 bg-amber-500/10 text-amber-200';
    default:
      return 'border-sky-400/35 bg-sky-500/10 text-sky-200';
  }
}

export function GiveawayPageView({ onNavigate, onOpenAuth }: GiveawayPageViewProps) {
  const { user, apiFetch } = useAuth();
  const [data, setData] = useState<PublicGiveawayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Server clock offset so countdown ALWAYS reflects server time, never device clock!
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());

  const fetchGiveaway = useCallback(async () => {
    try {
      setError(null);
      const res = await apiFetch('/api/giveaway/current', { cache: 'no-store' });
      const json = await requireJsonResponse<PublicGiveawayResponse>(
        res,
        'تعذّر تحميل بيانات المسابقة.'
      );
      const serverMs = new Date(json.serverNowIso).getTime();
      if (Number.isFinite(serverMs)) {
        setClockOffsetMs(serverMs - Date.now());
      }
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات المسابقة.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    fetchGiveaway();
  }, [fetchGiveaway, user?.id, user?.emailVerified]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Real-time server-pushed participant counter via SSE (zero polling interval, updates every batch!)
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/giveaway/live-count-stream');
    const handleCount = (ev: MessageEvent) => {
      try {
        const payload = JSON.parse(ev.data) as {
          serverNowIso?: string;
          participantCount?: number;
        };
        if (typeof payload.participantCount === 'number') {
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  serverNowIso: payload.serverNowIso ?? prev.serverNowIso,
                  participantCount: payload.participantCount ?? prev.participantCount,
                }
              : prev
          );
        }
      } catch {
        // Ignore malformed SSE event
      }
    };
    es.addEventListener('count', handleCount);
    return () => {
      es.removeEventListener('count', handleCount);
      es.close();
    };
  }, []);

  const handleEnterGiveaway = async () => {
    setSubmitError(null);
    setSubmitMessage(null);
    if (!user) {
      onOpenAuth('register');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/giveaway/enter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: data?.giveaway.slug }),
      });
      const json = await requireJsonResponse<{ ok?: boolean; messageAr?: string }>(
        res,
        'تعذّر إتمام التسجيل في المسابقة.'
      );
      setSubmitMessage(json.messageAr || 'تم تسجيل مشاركتك في السحب بنجاح!');
      await fetchGiveaway();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'تعذّر تسجيل المشاركة.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-6xl items-center justify-center px-4 py-20" dir="rtl">
        <div className="flex flex-col items-center gap-4 text-slate-300">
          <RefreshCw className="h-8 w-8 animate-spin text-sky-400" />
          <p className="text-sm">جاري تحميل بيانات المسابقة الرسمية...</p>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center" dir="rtl">
        <div className="rounded-2xl border border-rose-500/30 bg-rose-950/30 p-8">
          <AlertCircle className="mx-auto mb-3 h-10 w-10 text-rose-400" />
          <p className="mb-4 text-base text-rose-100">{error}</p>
          <button
            type="button"
            onClick={fetchGiveaway}
            className="rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-sky-400"
          >
            إعادة المحاولة
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const syncedServerNowMs = nowTickMs + clockOffsetMs;
  const countdown = computeCountdownParts(data.lifecycle.countdownTargetIso, syncedServerNowMs);
  const countdownHeading =
    data.lifecycle.countdownMode === 'to_start'
      ? 'يبدأ التسجيل الرسمي خلال'
      : data.lifecycle.countdownMode === 'to_end'
        ? 'ينتهي التسجيل تلقائياً خلال'
        : data.lifecycle.countdownMode === 'to_draw'
          ? 'موعد السحب المباشر خلال'
          : null;

  return (
    <div
      dir="rtl"
      className="relative min-h-screen overflow-x-hidden bg-[#050814] text-slate-100"
    >
      {/* Subtle architectural ambient gradients */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[560px] bg-[radial-gradient(ellipse_70%_55%_at_50%_0%,rgba(56,189,248,0.16),rgba(139,92,246,0.12)_45%,transparent_80%)]"
      />

      <div className="relative mx-auto max-w-6xl px-4 pb-20 pt-8 sm:px-6 lg:px-8 lg:pt-12">
        {/* HERO SECTION */}
        <section className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Right column (RTL Start): Proposition, Countdown & Primary Action */}
          <div className="space-y-6 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-3">
              <BrandLogo size={30} />
              <span className="h-4 w-px bg-white/15" />
              <span
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-xs font-bold ${statusBadgeTone(
                  data.lifecycle.tone
                )}`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    data.lifecycle.status === 'open'
                      ? 'animate-pulse bg-emerald-400'
                      : data.lifecycle.status === 'drawing'
                        ? 'animate-ping bg-violet-400'
                        : data.lifecycle.status === 'winner_announced'
                          ? 'bg-amber-400'
                          : 'bg-sky-400'
                  }`}
                />
                {data.lifecycle.labelAr}
              </span>
            </div>

            <div className="space-y-3">
              <p className="text-xs font-extrabold tracking-[0.18em] text-amber-300/90 uppercase">
                {data.giveaway.title}
              </p>
              <h1 className="text-3xl font-black leading-tight tracking-tight text-white sm:text-5xl">
                {data.giveaway.headlineAr}
              </h1>
              <p className="max-w-2xl text-base leading-relaxed text-slate-300">
                {data.giveaway.descriptionAr}
              </p>
            </div>

            {/* LIVE SERVER-SYNCED COUNTDOWN + PARTICIPANT COUNTER */}
            <div className="grid gap-4 sm:grid-cols-12">
              {countdownHeading && !countdown.isExpired ? (
                <div className="rounded-2xl border border-white/10 bg-[#0a1024]/90 p-4 sm:col-span-8">
                  <div className="mb-3 flex items-center justify-between text-xs text-slate-300">
                    <span className="font-bold text-sky-300">{countdownHeading}</span>
                    <span className="text-[11px] text-slate-400">توقيت بغداد (UTC+3)</span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center" dir="ltr">
                    {[
                      { val: countdown.days, label: 'يوم' },
                      { val: countdown.hours, label: 'ساعة' },
                      { val: countdown.minutes, label: 'دقيقة' },
                      { val: countdown.seconds, label: 'ثانية' },
                    ].map((unit) => (
                      <div
                        key={unit.label}
                        className="rounded-xl border border-white/10 bg-slate-950/90 py-2.5"
                      >
                        <div className="font-mono text-2xl font-black tabular-nums text-white sm:text-3xl">
                          {String(unit.val).padStart(2, '0')}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">{unit.label}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col justify-center rounded-2xl border border-white/10 bg-[#0a1024]/90 p-5 sm:col-span-8">
                  <div className="text-sm font-bold text-amber-300">{data.lifecycle.labelAr}</div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    {data.lifecycle.descriptionAr}
                  </p>
                </div>
              )}

              <div className="flex flex-col justify-between rounded-2xl border border-amber-400/25 bg-gradient-to-b from-amber-500/10 to-[#0a1024] p-4 sm:col-span-4">
                <div className="flex items-center justify-between text-xs text-amber-200/90">
                  <span className="font-bold">المشاركون</span>
                  <Users className="h-4 w-4 text-amber-300" />
                </div>
                <div className="my-2 font-mono text-3xl font-black tabular-nums text-white sm:text-4xl">
                  {data.participantCount.toLocaleString('en-US')}
                </div>
                <div className="text-[11px] text-slate-400">
                  {data.giveaway.isFrozen ? 'القائمة مجمّدة للسحب' : 'عدّاد فعلي من قاعدة البيانات'}
                </div>
              </div>
            </div>

            {/* WINNER ANNOUNCEMENT BANNER (if completed) */}
            {data.winner && (
              <div className="rounded-2xl border border-amber-400/50 bg-gradient-to-r from-amber-500/20 via-violet-500/15 to-sky-500/15 p-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
                      <Trophy className="h-6 w-6" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-amber-300">
                        {data.winner.isCurrentUserWinner
                          ? 'مبروك! أنت الفائز الرسمي في المسابقة'
                          : 'الفائز الرسمي بمسابقة DABERHA AI MEGA GIVEAWAY 2026'}
                      </div>
                      <div className="text-xl font-black text-white">{data.winner.displayName}</div>
                      <div className="mt-0.5 text-xs text-amber-200/85">
                        تم توثيق النتيجة والتحقق منها عبر سجل الإدارة الرسمي
                      </div>
                    </div>
                  </div>
                  {data.winner.isCurrentUserWinner && (
                    <button
                      type="button"
                      onClick={() => onNavigate({ page: 'subscription' })}
                      className="rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-black text-slate-950 transition hover:bg-amber-300"
                    >
                      عرض اشتراك ULTRA المفعّل
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* USER PARTICIPATION STATUS / PRIMARY CTA */}
            <div className="rounded-2xl border border-white/10 bg-[#0b1126]/90 p-5">
              {data.myEntry ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-emerald-300">
                      <CheckCircle2 className="h-5 w-5" />
                      <span className="text-base font-extrabold">أنت مشارك رسمياً في السحب!</span>
                    </div>
                    <span className="rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-3 py-1 font-mono text-sm font-black text-emerald-200">
                      {data.myEntry.entryCode}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-300">
                    تم حفظ مشاركتك في قاعدة البيانات بتاريخ{' '}
                    <span className="font-semibold text-white">
                      {formatBaghdadDateTimeAr(data.myEntry.joinedAt)}
                    </span>
                    . لا يمكن تعديل أو حذف المشاركة لضمان نزاهة السحب.
                  </p>
                  <div className="flex flex-wrap gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => onNavigate({ page: 'giveaway-live' })}
                      className="inline-flex items-center gap-2 rounded-xl border border-violet-400/40 bg-violet-500/20 px-4 py-2.5 text-xs font-bold text-violet-100 transition hover:bg-violet-500/30"
                    >
                      <Radio className="h-4 w-4" />
                      فتح شاشة البث المباشر للسحب
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="text-sm font-bold text-white">
                        {data.eligibility.canEnter
                          ? 'حسابك جاهز ومؤهل للدخول في السحب'
                          : data.lifecycle.labelAr}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-300">
                        {data.eligibility.messageAr}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                      {data.eligibility.reason === 'auth_required' ? (
                        <button
                          type="button"
                          onClick={() => onOpenAuth('register')}
                          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-l from-sky-400 via-violet-500 to-amber-400 px-6 py-3 text-sm font-black text-slate-950 shadow-[0_0_24px_rgba(139,92,246,0.35)] transition hover:brightness-110"
                        >
                          <Ticket className="h-4 w-4" />
                          سجّل الدخول للمشاركة
                        </button>
                      ) : data.eligibility.reason === 'email_unverified' ? (
                        <button
                          type="button"
                          onClick={() => onNavigate({ page: 'verify-otp' })}
                          className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-sm font-black text-slate-950 transition hover:bg-amber-300"
                        >
                          <ShieldCheck className="h-4 w-4" />
                          تأكيد البريد الإلكتروني الآن
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!data.eligibility.canEnter || submitting}
                          onClick={handleEnterGiveaway}
                          className={`inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-black transition ${
                            data.eligibility.canEnter
                              ? 'bg-gradient-to-l from-sky-400 via-violet-500 to-amber-400 text-slate-950 shadow-[0_0_28px_rgba(56,189,248,0.35)] hover:brightness-110'
                              : 'cursor-not-allowed border border-white/10 bg-white/5 text-slate-400'
                          }`}
                        >
                          {submitting ? (
                            <RefreshCw className="h-4 w-4 animate-spin" />
                          ) : data.eligibility.canEnter ? (
                            <Gift className="h-4 w-4" />
                          ) : (
                            <Lock className="h-4 w-4" />
                          )}
                          {submitting ? 'جاري التسجيل...' : 'اشترك في السحب'}
                        </button>
                      )}

                      {(data.lifecycle.status === 'drawing' ||
                        data.lifecycle.status === 'awaiting_draw' ||
                        data.lifecycle.status === 'winner_announced') && (
                        <button
                          type="button"
                          onClick={() => onNavigate({ page: 'giveaway-live' })}
                          className="inline-flex items-center gap-2 rounded-xl border border-violet-400/40 bg-violet-500/20 px-4 py-3 text-xs font-bold text-violet-100 transition hover:bg-violet-500/30"
                        >
                          <Radio className="h-4 w-4" />
                          شاشة السحب المباشر
                        </button>
                      )}
                    </div>
                  </div>

                  {submitMessage && (
                    <div className="flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-2.5 text-xs font-bold text-emerald-200">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>{submitMessage}</span>
                    </div>
                  )}

                  {submitError && (
                    <div className="flex items-center gap-2 rounded-xl border border-rose-400/35 bg-rose-500/15 px-4 py-2.5 text-xs font-bold text-rose-200">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{submitError}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Left column (RTL End): Bespoke Generated Prize Visual */}
          <div className="lg:col-span-5">
            <div className="overflow-hidden rounded-3xl border border-amber-400/30 bg-[#080d1e] shadow-[0_24px_80px_rgba(37,99,235,0.2)]">
              <div className="relative aspect-[16/10] w-full overflow-hidden">
                <img
                  src={prizeArtwork}
                  alt="جائزة اشتراك DABERHA AI ULTRA مجاني لمدة 6 أشهر"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#080d1e] via-transparent to-transparent" />
              </div>

              <div className="space-y-4 p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-amber-300">
                    <Crown className="h-5 w-5" />
                    <span className="text-sm font-black">الجائزة الرسمية الكبرى</span>
                  </div>
                  <span className="rounded-md border border-amber-400/35 bg-amber-400/15 px-2.5 py-0.5 text-xs font-black text-amber-200">
                    ULTRA · 6 أشهر
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5 border-t border-white/10 pt-4 text-center">
                  <div className="rounded-xl bg-white/[0.03] p-2.5">
                    <div className="text-xs text-slate-400">المدة</div>
                    <div className="mt-0.5 text-sm font-black text-white">180 يوماً</div>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] p-2.5">
                    <div className="text-xs text-slate-400">عدد الفائزين</div>
                    <div className="mt-0.5 text-sm font-black text-amber-300">فائز واحد</div>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] p-2.5">
                    <div className="text-xs text-slate-400">التكلفة</div>
                    <div className="mt-0.5 text-sm font-black text-emerald-300">0$ مجاناً</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* OFFICIAL BAGHDAD TIMELINE */}
        <section className="mt-12 rounded-3xl border border-white/10 bg-[#090f22]/90 p-6 sm:p-8">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <CalendarClock className="h-5 w-5 text-sky-400" />
              <h2 className="text-lg font-black text-white">الجدول الزمني الرسمي (بتوقيت بغداد — Asia/Baghdad)</h2>
            </div>
            <span className="text-xs text-slate-400">يُضبط الإغلاق تلقائياً وفق ساعة الخادم الرسمية</span>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-sky-400/20 bg-slate-950/60 p-4">
              <div className="text-xs font-bold text-sky-300">01. بداية التسجيل</div>
              <div className="mt-1.5 text-base font-black text-white">الجمعة 11 ديسمبر 2026</div>
              <div className="mt-0.5 text-xs text-slate-300">الساعة 12:00 ظهراً بتوقيت بغداد</div>
            </div>
            <div className="rounded-2xl border border-amber-400/20 bg-slate-950/60 p-4">
              <div className="text-xs font-bold text-amber-300">02. نهاية التسجيل التلقائي</div>
              <div className="mt-1.5 text-base font-black text-white">الخميس 17 ديسمبر 2026</div>
              <div className="mt-0.5 text-xs text-slate-300">
                الساعة 11:59:59 مساءً (تُمنع المشاركات من 18 ديسمبر 00:00)
              </div>
            </div>
            <div className="rounded-2xl border border-violet-400/25 bg-slate-950/60 p-4">
              <div className="text-xs font-bold text-violet-300">03. السحب المباشر وإعلان الفائز</div>
              <div className="mt-1.5 text-base font-black text-white">الجمعة 18 ديسمبر 2026</div>
              <div className="mt-0.5 text-xs text-slate-300">
                {formatBaghdadDateTimeAr(data.giveaway.drawScheduledAt)}
              </div>
            </div>
          </div>
        </section>

        {/* PRIZE DETAILS & ELIGIBILITY RULES */}
        <section className="mt-8 grid gap-6 lg:grid-cols-12">
          <div className="rounded-3xl border border-white/10 bg-[#090f22]/90 p-6 sm:p-8 lg:col-span-7">
            <div className="mb-5 flex items-center gap-2.5">
              <Sparkles className="h-5 w-5 text-amber-300" />
              <h2 className="text-lg font-black text-white">مميزات جائزة اشتراك ULTRA لمدة 6 أشهر</h2>
            </div>
            <ul className="space-y-3">
              {data.ultraFeatures.map((feat, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3 text-sm text-slate-200"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-3xl border border-white/10 bg-[#090f22]/90 p-6 sm:p-8 lg:col-span-5">
            <div className="mb-5 flex items-center gap-2.5">
              <ShieldCheck className="h-5 w-5 text-sky-400" />
              <h2 className="text-lg font-black text-white">شروط المشاركة وضمانات النزاهة</h2>
            </div>
            <ol className="space-y-3 text-sm leading-relaxed text-slate-300">
              <li className="flex gap-2.5">
                <span className="font-mono text-xs font-black text-sky-400">01</span>
                <span>أن يكون لديك حساب نشط ومؤكّد بالبريد الإلكتروني داخل منصة DABERHA AI.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="font-mono text-xs font-black text-sky-400">02</span>
                <span>مشاركة واحدة فقط لكل حساب؛ يمنع النظام تلقائياً أي تكرار على مستوى قاعدة البيانات.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="font-mono text-xs font-black text-sky-400">03</span>
                <span>تُجمّد قائمة المشاركين المؤهلين قبل السحب مع بصمة تحقق SHA-256 غير قابلة للتعديل.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="font-mono text-xs font-black text-sky-400">04</span>
                <span>يتم اختيار الفائز عشوائياً في الخادم باستخدام التوليد العشوائي المشفّر دون أي تدخل يدوي.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="font-mono text-xs font-black text-sky-400">05</span>
                <span>يُفعَّل اشتراك ULTRA لمدة 6 أشهر (180 يوماً) تلقائياً على حساب الفائز فور انتهاء السحب.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="font-mono text-xs font-black text-sky-400">06</span>
                <span>حفاظاً على خصوصية المشاركين، تبقى قوائم المشاركين وأرقام الاشتراكات محفوظة داخل لوحة الإدارة فقط، وتظهر الأسماء داخل عجلة السحب المباشر وفق شروط المسابقة المعلنة.</span>
              </li>
            </ol>

            <div className="mt-6 border-t border-white/10 pt-5">
              <button
                type="button"
                onClick={() => onNavigate({ page: 'giveaway-live' })}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-violet-400/35 bg-violet-500/15 px-4 py-3 text-xs font-extrabold text-violet-100 transition hover:bg-violet-500/25"
              >
                <Radio className="h-4 w-4" />
                الانتقال إلى شاشة السحب المباشر (/giveaway/live)
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
