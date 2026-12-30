import test from 'node:test';
import assert from 'node:assert/strict';
import { getMessageAlignmentSpec, resolveChatViewMode } from './chatUiLayoutLogic';

test('resolveChatViewMode stays constant on /tools/chat regardless of conversation lifecycle', () => {
  const initialMode = resolveChatViewMode(false);
  const afterFirstMessage = resolveChatViewMode(false);
  const afterMultipleMessages = resolveChatViewMode(false);
  const afterNewChat = resolveChatViewMode(false);

  assert.equal(initialMode, 'chat-page');
  assert.equal(afterFirstMessage, initialMode);
  assert.equal(afterMultipleMessages, initialMode);
  assert.equal(afterNewChat, initialMode);
});

test('resolveChatViewMode stays constant on / home mode without swapping to another shell', () => {
  const initialMode = resolveChatViewMode(true);
  const afterSend = resolveChatViewMode(true);

  assert.equal(initialMode, 'home-inline');
  assert.equal(afterSend, initialMode);
});

test('getMessageAlignmentSpec aligns user messages physically LEFT and AI responses physically RIGHT', () => {
  const userSpec = getMessageAlignmentSpec('user');
  const aiSpec = getMessageAlignmentSpec('assistant');

  assert.equal(userSpec.rowDir, 'ltr');
  assert.equal(userSpec.rowJustifyClass, 'justify-start');
  assert.equal(userSpec.physicalSide, 'left');

  assert.equal(aiSpec.rowDir, 'ltr');
  assert.equal(aiSpec.rowJustifyClass, 'justify-end');
  assert.equal(aiSpec.physicalSide, 'right');
});
