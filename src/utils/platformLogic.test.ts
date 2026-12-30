import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateQuotaUsage,
  filterTools,
  getFileExtensionForLanguage,
  isSafeHttpUrl,
  MAX_UPLOAD_BYTES,
  searchHardwareDevices,
  SlidingWindowRateLimiter,
  sortAndFilterConversations,
  validateRegistrationInput,
  validateUploadedFile,
  type HardwareDeviceSpec,
  type ToolCatalogItem,
} from './platformLogic';

const sampleTools: ToolCatalogItem[] = [
  {
    slug: 'chat',
    nameAr: 'المساعد الذكي',
    shortDescAr: 'محادثة ذكية باللهجة العراقية والعربية الفصحى',
    category: 'chat',
    categoryAr: 'المحادثة',
    isMostUsed: true,
    isNew: false,
    isFeatured: true,
    keywords: ['دردشة', 'عراقي', 'chat'],
    minTier: 'free',
  },
  {
    slug: 'code',
    nameAr: 'مساعد البرمجة',
    shortDescAr: 'كتابة وإصلاح أكواد Python وKotlin',
    category: 'technical',
    categoryAr: 'التقنية والبرمجة',
    isMostUsed: true,
    isNew: false,
    isFeatured: true,
    keywords: ['برمجة', 'python', 'android'],
    minTier: 'free',
  },
];

const sampleDevices: HardwareDeviceSpec[] = [
  {
    id: 'router-1',
    category: 'أجهزة الراوتر',
    brand: 'TP-Link',
    model: 'Archer AX55',
    specsAr: 'واي فاي 6 ثنائي النطاق 3000Mbps',
    commonIssuesAr: ['تقطع الإشارة', 'سخونة الجهاز'],
  },
  {
    id: 'tv-1',
    category: 'أجهزة Android TV',
    brand: 'Xiaomi',
    model: 'TV Box S (2nd Gen)',
    specsAr: 'دقة 4K مع Google TV وذاكرة 8GB',
    commonIssuesAr: ['امتلاء الذاكرة', 'تعليق التطبيقات'],
  },
];

test('filterTools matches Arabic text, keywords, and categories', () => {
  assert.equal(filterTools(sampleTools, 'عراقي').length, 1);
  assert.equal(filterTools(sampleTools, 'python').length, 1);
  assert.equal(filterTools(sampleTools, '', 'technical')[0].slug, 'code');
  assert.equal(filterTools(sampleTools, 'غير موجود').length, 0);
});

test('searchHardwareDevices filters accurately by category and model', () => {
  assert.equal(searchHardwareDevices(sampleDevices, 'أجهزة الراوتر', '').length, 1);
  assert.equal(searchHardwareDevices(sampleDevices, 'الكل', 'xiaomi')[0].id, 'tv-1');
  assert.equal(searchHardwareDevices(sampleDevices, 'الهواتف', 'xiaomi').length, 0);
});

test('evaluateQuotaUsage enforces daily request limits correctly', () => {
  assert.deepEqual(evaluateQuotaUsage(5, 20), {
    allowed: true,
    remaining: 15,
    limit: 20,
    used: 5,
  });
  assert.deepEqual(evaluateQuotaUsage(20, 20), {
    allowed: false,
    remaining: 0,
    limit: 20,
    used: 20,
  });
  assert.deepEqual(evaluateQuotaUsage(25, 20), {
    allowed: false,
    remaining: 0,
    limit: 20,
    used: 25,
  });
});

test('validateRegistrationInput rejects weak inputs and accepts valid registrations', () => {
  assert.equal(validateRegistrationInput('أ', 'user@example.com', 'Pass1234').valid, false);
  assert.equal(validateRegistrationInput('أحمد علي', 'bad-email', 'Pass1234').valid, false);
  assert.equal(validateRegistrationInput('أحمد علي', 'user@example.com', 'short1').valid, false);
  assert.equal(validateRegistrationInput('أحمد علي', 'user@example.com', 'onlyletters').valid, false);
  assert.equal(validateRegistrationInput('أحمد علي', 'user@example.com', 'StrongPass9').valid, true);
});

test('isSafeHttpUrl blocks javascript and data protocols', () => {
  assert.equal(isSafeHttpUrl('https://example.com/avatar.png'), true);
  assert.equal(isSafeHttpUrl(''), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
});

test('validateUploadedFile enforces MIME allowlist and size cap', () => {
  assert.equal(validateUploadedFile('image/png', 1024).valid, true);
  assert.equal(validateUploadedFile('application/x-msdownload', 1024).valid, false);
  assert.equal(validateUploadedFile('image/png', MAX_UPLOAD_BYTES + 1).valid, false);
  assert.equal(validateUploadedFile('image/png', 0).valid, false);
});

test('getFileExtensionForLanguage maps stacks to clean extensions', () => {
  assert.equal(getFileExtensionForLanguage('Python'), 'py');
  assert.equal(getFileExtensionForLanguage('Kotlin'), 'kt');
  assert.equal(getFileExtensionForLanguage('SQL'), 'sql');
  assert.equal(getFileExtensionForLanguage('Unknown'), 'txt');
});

test('SlidingWindowRateLimiter blocks requests exceeding window capacity', () => {
  const limiter = new SlidingWindowRateLimiter(2, 10_000);
  assert.equal(limiter.check('ip-1', 1000).allowed, true);
  assert.equal(limiter.check('ip-1', 2000).allowed, true);
  const blocked = limiter.check('ip-1', 3000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSec, 8);
  // After window expires, requests are allowed again
  assert.equal(limiter.check('ip-1', 11_001).allowed, true);
});

test('sortAndFilterConversations prioritizes pinned important conversations and filters cleanly', () => {
  const convs = [
    { id: 1, title: 'قديمة عادية', dialect: 'iraqi', isPinned: false, updatedAt: '2026-11-28T08:00:00Z' },
    { id: 2, title: 'مهمة محفوظة', dialect: 'iraqi', isPinned: true, updatedAt: '2026-11-28T09:00:00Z' },
    { id: 3, title: 'أحدث عادية', dialect: 'msa', isPinned: false, updatedAt: '2026-11-28T10:00:00Z' },
  ];
  const allSorted = sortAndFilterConversations(convs, 'all');
  assert.deepEqual(
    allSorted.map((c) => c.id),
    [2, 3, 1]
  );
  const pinnedOnly = sortAndFilterConversations(convs, 'pinned');
  assert.deepEqual(
    pinnedOnly.map((c) => c.id),
    [2]
  );
});
