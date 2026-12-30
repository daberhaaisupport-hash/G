import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearPendingAuthDraft,
  consumePendingAuthDraft,
  peekPendingAuthDraft,
  savePendingAuthDraft,
} from './pendingAuthDraft';

function createMockStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

test('saves, peeks, and consumes pending auth draft cleanly across same source', () => {
  const storage = createMockStorage();
  clearPendingAuthDraft(storage);

  const now = 1_700_000_000_000;
  savePendingAuthDraft(
    {
      source: 'chat-assistant',
      text: 'اشرح لي الذكاء الاصطناعي بالتفصيل',
      routePath: '/tools/chat',
      mode: 'smart',
      engine: 'auto',
      dialect: 'iraqi',
    },
    now,
    storage
  );

  // Wrong source should not consume or match
  assert.equal(peekPendingAuthDraft('free-ai', now + 1000, storage), null);

  const peeked = peekPendingAuthDraft('chat-assistant', now + 5000, storage);
  assert.equal(peeked?.text, 'اشرح لي الذكاء الاصطناعي بالتفصيل');
  assert.equal(peeked?.routePath, '/tools/chat');

  const consumed = consumePendingAuthDraft('chat-assistant', now + 6000, storage);
  assert.equal(consumed?.text, 'اشرح لي الذكاء الاصطناعي بالتفصيل');

  // Second consume returns null
  assert.equal(consumePendingAuthDraft('chat-assistant', now + 7000, storage), null);
});

test('expires stale drafts older than 20 minutes', () => {
  const storage = createMockStorage();
  clearPendingAuthDraft(storage);

  const now = 1_700_000_000_000;
  savePendingAuthDraft(
    {
      source: 'chat-assistant',
      text: 'Old prompt',
      routePath: '/',
    },
    now,
    storage
  );

  const afterExpiry = now + 25 * 60 * 1000;
  assert.equal(peekPendingAuthDraft('chat-assistant', afterExpiry, storage), null);
});
