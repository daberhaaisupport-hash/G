import type { Response } from 'express';

export type SupportRealtimeEventName =
  | 'support:connected'
  | 'support:ticket_created'
  | 'support:ticket_updated'
  | 'support:ticket_deleted'
  | 'support:message'
  | 'support:ai_typing'
  | 'support:messages_read'
  | 'support:note'
  | 'support:notification';

interface SseClient {
  id: string;
  userId: number;
  role: string;
  res: Response;
  heartbeatTimer: NodeJS.Timeout;
}

const clients = new Map<string, SseClient>();
let clientCounter = 0;

function writeSseFrame(res: Response, event: SupportRealtimeEventName, payload: unknown): boolean {
  if (res.writableEnded || res.destroyed) return false;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

export function registerSupportSseClient(userId: number, role: string, res: Response): string {
  const clientId = `sup_${Date.now()}_${++clientCounter}`;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const heartbeatTimer = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      removeSupportSseClient(clientId);
      return;
    }
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      removeSupportSseClient(clientId);
    }
  }, 20_000);

  clients.set(clientId, {
    id: clientId,
    userId,
    role,
    res,
    heartbeatTimer,
  });

  writeSseFrame(res, 'support:connected', {
    clientId,
    userId,
    role,
    connectedAt: new Date().toISOString(),
  });

  return clientId;
}

export function removeSupportSseClient(clientId: string): void {
  const client = clients.get(clientId);
  if (!client) return;
  clearInterval(client.heartbeatTimer);
  clients.delete(clientId);
}

/**
 * Emits a real-time event ONLY to sessions belonging to a specific userId.
 */
export function emitSupportToUser(
  userId: number,
  event: SupportRealtimeEventName,
  payload: unknown
): void {
  for (const [id, client] of clients.entries()) {
    if (client.userId === userId) {
      if (!writeSseFrame(client.res, event, payload)) {
        removeSupportSseClient(id);
      }
    }
  }
}

/**
 * Emits a real-time event ONLY to authenticated admin sessions.
 * Used for admin-only updates such as internal notes and new-ticket alerts.
 */
export function emitSupportToAdmins(
  event: SupportRealtimeEventName,
  payload: unknown
): void {
  for (const [id, client] of clients.entries()) {
    if (client.role === 'admin') {
      if (!writeSseFrame(client.res, event, payload)) {
        removeSupportSseClient(id);
      }
    }
  }
}

/**
 * Emits a real-time event to the ticket owner AND all connected admins (deduplicated per client).
 * NEVER use this for internal admin notes!
 */
export function emitSupportToTicketParticipants(
  ticketOwnerUserId: number,
  event: SupportRealtimeEventName,
  payload: unknown
): void {
  for (const [id, client] of clients.entries()) {
    if (client.userId === ticketOwnerUserId || client.role === 'admin') {
      if (!writeSseFrame(client.res, event, payload)) {
        removeSupportSseClient(id);
      }
    }
  }
}
