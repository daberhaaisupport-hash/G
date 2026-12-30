import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSafeTicketUrl,
  buildSupportReplyEmailHtml,
  canUserAccessTicket,
  canUserReplyToTicket,
  detectSupportImageMime,
  escapeHtmlForEmail,
  formatTicketCode,
  getSupportCategoryLabelAr,
  getSupportPriorityLabelAr,
  getSupportStatusLabelAr,
  mergeMessagesIdempotently,
  mergeNotificationsIdempotently,
  SUPPORT_CATEGORIES,
  validateSupportAttachment,
} from './supportLogic.ts';

// Valid 1x1 transparent PNG
const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('Support categories cover all 7 requested Arabic support types', () => {
  assert.equal(SUPPORT_CATEGORIES.length, 7);
  assert.equal(getSupportCategoryLabelAr('technical'), 'مشكلة تقنية');
  assert.equal(getSupportCategoryLabelAr('ai'), 'مشكلة في الذكاء الاصطناعي');
  assert.equal(getSupportCategoryLabelAr('content'), 'مشكلة في إنشاء المحتوى');
  assert.equal(getSupportCategoryLabelAr('account'), 'مشكلة في الحساب');
  assert.equal(getSupportCategoryLabelAr('billing'), 'مشكلة في الاشتراك أو الدفع');
  assert.equal(getSupportCategoryLabelAr('suggestion'), 'اقتراح أو طلب تطوير');
  assert.equal(getSupportCategoryLabelAr('other'), 'مشكلة أخرى');
  assert.equal(getSupportStatusLabelAr('in_progress'), 'قيد المعالجة');
  assert.equal(getSupportPriorityLabelAr('urgent'), 'عاجلة');
});

test('formatTicketCode produces deterministic DABERHA AI ticket codes', () => {
  assert.equal(formatTicketCode(1), 'DBR-10001');
  assert.equal(formatTicketCode(42), 'DBR-10042');
  assert.equal(formatTicketCode(0), 'DBR-10000');
});

test('canUserAccessTicket strictly enforces owner-or-admin RBAC', () => {
  assert.equal(canUserAccessTicket({ id: 10, role: 'user' }, { userId: 10 }), true);
  assert.equal(canUserAccessTicket({ id: 11, role: 'user' }, { userId: 10 }), false);
  assert.equal(canUserAccessTicket({ id: 99, role: 'admin' }, { userId: 10 }), true);
});

test('canUserReplyToTicket blocks closed or archived tickets clearly', () => {
  assert.equal(canUserReplyToTicket({ status: 'new', isArchived: false }).allowed, true);
  assert.equal(canUserReplyToTicket({ status: 'in_progress', isArchived: false }).allowed, true);
  assert.equal(canUserReplyToTicket({ status: 'resolved', isArchived: false }).allowed, true);
  assert.equal(canUserReplyToTicket({ status: 'closed', isArchived: false }).allowed, false);
  assert.equal(canUserReplyToTicket({ status: 'in_progress', isArchived: true }).allowed, false);
});

test('validateSupportAttachment accepts real PNG and rejects spoofed non-image bytes', () => {
  const emptyRes = validateSupportAttachment({});
  assert.equal(emptyRes.ok, true);
  if (emptyRes.ok) assert.equal(emptyRes.attachment, null);

  const validRes = validateSupportAttachment({
    dataUrl: `data:image/png;base64,${VALID_PNG_BASE64}`,
    fileName: '../screenshot <1>.png',
  });
  assert.equal(validRes.ok, true);
  if (validRes.ok && validRes.attachment) {
    assert.equal(validRes.attachment.mimeType, 'image/png');
    assert.equal(validRes.attachment.fileName.includes('<'), false);
    assert.equal(validRes.attachment.fileName.includes('/'), false);
  }

  // Spoofed HTML payload disguised as PNG
  const spoofed = Buffer.from('<html><script>alert(1)</script></html>').toString('base64');
  const spoofRes = validateSupportAttachment({
    dataUrl: `data:image/png;base64,${spoofed}`,
    fileName: 'evil.png',
  });
  assert.equal(spoofRes.ok, false);

  // Unsupported MIME
  const svgRes = validateSupportAttachment({
    dataUrl: `data:image/svg+xml;base64,${spoofed}`,
    fileName: 'evil.svg',
  });
  assert.equal(svgRes.ok, false);

  // Detect WebP magic bytes
  const webpHeader = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);
  assert.equal(detectSupportImageMime(webpHeader), 'image/webp');
});

test('Email HTML builder escapes XSS payloads, includes DABERHA AI branding, and builds safe URL', () => {
  assert.equal(escapeHtmlForEmail('<script>"&\''), '&lt;script&gt;&quot;&amp;&#39;');
  assert.equal(
    buildSafeTicketUrl('https://daberha-ai.ai.studio/', 77),
    'https://daberha-ai.ai.studio/support?ticket=77'
  );
  assert.equal(
    buildSafeTicketUrl('javascript:alert(1)', 77),
    'https://daberha-ai.ai.studio/support?ticket=77'
  );

  const html = buildSupportReplyEmailHtml({
    recipientName: '<b>أحمد</b>',
    ticketCode: 'DBR-10077',
    subject: 'مشكلة <script>x</script>',
    replyText: 'أهلاً بك\nتم حل المشكلة بنجاح.',
    ticketUrl: 'https://daberha-ai.ai.studio/support?ticket=77',
  });

  assert.equal(html.includes('DABERHA AI'), true);
  assert.equal(html.includes('DBR-10077'), true);
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('&lt;script&gt;'), true);
  assert.equal(html.includes('https://daberha-ai.ai.studio/support?ticket=77'), true);
  assert.equal(/gemini|groq|openrouter/i.test(html), false);
});

test('mergeMessagesIdempotently and mergeNotificationsIdempotently deduplicate and sort', () => {
  const mergedMsgs = mergeMessagesIdempotently(
    [
      { id: 2, text: 'second' },
      { id: 1, text: 'first' },
    ],
    [
      { id: 2, text: 'second-updated' },
      { id: 3, text: 'third' },
    ]
  );
  assert.deepEqual(
    mergedMsgs.map((m) => [m.id, m.text]),
    [
      [1, 'first'],
      [2, 'second-updated'],
      [3, 'third'],
    ]
  );

  const mergedNotifs = mergeNotificationsIdempotently(
    [{ id: 5, read: false }],
    [
      { id: 5, read: true },
      { id: 9, read: false },
    ]
  );
  assert.deepEqual(
    mergedNotifs.map((n) => [n.id, n.read]),
    [
      [9, false],
      [5, true],
    ]
  );
});
