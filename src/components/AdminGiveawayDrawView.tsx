import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Crown,
  ExternalLink,
  Lock,
  Maximize2,
  Play,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  formatBaghdadDateTimeAr,
  type GiveawayStatusMeta,
  type PublicGiveawayParticipant,
} from '../utils/giveawayLogic';
import { requireJsonResponse } from '../utils/safeJson';
import { BrandLogo } from './BrandLogo';
import { GiveawayWheel } from './GiveawayWheel';
import type { AppRoute } from './Navbar';

interface AdminLiveDrawPayload {
  serverNowIso: string;
  giveaway: {
    id: number;
    slug: string;
    title: string;
    headlineAr: string;
    prizeTier: string;
    prizeDurationMonths: number;
    drawScheduledAt: string;
    registrationManuallyClosed: boolean;
    isRegistrationClosedNow: boolean;
    entriesFrozenAt: string | null;
    frozenParticipantsCount: number | null;
    frozenSnapshotHash: string | null;
    dbStatus: string;
    prizeGrantedAt: string | null;
  };
  lifecycle: GiveawayStatusMeta;
  stats: {
    totalParticipants: number;
    eligibleParticipants: number;
  };
  participants: Array<{
    id: number;
    entryCode: string;
    displayName: string;
    email: string;
    isEligible: boolean;
    frozenRank: number | null;
    createdAt: string;
  }>;
  draw: {
    id: number;
    status: 'spinning' | 'completed';
    frozenEntriesCount: number;
    snapshotHash: string;
    randomIndex: number;
    winnerDisplayName: string;
    winnerEmail: string | null;
    winnerEntryCode: string;
    wheelSpinDurationMs: number;
    startedAt: string;
    completedAt: string | null;
  } | null;
  prizeGrant: {
    id: number;
    planTier: string;
    durationDays: number;
    subscriptionId: number | null;
    subscriptionSource: string;
    expiresAt: string;
  } | null;
}

interface AdminGiveawayDrawViewProps {
  onNavigate: (next: AppRoute) => void;
}

export function AdminGiveawayDrawView({ onNavigate }: AdminGiveawayDrawViewProps) {
  const { user, apiFetch } = useAuth();
  const [data, setData] = useState<AdminLiveDrawPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [startingDraw, setStartingDraw] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [freezing, setFreezing] = useState(false);
  const [wheelRevealDone, setWheelRevealDone] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      setError(null);
      const res = await apiFetch('/api/giveaway/admin/overview');
      const json = await requireJsonResponse<AdminLiveDrawPayload>(
        res,
        'تعذّر تحميل استوديو السحب الإداري.'
      );
      setData(json);
      if (json.draw?.status === 'completed') {
        setWheelRevealDone(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات السحب.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (user?.role === 'admin') {
      loadOverview();
    } else {
      setLoading(false);
    }
  }, [user?.role, loadOverview]);

  const handleFreeze = async () => {
    setFreezing(true);
    setError(null);
    try {
      const res = await apiFetch('/api/giveaway/admin/freeze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: data?.giveaway.slug }),
      });
      await requireJsonResponse<{ ok?: boolean }>(res, 'تعذّر تجميد القائمة.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تجميد قائمة المشاركين.');
    } finally {
      setFreezing(false);
    }
  };

  const handleFinalizeDraw = useCallback(async () => {
    setFinalizing(true);
    setError(null);
    try {
      const res = await apiFetch('/api/giveaway/admin/draw/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: data?.giveaway.slug }),
      });
      await requireJsonResponse<{ ok?: boolean }>(res, 'تعذّر تثبيت الفائز وتفعيل الجائزة.');
      setWheelRevealDone(true);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تثبيت النتيجة ومنح الجائزة.');
    } finally {
      setFinalizing(false);
    }
  }, [apiFetch, data?.giveaway.slug, loadOverview]);

  const handleStartDrawConfirmed = async () => {
    setConfirmOpen(false);
    setStartingDraw(true);
    setError(null);
    try {
      const res = await apiFetch('/api/giveaway/admin/draw/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: data?.giveaway.slug }),
      });
      await requireJsonResponse<{ ok?: boolean }>(res, 'تعذّر بدء السحب.');
      setWheelRevealDone(false);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر بدء السحب الرسمي.');
    } finally {
      setStartingDraw(false);
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  if (!user || user.role !== 'admin') {
    return (
      <div className="mx-auto max-w-xl px-4 py-24 text-center" dir="rtl">
        <div className="rounded-3xl border border-rose-500/30 bg-rose-950/30 p-8">
          <Shield className="mx-auto mb-3 h-10 w-10 text-rose-400" />
          <h1 className="text-xl font-black text-white">وصول محصور بالإدارة فقط</h1>
          <p className="mt-2 text-sm text-slate-300">
            شاشة استوديو السحب الرسمي متاحة لحساب المدير فقط. يمكنك متابعة البث العام من صفحة السحب المباشر.
          </p>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'giveaway-live' })}
            className="mt-5 rounded-xl bg-sky-500 px-5 py-2.5 text-xs font-black text-slate-950 transition hover:bg-sky-400"
          >
            الانتقال إلى شاشة البث العامة (/giveaway/live)
          </button>
        </div>
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center text-slate-300" dir="rtl">
        <RefreshCw className="ml-2 h-6 w-6 animate-spin text-amber-300" />
        <span>جاري تجهيز استوديو السحب الرسمي...</span>
      </div>
    );
  }

  const safeWheelParticipants: PublicGiveawayParticipant[] = (data?.participants ?? [])
    .filter((p) => p.isEligible)
    .map((p, idx) => ({
      displayName: p.displayName.includes('@') ? `${p.displayName.split('@')[0].slice(0, 4)}***` : p.displayName,
      frozenRank: p.frozenRank,
      rank: p.frozenRank != null ? p.frozenRank + 1 : idx + 1,
    }));

  const drawState: 'idle' | 'spinning' | 'completed' = !data?.draw
    ? 'idle'
    : data.draw.status === 'completed' || wheelRevealDone
      ? 'completed'
      : 'spinning';

  const canStartDraw =
    Boolean(data?.giveaway.isRegistrationClosedNow) &&
    (data?.stats.eligibleParticipants ?? 0) > 0 &&
    !data?.draw &&
    !startingDraw;

  return (
    <div
      dir="rtl"
      className="relative flex min-h-screen flex-col justify-between overflow-x-hidden bg-[#030610] text-white"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(245,158,11,0.16),transparent_48%),radial-gradient(circle_at_20%_80%,rgba(56,189,248,0.16),transparent_48%),radial-gradient(circle_at_80%_80%,rgba(168,85,247,0.16),transparent_48%)]"
      />

      {/* Top Studio Controls */}
      <header className="relative z-10 border-b border-white/10 bg-slate-950/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <BrandLogo size={30} />
            <span className="h-5 w-px bg-white/15" />
            <div>
              <div className="text-xs font-black tracking-wider text-amber-300">
                ADMIN LIVE DRAW STUDIO · {data?.giveaway.title}
              </div>
              <div className="text-[11px] text-slate-400">
                استوديو السحب الرسمي المشفّر (لا يعرض البريد الإلكتروني للمشاركين على الشاشة الرئيسية)
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/10"
            >
              {soundEnabled ? <Volume2 className="h-4 w-4 text-sky-400" /> : <VolumeX className="h-4 w-4 text-slate-400" />}
              <span>{soundEnabled ? 'المؤثرات الصوتية' : 'صامت'}</span>
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/10"
            >
              <Maximize2 className="h-4 w-4 text-amber-300" />
              <span>ملء الشاشة</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'giveaway-live' })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-violet-400/35 bg-violet-500/15 px-3 py-2 text-xs font-bold text-violet-100 hover:bg-violet-500/25"
            >
              <ExternalLink className="h-4 w-4" />
              <span>الشاشة العامة</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'admin', tab: 'giveaway' })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/10"
            >
              <ArrowRight className="h-4 w-4" />
              <span>لوحة الإدارة</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Draw Arena */}
      <main className="relative z-10 mx-auto grid w-full max-w-7xl flex-1 items-center gap-8 px-4 py-8 sm:px-6 lg:grid-cols-12">
        {/* Control Column */}
        <div className="space-y-5 lg:col-span-5">
          {error && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-rose-500/40 bg-rose-950/50 p-4 text-xs font-bold text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-white/10 bg-slate-950/80 p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>المؤهلون في العجلة</span>
                <Users className="h-4 w-4 text-sky-400" />
              </div>
              <div className="mt-1 font-mono text-3xl font-black tabular-nums text-white">
                {(data?.stats.eligibleParticipants ?? 0).toLocaleString('en-US')}
              </div>
            </div>
            <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4">
              <div className="flex items-center justify-between text-xs text-amber-200">
                <span>الحالة الرسمية</span>
                <Crown className="h-4 w-4 text-amber-300" />
              </div>
              <div className="mt-1 text-base font-black text-amber-100">
                {data?.lifecycle.labelAr}
              </div>
            </div>
          </div>

          {/* Freeze verification card */}
          <div className="rounded-2xl border border-white/10 bg-slate-950/80 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span>جاهزية قائمة السحب</span>
              </div>
              {data?.giveaway.entriesFrozenAt ? (
                <span className="rounded-md bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                  مجمّدة وموثّقة
                </span>
              ) : (
                <span className="rounded-md bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-bold text-amber-200">
                  غير مجمّدة بعد
                </span>
              )}
            </div>

            {data?.giveaway.frozenSnapshotHash ? (
              <div className="break-all rounded-xl border border-emerald-400/20 bg-emerald-950/25 p-3 font-mono text-[11px] text-emerald-200">
                SHA-256: {data.giveaway.frozenSnapshotHash}
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-slate-300">
                {data?.giveaway.isRegistrationClosedNow
                  ? 'التسجيل مغلق الآن. يمكنك تجميد القائمة أولاً أو الضغط مباشرة على START DRAW لتجميد القائمة وإجراء السحب المشفّر تلقائياً.'
                  : 'التسجيل لا يزال مفتوحاً أو لم يبدأ بعد. يجب إغلاق التسجيل من تبويب إدارة المسابقة قبل تجميد القائمة أو بدء السحب.'}
              </p>
            )}

            {!data?.giveaway.entriesFrozenAt &&
              data?.giveaway.isRegistrationClosedNow &&
              !data?.draw && (
                <button
                  type="button"
                  disabled={freezing || (data?.stats.eligibleParticipants ?? 0) === 0}
                  onClick={handleFreeze}
                  className="w-full rounded-xl border border-sky-400/40 bg-sky-500/15 py-2.5 text-xs font-extrabold text-sky-100 transition hover:bg-sky-500/25 disabled:opacity-50"
                >
                  {freezing ? 'جاري تجميد القائمة...' : 'تجميد قائمة المشاركين الآن (Snapshot)'}
                </button>
              )}
          </div>

          {/* Primary START DRAW CTA or Final Winner Reveal */}
          {!data?.draw ? (
            <div className="space-y-3">
              <button
                type="button"
                disabled={!canStartDraw}
                onClick={() => setConfirmOpen(true)}
                className={`flex w-full items-center justify-center gap-3 rounded-2xl py-5 text-lg font-black tracking-wide transition ${
                  canStartDraw
                    ? 'bg-gradient-to-l from-amber-400 via-yellow-300 to-amber-500 text-slate-950 shadow-[0_0_45px_rgba(245,158,11,0.45)] hover:brightness-110'
                    : 'cursor-not-allowed border border-white/10 bg-white/5 text-slate-500'
                }`}
              >
                {startingDraw ? (
                  <RefreshCw className="h-5 w-5 animate-spin" />
                ) : canStartDraw ? (
                  <Play className="h-5 w-5 fill-current" />
                ) : (
                  <Lock className="h-5 w-5" />
                )}
                <span>START DRAW · ابدأ السحب الرسمي</span>
              </button>
              <p className="text-center text-[11px] text-slate-400">
                يُختار الفائز عشوائياً في الخادم عبر crypto.randomInt ولا يمكن إعادة السحب أو تعديل النتيجة بعد البدء.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {drawState === 'spinning' && (
                <div className="rounded-2xl border border-violet-400/40 bg-violet-500/15 p-5 text-center">
                  <Sparkles className="mx-auto mb-2 h-6 w-6 animate-spin text-amber-300" />
                  <div className="text-base font-black text-white">السحب العشوائي المشفّر قيد الدوران...</div>
                  <p className="mt-1 text-xs text-violet-200">
                    سيُكشف الفائز وتُفعَّل جائزة ULTRA تلقائياً فور توقف العجلة.
                  </p>
                </div>
              )}

              {drawState === 'completed' && (
                <div className="rounded-3xl border-2 border-amber-400/70 bg-gradient-to-br from-amber-500/25 via-violet-500/20 to-sky-500/15 p-6 shadow-[0_0_60px_rgba(245,158,11,0.3)] space-y-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-amber-400 text-slate-950">
                      <Trophy className="h-7 w-7" />
                    </div>
                    <div>
                      <div className="text-xs font-extrabold text-amber-200">الفائز الرسمي المختار تشفيرياً</div>
                      <div className="text-2xl font-black text-white">{data.draw.winnerDisplayName}</div>
                      <div className="mt-0.5 text-xs font-semibold text-amber-200/85">
                        رقم المشاركة الكامل وتفاصيل التحقق محفوظة داخل لوحة الإدارة
                      </div>
                    </div>
                  </div>

                  {data.prizeGrant ? (
                    <div className="rounded-xl border border-emerald-400/40 bg-emerald-950/50 p-3.5 text-xs text-emerald-100 space-y-1">
                      <div className="flex items-center gap-2 font-black text-emerald-300">
                        <CheckCircle2 className="h-4 w-4" />
                        <span>تم تفعيل اشتراك ULTRA لمدة 6 أشهر (180 يوماً) تلقائياً!</span>
                      </div>
                      <div className="text-emerald-100/80">
                        المصدر: <span className="font-mono font-bold">{data.prizeGrant.subscriptionSource}</span> ·
                        ينتهي في: {formatBaghdadDateTimeAr(data.prizeGrant.expiresAt)}
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={finalizing}
                      onClick={handleFinalizeDraw}
                      className="w-full rounded-xl bg-emerald-400 py-3 text-sm font-black text-slate-950 transition hover:bg-emerald-300 disabled:opacity-60"
                    >
                      {finalizing
                        ? 'جاري تفعيل جائزة ULTRA وإرسال الإشعارات...'
                        : 'تثبيت النتيجة وتفعيل ULTRA لمدة 6 أشهر الآن'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Cinematic Wheel Arena */}
        <div className="flex flex-col items-center justify-center lg:col-span-7">
          <GiveawayWheel
            participants={safeWheelParticipants}
            totalParticipantsCount={data?.stats.eligibleParticipants}
            drawState={drawState}
            winnerIndex={data?.draw?.randomIndex ?? null}
            winnerDisplayName={data?.draw?.winnerDisplayName ?? null}
            drawStartedAtIso={data?.draw?.startedAt ?? null}
            spinDurationMs={data?.draw?.wheelSpinDurationMs ?? 8500}
            soundEnabled={soundEnabled}
            onSpinAnimationFinished={() => {
              setWheelRevealDone(true);
              if (!data?.prizeGrant) {
                void handleFinalizeDraw();
              }
            }}
            size={500}
          />
        </div>
      </main>

      {/* Confirmation Dialog before starting irreversible cryptographic draw */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-amber-400/40 bg-[#0b1024] p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-300">
                <Trophy className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-lg font-black text-white">تأكيد بدء السحب الرسمي النهائي</h2>
                <p className="text-xs text-slate-400">إجراء نهائي غير قابل للتراجع أو الإعادة</p>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              عند التأكيد، سيقوم الخادم بتجميد قائمة الـ{' '}
              <span className="font-bold text-white">{data?.stats.eligibleParticipants ?? 0}</span> مشارك مؤهل واختيار
              فائز واحد عشوائياً عبر <span className="font-mono text-sky-300">crypto.randomInt()</span> وتفعيل جائزة
              ULTRA لمدة 6 أشهر مجاناً فور توقف العجلة. لا يمكن إعادة السحب بعد ذلك إطلاقاً.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-bold text-slate-200 hover:bg-white/10"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleStartDrawConfirmed}
                className="rounded-xl bg-amber-400 px-5 py-2.5 text-xs font-black text-slate-950 hover:bg-amber-300"
              >
                نعم، ابدأ السحب الآن
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
