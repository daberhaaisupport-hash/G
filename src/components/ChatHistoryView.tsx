import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  History,
  MessageSquare,
  MessageSquarePlus,
  Search,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { getRedesignCopy } from '../i18n/redesignCopy';
import { queueChatHandoff } from '../utils/chatHandoff';
import type { ConversationListItem } from '../utils/platformLogic';
import { parseJsonResponse } from '../utils/safeJson';
import type { AppRoute } from './Navbar';
import {
  DaberhaEmptyState,
  DaberhaPageHeader,
  DaberhaSkeleton,
  DaberhaStatusTag,
} from './ui/DesignPrimitives';

interface ChatHistoryViewProps {
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

const GUEST_STORAGE_KEY = 'dabberha_guest_chats_v3';

function readGuestConversations(): ConversationListItem[] {
  try {
    const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((c: ConversationListItem) => ({
      id: c.id,
      title: c.title,
      dialect: c.dialect,
      isPinned: Boolean(c.isPinned),
      updatedAt: c.updatedAt,
    }));
  } catch {
    return [];
  }
}

export function ChatHistoryView({ onNavigate, onOpenAuth }: ChatHistoryViewProps) {
  const { user, apiFetch } = useAuth();
  const { locale, formatDate } = useI18n();
  const copy = getRedesignCopy(locale);

  const [items, setItems] = useState<ConversationListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'pinned'>('all');
  const [search, setSearch] = useState('');

  const loadList = useCallback(async () => {
    setLoading(true);
    if (!user) {
      setItems(readGuestConversations());
      setLoading(false);
      return;
    }
    try {
      const res = await apiFetch('/api/ai/conversations');
      const parsed = await parseJsonResponse<{ conversations?: ConversationListItem[] }>(res);
      if (parsed.ok && parsed.data) {
        setItems(parsed.data.conversations || []);
      }
    } catch {
      // non-fatal
    } finally {
      setLoading(false);
    }
  }, [apiFetch, user]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === 'pinned' && !item.isPinned) return false;
      if (q && !String(item.title || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, filter, search]);

  const handleOpen = (convId: number) => {
    queueChatHandoff({ conversationId: convId });
    onNavigate({ page: 'tool', slug: 'chat' });
  };

  const handleTogglePin = async (conv: ConversationListItem) => {
    const nextPinned = !conv.isPinned;
    if (!user) {
      try {
        const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
        const list = raw ? JSON.parse(raw) : [];
        if (Array.isArray(list)) {
          const updated = list.map((c: ConversationListItem) =>
            c.id === conv.id ? { ...c, isPinned: nextPinned } : c
          );
          window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(updated));
        }
      } catch {
        // ignore
      }
      setItems((prev) => prev.map((c) => (c.id === conv.id ? { ...c, isPinned: nextPinned } : c)));
      return;
    }

    try {
      const res = await apiFetch(`/api/ai/conversations/${conv.id}/pin`, {
        method: 'PATCH',
        body: JSON.stringify({ isPinned: nextPinned }),
      });
      if (res.ok) {
        setItems((prev) => prev.map((c) => (c.id === conv.id ? { ...c, isPinned: nextPinned } : c)));
      }
    } catch {
      // ignore
    }
  };

  const handleDelete = async (convId: number) => {
    if (!user) {
      try {
        const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
        const list = raw ? JSON.parse(raw) : [];
        if (Array.isArray(list)) {
          const updated = list.filter((c: ConversationListItem) => c.id !== convId);
          window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(updated));
        }
      } catch {
        // ignore
      }
      setItems((prev) => prev.filter((c) => c.id !== convId));
      return;
    }

    try {
      const res = await apiFetch(`/api/ai/conversations/${convId}`, { method: 'DELETE' });
      if (res.ok) {
        setItems((prev) => prev.filter((c) => c.id !== convId));
      }
    } catch {
      // ignore
    }
  };

  return (
    <main className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-9 space-y-6">
      <DaberhaPageHeader
        eyebrow={copy.historyPage.eyebrow}
        title={copy.historyPage.title}
        subtitle={copy.historyPage.subtitle}
        icon={<History className="w-5 h-5" />}
        actions={
          <button
            type="button"
            onClick={() => {
              queueChatHandoff({ newChat: true });
              onNavigate({ page: 'tool', slug: 'chat' });
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl neon-btn-primary text-xs sm:text-sm font-bold cursor-pointer"
          >
            <MessageSquarePlus className="w-4 h-4" />
            <span>{copy.historyPage.newChatBtn}</span>
          </button>
        }
      />

      {!user && (
        <div className="glass-panel rounded-2xl p-4 border-sky-400/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            {copy.historyPage.guestNotice}
          </p>
          <button
            type="button"
            onClick={() => onOpenAuth('login')}
            className="px-4 py-2 rounded-xl neon-btn-glass text-xs font-semibold text-sky-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copy.historyPage.signInToSync}
          </button>
        </div>
      )}

      {/* Search + All/Pinned Filter */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-lg glass-panel rounded-xl neon-focus-ring">
          <Search className="w-4 h-4 text-sky-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="history-search" className="sr-only">
            {copy.historyPage.searchPlaceholder}
          </label>
          <input
            id="history-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={copy.historyPage.searchPlaceholder}
            className="w-full ps-10 pe-4 py-2.5 bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'all'}
            onClick={() => setFilter('all')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
              filter === 'all'
                ? 'daberha-sidebar-item-active text-white'
                : 'glass-panel text-slate-300 hover:text-white'
            }`}
          >
            {copy.historyPage.filterAll} ({items.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'pinned'}
            onClick={() => setFilter('pinned')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
              filter === 'pinned'
                ? 'daberha-sidebar-item-active text-white'
                : 'glass-panel text-slate-300 hover:text-white'
            }`}
          >
            {copy.historyPage.filterPinned} ({items.filter((i) => i.isPinned).length})
          </button>
        </div>
      </div>

      {/* Conversations List */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <DaberhaSkeleton className="h-24" />
          <DaberhaSkeleton className="h-24" />
          <DaberhaSkeleton className="h-24" />
          <DaberhaSkeleton className="h-24" />
        </div>
      ) : filtered.length === 0 ? (
        <DaberhaEmptyState
          icon={<MessageSquare className="w-6 h-6" />}
          title={copy.historyPage.emptyTitle}
          description={copy.historyPage.emptyDesc}
          action={
            <button
              type="button"
              onClick={() => {
                queueChatHandoff({ newChat: true });
                onNavigate({ page: 'tool', slug: 'chat' });
              }}
              className="px-4 py-2.5 rounded-xl neon-btn-primary text-xs font-bold cursor-pointer"
            >
              {copy.historyPage.newChatBtn}
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filtered.map((conv) => (
            <div
              key={conv.id}
              className="glass-card neon-card-hover rounded-2xl p-4 flex items-center justify-between gap-3"
            >
              <button
                type="button"
                onClick={() => handleOpen(conv.id)}
                className="flex items-start gap-3 min-w-0 flex-1 text-start cursor-pointer"
              >
                <span className="w-10 h-10 rounded-xl bg-sky-500/12 border border-sky-400/25 flex items-center justify-center text-sky-300 shrink-0">
                  <MessageSquare className="w-4 h-4" />
                </span>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-display text-sm font-bold text-white truncate max-w-[260px]">
                      {conv.title || copy.historyPage.newChatBtn}
                    </h3>
                    {conv.isPinned && (
                      <DaberhaStatusTag label={copy.historyPage.pinnedBadge} tone="premium" />
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {formatDate(conv.updatedAt, {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleTogglePin(conv)}
                  aria-label={`${conv.isPinned ? copy.historyPage.unpinAction : copy.historyPage.pinAction} - ${conv.title}`}
                  title={conv.isPinned ? copy.historyPage.unpinAction : copy.historyPage.pinAction}
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                    conv.isPinned
                      ? 'bg-amber-500/20 border-amber-400/40 text-amber-300'
                      : 'bg-white/[0.04] border-white/10 text-slate-400 hover:text-amber-300'
                  }`}
                >
                  <Bookmark className={`w-4 h-4 ${conv.isPinned ? 'fill-current' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(conv.id)}
                  aria-label={`${copy.historyPage.deleteAction} - ${conv.title}`}
                  title={copy.historyPage.deleteAction}
                  className="w-9 h-9 rounded-xl bg-white/[0.04] border border-white/10 text-slate-400 hover:text-rose-300 hover:border-rose-400/35 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleOpen(conv.id)}
                  aria-label={`${copy.historyPage.openConversation} - ${conv.title}`}
                  className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-300 hover:bg-sky-500 hover:text-slate-950 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4 dir-flip" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
