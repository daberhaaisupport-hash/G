import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  ArrowRight,
  Bot,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  ImagePlus,
  Loader2,
  Lock,
  Mail,
  MailWarning,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  StickyNote,
  Trash2,
  User,
  Wifi,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSupportRealtime } from '../context/SupportRealtimeContext';
import { parseJsonResponse, requireJsonResponse } from '../utils/safeJson';
import {
  getSupportCategoryLabelAr,
  getSupportPriorityLabelAr,
  getSupportStatusLabelAr,
  MAX_SUPPORT_ATTACHMENT_BYTES,
  mergeMessagesIdempotently,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUSES,
} from '../utils/supportLogic';
import { BrandLogo } from './BrandLogo';
import { AdminMonitoringAssistantChat } from './AdminMonitoringAssistantChat';

interface AdminSupportStats {
  total: number;
  newCount: number;
  unreadCount: number;
  inProgressCount: number;
  resolvedCount: number;
  closedCount: number;
  archivedCount: number;
}

interface AdminTicketRow {
  id: number;
  ticketCode: string;
  userId: number | null;
  userEmail: string;
  userName: string;
  source?: string;
  reporterName?: string | null;
  userPlanTier?: string | null;
  subject: string;
  category: string;
  status: string;
  priority: string;
  isArchived: boolean;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
  unreadUserMessages: number;
  messageCount: number;
}

interface AdminTicketMessage {
  id: number;
  ticketId: number;
  senderId: number | null;
  senderRole: 'user' | 'admin' | string;
  senderDisplayName?: string;
  messageContent: string;
  attachmentName: string | null;
  attachmentMime: string | null;
  attachmentDataUrl: string | null;
  readAt: string | null;
  createdAt: string;
}

interface AdminInternalNote {
  id: number;
  ticketId: number;
  adminId: number | null;
  adminName: string;
  noteContent: string;
  createdAt: string;
}

interface SupportEmailConfigInfo {
  configured: boolean;
  provider: 'resend' | null;
  fromEmail: string | null;
  missingEnvVars: string[];
  noteAr: string;
}

interface EmailDeliveryFeedback {
  status: 'sent' | 'not_configured' | 'failed' | 'skipped';
  recipientEmail: string;
  detailAr: string;
  missingEnvVars?: string[];
}

interface AdminSupportCenterTabProps {
  initialTicketId?: number | null;
  onUnreadCountChange?: (count: number) => void;
}

function formatArabicDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ar-IQ', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getStatusBadgeClass(status: string): string {
  switch (status) {
    case 'new':
      return 'bg-sky-500/15 text-sky-300 border-sky-400/35';
    case 'in_progress':
      return 'bg-amber-500/15 text-amber-300 border-amber-400/35';
    case 'resolved':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35';
    case 'closed':
      return 'bg-slate-500/20 text-slate-300 border-slate-400/30';
    default:
      return 'bg-white/10 text-slate-200 border-white/15';
  }
}

function getPriorityBadgeClass(priority: string): string {
  switch (priority) {
    case 'urgent':
      return 'bg-rose-500/20 text-rose-300 border-rose-400/40';
    case 'high':
      return 'bg-orange-500/15 text-orange-300 border-orange-400/35';
    case 'medium':
      return 'bg-violet-500/15 text-violet-300 border-violet-400/35';
    default:
      return 'bg-slate-500/15 text-slate-300 border-slate-400/30';
  }
}

async function readImageFileAsDataUrl(file: File): Promise<{ dataUrl: string; name: string }> {
  const allowed = ['image/png', 'image/jpeg', 'image/webp'];
  if (!allowed.includes(file.type)) {
    throw new Error('يرجى اختيار صورة بصيغة PNG أو JPEG أو WebP فقط.');
  }
  if (file.size > MAX_SUPPORT_ATTACHMENT_BYTES) {
    throw new Error('حجم الصورة يجب ألا يتجاوز 4 ميجابايت.');
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve({ dataUrl: reader.result, name: file.name });
      } else {
        reject(new Error('تعذّر قراءة الصورة.'));
      }
    };
    reader.onerror = () => reject(new Error('تعذّر قراءة الصورة.'));
    reader.readAsDataURL(file);
  });
}

export function AdminSupportCenterTab({
  initialTicketId,
  onUnreadCountChange,
}: AdminSupportCenterTabProps) {
  const { apiFetch } = useAuth();
  const { connected, subscribe, markTicketNotificationsRead } = useSupportRealtime();

  const [stats, setStats] = useState<AdminSupportStats>({
    total: 0,
    newCount: 0,
    unreadCount: 0,
    inProgressCount: 0,
    resolvedCount: 0,
    closedCount: 0,
    archivedCount: 0,
  });
  const [tickets, setTickets] = useState<AdminTicketRow[]>([]);
  const [emailConfig, setEmailConfig] = useState<SupportEmailConfigInfo | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [activeSection, setActiveSection] = useState<'tickets' | 'monitoring-assistant'>('tickets');

  // Filters & search
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [archivedFilter, setArchivedFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [sortDir, setSortDir] = useState<'newest' | 'oldest'>('newest');

  // Active ticket detail
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(initialTicketId ?? null);
  const [activeTicket, setActiveTicket] = useState<AdminTicketRow | null>(null);
  const [ticketOwner, setTicketOwner] = useState<{
    id: number;
    displayName: string;
    email: string;
    planTier: string;
    isActive: boolean;
    createdAt: string;
  } | null>(null);
  const [messages, setMessages] = useState<AdminTicketMessage[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [nextBeforeId, setNextBeforeId] = useState<number | null>(null);
  const [internalNotes, setInternalNotes] = useState<AdminInternalNote[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  // Reply composer
  const [replyText, setReplyText] = useState('');
  const [replyAttachment, setReplyAttachment] = useState<{ dataUrl: string; name: string } | null>(null);
  const [sendEmailCopy, setSendEmailCopy] = useState(true);
  const [nextStatusOnReply, setNextStatusOnReply] = useState<string>('');
  const [sendingReply, setSendingReply] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<EmailDeliveryFeedback | null>(null);

  // Internal notes composer
  const [noteInput, setNoteInput] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Management controls
  const [updatingMeta, setUpdatingMeta] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingTicket, setDeletingTicket] = useState(false);

  // Errors & Lightbox
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; name: string } | null>(null);

  const replyLockRef = useRef(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const scrollChatToBottom = useCallback(() => {
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  const loadTickets = useCallback(async () => {
    setLoadingList(true);
    try {
      const qs = new URLSearchParams({
        search: search.trim(),
        status: statusFilter,
        priority: priorityFilter,
        archived: archivedFilter,
        sort: sortDir,
      });
      const res = await apiFetch(`/api/support/admin/tickets?${qs.toString()}`);
      const parsed = await parseJsonResponse<{
        stats?: AdminSupportStats;
        tickets?: AdminTicketRow[];
        emailConfig?: SupportEmailConfigInfo;
      }>(res);

      if (parsed.ok && parsed.data) {
        if (parsed.data.stats) {
          setStats(parsed.data.stats);
          onUnreadCountChange?.(parsed.data.stats.unreadCount);
        }
        setTickets(parsed.data.tickets || []);
        if (parsed.data.emailConfig) {
          setEmailConfig(parsed.data.emailConfig);
        }
      }
    } catch {
      setError('تعذّر تحميل قائمة تذاكر الدعم الفني.');
    } finally {
      setLoadingList(false);
    }
  }, [apiFetch, archivedFilter, onUnreadCountChange, priorityFilter, search, sortDir, statusFilter]);

  const openTicketDetail = useCallback(
    async (ticketId: number) => {
      setSelectedTicketId(ticketId);
      setLoadingDetail(true);
      setError(null);
      setNotice(null);
      setEmailFeedback(null);
      setConfirmDeleteId(null);

      try {
        const res = await apiFetch(`/api/support/admin/tickets/${ticketId}?limit=50`);
        const data = await requireJsonResponse<{
          ticket: AdminTicketRow;
          ticketOwner: {
            id: number;
            displayName: string;
            email: string;
            planTier: string;
            isActive: boolean;
            createdAt: string;
          } | null;
          messages: AdminTicketMessage[];
          hasMore: boolean;
          nextBeforeId: number | null;
          internalNotes: AdminInternalNote[];
          emailConfig?: SupportEmailConfigInfo;
        }>(res, 'تعذّر فتح التذكرة.');

        setActiveTicket({
          ...data.ticket,
          userName:
            data.ticketOwner?.displayName ||
            data.ticket.reporterName ||
            data.ticket.userName ||
            'مستخدم',
        });
        setTicketOwner(data.ticketOwner);
        setMessages(data.messages || []);
        setHasMoreMessages(Boolean(data.hasMore));
        setNextBeforeId(data.nextBeforeId ?? null);
        setInternalNotes(data.internalNotes || []);
        if (data.emailConfig) setEmailConfig(data.emailConfig);

        setTickets((prev) =>
          prev.map((t) => (t.id === ticketId ? { ...t, unreadUserMessages: 0 } : t))
        );
        void markTicketNotificationsRead(ticketId);
        void loadTickets();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'تعذّر تحميل التذكرة.');
      } finally {
        setLoadingDetail(false);
      }
    },
    [apiFetch, loadTickets, markTicketNotificationsRead]
  );

  const loadOlderMessages = async () => {
    if (!selectedTicketId || !nextBeforeId || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await apiFetch(
        `/api/support/admin/tickets/${selectedTicketId}?limit=50&beforeId=${nextBeforeId}`
      );
      const parsed = await parseJsonResponse<{
        messages?: AdminTicketMessage[];
        hasMore?: boolean;
        nextBeforeId?: number | null;
      }>(res);
      if (parsed.ok && parsed.data) {
        setMessages((prev) => mergeMessagesIdempotently(parsed.data?.messages || [], prev));
        setHasMoreMessages(Boolean(parsed.data.hasMore));
        setNextBeforeId(parsed.data.nextBeforeId ?? null);
      }
    } finally {
      setLoadingOlder(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadTickets();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadTickets]);

  useEffect(() => {
    if (initialTicketId) {
      void openTicketDetail(initialTicketId);
    }
  }, [initialTicketId, openTicketDetail]);

  // Real-time live events for Admin Support Center
  useEffect(() => {
    return subscribe(({ event, data }) => {
      if (event === 'support:ticket_created') {
        void loadTickets();
      }

      if (event === 'support:message' && data && typeof data === 'object') {
        const msg = data as AdminTicketMessage;
        if (msg.ticketId === selectedTicketId) {
          setMessages((prev) => mergeMessagesIdempotently(prev, [msg]));
          setTimeout(() => {
            scrollChatToBottom();
          }, 80);
        }
        void loadTickets();
      }

      if (event === 'support:ticket_updated' && data && typeof data === 'object') {
        const updated = data as Partial<AdminTicketRow> & { id: number };
        setActiveTicket((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
        void loadTickets();
      }

      if (event === 'support:ticket_deleted' && data && typeof data === 'object') {
        const payload = data as { ticketId: number };
        if (selectedTicketId === payload.ticketId) {
          setSelectedTicketId(null);
          setActiveTicket(null);
          setMessages([]);
        }
        void loadTickets();
      }

      if (event === 'support:messages_read' && data && typeof data === 'object') {
        const payload = data as { ticketId: number; messageIds: number[]; readAt: string };
        if (payload.ticketId === selectedTicketId) {
          const idSet = new Set(payload.messageIds || []);
          setMessages((prev) =>
            prev.map((m) => (idSet.has(m.id) ? { ...m, readAt: payload.readAt } : m))
          );
        }
      }

      if (event === 'support:note' && data && typeof data === 'object') {
        const note = data as AdminInternalNote;
        if (note.ticketId === selectedTicketId) {
          setInternalNotes((prev) => {
            if (prev.some((n) => n.id === note.id)) return prev;
            return [note, ...prev];
          });
        }
      }

      if (event === 'support:reconnected') {
        void loadTickets();
      }
    });
  }, [loadTickets, selectedTicketId, subscribe]);

  useEffect(() => {
    if (selectedTicketId && messages.length > 0 && !loadingOlder) {
      scrollChatToBottom();
    }
  }, [messages.length, selectedTicketId, loadingOlder, scrollChatToBottom]);

  const handleAdminReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyText.trim() || replyLockRef.current) return;

    replyLockRef.current = true;
    setSendingReply(true);
    setError(null);
    setEmailFeedback(null);

    try {
      const res = await apiFetch(`/api/support/admin/tickets/${activeTicket.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({
          message: replyText.trim(),
          attachmentDataUrl: replyAttachment?.dataUrl ?? null,
          attachmentName: replyAttachment?.name ?? null,
          sendEmail: sendEmailCopy,
          ...(nextStatusOnReply ? { nextStatus: nextStatusOnReply } : {}),
        }),
      });
      const data = await requireJsonResponse<{
        message: AdminTicketMessage;
        ticket: AdminTicketRow;
        emailDelivery: EmailDeliveryFeedback;
      }>(res, 'تعذّر إرسال الرد.');

      setMessages((prev) => mergeMessagesIdempotently(prev, [data.message]));
      setActiveTicket((prev) => (prev ? { ...prev, ...data.ticket } : data.ticket));
      setEmailFeedback(data.emailDelivery);
      setReplyText('');
      setReplyAttachment(null);
      setNextStatusOnReply('');
      void loadTickets();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذّر إرسال الرد.');
    } finally {
      setSendingReply(false);
      replyLockRef.current = false;
    }
  };

  const handleUpdateTicket = async (patch: {
    status?: string;
    priority?: string;
    isArchived?: boolean;
    reopen?: boolean;
  }) => {
    if (!activeTicket || updatingMeta) return;
    setUpdatingMeta(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/support/admin/tickets/${activeTicket.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const data = await requireJsonResponse<{ ticket: AdminTicketRow }>(
        res,
        'تعذّر تحديث التذكرة.'
      );
      setActiveTicket((prev) => (prev ? { ...prev, ...data.ticket } : data.ticket));
      setNotice('تم تحديث بيانات التذكرة بنجاح.');
      void loadTickets();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذّر تحديث التذكرة.');
    } finally {
      setUpdatingMeta(false);
    }
  };

  const handleAddInternalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !noteInput.trim() || savingNote) return;
    setSavingNote(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/support/admin/tickets/${activeTicket.id}/notes`, {
        method: 'POST',
        body: JSON.stringify({ noteContent: noteInput.trim() }),
      });
      const data = await requireJsonResponse<{ note: AdminInternalNote }>(
        res,
        'تعذّر حفظ الملاحظة الداخلية.'
      );
      setInternalNotes((prev) =>
        prev.some((n) => n.id === data.note.id) ? prev : [data.note, ...prev]
      );
      setNoteInput('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ الملاحظة الداخلية.');
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteTicket = async (ticketId: number) => {
    if (deletingTicket) return;
    setDeletingTicket(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/support/admin/tickets/${ticketId}`, {
        method: 'DELETE',
      });
      await requireJsonResponse<{ ok: boolean }>(res, 'تعذّر حذف التذكرة.');
      setSelectedTicketId(null);
      setActiveTicket(null);
      setMessages([]);
      setConfirmDeleteId(null);
      setNotice('تم حذف التذكرة وسجلها نهائياً من قاعدة البيانات.');
      void loadTickets();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذّر حذف التذكرة.');
    } finally {
      setDeletingTicket(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Support Center Admin Sub-Navigation: Tickets vs Smart Monitoring Assistant */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl glass-panel p-2.5 border border-white/10">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSection('tickets')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
              activeSection === 'tickets'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/45 shadow-[0_0_18px_-6px_rgba(56,189,248,0.45)]'
                : 'text-slate-300 hover:text-white hover:bg-white/5 border border-transparent'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span>تذاكر الدعم الفني</span>
            <span className="px-1.5 py-0.5 rounded-md bg-white/10 text-[10px] tabular-nums">
              {stats.total}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('monitoring-assistant')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
              activeSection === 'monitoring-assistant'
                ? 'bg-gradient-to-l from-cyan-500/25 to-emerald-500/20 text-cyan-200 border border-cyan-400/50 shadow-[0_0_20px_-6px_rgba(34,211,238,0.45)]'
                : 'text-slate-300 hover:text-cyan-200 hover:bg-cyan-500/10 border border-cyan-400/20'
            }`}
          >
            <Bot className="w-4 h-4 text-cyan-300" />
            <span>مساعد المراقبة الذكي</span>
            <span className="px-1.5 py-0.5 rounded-md bg-cyan-500/20 text-cyan-200 text-[10px]">
              للمشرفين
            </span>
          </button>
        </div>

        <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 px-2">
          <Wifi className={`w-3.5 h-3.5 ${connected ? 'text-emerald-400' : 'text-amber-400'}`} />
          {connected ? 'تحديث لحظي فعّال' : 'إعادة اتصال...'}
        </span>
      </div>

      {activeSection === 'monitoring-assistant' ? (
        <AdminMonitoringAssistantChat
          onOpenTicket={(ticketId) => {
            setActiveSection('tickets');
            void openTicketDetail(ticketId);
          }}
        />
      ) : (
        <>
          {/* Top KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { key: 'all', label: 'إجمالي التذاكر', value: stats.total, accent: 'text-white' },
          { key: 'new', label: 'التذاكر الجديدة', value: stats.newCount, accent: 'text-sky-300' },
          { key: 'unread', label: 'غير المقروءة', value: stats.unreadCount, accent: 'text-rose-300' },
          {
            key: 'in_progress',
            label: 'قيد المعالجة',
            value: stats.inProgressCount,
            accent: 'text-amber-300',
          },
          { key: 'resolved', label: 'تم الحل', value: stats.resolvedCount, accent: 'text-emerald-300' },
          { key: 'closed', label: 'المغلقة', value: stats.closedCount, accent: 'text-slate-300' },
        ].map((kpi) => {
          const active = statusFilter === kpi.key && archivedFilter === 'active';
          return (
            <button
              key={kpi.key}
              type="button"
              onClick={() => {
                setArchivedFilter('active');
                setStatusFilter(kpi.key);
                setSelectedTicketId(null);
              }}
              className={`text-right rounded-2xl p-4 border transition-all ${
                active
                  ? 'bg-sky-500/15 border-sky-400/50 shadow-[0_0_20px_-8px_rgba(56,189,248,0.4)]'
                  : 'glass-panel border-white/10 hover:border-sky-400/30'
              }`}
            >
              <div className="text-[11px] text-slate-400">{kpi.label}</div>
              <div className={`font-display text-2xl font-bold mt-1.5 tabular-nums ${kpi.accent}`}>
                {kpi.value}
              </div>
            </button>
          );
        })}
      </div>

      {/* Honest Email Service Status Banner */}
      {emailConfig && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
            emailConfig.configured
              ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
              : 'bg-amber-500/10 border-amber-400/30 text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {emailConfig.configured ? (
              <Mail className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <MailWarning className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span>{emailConfig.noteAr}</span>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
            <Wifi className={`w-3.5 h-3.5 ${connected ? 'text-emerald-400' : 'text-amber-400'}`} />
            {connected ? 'تحديث لحظي فعّال' : 'إعادة اتصال...'}
          </span>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} aria-label="إغلاق">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} aria-label="إغلاق">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Either Ticket Detail View OR Tickets Table */}
      {selectedTicketId && activeTicket ? (
        <div className="space-y-5">
          {/* Back & Ticket Management Header */}
          <div className="rounded-2xl glass-panel p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedTicketId(null);
                  setActiveTicket(null);
                  setEmailFeedback(null);
                  setConfirmDeleteId(null);
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl neon-btn-glass text-xs text-slate-200"
              >
                <ArrowRight className="w-4 h-4" />
                <span>العودة إلى جدول التذاكر</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="تغيير حالة التذكرة"
                  value={activeTicket.status}
                  disabled={updatingMeta}
                  onChange={(e) => void handleUpdateTicket({ status: e.target.value })}
                  className="px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-xs text-white"
                >
                  {SUPPORT_STATUSES.map((s) => (
                    <option key={s.key} value={s.key}>
                      الحالة: {s.labelAr}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="تغيير أولوية التذكرة"
                  value={activeTicket.priority}
                  disabled={updatingMeta}
                  onChange={(e) => void handleUpdateTicket({ priority: e.target.value })}
                  className="px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-xs text-white"
                >
                  {SUPPORT_PRIORITIES.map((p) => (
                    <option key={p.key} value={p.key}>
                      الأولوية: {p.labelAr}
                    </option>
                  ))}
                </select>

                {(activeTicket.status === 'closed' ||
                  activeTicket.status === 'resolved' ||
                  activeTicket.isArchived) && (
                  <button
                    type="button"
                    disabled={updatingMeta}
                    onClick={() => void handleUpdateTicket({ reopen: true })}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/15 border border-sky-400/35 text-xs text-sky-200 hover:bg-sky-500/25"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>إعادة فتح</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={updatingMeta}
                  onClick={() =>
                    void handleUpdateTicket({ isArchived: !activeTicket.isArchived })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200"
                >
                  {activeTicket.isArchived ? (
                    <>
                      <ArchiveRestore className="w-3.5 h-3.5 text-emerald-400" />
                      <span>إلغاء الأرشفة</span>
                    </>
                  ) : (
                    <>
                      <Archive className="w-3.5 h-3.5 text-amber-400" />
                      <span>أرشفة</span>
                    </>
                  )}
                </button>

                {confirmDeleteId === activeTicket.id ? (
                  <div className="inline-flex items-center gap-1.5 bg-rose-500/15 border border-rose-400/40 rounded-xl px-2.5 py-1.5">
                    <span className="text-[11px] text-rose-200">تأكيد الحذف النهائي؟</span>
                    <button
                      type="button"
                      disabled={deletingTicket}
                      onClick={() => void handleDeleteTicket(activeTicket.id)}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold"
                    >
                      {deletingTicket ? '...' : 'نعم، احذف'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2 py-1 rounded-lg text-slate-300 hover:text-white text-[11px]"
                    >
                      إلغاء
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(activeTicket.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-400/30 text-xs text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف</span>
                  </button>
                )}
              </div>
            </div>

            {/* Ticket & User Metadata */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-white/10 text-xs">
              <div className="space-y-1">
                <div className="text-slate-400 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-sky-400" />
                  <span>بيانات المستخدم</span>
                </div>
                <div className="text-sm font-bold text-white flex flex-wrap items-center gap-1.5">
                  <span>{ticketOwner?.displayName || activeTicket.reporterName || activeTicket.userName}</span>
                  {activeTicket.source === 'ai_monitoring' && (
                    <span className="px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-400/35 text-[10px] font-semibold text-cyan-300">
                      مراقبة ذكية تلقائية
                    </span>
                  )}
                </div>
                <div className="text-sky-300 font-mono" dir="ltr">
                  {activeTicket.userEmail}
                </div>
                {ticketOwner?.planTier && (
                  <div className="text-[11px] text-slate-400">الباقة: {ticketOwner.planTier}</div>
                )}
              </div>

              <div className="space-y-1">
                <div className="text-slate-400">معلومات التذكرة</div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-sky-300" dir="ltr">
                    {activeTicket.ticketCode}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[11px] ${getStatusBadgeClass(
                      activeTicket.status
                    )}`}
                  >
                    {getSupportStatusLabelAr(activeTicket.status)}
                  </span>
                </div>
                <div className="text-sm font-semibold text-white">{activeTicket.subject}</div>
                <div className="text-[11px] text-slate-400">
                  التصنيف: {getSupportCategoryLabelAr(activeTicket.category)}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-slate-400 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-violet-400" />
                  <span>التواريخ</span>
                </div>
                <div className="text-slate-300">
                  تاريخ الإرسال: {formatArabicDateTime(activeTicket.createdAt)}
                </div>
                <div className="text-slate-300">
                  آخر تحديث: {formatArabicDateTime(activeTicket.updatedAt)}
                </div>
                <div className="text-[11px] text-slate-400">
                  الأولوية: {getSupportPriorityLabelAr(activeTicket.priority)}
                </div>
              </div>
            </div>
          </div>

          {/* Conversation + Internal Notes Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Live Chat Panel */}
            <div className="lg:col-span-8 rounded-2xl glass-panel overflow-hidden flex flex-col h-[640px]">
              <div className="px-5 py-3.5 border-b border-white/10 bg-[#070B16]/75 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <MessageSquare className="w-4 h-4 text-sky-400" />
                  <span>سجل المحادثة ({messages.length})</span>
                </div>
                <button
                  type="button"
                  onClick={() => void openTicketDetail(activeTicket.id)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-sky-300"
                  title="تحديث المحادثة"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingDetail ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-5 space-y-4">
                {loadingDetail ? (
                  <div className="h-full flex items-center justify-center gap-2 text-sm text-slate-400">
                    <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
                    <span>جارٍ تحميل الرسائل...</span>
                  </div>
                ) : (
                  <>
                    {hasMoreMessages && (
                      <div className="text-center">
                        <button
                          type="button"
                          onClick={() => void loadOlderMessages()}
                          disabled={loadingOlder}
                          className="px-4 py-1.5 rounded-xl neon-btn-glass text-xs text-sky-300"
                        >
                          {loadingOlder ? 'جارٍ التحميل...' : 'تحميل رسائل أقدم'}
                        </button>
                      </div>
                    )}

                    {messages.map((msg) => {
                      const isAdmin = msg.senderRole === 'admin';
                      const isAi = msg.senderRole === 'ai';
                      const isSupportSide = isAdmin || isAi;
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${isSupportSide ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[85%] rounded-2xl p-4 space-y-2 border ${
                              isAdmin
                                ? 'bg-gradient-to-br from-sky-500/15 to-violet-500/10 border-sky-400/35 text-slate-100'
                                : isAi
                                  ? 'bg-gradient-to-br from-cyan-500/15 to-emerald-500/10 border-cyan-400/35 text-slate-100'
                                  : 'bg-[#0A1022] border-white/15 text-slate-100'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-4 text-[11px]">
                              <div className="flex items-center gap-1.5 font-semibold">
                                {isAdmin ? (
                                  <>
                                    <BrandLogo size={16} showWordmark={false} />
                                    <span className="text-sky-300">فريق دعم DABERHA AI</span>
                                  </>
                                ) : isAi ? (
                                  <>
                                    <Bot className="w-3.5 h-3.5 text-cyan-300" />
                                    <span className="text-cyan-300">
                                      مساعد دعم DABERHA AI · رد تلقائي
                                    </span>
                                  </>
                                ) : (
                                  <span className="text-amber-300">
                                    {ticketOwner?.displayName || activeTicket.userName}
                                  </span>
                                )}
                              </div>
                              <span className="text-slate-400">
                                {formatArabicDateTime(msg.createdAt)}
                              </span>
                            </div>

                            <p className="text-sm leading-7 whitespace-pre-wrap break-words">
                              {msg.messageContent}
                            </p>

                            {msg.attachmentDataUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setLightboxImage({
                                    src: msg.attachmentDataUrl!,
                                    name: msg.attachmentName || 'صورة مرفقة',
                                  })
                                }
                                className="block rounded-xl overflow-hidden border border-white/15 hover:border-sky-400/50"
                              >
                                <img
                                  src={msg.attachmentDataUrl}
                                  alt={msg.attachmentName || 'صورة مرفقة'}
                                  className="max-h-56 w-auto object-contain bg-black/40"
                                />
                              </button>
                            )}

                            {isSupportSide && (
                              <div className="flex items-center justify-end gap-1 text-[10px] text-slate-400">
                                {msg.readAt ? (
                                  <>
                                    <CheckCheck className="w-3.5 h-3.5 text-emerald-400" />
                                    <span>قرأه المستخدم</span>
                                  </>
                                ) : (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-slate-500" />
                                    <span>{isAi ? 'تم الإرسال تلقائياً للمستخدم' : 'تم الإرسال للمستخدم'}</span>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </>
                )}
              </div>

              {/* Admin Reply Composer */}
              <form
                onSubmit={handleAdminReply}
                className="p-4 border-t border-white/10 bg-[#070B16]/85 space-y-3"
              >
                {emailFeedback && (
                  <div
                    className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                      emailFeedback.status === 'sent'
                        ? 'bg-emerald-500/10 border-emerald-400/35 text-emerald-200'
                        : emailFeedback.status === 'not_configured'
                          ? 'bg-amber-500/10 border-amber-400/35 text-amber-200'
                          : emailFeedback.status === 'failed'
                            ? 'bg-rose-500/10 border-rose-400/35 text-rose-200'
                            : 'bg-white/5 border-white/15 text-slate-300'
                    }`}
                  >
                    <Mail className="w-4 h-4 shrink-0" />
                    <span>{emailFeedback.detailAr}</span>
                  </div>
                )}

                {replyAttachment && (
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-sky-500/10 border border-sky-400/30 text-xs text-sky-200">
                    <img
                      src={replyAttachment.dataUrl}
                      alt={replyAttachment.name}
                      className="w-7 h-7 rounded object-cover"
                    />
                    <span className="max-w-[200px] truncate">{replyAttachment.name}</span>
                    <button
                      type="button"
                      onClick={() => setReplyAttachment(null)}
                      className="text-rose-300 hover:text-rose-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <textarea
                  rows={3}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="اكتب ردك الرسمي للمستخدم باسم فريق دعم DABERHA AI..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-sm text-white leading-6 focus:outline-none focus:border-sky-400 resize-none"
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl neon-btn-glass cursor-pointer">
                      <ImagePlus className="w-3.5 h-3.5 text-sky-400" />
                      <span>إرفاق صورة</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          void readImageFileAsDataUrl(e.target.files?.[0] as File)
                            .then(setReplyAttachment)
                            .catch((err: unknown) =>
                              setError(err instanceof Error ? err.message : 'تعذّر إرفاق الصورة.')
                            );
                          e.target.value = '';
                        }}
                      />
                    </label>

                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={sendEmailCopy}
                        onChange={(e) => setSendEmailCopy(e.target.checked)}
                        className="rounded border-white/20 bg-[#050812] text-sky-500"
                      />
                      <span>إرسال إشعار بالبريد ({activeTicket.userEmail})</span>
                    </label>

                    <select
                      aria-label="تحديث الحالة مع الرد"
                      value={nextStatusOnReply}
                      onChange={(e) => setNextStatusOnReply(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#050812] border border-white/15 text-xs text-slate-200"
                    >
                      <option value="">الحالة تلقائياً (قيد المعالجة)</option>
                      <option value="in_progress">تعيين: قيد المعالجة</option>
                      <option value="resolved">تعيين: تم الحل</option>
                      <option value="closed">تعيين: مغلقة</option>
                    </select>
                  </div>

                  <button
                    type="submit"
                    disabled={sendingReply || !replyText.trim()}
                    className="px-5 py-2.5 rounded-xl neon-btn-primary text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    {sendingReply ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    <span>إرسال الرد</span>
                  </button>
                </div>
              </form>
            </div>

            {/* Internal Admin-Only Notes Panel */}
            <aside className="lg:col-span-4 rounded-2xl border border-amber-400/25 bg-amber-950/15 backdrop-blur-xl p-4 space-y-4">
              <div className="space-y-1 border-b border-amber-400/20 pb-3">
                <div className="flex items-center gap-2 text-amber-300 font-display text-sm font-bold">
                  <Lock className="w-4 h-4" />
                  <span>ملاحظات داخلية للإدارة فقط</span>
                </div>
                <p className="text-[11px] text-amber-200/75 leading-5">
                  هذه الملاحظات سرية وتُحفظ لفريق الإدارة فقط، ولا تظهر للمستخدم ولا تُرسل عبر البريد أبداً.
                </p>
              </div>

              <form onSubmit={handleAddInternalNote} className="space-y-2.5">
                <textarea
                  rows={3}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="أضف ملاحظة داخلية لفريق الإدارة..."
                  className="w-full px-3 py-2 rounded-xl bg-[#070B16]/90 border border-amber-400/25 text-xs text-white focus:outline-none focus:border-amber-400 resize-none"
                />
                <button
                  type="submit"
                  disabled={savingNote || !noteInput.trim()}
                  className="w-full py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {savingNote ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <StickyNote className="w-3.5 h-3.5" />
                  )}
                  <span>حفظ ملاحظة داخلية</span>
                </button>
              </form>

              <div className="space-y-2.5 max-h-[380px] overflow-y-auto">
                {internalNotes.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-6">
                    لا توجد ملاحظات داخلية على هذه التذكرة بعد.
                  </p>
                ) : (
                  internalNotes.map((note) => (
                    <div
                      key={note.id}
                      className="p-3 rounded-xl bg-[#070B16]/85 border border-amber-400/20 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-[10px] text-amber-300/90">
                        <span className="font-semibold">{note.adminName}</span>
                        <span>{formatArabicDateTime(note.createdAt)}</span>
                      </div>
                      <p className="text-xs text-slate-200 leading-6 whitespace-pre-wrap">
                        {note.noteContent}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </aside>
          </div>
        </div>
      ) : (
        /* Admin Tickets Search + Filters + Table */
        <div className="rounded-2xl glass-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ابحث برقم التذكرة (DBR-...)، البريد الإلكتروني، اسم المستخدم، أو الموضوع..."
                className="w-full pr-10 pl-4 py-2.5 rounded-xl bg-[#070B16] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="تصفية حسب الحالة"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-xs text-white"
              >
                <option value="all">جميع الحالات</option>
                <option value="new">جديدة</option>
                <option value="unread">غير مقروءة</option>
                <option value="in_progress">قيد المعالجة</option>
                <option value="resolved">تم الحل</option>
                <option value="closed">مغلقة</option>
              </select>

              <select
                aria-label="تصفية حسب الأولوية"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-xs text-white"
              >
                <option value="all">جميع الأولويات</option>
                {SUPPORT_PRIORITIES.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.labelAr}
                  </option>
                ))}
              </select>

              <select
                aria-label="عرض الأرشيف"
                value={archivedFilter}
                onChange={(e) =>
                  setArchivedFilter(e.target.value as 'active' | 'archived' | 'all')
                }
                className="px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-xs text-white"
              >
                <option value="active">النشطة ({stats.total})</option>
                <option value="archived">المؤرشفة ({stats.archivedCount})</option>
                <option value="all">الكل</option>
              </select>

              <select
                aria-label="ترتيب التذاكر"
                value={sortDir}
                onChange={(e) => setSortDir(e.target.value as 'newest' | 'oldest')}
                className="px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-xs text-white"
              >
                <option value="newest">الأحدث أولاً</option>
                <option value="oldest">الأقدم أولاً</option>
              </select>

              <button
                type="button"
                onClick={() => void loadTickets()}
                className="p-2 rounded-xl neon-btn-glass text-slate-300 hover:text-white"
                title="تحديث القائمة"
                aria-label="تحديث القائمة"
              >
                <RefreshCw className={`w-4 h-4 ${loadingList ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {loadingList ? (
            <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
              <span>جارٍ تحميل تذاكر الدعم الفني...</span>
            </div>
          ) : tickets.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <MessageSquare className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-sm text-slate-400">لا توجد تذاكر مطابقة لخيارات البحث الحالية.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="py-3 px-3 font-medium">رقم التذكرة</th>
                    <th className="py-3 px-3 font-medium">المستخدم والبريد الإلكتروني</th>
                    <th className="py-3 px-3 font-medium">عنوان المشكلة والنوع</th>
                    <th className="py-3 px-3 font-medium">الأولوية</th>
                    <th className="py-3 px-3 font-medium">الإرسال / آخر تحديث</th>
                    <th className="py-3 px-3 font-medium">الحالة</th>
                    <th className="py-3 px-3 font-medium">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {tickets.map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => void openTicketDetail(t.id)}
                      className="hover:bg-white/[0.04] cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-3 font-mono font-bold text-sky-300 whitespace-nowrap" dir="ltr">
                        <div className="flex items-center gap-1.5">
                          {t.unreadUserMessages > 0 && (
                            <span
                              className="w-2 h-2 rounded-full bg-rose-500 inline-block shrink-0"
                              title={`${t.unreadUserMessages} رسالة غير مقروءة`}
                            />
                          )}
                          <span>{t.ticketCode}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-[230px]">
                        <div className="flex items-center gap-1.5">
                          <span className="text-white font-medium truncate">{t.userName}</span>
                          {t.source === 'ai_monitoring' && (
                            <span className="shrink-0 px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 text-[9px] font-semibold">
                              AI Agent
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono truncate" dir="ltr">
                          {t.userEmail}
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-[260px]">
                        <div className="flex items-center gap-2">
                          <span className="text-white font-medium truncate">{t.subject}</span>
                          {t.unreadUserMessages > 0 && (
                            <span className="shrink-0 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                              {t.unreadUserMessages} غير مقروء
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {getSupportCategoryLabelAr(t.category)}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[10px] ${getPriorityBadgeClass(
                            t.priority
                          )}`}
                        >
                          {getSupportPriorityLabelAr(t.priority)}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="text-slate-300">{formatArabicDateTime(t.lastMessageAt)}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          أُنشئت: {formatArabicDateTime(t.createdAt)}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-medium ${getStatusBadgeClass(
                            t.status
                          )}`}
                        >
                          {getSupportStatusLabelAr(t.status)}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void openTicketDetail(t.id);
                          }}
                          className="px-3 py-1.5 rounded-lg neon-btn-primary text-[11px] font-semibold"
                        >
                          فتح والرد
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
        </>
      )}

      {/* Image Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="max-w-4xl max-h-[90vh] flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-xs text-slate-200">
              <span>{lightboxImage.name}</span>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={lightboxImage.src}
              alt={lightboxImage.name}
              className="max-h-[82vh] rounded-xl border border-white/15 object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
