/**
 * DABERHA AI — Pure Chat Handoff Queue & Active Session Persistence Helpers
 * Enables seamless prompt, attachment metadata, new-chat, return-home,
 * active-conversation persistence across page refresh, and History/Favorites handoffs.
 */

export interface ChatHandoffPayload {
  prompt?: string;
  autoSend?: boolean;
  newChat?: boolean;
  returnHome?: boolean;
  conversationId?: number | string;
  attachmentName?: string;
  attachmentDataUrl?: string;
  attachmentMime?: string;
  createdAt: number;
}

export interface PersistedActiveChatSession {
  conversationId: number;
  origin: 'home' | 'chat';
  updatedAt: number;
}

const HANDOFF_STORAGE_KEY = 'daberha_chat_handoff_v1';
const ACTIVE_SESSION_STORAGE_KEY = 'daberha_active_chat_session_v1';
const HANDOFF_EVENT = 'daberha:chat-handoff';
const HANDOFF_TTL_MS = 2 * 60 * 1000;
const ACTIVE_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export function serializeChatHandoff(
  payload: Omit<ChatHandoffPayload, 'createdAt'>,
  now = Date.now()
): string {
  const full: ChatHandoffPayload = {
    ...payload,
    prompt: typeof payload.prompt === 'string' ? payload.prompt.trim() : undefined,
    createdAt: now,
  };
  return JSON.stringify(full);
}

export function parseChatHandoff(raw: string | null, now = Date.now()): ChatHandoffPayload | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ChatHandoffPayload>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.createdAt !== 'number' || now - parsed.createdAt > HANDOFF_TTL_MS) {
      return null;
    }
    const hasAction =
      Boolean(parsed.prompt && parsed.prompt.trim().length > 0) ||
      Boolean(parsed.newChat) ||
      Boolean(parsed.returnHome) ||
      parsed.conversationId !== undefined ||
      Boolean(parsed.attachmentDataUrl);
    if (!hasAction) return null;
    return {
      prompt: typeof parsed.prompt === 'string' ? parsed.prompt.trim() : undefined,
      autoSend: Boolean(parsed.autoSend),
      newChat: Boolean(parsed.newChat),
      returnHome: Boolean(parsed.returnHome),
      conversationId: parsed.conversationId,
      attachmentName: typeof parsed.attachmentName === 'string' ? parsed.attachmentName : undefined,
      attachmentDataUrl:
        typeof parsed.attachmentDataUrl === 'string' ? parsed.attachmentDataUrl : undefined,
      attachmentMime: typeof parsed.attachmentMime === 'string' ? parsed.attachmentMime : undefined,
      createdAt: parsed.createdAt,
    };
  } catch {
    return null;
  }
}

export function queueChatHandoff(payload: Omit<ChatHandoffPayload, 'createdAt'>): void {
  try {
    sessionStorage.setItem(HANDOFF_STORAGE_KEY, serializeChatHandoff(payload));
  } catch {
    try {
      sessionStorage.setItem(
        HANDOFF_STORAGE_KEY,
        serializeChatHandoff({
          prompt: payload.prompt,
          autoSend: payload.autoSend,
          newChat: payload.newChat,
          returnHome: payload.returnHome,
          conversationId: payload.conversationId,
        })
      );
    } catch {
      // ignore
    }
  }
  try {
    window.dispatchEvent(new CustomEvent(HANDOFF_EVENT));
  } catch {
    // ignore
  }
}

export function consumeChatHandoff(): ChatHandoffPayload | null {
  try {
    const raw = sessionStorage.getItem(HANDOFF_STORAGE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(HANDOFF_STORAGE_KEY);
    return parseChatHandoff(raw);
  } catch {
    return null;
  }
}

export function subscribeChatHandoff(callback: () => void): () => void {
  const handler = () => callback();
  window.addEventListener(HANDOFF_EVENT, handler);
  return () => window.removeEventListener(HANDOFF_EVENT, handler);
}

export function serializeActiveChatSession(
  conversationId: number,
  origin: 'home' | 'chat',
  now = Date.now()
): string {
  const payload: PersistedActiveChatSession = { conversationId, origin, updatedAt: now };
  return JSON.stringify(payload);
}

export function parseActiveChatSession(
  raw: string | null,
  now = Date.now()
): PersistedActiveChatSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedActiveChatSession>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.conversationId !== 'number' || !Number.isFinite(parsed.conversationId)) {
      return null;
    }
    if (parsed.origin !== 'home' && parsed.origin !== 'chat') return null;
    if (typeof parsed.updatedAt !== 'number' || now - parsed.updatedAt > ACTIVE_SESSION_TTL_MS) {
      return null;
    }
    return {
      conversationId: parsed.conversationId,
      origin: parsed.origin,
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}

export function saveActiveChatSession(conversationId: number, origin: 'home' | 'chat'): void {
  try {
    sessionStorage.setItem(
      ACTIVE_SESSION_STORAGE_KEY,
      serializeActiveChatSession(conversationId, origin)
    );
  } catch {
    // ignore storage restrictions
  }
}

export function loadActiveChatSession(): PersistedActiveChatSession | null {
  try {
    return parseActiveChatSession(sessionStorage.getItem(ACTIVE_SESSION_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function clearActiveChatSession(): void {
  try {
    sessionStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
}
