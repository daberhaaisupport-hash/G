import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Download,
  ExternalLink,
  Lock,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatBaghdadDateTimeAr, type GiveawayStatusMeta } from '../utils/giveawayLogic';
import { parseJsonResponse, requireJsonResponse } from '../utils/safeJson';
import { AdminCelebrationControlPanel } from './AdminCelebrationControlPanel';
import { AdminVirtualWorkerPanel } from './AdminVirtualWorkerPanel';
import type { AppRoute } from './Navbar';

interface AdminGiveawayOverviewResponse {
  serverNowIso: string;
  giveaway: {
    id: number;
    slug: string;
    title: string;
    headlineAr: string;
    prizeTier: string;
    prizeDurationMonths: number;
    prizeDurationDays: number;
    timezone: string;
    registrationStartsAt: string;
    registrationEndsAt: string;
    drawScheduledAt: string;
    registrationManuallyClosed: boolean;
    isRegistrationClosedNow: boolean;
    entriesFrozenAt: string | null;
    frozenParticipantsCount: number | null;
    frozenSnapshotHash: string | null;
    dbStatus: string;
    drawStartedAt: string | null;
    drawCompletedAt: string | null;
    prizeGrantedAt: string | null;
    publicAnnouncementId: number | null;
  };
  lifecycle: GiveawayStatusMeta;
  stats: {
    totalParticipants: number;
    eligibleParticipants: number;
    virtualParticipants: number;
    realParticipants: number;
  };
  participants: Array<{
    id: number;
    userId: number | null;
    participantKey: string;
    isVirtual: boolean;
    entryCode: string;
    displayName: string;
    email: string;
    isEligible: boolean;
    frozenRank: number | null;
    createdAt: string;
  }>;
  draw: {
    id: number;
    status: string;
    initiatedByAdminEmail: string;
    frozenEntriesCount: number;
    snapshotHash: string;
    randomIndex: number;
    winnerEntryId: number;
    winnerUserId: number | null;
    winnerDisplayName: string;
    winnerEmail: string | null;
    winnerEntryCode: string;
    startedAt: string;
    completedAt: string | null;
  } | null;
  prizeGrant: {
    id: number;
    planTier: string;
    durationDays: number;
    subscriptionId: number | null;
    subscriptionSource: string;
    subscriptionStatus: string | null;
    startsAt: string;
    expiresAt: string;
    createdAt: string;
  } | null;
  auditLogs: Array<{
    id: number;
    actorEmail: string | null;
    action: string;
    details: string;
    ipAddress: string | null;
    createdAt: string;
  }>;
}

interface AdminGiveawayManagementTabProps {
  onNavigate?: (next: AppRoute) => void;
}

function toDatetimeLocalValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

export function AdminGiveawayManagementTab({ onNavigate }: AdminGiveawayManagementTabProps) {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<AdminGiveawayOverviewResponse | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawDateInput, setDrawDateInput] = useState('');
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [virtualCountInput, setVirtualCountInput] = useState('1000');
  const [confirmDeleteVirtualOpen, setConfirmDeleteVirtualOpen] = useState(false);
  const [page, setPage] = useState(1);

  const loadOverview = useCallback(
    async (query = search) => {
      try {
        setError(null);
        const qs = query.trim() ? `?search=${encodeURIComponent(query.trim())}` : '';
        const res = await apiFetch(`/api/giveaway/admin/overview${qs}`);
        const json = await requireJsonResponse<AdminGiveawayOverviewResponse>(
          res,
          'تعذّر تحميل بيانات إدارة المسابقة.'
        );
        setData(json);
        setPage(1);
        setDrawDateInput((prev) => prev || toDatetimeLocalValue(json.giveaway.drawScheduledAt));
        setVirtualCountInput(String(json.stats.virtualParticipants || 1000));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات المسابقة.');
      } finally {
        setLoading(false);
      }
    },
    [apiFetch, search]
  );

  useEffect(() => {
    void loadOverview('');
  }, [loadOverview]);

  const handleCloseRegistration = async () => {
    setConfirmCloseOpen(false);
    setBusyAction('close');
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch('/api/giveaway/admin/controls', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ closeRegistration: true }),
      });
      await requireJsonResponse<{ ok?: boolean }>(res, 'تعذّر إغلاق التسجيل.');
      setNotice('تم إغلاق التسجيل يدوياً وتسجيل العملية في سجل التدقيق.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إغلاق التسجيل.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveDrawTime = async () => {
    if (!drawDateInput) return;
    setBusyAction('schedule');
    setNotice(null);
    setError(null);
    try {
      const parsed = new Date(drawDateInput);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error('تنسيق تاريخ السحب غير صالح.');
      }
      const res = await apiFetch('/api/giveaway/admin/controls', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ drawScheduledAtIso: parsed.toISOString() }),
      });
      await requireJsonResponse<{ ok?: boolean }>(res, 'تعذّر تحديث موعد السحب.');
      setNotice('تم تحديث موعد السحب المجدول بنجاح.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحديث موعد السحب.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleFreezeEntries = async () => {
    setBusyAction('freeze');
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch('/api/giveaway/admin/freeze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await requireJsonResponse<{
        ok?: boolean;
        frozenParticipantsCount?: number;
      }>(res, 'تعذّر تجميد القائمة.');
      setNotice(
        `تم تجميد قائمة المشاركين (${json.frozenParticipantsCount ?? 0} مشارك) وتوثيقها ببصمة SHA-256.`
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تجميد القائمة.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportCsv = async () => {
    setBusyAction('csv');
    setError(null);
    try {
      const res = await apiFetch('/api/giveaway/admin/export');
      if (!res.ok) {
        const parsed = await parseJsonResponse<{ error?: string }>(res);
        throw new Error(parsed.errorAr || 'تعذّر تصدير ملف CSV.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${data?.giveaway.slug || 'mega-giveaway-2026'}-participants.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice('تم تنزيل قائمة المشاركين بصيغة CSV.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تصدير ملف CSV.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncVirtualParticipants = async () => {
    const parsedTarget = Number.parseInt(virtualCountInput, 10);
    if (!Number.isFinite(parsedTarget) || parsedTarget < 0 || parsedTarget > 5000) {
      setError('يرجى إدخال عدد صحيح بين 0 و 5000.');
      return;
    }
    setBusyAction('virtual-sync');
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch('/api/giveaway/admin/virtual-participants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetCount: parsedTarget }),
      });
      const json = await requireJsonResponse<{
        ok?: boolean;
        idempotentNoOp?: boolean;
        currentVirtualCount?: number;
        addedCount?: number;
        removedCount?: number;
      }>(res, 'تعذّر تحديث عدد المشاركين الافتراضيين.');

      if (json.idempotentNoOp) {
        setNotice(
          `العدد مطابق بالفعل (${json.currentVirtualCount ?? parsedTarget} مشارك افتراضي) — لم تُضَف أي تكرارات.`
        );
      } else if ((json.addedCount ?? 0) > 0) {
        setNotice(
          `تم توليد وإضافة ${json.addedCount} مشارك افتراضي بنجاح (الإجمالي الافتراضي: ${json.currentVirtualCount}).`
        );
      } else {
        setNotice(
          `تم تقليص وحذف ${json.removedCount ?? 0} مشارك افتراضي بنجاح (الإجمالي الافتراضي: ${json.currentVirtualCount}).`
        );
      }
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحديث المشاركين الافتراضيين.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteAllVirtualParticipants = async () => {
    setConfirmDeleteVirtualOpen(false);
    setBusyAction('virtual-delete');
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch('/api/giveaway/admin/virtual-participants', {
        method: 'DELETE',
      });
      const json = await requireJsonResponse<{
        ok?: boolean;
        deletedCount?: number;
        remainingRealParticipantsCount?: number;
      }>(res, 'تعذّر حذف المشاركين الافتراضيين.');
      setNotice(
        `تم حذف ${json.deletedCount ?? 0} مشارك افتراضي بنجاح مع الإبقاء على جميع المشاركين الحقيقيين (${json.remainingRealParticipantsCount ?? 0}).`
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حذف المشاركين الافتراضيين.');
    } finally {
      setBusyAction(null);
    }
  };

  const openRoute = (target: AppRoute, fallbackPath: string) => {
    if (onNavigate) {
      onNavigate(target);
    } else {
      window.location.href = fallbackPath;
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-slate-400">
        <RefreshCw className="ml-2 h-4 w-4 animate-spin text-sky-400" />
        <span>جاري تحميل نظام إدارة المسابقة...</span>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header & Quick Launch Studio */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-400/25 bg-gradient-to-l from-amber-500/10 via-[#0a1024] to-[#0a1024] p-5">
        <div>
          <div className="text-xs font-extrabold tracking-wider text-amber-300">
            GIVEAWAY MANAGEMENT · {data.giveaway.title}
          </div>
          <h2 className="mt-1 text-xl font-black text-white">إدارة المسابقة الرسمية والسحب المباشر</h2>
          <p className="mt-1 text-xs text-slate-300">
            الجائزة: اشتراك ULTRA مجاني لمدة {data.giveaway.prizeDurationMonths} أشهر (
            {data.giveaway.prizeDurationDays} يوماً) لفائز واحد · توقيت بغداد ({data.giveaway.timezone})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/10"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>تحديث</span>
          </button>
          <button
            type="button"
            onClick={() => openRoute({ page: 'giveaway-live' }, '/giveaway/live')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-violet-400/35 bg-violet-500/15 px-3.5 py-2 text-xs font-bold text-violet-100 hover:bg-violet-500/25"
          >
            <Radio className="h-3.5 w-3.5" />
            <span>شاشة البث العامة</span>
          </button>
          <button
            type="button"
            onClick={() => openRoute({ page: 'admin-giveaway-draw' }, '/admin/giveaway/draw')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-black text-slate-950 shadow-[0_0_24px_rgba(245,158,11,0.3)] hover:bg-amber-300"
          >
            <Trophy className="h-4 w-4" />
            <span>فتح استوديو السحب (/admin/giveaway/draw)</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs font-bold text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-xs font-bold text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {/* Live Winner Celebration Experience Control Deck */}
      <AdminCelebrationControlPanel />

      {/* KPI Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-white/10 bg-[#0b1126] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>إجمالي المشاركين</span>
            <Users className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-black tabular-nums text-white">
            {data.stats.totalParticipants.toLocaleString('en-US')}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            حقيقيون: {data.stats.realParticipants.toLocaleString('en-US')} · افتراضيون:{' '}
            {data.stats.virtualParticipants.toLocaleString('en-US')}
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#0b1126] p-4">
          <div className="text-xs text-slate-400">حالة المسابقة الحالية</div>
          <div className="mt-1.5 text-lg font-black text-amber-300">{data.lifecycle.labelAr}</div>
          <div className="mt-1 text-[11px] text-slate-400">
            {data.giveaway.isRegistrationClosedNow ? 'التسجيل متوقف الآن' : 'بانتظار إغلاق التسجيل'}
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#0b1126] p-4">
          <div className="text-xs text-slate-400">تجميد القائمة (Snapshot)</div>
          <div className="mt-1.5 text-base font-black text-white">
            {data.giveaway.entriesFrozenAt ? 'مجمّدة وموثّقة' : 'غير مجمّدة'}
          </div>
          <div className="mt-1 truncate font-mono text-[11px] text-emerald-300">
            {data.giveaway.frozenSnapshotHash
              ? `SHA256: ${data.giveaway.frozenSnapshotHash.slice(0, 14)}…`
              : 'يُجمّد قبل بدء السحب'}
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#0b1126] p-4">
          <div className="text-xs text-slate-400">حالة الفائز والجائزة</div>
          <div className="mt-1.5 text-base font-black text-emerald-300">
            {data.prizeGrant
              ? 'مفعّل ULTRA (6 أشهر)'
              : data.draw
                ? 'تم السحب (بانتظار التثبيت)'
                : 'لم يُجرَ السحب بعد'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-300">
            {data.draw ? data.draw.winnerEntryCode : '—'}
          </div>
        </div>
      </div>

      {/* Schedule & Operational Controls */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-4 rounded-2xl border border-white/10 bg-[#0b1126] p-5 lg:col-span-7">
          <div className="flex items-center gap-2 text-sm font-black text-white">
            <CalendarClock className="h-4 w-4 text-sky-400" />
            <span>المواعيد الرسمية والتحكم بالتسجيل</span>
          </div>

          <div className="grid gap-3 text-xs sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
              <div className="text-slate-400">بداية التسجيل</div>
              <div className="mt-1 font-bold text-white">
                {formatBaghdadDateTimeAr(data.giveaway.registrationStartsAt)}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
              <div className="text-slate-400">نهاية التسجيل التلقائي</div>
              <div className="mt-1 font-bold text-white">
                {formatBaghdadDateTimeAr(data.giveaway.registrationEndsAt)}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
              <div className="text-slate-400">موعد السحب المجدول</div>
              <div className="mt-1 font-bold text-amber-200">
                {formatBaghdadDateTimeAr(data.giveaway.drawScheduledAt)}
              </div>
            </div>
          </div>

          {data.giveaway.dbStatus === 'scheduled' && (
            <div className="flex flex-wrap items-end gap-3 border-t border-white/10 pt-4">
              <div className="min-w-[220px] flex-1">
                <label className="mb-1 block text-xs text-slate-400">تعديل موعد السحب المجدول</label>
                <input
                  type="datetime-local"
                  value={drawDateInput}
                  onChange={(e) => setDrawDateInput(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-white"
                  dir="ltr"
                />
              </div>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleSaveDrawTime}
                className="rounded-xl border border-sky-400/35 bg-sky-500/15 px-4 py-2 text-xs font-bold text-sky-100 hover:bg-sky-500/25 disabled:opacity-50"
              >
                حفظ موعد السحب
              </button>

              {!data.giveaway.isRegistrationClosedNow && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmCloseOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/15 px-4 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>إغلاق التسجيل يدوياً</span>
                </button>
              )}

              {data.giveaway.isRegistrationClosedNow && !data.giveaway.entriesFrozenAt && (
                <button
                  type="button"
                  disabled={busyAction !== null || data.stats.eligibleParticipants === 0}
                  onClick={handleFreezeEntries}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>تجميد قائمة المشاركين</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Winner & Prize Verification Panel */}
        <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0b1126] p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-black text-white">
              <Trophy className="h-4 w-4 text-amber-300" />
              <span>نتيجة السحب وتفعيل الجائزة</span>
            </div>
            <button
              type="button"
              onClick={() => openRoute({ page: 'giveaway' }, '/giveaway')}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-300 hover:text-sky-200"
            >
              <span>صفحة المسابقة</span>
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>

          {data.draw ? (
            <div className="space-y-2.5 rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-300">الفائز:</span>
                <span className="font-black text-white">{data.draw.winnerDisplayName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-300">البريد الإلكتروني (للإدارة فقط):</span>
                <span className="font-mono text-amber-200">{data.draw.winnerEmail || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-300">رقم المشاركة:</span>
                <span className="font-mono font-bold text-sky-300">{data.draw.winnerEntryCode}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-300">المؤشر العشوائي (crypto.randomInt):</span>
                <span className="font-mono text-white">
                  #{data.draw.randomIndex} / {data.draw.frozenEntriesCount}
                </span>
              </div>
              {data.prizeGrant && (
                <>
                  <div className="my-2 border-t border-white/10" />
                  <div className="flex justify-between">
                    <span className="text-slate-300">الاشتراك المفعّل:</span>
                    <span className="font-bold text-emerald-300">
                      {data.prizeGrant.planTier.toUpperCase()} ({data.prizeGrant.durationDays} يوماً ·{' '}
                      {data.prizeGrant.subscriptionSource})
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-300">تاريخ الانتهاء:</span>
                    <span className="font-bold text-white">
                      {formatBaghdadDateTimeAr(data.prizeGrant.expiresAt)}
                    </span>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-4 text-xs leading-relaxed text-slate-400">
              لم يُجرَ السحب بعد. بعد إغلاق التسجيل وتجميد القائمة، افتح استوديو السحب الرسمي لاختيار الفائز
              عشوائياً وتفعيل اشتراك ULTRA تلقائياً.
            </div>
          )}
        </div>
      </div>

      {/* Server-Side Automated Virtual Participant Generator (Isolated Background Worker) */}
      <AdminVirtualWorkerPanel />

      {/* Admin-Only Virtual Participants Control Panel */}
      <div className="rounded-2xl border border-indigo-400/25 bg-[#0b1126] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-black text-white">
              <UserPlus className="h-4 w-4 text-indigo-300" />
              <span>إدارة المشاركين الافتراضيين داخل القرعة (للإدارة فقط)</span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              توليد أو تعديل عدد المشاركين الافتراضيين بأسماء عشوائية وبريد إلكتروني وهمي فريد ومعرّف مستقل دون
              إنشاء حسابات مصادقة أو التأثير على الحسابات الحقيقية. تُسجّل كل عملية تلقائياً في سجل التدقيق.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <div className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2">
              <span className="text-slate-400">الافتراضيون: </span>
              <span className="font-mono font-black text-indigo-300">
                {data.stats.virtualParticipants.toLocaleString('en-US')}
              </span>
            </div>
            <div className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2">
              <span className="text-slate-400">الحقيقيون: </span>
              <span className="font-mono font-black text-emerald-300">
                {data.stats.realParticipants.toLocaleString('en-US')}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3 border-t border-white/10 pt-4">
          <div className="w-48">
            <label className="mb-1 block text-xs text-slate-400">العدد المستهدف للمشاركين الافتراضيين</label>
            <input
              type="number"
              min={0}
              max={5000}
              step={1}
              value={virtualCountInput}
              onChange={(e) => setVirtualCountInput(e.target.value)}
              disabled={
                busyAction !== null ||
                data.giveaway.dbStatus !== 'scheduled' ||
                Boolean(data.giveaway.entriesFrozenAt)
              }
              className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 font-mono text-xs text-white disabled:opacity-50"
              dir="ltr"
            />
          </div>
          <button
            type="button"
            disabled={
              busyAction !== null ||
              data.giveaway.dbStatus !== 'scheduled' ||
              Boolean(data.giveaway.entriesFrozenAt)
            }
            onClick={handleSyncVirtualParticipants}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/40 bg-indigo-500/20 px-4 py-2 text-xs font-bold text-indigo-100 hover:bg-indigo-500/30 disabled:opacity-50"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>
              {busyAction === 'virtual-sync'
                ? 'جاري التطبيق...'
                : 'تطبيق العدد (توليد / ضبط دون تكرار)'}
            </span>
          </button>
          <button
            type="button"
            disabled={
              busyAction !== null ||
              data.stats.virtualParticipants === 0 ||
              data.giveaway.dbStatus !== 'scheduled' ||
              Boolean(data.giveaway.entriesFrozenAt)
            }
            onClick={() => setConfirmDeleteVirtualOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/15 px-4 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>حذف جميع المشاركين الافتراضيين</span>
          </button>
          {(data.giveaway.dbStatus !== 'scheduled' || Boolean(data.giveaway.entriesFrozenAt)) && (
            <span className="text-[11px] text-amber-300">
              التعديل مقفل لأن القائمة مجمّدة أو بدأ السحب بالفعل.
            </span>
          )}
        </div>
      </div>

      {/* Searchable Participant List (Admin-Only Emails) + CSV Export */}
      {(() => {
        const PAGE_SIZE = 50;
        const totalPages = Math.max(1, Math.ceil(data.participants.length / PAGE_SIZE));
        const safePage = Math.min(page, totalPages);
        const visibleParticipants = data.participants.slice(
          (safePage - 1) * PAGE_SIZE,
          safePage * PAGE_SIZE
        );

        return (
          <div className="rounded-2xl border border-white/10 bg-[#0b1126] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-black text-white">
                قائمة المشاركين المسجّلين ({data.participants.length.toLocaleString('en-US')})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void loadOverview(search);
                    }}
                    placeholder="بحث بالاسم أو البريد أو رقم المشاركة..."
                    className="w-64 rounded-xl border border-white/15 bg-slate-950 py-2 pl-3 pr-9 text-xs text-white placeholder:text-slate-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void loadOverview(search)}
                  className="rounded-xl border border-sky-400/35 bg-sky-500/15 px-3.5 py-2 text-xs font-bold text-sky-100 hover:bg-sky-500/25"
                >
                  بحث
                </button>
                <button
                  type="button"
                  disabled={busyAction === 'csv'}
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-500/25"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>تصدير CSV</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="py-2.5 pl-3">رقم المشاركة</th>
                    <th className="py-2.5 pl-3">الاسم</th>
                    <th className="py-2.5 pl-3">البريد الإلكتروني (إدارة فقط)</th>
                    <th className="py-2.5 pl-3">المعرّف المستقل</th>
                    <th className="py-2.5 pl-3">ترتيب التجميد</th>
                    <th className="py-2.5 pl-3">تاريخ التسجيل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {visibleParticipants.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        لا يوجد مشاركون مسجّلون بعد.
                      </td>
                    </tr>
                  ) : (
                    visibleParticipants.map((p) => (
                      <tr key={p.id} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 pl-3 font-mono font-bold text-sky-300">{p.entryCode}</td>
                        <td className="py-2.5 pl-3 font-semibold text-white">{p.displayName}</td>
                        <td className="py-2.5 pl-3 font-mono text-slate-300" dir="ltr">
                          {p.email}
                        </td>
                        <td className="py-2.5 pl-3 font-mono text-[11px] text-slate-400" dir="ltr">
                          {p.participantKey.slice(0, 18)}
                        </td>
                        <td className="py-2.5 pl-3 font-mono text-slate-400">
                          {p.frozenRank != null ? `#${p.frozenRank}` : '—'}
                        </td>
                        <td className="py-2.5 pl-3 text-slate-400">
                          {formatBaghdadDateTimeAr(p.createdAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs text-slate-300">
                <span>
                  صفحة {safePage} من {totalPages} ({data.participants.length.toLocaleString('en-US')} مشارك)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 font-bold hover:bg-white/10 disabled:opacity-40"
                  >
                    السابق
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 font-bold hover:bg-white/10 disabled:opacity-40"
                  >
                    التالي
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Immutable Audit Log */}
      <div className="rounded-2xl border border-white/10 bg-[#0b1126] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-white">سجل تدقيق المسابقة غير القابل للتعديل (Audit Log)</h3>
          <span className="text-[11px] text-slate-400">آخر {data.auditLogs.length} عملية</span>
        </div>
        <div className="max-h-72 space-y-2 overflow-y-auto pl-1">
          {data.auditLogs.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500">لا توجد سجلات بعد.</div>
          ) : (
            data.auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-slate-950/60 px-3.5 py-2.5 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-mono text-[11px] font-bold text-amber-300">{log.action}</div>
                  <div className="text-slate-200">{log.details}</div>
                </div>
                <div className="text-left text-[11px] text-slate-400">
                  <div>{log.actorEmail || 'system'}</div>
                  <div>{formatBaghdadDateTimeAr(log.createdAt)}</div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Confirm manual registration close */}
      {confirmCloseOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-rose-400/35 bg-[#0b1024] p-6 space-y-4">
            <h3 className="text-base font-black text-white">تأكيد إغلاق التسجيل يدوياً</h3>
            <p className="text-xs leading-relaxed text-slate-300">
              بعد إغلاق التسجيل لن يتمكن أي مستخدم جديد من المشاركة في المسابقة، وستتمكن من تجميد قائمة المشاركين
              وبدء السحب الرسمي. هل تريد المتابعة؟
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmCloseOpen(false)}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-bold text-slate-200"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleCloseRegistration}
                className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-black text-white hover:bg-rose-400"
              >
                تأكيد الإغلاق
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Confirm delete all virtual participants */}
      {confirmDeleteVirtualOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-rose-400/35 bg-[#0b1024] p-6 space-y-4">
            <h3 className="text-base font-black text-white">تأكيد حذف المشاركين الافتراضيين</h3>
            <p className="text-xs leading-relaxed text-slate-300">
              سيتم حذف جميع المشاركين الافتراضيين فقط ({data.stats.virtualParticipants.toLocaleString('en-US')}{' '}
              مشارك) مع الحفاظ الكامل على جميع المشاركين الحقيقيين وحسابات المستخدمين. سيتم توثيق العملية في سجل
              التدقيق.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteVirtualOpen(false)}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-bold text-slate-200"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleDeleteAllVirtualParticipants}
                className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-black text-white hover:bg-rose-400"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
