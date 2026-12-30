import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseActiveChatSession,
  parseChatHandoff,
  serializeActiveChatSession,
  serializeChatHandoff,
} from './chatHandoff';

test('serializeChatHandoff and parseChatHandoff round-trip a prompt handoff', () => {
  const now = 1_700_000_000_000;
  const raw = serializeChatHandoff({ prompt: '  اشرح لي الذكاء الاصطناعي  ', autoSend: true }, now);
  const parsed = parseChatHandoff(raw, now + 5000);
  assert.ok(parsed);
  assert.equal(parsed.prompt, 'اشرح لي الذكاء الاصطناعي');
  assert.equal(parsed.autoSend, true);
});

test('parseChatHandoff rejects expired payloads', () => {
  const now = 1_700_000_000_000;
  const raw = serializeChatHandoff({ prompt: 'test', autoSend: true }, now);
  const expired = parseChatHandoff(raw, now + 5 * 60 * 1000);
  assert.equal(expired, null);
});

test('parseChatHandoff supports newChat, returnHome, and conversationId actions', () => {
  const now = 1_700_000_000_000;
  const newChatRaw = serializeChatHandoff({ newChat: true }, now);
  assert.equal(parseChatHandoff(newChatRaw, now + 100)?.newChat, true);

  const returnHomeRaw = serializeChatHandoff({ returnHome: true }, now);
  assert.equal(parseChatHandoff(returnHomeRaw, now + 100)?.returnHome, true);

  const openRaw = serializeChatHandoff({ conversationId: 42 }, now);
  assert.equal(parseChatHandoff(openRaw, now + 100)?.conversationId, 42);
});

test('parseChatHandoff ignores empty or malformed JSON', () => {
  assert.equal(parseChatHandoff(null), null);
  assert.equal(parseChatHandoff('{broken'), null);
  const emptyRaw = serializeChatHandoff({ prompt: '   ' }, 1000);
  assert.equal(parseChatHandoff(emptyRaw, 1000), null);
});

test('serializeActiveChatSession and parseActiveChatSession persist and validate active chat sessions', () => {
  const now = 1_700_000_000_000;
  const homeRaw = serializeActiveChatSession(987654, 'home', now);
  const parsedHome = parseActiveChatSession(homeRaw, now + 60_000);
  assert.deepEqual(parsedHome, { conversationId: 987654, origin: 'home', updatedAt: now });

  const chatRaw = serializeActiveChatSession(101, 'chat', now);
  const parsedChat = parseActiveChatSession(chatRaw, now + 3600_000);
  assert.deepEqual(parsedChat, { conversationId: 101, origin: 'chat', updatedAt: now });

  // Reject expired (> 12h)
  assert.equal(parseActiveChatSession(homeRaw, now + 13 * 60 * 60 * 1000), null);

  // Reject invalid origin, malformed JSON, or non-finite id
  assert.equal(parseActiveChatSession(null), null);
  assert.equal(parseActiveChatSession('{invalid'), null);
  assert.equal(
    parseActiveChatSession(JSON.stringify({ conversationId: 12, origin: 'other', updatedAt: now }), now),
    null
  );
  assert.equal(
    parseActiveChatSession(JSON.stringify({ conversationId: '12', origin: 'home', updatedAt: now }), now),
    null
  );
});
