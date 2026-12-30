import { useCallback, useEffect, useState } from 'react';

export interface FavoritesState {
  toolSlugs: string[];
  agentIds: string[];
}

const FAVORITES_STORAGE_KEY = 'daberha_user_favorites_v1';
const FAVORITES_SYNC_EVENT = 'daberha:favorites-updated';

function readFavorites(): FavoritesState {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return { toolSlugs: [], agentIds: [] };
    const parsed = JSON.parse(raw) as Partial<FavoritesState>;
    return {
      toolSlugs: Array.isArray(parsed.toolSlugs)
        ? parsed.toolSlugs.filter((s): s is string => typeof s === 'string')
        : [],
      agentIds: Array.isArray(parsed.agentIds)
        ? parsed.agentIds.filter((s): s is string => typeof s === 'string')
        : [],
    };
  } catch {
    return { toolSlugs: [], agentIds: [] };
  }
}

function writeFavorites(next: FavoritesState): void {
  try {
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  try {
    window.dispatchEvent(new CustomEvent(FAVORITES_SYNC_EVENT));
  } catch {
    // ignore
  }
}

export function useFavorites() {
  const [favorites, setFavorites] = useState<FavoritesState>(() => readFavorites());

  useEffect(() => {
    const sync = () => setFavorites(readFavorites());
    window.addEventListener(FAVORITES_SYNC_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(FAVORITES_SYNC_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const toggleToolFavorite = useCallback((slug: string) => {
    const current = readFavorites();
    const exists = current.toolSlugs.includes(slug);
    const next: FavoritesState = {
      ...current,
      toolSlugs: exists
        ? current.toolSlugs.filter((item) => item !== slug)
        : [slug, ...current.toolSlugs],
    };
    writeFavorites(next);
    setFavorites(next);
  }, []);

  const toggleAgentFavorite = useCallback((agentId: string) => {
    const current = readFavorites();
    const exists = current.agentIds.includes(agentId);
    const next: FavoritesState = {
      ...current,
      agentIds: exists
        ? current.agentIds.filter((item) => item !== agentId)
        : [agentId, ...current.agentIds],
    };
    writeFavorites(next);
    setFavorites(next);
  }, []);

  const isToolFavorite = useCallback(
    (slug: string) => favorites.toolSlugs.includes(slug),
    [favorites.toolSlugs]
  );

  const isAgentFavorite = useCallback(
    (agentId: string) => favorites.agentIds.includes(agentId),
    [favorites.agentIds]
  );

  return {
    favorites,
    toggleToolFavorite,
    toggleAgentFavorite,
    isToolFavorite,
    isAgentFavorite,
  };
}
