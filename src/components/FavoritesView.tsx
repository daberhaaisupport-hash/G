import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  Code2,
  Compass,
  FileText,
  Film,
  Image as ImageIcon,
  Languages,
  Layers,
  Lightbulb,
  Megaphone,
  MessageSquare,
  Sparkles,
  Star,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { PLATFORM_TOOLS } from '../data/platformData';
import { useFavorites } from '../hooks/useFavorites';
import { getLocalizedToolDesc, getLocalizedToolName } from '../i18n/dictionaries';
import { getRedesignCopy } from '../i18n/redesignCopy';
import { queueChatHandoff } from '../utils/chatHandoff';
import type { ConversationListItem } from '../utils/platformLogic';
import { parseJsonResponse } from '../utils/safeJson';
import { DABERHA_AGENTS_CATALOG } from './AgentsHubView';
import type { AppRoute } from './Navbar';
import { DaberhaEmptyState, DaberhaPageHeader, DaberhaToolCard } from './ui/DesignPrimitives';

interface FavoritesViewProps {
  onNavigate: (next: AppRoute) => void;
}

const TOOL_ICONS: Record<string, typeof MessageSquare> = {
  chat: MessageSquare,
  images: ImageIcon,
  video: Film,
  prompts: Sparkles,
  hardware: Wrench,
  code: Code2,
  education: BookOpen,
  content: Megaphone,
  builder: Layers,
  translator: Languages,
  writing: FileText,
  ideas: Lightbulb,
};

export function FavoritesView({ onNavigate }: FavoritesViewProps) {
  const { user, apiFetch } = useAuth();
  const { t, locale, formatDate } = useI18n();
  const copy = getRedesignCopy(locale);
  const isArabic = locale.startsWith('ar');
  const { favorites, toggleToolFavorite, toggleAgentFavorite } = useFavorites();
  const [pinnedChats, setPinnedChats] = useState<ConversationListItem[]>([]);

  useEffect(() => {
    let active = true;
    if (!user) {
      try {
        const raw = window.localStorage.getItem('dabberha_guest_chats_v3');
        const list = raw ? JSON.parse(raw) : [];
        if (Array.isArray(list)) {
          setPinnedChats(list.filter((c: ConversationListItem) => Boolean(c.isPinned)));
        }
      } catch {
        setPinnedChats([]);
      }
      return;
    }

    void (async () => {
      try {
        const res = await apiFetch('/api/ai/conversations');
        const parsed = await parseJsonResponse<{ conversations?: ConversationListItem[] }>(res);
        if (active && parsed.ok && parsed.data) {
          setPinnedChats((parsed.data.conversations || []).filter((c) => Boolean(c.isPinned)));
        }
      } catch {
        // ignore
      }
    })();

    return () => {
      active = false;
    };
  }, [apiFetch, user]);

  const starredTools = PLATFORM_TOOLS.filter((tool) => favorites.toolSlugs.includes(tool.slug));
  const starredAgents = DABERHA_AGENTS_CATALOG.filter((agent) =>
    favorites.agentIds.includes(agent.id)
  );
  const isAllEmpty =
    starredTools.length === 0 && starredAgents.length === 0 && pinnedChats.length === 0;

  return (
    <main className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-9 space-y-8">
      <DaberhaPageHeader
        eyebrow={copy.favoritesPage.eyebrow}
        title={copy.favoritesPage.title}
        subtitle={copy.favoritesPage.subtitle}
        icon={<Star className="w-5 h-5" />}
      />

      {isAllEmpty ? (
        <DaberhaEmptyState
          icon={<Star className="w-6 h-6" />}
          title={copy.favoritesPage.emptyTitle}
          description={copy.favoritesPage.emptyDesc}
          action={
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate({ page: 'discover' })}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl neon-btn-primary text-xs font-bold cursor-pointer"
              >
                <Compass className="w-4 h-4" />
                <span>{copy.favoritesPage.browseTools}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'agents' })}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl neon-btn-glass text-xs font-semibold text-slate-200 cursor-pointer"
              >
                <Bot className="w-4 h-4" />
                <span>{copy.favoritesPage.browseAgents}</span>
              </button>
            </div>
          }
        />
      ) : (
        <div className="space-y-8">
          {starredTools.length > 0 && (
            <section className="space-y-3.5">
              <h2 className="font-display text-lg font-bold text-white">
                {copy.favoritesPage.toolsSection} ({starredTools.length})
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {starredTools.map((tool) => {
                  const Icon = TOOL_ICONS[tool.slug] || Sparkles;
                  const title = getLocalizedToolName(tool.slug, t, tool.nameAr);
                  return (
                    <DaberhaToolCard
                      key={tool.slug}
                      title={title}
                      description={getLocalizedToolDesc(tool.slug, t, tool.shortDescAr)}
                      icon={<Icon className="w-5 h-5" />}
                      tint="blue"
                      isFavorite
                      favoriteAriaLabel={`${copy.favoritesPage.removeFavorite} - ${title}`}
                      onToggleFavorite={() => toggleToolFavorite(tool.slug)}
                      ctaLabel={copy.discover.openTool}
                      onOpen={() => onNavigate({ page: 'tool', slug: tool.slug })}
                    />
                  );
                })}
              </div>
            </section>
          )}

          {starredAgents.length > 0 && (
            <section className="space-y-3.5">
              <h2 className="font-display text-lg font-bold text-white">
                {copy.favoritesPage.agentsSection} ({starredAgents.length})
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {starredAgents.map((agent) => {
                  const Icon = agent.icon;
                  const title = isArabic ? agent.titleAr : agent.titleEn;
                  return (
                    <DaberhaToolCard
                      key={agent.id}
                      title={title}
                      description={isArabic ? agent.descAr : agent.descEn}
                      icon={<Icon className="w-5 h-5" />}
                      tint={agent.tint}
                      isFavorite
                      favoriteAriaLabel={`${copy.favoritesPage.removeFavorite} - ${title}`}
                      onToggleFavorite={() => toggleAgentFavorite(agent.id)}
                      ctaLabel={copy.agentsPage.openAgent}
                      onOpen={() => onNavigate({ page: 'super', section: agent.section })}
                    />
                  );
                })}
              </div>
            </section>
          )}

          {pinnedChats.length > 0 && (
            <section className="space-y-3.5">
              <h2 className="font-display text-lg font-bold text-white">
                {copy.favoritesPage.chatsSection} ({pinnedChats.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {pinnedChats.map((chat) => (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => {
                      queueChatHandoff({ conversationId: chat.id });
                      onNavigate({ page: 'tool', slug: 'chat' });
                    }}
                    className="glass-card neon-card-hover rounded-2xl p-4 flex items-center justify-between gap-3 text-start cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
                        <MessageSquare className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="font-display text-sm font-bold text-white truncate">
                          {chat.title}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {formatDate(chat.updatedAt, { month: 'short', day: 'numeric' })}
                        </div>
                      </div>
                    </div>
                    <ArrowLeft className="w-4 h-4 text-sky-300 dir-flip shrink-0" />
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </main>
  );
}
