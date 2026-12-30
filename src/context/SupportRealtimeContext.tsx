import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useAuth } from './AuthContext';
import { parseJsonResponse } from '../utils/safeJson';
import { mergeNotificationsIdempotently } from '../utils/supportLogic';

export interface SupportNotificationItem {
  id: number;
  recipientId: number;
  ticketId: number;
  ticketCode?: string | null;
  ticketSubject?: string | null;
  notificationType: string;
  titleAr: string;
  bodyAr: string;
  isRead: boolean;
  createdAt: string;
}

export interface SupportRealtimeEvent {
  event: string;
  data: unknown;
}

type RealtimeListener = (evt: SupportRealtimeEvent) => void;

interface SupportRealtimeContextValue {
  notifications: SupportNotificationItem[];
  unreadCount: number;
  connected: boolean;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (notificationId: number) => Promise<void>;
  markTicketNotificationsRead: (ticketId: number) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  subscribe: (listener: RealtimeListener) => () => void;
}

const SupportRealtimeContext = createContext<SupportRealtimeContextValue | null>(null);

export function SupportRealtimeProvider({ children }: { children: React.ReactNode }) {
  const { user, apiFetch, getAuthToken } = useAuth();
  const [notifications, setNotifications] = useState<SupportNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [connected, setConnected] = useState(false);

  const listenersRef = useRef<Set<RealtimeListener>>(new Set());

  const subscribe = useCallback((listener: RealtimeListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const dispatchEvent = useCallback((event: string, data: unknown) => {
    for (const listener of listenersRef.current) {
      try {
        listener({ event, data });
      } catch {
        // Keep other listeners unaffected
      }
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    if (!user) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    try {
      const res = await apiFetch('/api/support/notifications');
      const parsed = await parseJsonResponse<{
        notifications?: SupportNotificationItem[];
        unreadCount?: number;
      }>(res);
      if (parsed.ok && parsed.data) {
        const list = parsed.data.notifications || [];
        setNotifications(list);
        setUnreadCount(
          typeof parsed.data.unreadCount === 'number'
            ? parsed.data.unreadCount
            : list.filter((n) => !n.isRead).length
        );
      }
    } catch {
      // Transient fetch failure handled quietly
    }
  }, [apiFetch, user]);

  const markNotificationRead = useCallback(
    async (notificationId: number) => {
      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, isRead: true } : n))
      );
      try {
        const res = await apiFetch('/api/support/notifications/read', {
          method: 'PATCH',
          body: JSON.stringify({ notificationId }),
        });
        const parsed = await parseJsonResponse<{ unreadCount?: number }>(res);
        if (parsed.ok && typeof parsed.data?.unreadCount === 'number') {
          setUnreadCount(parsed.data.unreadCount);
        }
      } catch {
        void refreshNotifications();
      }
    },
    [apiFetch, refreshNotifications]
  );

  const markTicketNotificationsRead = useCallback(
    async (ticketId: number) => {
      setNotifications((prev) =>
        prev.map((n) => (n.ticketId === ticketId ? { ...n, isRead: true } : n))
      );
      try {
        const res = await apiFetch('/api/support/notifications/read', {
          method: 'PATCH',
          body: JSON.stringify({ ticketId }),
        });
        const parsed = await parseJsonResponse<{ unreadCount?: number }>(res);
        if (parsed.ok && typeof parsed.data?.unreadCount === 'number') {
          setUnreadCount(parsed.data.unreadCount);
        }
      } catch {
        void refreshNotifications();
      }
    },
    [apiFetch, refreshNotifications]
  );

  const markAllNotificationsRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
    try {
      await apiFetch('/api/support/notifications/read', {
        method: 'PATCH',
        body: JSON.stringify({ all: true }),
      });
    } catch {
      void refreshNotifications();
    }
  }, [apiFetch, refreshNotifications]);

  // Authenticated SSE stream using fetch + Bearer header (never leaks token in URL!)
  useEffect(() => {
    if (!user) {
      setNotifications([]);
      setUnreadCount(0);
      setConnected(false);
      return;
    }

    let cancelled = false;
    let retryDelayMs = 1500;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let activeController: AbortController | null = null;

    const connectStream = async () => {
      if (cancelled) return;
      const token = await getAuthToken();
      if (cancelled) return;

      activeController = new AbortController();

      try {
        const headers: Record<string, string> = {
          Accept: 'text/event-stream',
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }

        const res = await fetch('/api/support/stream', {
          method: 'GET',
          credentials: 'include',
          headers,
          signal: activeController.signal,
        });

        if (!res.ok || !res.body) {
          throw new Error(`SSE HTTP ${res.status}`);
        }

        setConnected(true);
        retryDelayMs = 1500;
        // Resync state on (re)connect so nothing was missed while offline
        void refreshNotifications();
        dispatchEvent('support:reconnected', { at: Date.now() });

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (!cancelled) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let boundaryIndex = buffer.indexOf('\n\n');
          while (boundaryIndex !== -1) {
            const rawFrame = buffer.slice(0, boundaryIndex);
            buffer = buffer.slice(boundaryIndex + 2);
            boundaryIndex = buffer.indexOf('\n\n');

            if (!rawFrame.trim() || rawFrame.startsWith(':')) continue;

            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of rawFrame.split('\n')) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }

            if (dataLines.length === 0) continue;
            try {
              const parsedData = JSON.parse(dataLines.join('\n')) as unknown;
              if (eventName === 'support:notification' && parsedData && typeof parsedData === 'object') {
                const incoming = parsedData as SupportNotificationItem;
                setNotifications((prev) => {
                  const merged = mergeNotificationsIdempotently(prev, [incoming]).slice(0, 30);
                  setUnreadCount(merged.filter((n) => !n.isRead).length);
                  return merged;
                });
              }
              dispatchEvent(eventName, parsedData);
            } catch {
              // Ignore malformed frames safely
            }
          }
        }
      } catch {
        // Handled via exponential backoff reconnect below
      } finally {
        if (!cancelled) {
          setConnected(false);
          reconnectTimer = setTimeout(() => {
            void connectStream();
          }, retryDelayMs);
          retryDelayMs = Math.min(15_000, Math.floor(retryDelayMs * 1.6));
        }
      }
    };

    void refreshNotifications();
    void connectStream();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      activeController?.abort();
      setConnected(false);
    };
  }, [dispatchEvent, getAuthToken, refreshNotifications, user]);

  return (
    <SupportRealtimeContext.Provider
      value={{
        notifications,
        unreadCount,
        connected,
        refreshNotifications,
        markNotificationRead,
        markTicketNotificationsRead,
        markAllNotificationsRead,
        subscribe,
      }}
    >
      {children}
    </SupportRealtimeContext.Provider>
  );
}

export function useSupportRealtime(): SupportRealtimeContextValue {
  const ctx = useContext(SupportRealtimeContext);
  if (!ctx) {
    throw new Error('useSupportRealtime must be used inside SupportRealtimeProvider');
  }
  return ctx;
}
