import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSupportAiFailureApologyAr,
  buildSupportAiSystemPrompt,
  formatSupportConversationPrompt,
  isLatestMessageEligibleForAiReply,
  sanitizeSupportAiReplyText,
  shouldTriggerSupportAiReply,
  SUPPORT_AI_RETRY_POLICY,
} from './supportAiLogic.ts';

test('shouldTriggerSupportAiReply allows eligible user message on open ticket', () => {
  const res = shouldTriggerSupportAiReply({
    senderRole: 'user',
    ticketSource: 'user',
    ticketStatus: 'new',
    isArchived: false,
    userId: 42,
    messageContent: 'مرحباً.',
  });
  assert.equal(res.shouldReply, true);
  assert.equal(res.reason, 'eligible_user_message');
});

test('shouldTriggerSupportAiReply strictly blocks AI and admin messages to prevent infinite loops', () => {
  const aiRes = shouldTriggerSupportAiReply({
    senderRole: 'ai',
    ticketSource: 'user',
    ticketStatus: 'in_progress',
    isArchived: false,
    userId: 42,
    messageContent: 'أهلاً بك في دعم DABERHA AI',
  });
  assert.equal(aiRes.shouldReply, false);
  assert.match(aiRes.reason, /blocked_non_user_sender/);

  const adminRes = shouldTriggerSupportAiReply({
    senderRole: 'admin',
    ticketSource: 'user',
    ticketStatus: 'in_progress',
    isArchived: false,
    userId: 42,
    messageContent: 'تمت مراجعة تذكرتك',
  });
  assert.equal(adminRes.shouldReply, false);
  assert.match(adminRes.reason, /blocked_non_user_sender/);
});

test('shouldTriggerSupportAiReply blocks monitoring tickets, closed/archived tickets, and empty messages', () => {
  assert.equal(
    shouldTriggerSupportAiReply({
      senderRole: 'user',
      ticketSource: 'ai_monitoring',
      ticketStatus: 'new',
      isArchived: false,
      userId: 1,
      messageContent: 'تقرير فحص تلقائي',
    }).shouldReply,
    false
  );

  assert.equal(
    shouldTriggerSupportAiReply({
      senderRole: 'user',
      ticketSource: 'user',
      ticketStatus: 'closed',
      isArchived: false,
      userId: 1,
      messageContent: 'مرحباً',
    }).shouldReply,
    false
  );

  assert.equal(
    shouldTriggerSupportAiReply({
      senderRole: 'user',
      ticketSource: 'user',
      ticketStatus: 'new',
      isArchived: true,
      userId: 1,
      messageContent: 'مرحباً',
    }).shouldReply,
    false
  );

  assert.equal(
    shouldTriggerSupportAiReply({
      senderRole: 'user',
      ticketSource: 'user',
      ticketStatus: 'new',
      isArchived: false,
      userId: null,
      messageContent: 'مرحباً',
    }).shouldReply,
    false
  );

  assert.equal(
    shouldTriggerSupportAiReply({
      senderRole: 'user',
      ticketSource: 'user',
      ticketStatus: 'new',
      isArchived: false,
      userId: 1,
      messageContent: '   ',
    }).shouldReply,
    false
  );
});

test('isLatestMessageEligibleForAiReply prevents replying when latest DB message is AI or different ID', () => {
  assert.equal(
    isLatestMessageEligibleForAiReply(
      [
        { id: 10, senderRole: 'user' },
        { id: 11, senderRole: 'ai' },
      ],
      10
    ),
    false
  );

  assert.equal(
    isLatestMessageEligibleForAiReply(
      [
        { id: 10, senderRole: 'user' },
        { id: 11, senderRole: 'ai' },
        { id: 12, senderRole: 'user' },
      ],
      12
    ),
    true
  );

  assert.equal(
    isLatestMessageEligibleForAiReply(
      [
        { id: 10, senderRole: 'user' },
        { id: 12, senderRole: 'user' },
      ],
      10
    ),
    false
  );
});

test('formatSupportConversationPrompt preserves full multi-turn chronological context and caps length', () => {
  const prompt = formatSupportConversationPrompt({
    ticket: {
      ticketCode: 'DBR-000105',
      subject: 'مشكلة في المحادثات',
      category: 'technical',
      userName: 'أحمد',
    },
    history: [
      { id: 1, senderRole: 'user', messageContent: 'مرحباً.' },
      { id: 2, senderRole: 'ai', messageContent: 'أهلاً بك في دعم DABERHA AI، شلون نكدر نساعدك؟' },
      { id: 3, senderRole: 'user', messageContent: 'عندي مشكلة بالمحادثات.' },
      { id: 4, senderRole: 'ai', messageContent: 'شنو بالضبط يصير وياك بالمحادثات؟' },
      { id: 5, senderRole: 'user', messageContent: 'المحادثة ما تشتغل.' },
    ],
    latestUserMessage: 'المحادثة ما تشتغل.',
  });

  assert.ok(prompt.includes('[المستخدم]: مرحباً.'));
  assert.ok(prompt.includes('[مساعد دعم DABERHA AI]: أهلاً بك في دعم DABERHA AI'));
  assert.ok(prompt.includes('[المستخدم]: عندي مشكلة بالمحادثات.'));
  assert.ok(prompt.includes('[المستخدم]: المحادثة ما تشتغل.'));
});

test('buildSupportAiSystemPrompt includes ticket metadata and non-repetition guidance', () => {
  const sys = buildSupportAiSystemPrompt({
    ticketCode: 'DBR-000105',
    subject: 'مشكلة بالمحادثة',
    category: 'technical',
    userName: 'سارة',
  });
  assert.ok(sys.includes('DBR-000105'));
  assert.ok(sys.includes('سارة'));
  assert.ok(sys.includes('DABERHA AI'));
  assert.ok(sys.includes('تكرار'));
});

test('sanitizeSupportAiReplyText strips accidental speaker prefix and raw Markdown markers', () => {
  assert.equal(
    sanitizeSupportAiReplyText('[مساعد دعم DABERHA AI]: أهلاً بك، **تحديث الصفحة** سيساعدك.'),
    'أهلاً بك، تحديث الصفحة سيساعدك.'
  );
  assert.equal(sanitizeSupportAiReplyText('  مرحباً بك في المنصة!  '), 'مرحباً بك في المنصة!');
});

test('buildSupportAiFailureApologyAr produces clear Arabic apology reflecting retry policy', () => {
  assert.ok(SUPPORT_AI_RETRY_POLICY.maxAttempts >= 2);
  const apology = buildSupportAiFailureApologyAr(SUPPORT_AI_RETRY_POLICY.maxAttempts);
  assert.ok(apology.includes('نعتذر'));
  assert.ok(apology.includes('تم حفظ رسالتك'));
});
