import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bot,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Headphones,
  ImagePlus,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Ticket,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { useSupportRealtime } from '../context/SupportRealtimeContext';
import { parseJsonResponse, requireJsonResponse } from '../utils/safeJson';
import {
  canUserReplyToTicket,
  getSupportCategoryLabelAr,
  getSupportPriorityLabelAr,
  getSupportStatusLabelAr,
  MAX_SUPPORT_ATTACHMENT_BYTES,
  mergeMessagesIdempotently,
  SUPPORT_CATEGORIES,
  type SupportCategoryKey,
} from '../utils/supportLogic';
import { BrandLogo } from './BrandLogo';
import type { AppRoute } from './Navbar';

interface UserTicketSummary {
  id: number;
  ticketCode: string;
  userId: number;
  userEmail: string;
  subject: string;
  category: string;
  status: string;
  priority: string;
  isArchived: boolean;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
  unreadCount?: number;
  messageCount?: number;
}

interface SupportMessageItem {
  id: number;
  ticketId: number;
  senderId: number | null;
  senderRole: 'user' | 'admin' | 'ai' | string;
  senderDisplayName?: string;
  messageContent: string;
  attachmentName: string | null;
  attachmentMime: string | null;
  attachmentDataUrl: string | null;
  readAt: string | null;
  createdAt: string;
}

interface SupportCenterViewProps {
  initialTicketId?: number | null;
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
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
        reject(new Error('تعذّر قراءة الصورة المختارة.'));
      }
    };
    reader.onerror = () => reject(new Error('تعذّر قراءة الصورة المختارة.'));
    reader.readAsDataURL(file);
  });
}

export function SupportCenterView({
  initialTicketId,
  onNavigate,
  onOpenAuth,
}: SupportCenterViewProps) {
  const { user, apiFetch } = useAuth();
  const { t, formatDate } = useI18n();
  const { connected, subscribe, markTicketNotificationsRead } = useSupportRealtime();

  const localizeStatus = (status: string) => {
    if (status === 'new') return t('support.statusNew');
    if (status === 'in_progress') return t('support.statusInProgress');
    if (status === 'resolved') return t('support.statusResolved');
    if (status === 'closed') return t('support.statusClosed');
    return getSupportStatusLabelAr(status);
  };

  const localizePriority = (priority: string) => {
    if (priority === 'low') return t('support.priorityLow');
    if (priority === 'medium') return t('support.priorityMedium');
    if (priority === 'high') return t('support.priorityHigh');
    if (priority === 'urgent') return t('support.priorityUrgent');
    return getSupportPriorityLabelAr(priority);
  };

  const [tickets, setTickets] = useState<UserTicketSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [mode, setMode] = useState<'new' | 'thread'>(initialTicketId ? 'thread' : 'new');
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(initialTicketId ?? null);

  // Active thread state
  const [activeTicket, setActiveTicket] = useState<UserTicketSummary | null>(null);
  const [messages, setMessages] = useState<SupportMessageItem[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [nextBeforeId, setNextBeforeId] = useState<number | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  // New ticket form state
  const [email, setEmail] = useState(user?.email || '');
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<SupportCategoryKey>('technical');
  const [details, setDetails] = useState('');
  const [newAttachment, setNewAttachment] = useState<{ dataUrl: string; name: string } | null>(null);
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [createdBanner, setCreatedBanner] = useState<{ code: string; message: string } | null>(null);

  // Reply composer state
  const [replyText, setReplyText] = useState('');
  const [replyAttachment, setReplyAttachment] = useState<{ dataUrl: string; name: string } | null>(null);
  const [sendingReply, setSendingReply] = useState(false);
  const [aiTypingTicketId, setAiTypingTicketId] = useState<number | null>(null);

  // General UI feedback & lightbox
  const [error, setError] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; name: string } | null>(null);

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const createLockRef = useRef(false);
  const replyLockRef = useRef(false);

  const scrollChatToBottom = useCallback(() => {
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  useEffect(() => {
    if (user?.email && !email) {
      setEmail(user.email);
    }
  }, [email, user?.email]);

  const loadTickets = useCallback(async () => {
    if (!user) {
      setLoadingList(false);
      return;
    }
    setLoadingList(true);
    try {
      const res = await apiFetch('/api/support/tickets');
      const parsed = await parseJsonResponse<{ tickets?: UserTicketSummary[] }>(res);
      if (parsed.ok && parsed.data) {
        setTickets(parsed.data.tickets || []);
      }
    } catch {
      // Quietly preserve current list
    } finally {
      setLoadingList(false);
    }
  }, [apiFetch, user]);

  const openTicketThread = useCallback(
    async (ticketId: number) => {
      setSelectedTicketId(ticketId);
      setMode('thread');
      setLoadingThread(true);
      setError(null);
      try {
        const res = await apiFetch(`/api/support/tickets/${ticketId}?limit=40`);
        const data = await requireJsonResponse<{
          ticket: UserTicketSummary;
          messages: SupportMessageItem[];
          hasMore: boolean;
          nextBeforeId: number | null;
        }>(res, 'تعذّر فتح محادثة التذكرة.');

        setActiveTicket(data.ticket);
        setMessages(data.messages || []);
        setHasMoreMessages(Boolean(data.hasMore));
        setNextBeforeId(data.nextBeforeId ?? null);
        setTickets((prev) =>
          prev.map((t) => (t.id === ticketId ? { ...t, ...data.ticket, unreadCount: 0 } : t))
        );
        void markTicketNotificationsRead(ticketId);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'تعذّر فتح التذكرة.');
      } finally {
        setLoadingThread(false);
      }
    },
    [apiFetch, markTicketNotificationsRead]
  );

  const loadOlderMessages = async () => {
    if (!selectedTicketId || !nextBeforeId || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await apiFetch(
        `/api/support/tickets/${selectedTicketId}?limit=40&beforeId=${nextBeforeId}`
      );
      const parsed = await parseJsonResponse<{
        messages?: SupportMessageItem[];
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
    void loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    if (user && initialTicketId) {
      void openTicketThread(initialTicketId);
    }
  }, [initialTicketId, openTicketThread, user]);

  // Real-time live subscription for instant replies, read receipts, and status updates
  useEffect(() => {
    if (!user) return;
    return subscribe(({ event, data }) => {
      if (event === 'support:ai_typing' && data && typeof data === 'object') {
        const payload = data as { ticketId: number; typing: boolean };
        setAiTypingTicketId((prev) =>
          payload.typing ? payload.ticketId : prev === payload.ticketId ? null : prev
        );
        if (payload.typing && payload.ticketId === selectedTicketId && mode === 'thread') {
          setTimeout(() => {
            scrollChatToBottom();
          }, 60);
        }
      }

      if (event === 'support:message' && data && typeof data === 'object') {
        const msg = data as SupportMessageItem;
        const isSupportSide = msg.senderRole === 'admin' || msg.senderRole === 'ai';
        if (msg.senderRole === 'ai') {
          setAiTypingTicketId((prev) => (prev === msg.ticketId ? null : prev));
        }
        if (msg.ticketId === selectedTicketId && mode === 'thread') {
          setMessages((prev) => mergeMessagesIdempotently(prev, [msg]));
          if (isSupportSide) {
            void markTicketNotificationsRead(msg.ticketId);
          }
          setTimeout(() => {
            scrollChatToBottom();
          }, 80);
        }
        setTickets((prev) => {
          const exists = prev.some((t) => t.id === msg.ticketId);
          if (!exists) {
            void loadTickets();
            return prev;
          }
          return prev
            .map((t) =>
              t.id === msg.ticketId
                ? {
                    ...t,
                    lastMessageAt: msg.createdAt,
                    messageCount: (t.messageCount ?? 0) + 1,
                    unreadCount:
                      isSupportSide && (t.id !== selectedTicketId || mode !== 'thread')
                        ? (t.unreadCount ?? 0) + 1
                        : t.unreadCount ?? 0,
                  }
                : t
            )
            .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());
        });
      }

      if (event === 'support:ticket_updated' && data && typeof data === 'object') {
        const updated = data as UserTicketSummary;
        setTickets((prev) => prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)));
        setActiveTicket((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
      }

      if (event === 'support:ticket_deleted' && data && typeof data === 'object') {
        const payload = data as { ticketId: number };
        setTickets((prev) => prev.filter((t) => t.id !== payload.ticketId));
        if (selectedTicketId === payload.ticketId) {
          setSelectedTicketId(null);
          setActiveTicket(null);
          setMessages([]);
          setMode('new');
        }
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

      if (event === 'support:reconnected') {
        void loadTickets();
        if (selectedTicketId && mode === 'thread') {
          void openTicketThread(selectedTicketId);
        }
      }
    });
  }, [loadTickets, markTicketNotificationsRead, mode, openTicketThread, selectedTicketId, subscribe, user]);

  useEffect(() => {
    if (mode === 'thread' && messages.length > 0 && !loadingOlder) {
      scrollChatToBottom();
    }
  }, [messages.length, mode, loadingOlder, scrollChatToBottom]);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createLockRef.current) return;
    createLockRef.current = true;
    setCreatingTicket(true);
    setError(null);
    setCreatedBanner(null);

    try {
      const res = await apiFetch('/api/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          subject: subject.trim(),
          category,
          message: details.trim(),
          attachmentDataUrl: newAttachment?.dataUrl ?? null,
          attachmentName: newAttachment?.name ?? null,
        }),
      });
      const data = await requireJsonResponse<{
        ticket: UserTicketSummary;
        message: SupportMessageItem;
        aiMessage?: SupportMessageItem | null;
        confirmationAr?: string;
      }>(res, 'تعذّر إرسال التذكرة.');

      const initialMessages = data.aiMessage
        ? mergeMessagesIdempotently([data.message], [data.aiMessage])
        : [data.message];

      setTickets((prev) => [data.ticket, ...prev]);
      setActiveTicket(data.ticket);
      setSelectedTicketId(data.ticket.id);
      setMessages(initialMessages);
      setHasMoreMessages(false);
      setNextBeforeId(null);
      setMode('thread');
      setCreatedBanner({
        code: data.ticket.ticketCode,
        message:
          data.confirmationAr ||
          `تم إرسال تذكرتك بنجاح برقم ${data.ticket.ticketCode}. يمكنك المتابعة والمحادثة هنا مباشرة.`,
      });
      setSubject('');
      setDetails('');
      setNewAttachment(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذّر إنشاء التذكرة.');
    } finally {
      setCreatingTicket(false);
      createLockRef.current = false;
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyText.trim() || replyLockRef.current) return;

    const outgoingText = replyText.trim();
    const outgoingAttachment = replyAttachment;

    replyLockRef.current = true;
    setSendingReply(true);
    setAiTypingTicketId(activeTicket.id);
    setReplyText('');
    setReplyAttachment(null);
    setError(null);

    try {
      const res = await apiFetch(`/api/support/tickets/${activeTicket.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          message: outgoingText,
          attachmentDataUrl: outgoingAttachment?.dataUrl ?? null,
          attachmentName: outgoingAttachment?.name ?? null,
        }),
      });
      const data = await requireJsonResponse<{
        message: SupportMessageItem;
        aiMessage?: SupportMessageItem | null;
        ticket: UserTicketSummary;
      }>(res, 'تعذّر إرسال رسالتك.');

      const incomingBatch = data.aiMessage ? [data.message, data.aiMessage] : [data.message];
      setMessages((prev) => mergeMessagesIdempotently(prev, incomingBatch));
      setActiveTicket((prev) => (prev ? { ...prev, ...data.ticket } : data.ticket));
      setTickets((prev) =>
        prev
          .map((t) =>
            t.id === data.ticket.id
              ? {
                  ...t,
                  ...data.ticket,
                  messageCount: (t.messageCount ?? 0) + incomingBatch.length,
                }
              : t
          )
          .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime())
      );
      setTimeout(() => {
        scrollChatToBottom();
      }, 60);
    } catch (err: unknown) {
      setReplyText(outgoingText);
      setReplyAttachment(outgoingAttachment);
      setError(err instanceof Error ? err.message : 'تعذّر إرسال الرد.');
    } finally {
      setSendingReply(false);
      setAiTypingTicketId((prev) => (prev === activeTicket.id ? null : prev));
      replyLockRef.current = false;
    }
  };

  const handlePickAttachment = async (
    file: File | undefined,
    setter: React.Dispatch<React.SetStateAction<{ dataUrl: string; name: string } | null>>
  ) => {
    if (!file) return;
    setError(null);
    try {
      const result = await readImageFileAsDataUrl(file);
      setter(result);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذّر إرفاق الصورة.');
    }
  };

  if (!user) {
    return (
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center space-y-5">
        <div className="w-14 h-14 rounded-2xl glass-panel mx-auto flex items-center justify-center border border-sky-400/30">
          <Headphones className="w-7 h-7 text-sky-400" />
        </div>
        <h1 className="font-display text-3xl font-extrabold text-white">{t('support.title')}</h1>
        <p className="text-sm sm:text-base text-slate-300/90 max-w-lg mx-auto leading-7">
          {t('support.guestDesc')}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onOpenAuth('login')}
            className="px-6 py-2.5 rounded-xl neon-btn-primary font-semibold text-sm"
          >
            {t('nav.login')}
          </button>
          <button
            type="button"
            onClick={() => onOpenAuth('register')}
            className="px-6 py-2.5 rounded-xl neon-btn-glass text-slate-100 text-sm"
          >
            {t('nav.register')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'home' })}
            className="px-5 py-2.5 rounded-xl border border-white/10 text-slate-300 hover:text-white text-sm"
          >
            {t('nav.backHome')}
          </button>
        </div>
      </main>
    );
  }

  const replyPermission = activeTicket
    ? canUserReplyToTicket(activeTicket)
    : { allowed: false, reasonAr: '' };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'dashboard' })}
            className="p-2.5 rounded-xl neon-btn-glass text-slate-300 hover:text-white"
            aria-label={t('nav.dashboard')}
            title={t('nav.dashboard')}
          >
            <ArrowRight className="w-4 h-4 dir-flip" />
          </button>
          <div className="p-2.5 rounded-xl bg-sky-500/15 border border-sky-400/35">
            <Headphones className="w-5 h-5 text-sky-300" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold text-white">{t('support.title')}</h1>
            <p className="text-xs text-slate-400">
              {t('support.subtitle')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs border ${
              connected
                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-400/30'
                : 'bg-amber-500/10 text-amber-300 border-amber-400/30'
            }`}
          >
            {connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            <span>{connected ? t('support.liveConnected') : t('support.liveReconnecting')}</span>
          </span>

          <button
            type="button"
            onClick={() => {
              setMode('new');
              setCreatedBanner(null);
              setError(null);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            <span>{t('support.newTicket')}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-rose-300 hover:text-white"
            aria-label="إغلاق التنبيه"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {createdBanner && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-400/35 text-emerald-100 text-sm flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <div>
              <div className="font-semibold">
                تم فتح التذكرة بنجاح · رقم التذكرة:{' '}
                <span className="font-mono text-sky-300" dir="ltr">
                  {createdBanner.code}
                </span>
              </div>
              <p className="text-xs text-emerald-200/85 mt-0.5">{createdBanner.message}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCreatedBanner(null)}
            className="text-xs text-emerald-300 hover:text-white"
          >
            إخفاء
          </button>
        </div>
      )}

      {/* Main Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Right Column: User Tickets Sidebar */}
        <aside className="lg:col-span-4 rounded-2xl glass-panel p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
            <div className="flex items-center gap-2">
              <Ticket className="w-4 h-4 text-sky-400" />
              <h2 className="font-display text-sm font-bold text-white">
                {t('support.myTickets')} ({tickets.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void loadTickets()}
              className="p-1.5 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/5"
              title={t('admin.refresh')}
              aria-label={t('admin.refresh')}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {loadingList ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
              <span>{t('common.loading')}</span>
            </div>
          ) : tickets.length === 0 ? (
            <div className="py-10 px-3 text-center space-y-2">
              <MessageSquare className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-xs text-slate-400 leading-6">
                {t('support.subtitle')}
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[600px] overflow-y-auto pe-1">
              {tickets.map((ticketItem) => {
                const isSelected = mode === 'thread' && selectedTicketId === ticketItem.id;
                const unread = ticketItem.unreadCount ?? 0;
                return (
                  <button
                    key={ticketItem.id}
                    type="button"
                    onClick={() => void openTicketThread(ticketItem.id)}
                    className={`w-full text-start p-3.5 rounded-xl border transition-all space-y-2 ${
                      isSelected
                        ? 'bg-sky-500/15 border-sky-400/45 shadow-[0_0_20px_-8px_rgba(56,189,248,0.45)]'
                        : 'bg-[#070B16]/70 border-white/10 hover:border-sky-400/30 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-sky-300" dir="ltr">
                        {ticketItem.ticketCode}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {unread > 0 && (
                          <span className="px-1.5 py-0.5 rounded-md bg-rose-500 text-white text-[10px] font-bold">
                            {unread}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-medium ${getStatusBadgeClass(
                            ticketItem.status
                          )}`}
                        >
                          {localizeStatus(ticketItem.status)}
                        </span>
                      </div>
                    </div>
                    <div className="text-sm font-semibold text-white line-clamp-1">{ticketItem.subject}</div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span>{getSupportCategoryLabelAr(ticketItem.category)}</span>
                      <span>{formatDate(ticketItem.lastMessageAt)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Left Column: New Ticket Form OR Live Conversation */}
        <section className="lg:col-span-8 rounded-2xl glass-panel overflow-hidden">
          {mode === 'new' || !selectedTicketId ? (
            <form onSubmit={handleCreateTicket} className="p-6 space-y-5">
              <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-white">
                    {t('support.newTicket')}
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    {t('support.subtitle')}
                  </p>
                </div>
                <BrandLogo size={32} showWordmark={false} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="support-email" className="block text-xs text-slate-300 mb-1.5">
                    {t('auth.email')}
                  </label>
                  <input
                    id="support-email"
                    type="email"
                    dir="ltr"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/15 text-sm text-white text-left focus:outline-none focus:border-sky-400"
                  />
                </div>

                <div>
                  <label htmlFor="support-category" className="block text-xs text-slate-300 mb-1.5">
                    {t('support.category')}
                  </label>
                  <select
                    id="support-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as SupportCategoryKey)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/15 text-sm text-white focus:outline-none focus:border-sky-400"
                  >
                    {SUPPORT_CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.labelAr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="support-subject" className="block text-xs text-slate-300 mb-1.5">
                  {t('support.subject')}
                </label>
                <input
                  id="support-subject"
                  type="text"
                  required
                  minLength={3}
                  maxLength={180}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder={t('support.subject')}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/15 text-sm text-white focus:outline-none focus:border-sky-400"
                />
              </div>

              <div>
                <label htmlFor="support-details" className="block text-xs text-slate-300 mb-1.5">
                  {t('support.message')}
                </label>
                <textarea
                  id="support-details"
                  rows={5}
                  required
                  minLength={2}
                  maxLength={6000}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder={t('support.message')}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/15 text-sm text-white leading-7 focus:outline-none focus:border-sky-400"
                />
              </div>

              {/* Optional Image Attachment */}
              <div className="space-y-2">
                <span className="block text-xs text-slate-300">
                  إرفاق صورة توضيحية (اختياري · PNG/JPEG/WebP حتى 4 ميجابايت)
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 cursor-pointer">
                    <ImagePlus className="w-4 h-4 text-sky-400" />
                    <span>اختيار صورة</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        void handlePickAttachment(e.target.files?.[0], setNewAttachment);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {newAttachment && (
                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-sky-500/10 border border-sky-400/30 text-xs text-sky-200">
                      <img
                        src={newAttachment.dataUrl}
                        alt={newAttachment.name}
                        className="w-8 h-8 rounded object-cover"
                      />
                      <span className="max-w-[180px] truncate">{newAttachment.name}</span>
                      <button
                        type="button"
                        onClick={() => setNewAttachment(null)}
                        className="text-rose-300 hover:text-rose-200"
                        aria-label="إزالة الصورة"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>محادثة خاصة ومحمية بالكامل داخل حسابك في DABERHA AI</span>
                </div>
                <button
                  type="submit"
                  disabled={creatingTicket}
                  className="px-6 py-2.5 rounded-xl neon-btn-primary text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
                >
                  {creatingTicket ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>{creatingTicket ? t('common.loading') : t('support.submitTicket')}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col h-[680px]">
              {/* Thread Header */}
              <div className="p-4 sm:p-5 border-b border-white/10 bg-[#070B16]/75 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-400/30 text-sky-300" dir="ltr">
                      {activeTicket?.ticketCode || '...'}
                    </span>
                    {activeTicket && (
                      <>
                        <span
                          className={`px-2.5 py-0.5 rounded-lg border text-xs font-medium ${getStatusBadgeClass(
                            activeTicket.status
                          )}`}
                        >
                          {localizeStatus(activeTicket.status)}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-lg border text-xs ${getPriorityBadgeClass(
                            activeTicket.priority
                          )}`}
                        >
                          {localizePriority(activeTicket.priority)}
                        </span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void openTicketThread(selectedTicketId)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/5"
                    title="تحديث المحادثة"
                    aria-label="تحديث المحادثة"
                  >
                    <RefreshCw className={`w-4 h-4 ${loadingThread ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                <h2 className="font-display text-lg font-bold text-white">
                  {activeTicket?.subject || 'جارٍ تحميل التذكرة...'}
                </h2>
                {activeTicket && (
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                    <span>النوع: {getSupportCategoryLabelAr(activeTicket.category)}</span>
                    <span aria-hidden="true">·</span>
                    <span dir="ltr">{activeTicket.userEmail}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {formatArabicDateTime(activeTicket.createdAt)}
                    </span>
                  </div>
                )}
              </div>

              {/* Chronological Messages Area */}
              <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {loadingThread ? (
                  <div className="h-full flex items-center justify-center gap-2 text-sm text-slate-400">
                    <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
                    <span>جارٍ تحميل سجل المحادثة...</span>
                  </div>
                ) : (
                  <>
                    {hasMoreMessages && (
                      <div className="text-center">
                        <button
                          type="button"
                          onClick={() => void loadOlderMessages()}
                          disabled={loadingOlder}
                          className="px-4 py-1.5 rounded-xl neon-btn-glass text-xs text-sky-300 disabled:opacity-50"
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
                          data-sender-role={msg.senderRole}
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
                                    <BrandLogo size={18} showWordmark={false} />
                                    <span className="text-sky-300">فريق دعم DABERHA AI</span>
                                  </>
                                ) : isAi ? (
                                  <>
                                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-cyan-500/20 border border-cyan-400/40">
                                      <Bot className="w-3.5 h-3.5 text-cyan-300" />
                                    </span>
                                    <span className="text-cyan-300">
                                      {msg.senderDisplayName || 'مساعد دعم DABERHA AI'}
                                    </span>
                                  </>
                                ) : (
                                  <span className="text-violet-300">أنت ({user.displayName})</span>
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
                                className="block rounded-xl overflow-hidden border border-white/15 hover:border-sky-400/50 transition-colors"
                              >
                                <img
                                  src={msg.attachmentDataUrl}
                                  alt={msg.attachmentName || 'صورة مرفقة'}
                                  className="max-h-56 w-auto object-contain bg-black/40"
                                />
                              </button>
                            )}

                            {!isSupportSide && (
                              <div className="flex items-center justify-end gap-1 text-[10px] text-slate-400">
                                {msg.readAt ? (
                                  <>
                                    <CheckCheck className="w-3.5 h-3.5 text-sky-400" />
                                    <span>قرأتها الإدارة</span>
                                  </>
                                ) : (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-slate-500" />
                                    <span>تم التسليم</span>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {(sendingReply || (activeTicket && aiTypingTicketId === activeTicket.id)) && (
                      <div className="flex justify-end">
                        <div className="max-w-[75%] rounded-2xl px-4 py-3 border bg-cyan-500/10 border-cyan-400/30 text-cyan-200 text-xs flex items-center gap-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300 shrink-0" />
                          <span>مساعد دعم DABERHA AI يكتب الرد الآن...</span>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Reply Composer */}
              <div className="p-4 border-t border-white/10 bg-[#070B16]/80">
                {replyPermission.allowed ? (
                  <form onSubmit={handleSendReply} className="space-y-3">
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
                          aria-label="حذف الصورة المرفقة"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    <div className="flex items-end gap-2">
                      <label
                        className="p-2.5 rounded-xl neon-btn-glass text-slate-300 hover:text-sky-300 cursor-pointer shrink-0"
                        title="إرفاق صورة"
                      >
                        <ImagePlus className="w-4 h-4" />
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            void handlePickAttachment(e.target.files?.[0], setReplyAttachment);
                            e.target.value = '';
                          }}
                        />
                      </label>

                      <textarea
                        rows={2}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            if (replyText.trim() && !sendingReply) {
                              void handleSendReply(e as unknown as React.FormEvent);
                            }
                          }
                        }}
                        placeholder={t('support.replyPlaceholder')}
                        className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-sm text-white focus:outline-none focus:border-sky-400 resize-none"
                      />

                      <button
                        type="submit"
                        disabled={sendingReply || !replyText.trim()}
                        className="px-4 py-2.5 rounded-xl neon-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                      >
                        {sendingReply ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                        <span>{t('support.sendReply')}</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="p-3 rounded-xl bg-slate-800/60 border border-white/10 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
                    <span>{replyPermission.reasonAr}</span>
                    <button
                      type="button"
                      onClick={() => setMode('new')}
                      className="px-3 py-1.5 rounded-lg neon-btn-primary text-xs font-semibold"
                    >
                      {t('support.newTicket')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Image Lightbox Modal */}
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
                aria-label="إغلاق المعاينة"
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
    </main>
  );
}
