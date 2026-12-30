import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Crown,
  Eye,
  Play,
  PowerOff,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { AdminCelebrationOverview, CelebrationPhase } from '../utils/celebrationLogic';
import { formatBaghdadDateTimeAr } from '../utils/giveawayLogic';
import { requireJsonResponse } from '../utils/safeJson';

const PHASE_LABELS_AR: Record<CelebrationPhase, string> = {
  inactive: 'متوقف (الوضع الطبيعي للموقع)',
  celebration: 'وضع الاحتفال (ما قبل السحب)',
  live_draw: 'السحب المباشر (LIVE DRAW)',
  winner_revealed: 'إعلان الفائز (WINNER REVEAL)',
  winner_shown: 'عرض الفائز المثبّت (SHOW WINNER)',
};

export function AdminCelebrationControlPanel() {
  const { apiFetch } = useAuth();
  const [overview, setOverview] = useState<AdminCelebrationOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Reset Event modal state (requires documented admin reason)
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetReason, setResetReason] = useState('');

  const loadState = useCallback(async () => {
    try {
      setError(null);
      const res = await apiFetch('/api/giveaway/admin/celebration/state');
      const json = await requireJsonResponse<AdminCelebrationOverview>(
        res,
        'تعذّر تحميل حالة نظام الاحتفال المباشر.'
      );
      setOverview(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل حالة نظام الاحتفال المباشر.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadState();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void loadState();
      }
    }, 6000);
    return () => window.clearInterval(timer);
  }, [loadState]);

  const runAction = async (
    actionKey: string,
    endpoint: string,
    successMessage: string,
    body?: Record<string, unknown>
  ) => {
    setBusyAction(actionKey);
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      });
      const json = await requireJsonResponse<{
        ok?: boolean;
        alreadyRevealed?: boolean;
        alreadyLockedWinner?: boolean;
        overview?: AdminCelebrationOverview;
      }>(res, 'تعذّر تنفيذ الأمر الإداري.');

      if (json.overview) {
        setOverview(json.overview);
      } else {
        await loadState();
      }

      if (actionKey === 'reveal' && json.alreadyRevealed) {
        setNotice('تم إعلان هذا الفائز مسبقاً بالفعل — تم منع تكرار الإعلان تلقائياً.');
      } else if (actionKey === 'start-draw' && json.alreadyLockedWinner) {
        setNotice(
          'تم تشغيل وضع السحب المباشر لجميع الزوار مع الحفاظ على نفس الفائز المقفول مسبقاً دون تغييره.'
        );
      } else {
        setNotice(successMessage);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تنفيذ الأمر الإداري.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmReset = async () => {
    const trimmed = resetReason.trim();
    if (trimmed.length < 6) {
      setError('يرجى إدخال سبب إداري واضح (6 أحرف على الأقل) لتوثيق إعادة ضبط الفعالية.');
      return;
    }
    setResetModalOpen(false);
    await runAction(
      'reset',
      '/api/giveaway/admin/celebration/reset',
      'تم إعادة ضبط فعالية الاحتفال وتوثيق العملية بالكامل في سجل التدقيق الإداري دون حذف بيانات المشاركين.',
      { reason: trimmed }
    );
    setResetReason('');
  };

  if (loading && !overview) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-amber-400/25 bg-[#0b1022] py-10 text-xs text-slate-300">
        <RefreshCw className="ml-2 h-4 w-4 animate-spin text-amber-300" />
        <span>جاري تحميل لوحة التحكم بالتجربة الاحتفالية المباشرة...</span>
      </div>
    );
  }

  if (!overview) return null;

  const { publicState, lockedWinnerPreview, availableActions, connectedViewers, recentAuditLogs } =
    overview;
  const phase = publicState.phase;

  return (
    <section
      dir="rtl"
      data-testid="admin-celebration-panel"
      className="space-y-5 rounded-2xl border border-amber-400/35 bg-gradient-to-br from-[#141008] via-[#0b1124] to-[#080d1d] p-5 shadow-[0_14px_40px_-20px_rgba(245,158,11,0.3)]"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-300/40 bg-amber-400/15">
            <Crown className="h-5 w-5 text-amber-300" />
          </div>
          <div>
            <div className="text-xs font-extrabold tracking-wider text-amber-300">
              LIVE WINNER CELEBRATION EXPERIENCE · البث الاحتفالي المتزامن
            </div>
            <h3 className="mt-0.5 text-lg font-black text-white">
              لوحة التحكم المباشر بحدث DABERHA AI MEGA GIVEAWAY 2026
            </h3>
            <p className="mt-1 text-xs text-slate-300">
              تتحكم هذه اللوحة بوضع الاحتفال والسحب المباشر وإعلان الفائز لحظياً على جميع الأجهزة والمتصفحات مع فصل تام بين اختيار الفائز وإظهاره للجمهور.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/35 px-3 py-2">
            <Users className="h-4 w-4 text-sky-400" />
            <span className="text-slate-400">الأجهزة المتصلة الآن:</span>
            <span className="font-mono font-black tabular-nums text-white" data-testid="admin-connected-viewers">
              {connectedViewers.toLocaleString('en-US')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void loadState()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-bold text-slate-200 transition hover:bg-white/10"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>تحديث الحالة</span>
          </button>
        </div>
      </div>

      {/* Status & Feedback Alerts */}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs font-bold text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs font-bold text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {/* Current Live Broadcast State + Private Locked Winner Preview */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 lg:col-span-6">
          <div className="text-xs text-slate-400">المرحلة الفعالة حالياً لدى الزوار</div>
          <div
            data-testid="admin-celebration-current-phase"
            className="mt-1.5 flex items-center gap-2 text-base font-black text-amber-200"
          >
            <Radio
              className={`h-4 w-4 ${
                phase === 'inactive' ? 'text-slate-500' : 'text-amber-300'
              }`}
            />
            <span>{PHASE_LABELS_AR[phase]}</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
            <span>
              الدورة: <strong className="font-mono text-slate-200">#{publicState.eventCycle}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              الإصدار المتزامن:{' '}
              <strong className="font-mono text-slate-200">v{publicState.version}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              المشاركون المؤهلون:{' '}
              <strong className="font-mono tabular-nums text-sky-300">
                {publicState.eligiblePoolCount.toLocaleString('en-US')}
              </strong>
            </span>
          </div>
        </div>

        {/* Private Admin-Only Locked Winner Box (Proves separation between Selection & Public Reveal) */}
        <div className="rounded-2xl border border-amber-300/25 bg-amber-500/5 p-4 lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-amber-200/90">
              الفائز المقفول على الخادم (خاص بالمشرف قبل الإعلان)
            </span>
            <span className="text-[11px] font-bold text-slate-400">
              {lockedWinnerPreview
                ? lockedWinnerPreview.isPubliclyRevealed
                  ? 'معروض للجمهور الآن'
                  : 'مخفي عن الجمهور حتى تضغط Reveal Winner'
                : 'لم يُختر بعد'}
            </span>
          </div>

          {lockedWinnerPreview ? (
            <div className="mt-2 space-y-1">
              <div
                dir="auto"
                data-testid="admin-locked-winner-name"
                className="text-lg font-black text-white"
              >
                {lockedWinnerPreview.displayName}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300">
                <span className="font-mono text-amber-300">{lockedWinnerPreview.entryCode}</span>
                <span aria-hidden="true">·</span>
                <span>
                  المصدر:{' '}
                  {lockedWinnerPreview.selectionSource === 'official_draw'
                    ? 'السحب الرسمي المثبّت'
                    : 'سحب عشوائي مشفّر من قاعدة المشاركين المؤهلين'}
                </span>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-400">
              عند الضغط على <strong className="text-amber-200">Start Live Draw</strong> سيختار الخادم فائزاً حقيقياً عشوائياً من المشاركين المؤهلين ويقفله هنا سراً دون إظهاره للزوار حتى تضغط على{' '}
              <strong className="text-amber-200">Reveal Winner</strong>.
            </p>
          )}
        </div>
      </div>

      {/* 6 Official Admin Controls */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {/* 1. Enable Celebration Mode */}
        <button
          type="button"
          data-testid="btn-celebration-enable"
          disabled={busyAction !== null || !availableActions.canEnableCelebration}
          onClick={() =>
            void runAction(
              'enable',
              '/api/giveaway/admin/celebration/enable',
              'تم تفعيل وضع الاحتفال (Celebration Mode) وبثّه لحظياً لجميع الزوار.'
            )
          }
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-amber-300/40 bg-amber-400/15 px-4 text-xs font-black text-amber-100 transition hover:bg-amber-400/25 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Sparkles className="h-4 w-4 text-amber-300" />
          <span>Enable Celebration Mode · تفعيل وضع الاحتفال</span>
        </button>

        {/* 2. Start Live Draw */}
        <button
          type="button"
          data-testid="btn-celebration-start-draw"
          disabled={busyAction !== null || !availableActions.canStartLiveDraw}
          onClick={() =>
            void runAction(
              'start-draw',
              '/api/giveaway/admin/celebration/start-draw',
              'تم بدء السحب المباشر (LIVE DRAW) لجميع الزوار وتم قفل الفائز الحقيقي سراً على الخادم.'
            )
          }
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-sky-400/45 bg-sky-500/20 px-4 text-xs font-black text-sky-100 transition hover:bg-sky-500/30 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Play className="h-4 w-4 text-sky-300" />
          <span>Start Live Draw · بدء السحب المباشر</span>
        </button>

        {/* 3. Reveal Winner */}
        <button
          type="button"
          data-testid="btn-celebration-reveal"
          disabled={busyAction !== null || !availableActions.canRevealWinner}
          onClick={() =>
            void runAction(
              'reveal',
              '/api/giveaway/admin/celebration/reveal-winner',
              'تم بث إعلان الفائز (WINNER REVEAL) بالعرض الاحتفالي الموحّد لجميع الأجهزة!'
            )
          }
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-amber-300 via-amber-400 to-yellow-500 px-4 text-xs font-black text-slate-950 shadow-[0_0_24px_rgba(245,158,11,0.3)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Trophy className="h-4 w-4" />
          <span>Reveal Winner · إعلان الفائز</span>
        </button>

        {/* 4. Show Winner */}
        <button
          type="button"
          data-testid="btn-celebration-show-winner"
          disabled={busyAction !== null || !availableActions.canShowWinner}
          onClick={() =>
            void runAction(
              'show-winner',
              '/api/giveaway/admin/celebration/show-winner',
              'تم تثبيت عرض الفائز (Show Winner) للزوار الحاليين والجدد دون إعادة السحب.'
            )
          }
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 text-xs font-black text-emerald-100 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Eye className="h-4 w-4 text-emerald-300" />
          <span>Show Winner · عرض الفائز للجميع</span>
        </button>

        {/* 5. End Celebration */}
        <button
          type="button"
          data-testid="btn-celebration-end"
          disabled={busyAction !== null || !availableActions.canEndCelebration}
          onClick={() =>
            void runAction(
              'end',
              '/api/giveaway/admin/celebration/end',
              'تم إيقاف وضع الاحتفال وإعادة واجهة الموقع لتصميمها الأصلي مع حفظ سجل الفائز وبيانات المسابقة.'
            )
          }
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-400/35 bg-white/5 px-4 text-xs font-black text-slate-100 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <PowerOff className="h-4 w-4 text-slate-300" />
          <span>End Celebration · إنهاء الاحتفال</span>
        </button>

        {/* 6. Reset Event (Admin-Only + Mandatory Documented Audit Reason) */}
        <button
          type="button"
          data-testid="btn-celebration-reset"
          disabled={busyAction !== null}
          onClick={() => {
            setError(null);
            setResetModalOpen(true);
          }}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 text-xs font-black text-rose-200 transition hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <RotateCcw className="h-4 w-4 text-rose-300" />
          <span>Reset Event · إعادة ضبط الفعالية</span>
        </button>
      </div>

      {/* Documented Audit Trail for Celebration Operations */}
      {recentAuditLogs.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-slate-950/55 p-3.5">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-300">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <span>سجل التدقيق الإداري الموثّق لعمليات الاحتفال</span>
          </div>
          <div className="max-h-36 space-y-1.5 overflow-y-auto text-[11px]">
            {recentAuditLogs.slice(0, 6).map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-1.5 last:border-b-0 last:pb-0"
              >
                <span className="text-slate-200">{log.details}</span>
                <span className="font-mono text-[10px] text-slate-400">
                  {log.actorEmail || 'admin'} · {formatBaghdadDateTimeAr(log.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Reset Event Confirmation Modal (Enforces documented audit reason before any winner lock reset) */}
      {resetModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="تأكيد إعادة ضبط فعالية الاحتفال"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-rose-400/40 bg-[#0b1020] p-5 shadow-2xl">
            <div className="flex items-center gap-2 text-base font-black text-rose-200">
              <RotateCcw className="h-5 w-5 text-rose-400" />
              <span>تأكيد إعادة ضبط فعالية الاحتفال (Reset Event)</span>
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              تُستخدم هذه العملية بعد انتهاء المسابقة وبصلاحية مشرف حصراً. لن يتم حذف بيانات المشاركين أو السجلات الرسمية، وسيتم أرشفة الفائز السابق وتوثيق هذه العملية مع السبب في سجل التدقيق الأمني.
            </p>
            <div>
              <label
                htmlFor="celebration-reset-reason"
                className="mb-1.5 block text-xs font-bold text-slate-200"
              >
                السبب الإداري الموثّق (إلزامي، 6 أحرف على الأقل)
              </label>
              <textarea
                id="celebration-reset-reason"
                data-testid="input-celebration-reset-reason"
                rows={3}
                value={resetReason}
                onChange={(e) => setResetReason(e.target.value)}
                placeholder="مثال: إنهاء فعالية السحب الكبير 2026 بعد تسليم الجائزة وأرشفة النتيجة"
                className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-rose-400/60 focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setResetModalOpen(false);
                  setResetReason('');
                }}
                className="h-9 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-bold text-slate-200 hover:bg-white/10"
              >
                إلغاء
              </button>
              <button
                type="button"
                data-testid="btn-celebration-reset-confirm"
                onClick={() => void handleConfirmReset()}
                className="h-9 rounded-xl bg-rose-500 px-4 text-xs font-black text-white hover:bg-rose-400"
              >
                تأكيد إعادة الضبط وتوثيق السجل
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
