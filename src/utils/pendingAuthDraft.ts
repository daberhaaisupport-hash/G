/**
 * DABERHA AI — Pending Auth Draft Preservation & Global Auth Trigger
 *
 * When a guest types a prompt and clicks Send/Run:
 * 1. The AI call is blocked BEFORE leaving the client (and also blocked on the server with 401).
 * 2. Their typed text & selected mode/engine/dialect are preserved in memory + sessionStorage.
 * 3. The existing AuthModal opens with the clear login prompt.
 * 4. Upon login/registration, the user stays on the exact same screen with their message restored!
 */

import { AUTH_REQUIRED_AI_MESSAGE_AR } from './modelAccessPolicy';

export interface PendingAuthDraft {
  source: string;
  text: string;
  routePath: string;
  mode?: string;
  engine?: string;
  dialect?: string;
  savedAtMs: number;
}

export interface AuthModalRequestDetail {
  mode: 'login' | 'register';
  reason?: 'ai_required' | 'manual';
  noticeAr?: string;
}

export const OPEN_AUTH_MODAL_EVENT = 'daberha:open-auth-modal';
const STORAGE_KEY = 'daberha_pending_auth_draft_v1';
const DRAFT_TTL_MS = 20 * 60 * 1000; // 20 minutes

let inMemoryDraft: PendingAuthDraft | null = null;

export function savePendingAuthDraft(
  draft: Omit<PendingAuthDraft, 'savedAtMs'>,
  nowMs: number = Date.now(),
  storage?: Pick<Storage, 'setItem'> | null
): PendingAuthDraft {
  const full: PendingAuthDraft = {
    source: draft.source.trim().slice(0, 64),
    text: draft.text.slice(0, 15000),
    routePath: draft.routePath.slice(0, 200),
    mode: draft.mode?.slice(0, 40),
    engine: draft.engine?.slice(0, 40),
    dialect: draft.dialect?.slice(0, 32),
    savedAtMs: nowMs,
  };
  inMemoryDraft = full;
  try {
    const targetStorage =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.sessionStorage
          : null;
    targetStorage?.setItem(STORAGE_KEY, JSON.stringify(full));
  } catch {
    // Ignore restricted storage environments (private browsing / strict WebView)
  }
  return full;
}

export function peekPendingAuthDraft(
  source?: string,
  nowMs: number = Date.now(),
  storage?: Pick<Storage, 'getItem' | 'removeItem'> | null
): PendingAuthDraft | null {
  let candidate: PendingAuthDraft | null = inMemoryDraft;

  if (!candidate) {
    try {
      const targetStorage =
        storage !== undefined
          ? storage
          : typeof window !== 'undefined'
            ? window.sessionStorage
            : null;
      const raw = targetStorage?.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PendingAuthDraft>;
        if (
          parsed &&
          typeof parsed.source === 'string' &&
          typeof parsed.text === 'string' &&
          typeof parsed.savedAtMs === 'number'
        ) {
          candidate = {
            source: parsed.source,
            text: parsed.text,
            routePath: typeof parsed.routePath === 'string' ? parsed.routePath : '/',
            mode: typeof parsed.mode === 'string' ? parsed.mode : undefined,
            engine: typeof parsed.engine === 'string' ? parsed.engine : undefined,
            dialect: typeof parsed.dialect === 'string' ? parsed.dialect : undefined,
            savedAtMs: parsed.savedAtMs,
          };
          inMemoryDraft = candidate;
        }
      }
    } catch {
      return null;
    }
  }

  if (!candidate) return null;
  if (nowMs - candidate.savedAtMs > DRAFT_TTL_MS) {
    clearPendingAuthDraft(storage);
    return null;
  }
  if (source && candidate.source !== source) {
    return null;
  }
  return candidate;
}

export function consumePendingAuthDraft(
  source?: string,
  nowMs: number = Date.now(),
  storage?: Pick<Storage, 'getItem' | 'removeItem'> | null
): PendingAuthDraft | null {
  const found = peekPendingAuthDraft(source, nowMs, storage);
  if (!found) return null;
  clearPendingAuthDraft(storage);
  return found;
}

export function clearPendingAuthDraft(
  storage?: Pick<Storage, 'removeItem'> | null
): void {
  inMemoryDraft = null;
  try {
    const targetStorage =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.sessionStorage
          : null;
    targetStorage?.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function requestAuthModalForAi(params?: {
  mode?: 'login' | 'register';
  noticeAr?: string;
}): void {
  if (typeof window === 'undefined') return;
  const detail: AuthModalRequestDetail = {
    mode: params?.mode || 'login',
    reason: 'ai_required',
    noticeAr: params?.noticeAr || AUTH_REQUIRED_AI_MESSAGE_AR,
  };
  window.dispatchEvent(new CustomEvent<AuthModalRequestDetail>(OPEN_AUTH_MODAL_EVENT, { detail }));
}
