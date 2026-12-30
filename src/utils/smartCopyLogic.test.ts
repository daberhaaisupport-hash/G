import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectTextDirection,
  formatCodeForCopy,
  hasArabicText,
  markdownToCleanPlainText,
  markdownToRichHtml,
  normalizeCopyText,
  tableMatrixToHtml,
  tableMatrixToTsv,
} from './smartCopyLogic.ts';

test('Arabic and English text direction and NFC normalization work accurately', () => {
  const arabic = 'مرحباً بك في منصة دبّرها AI!\r\nالسطر الثاني مع علامات الترقيم.';
  assert.equal(hasArabicText(arabic), true);
  assert.equal(detectTextDirection(arabic), 'rtl');
  assert.equal(normalizeCopyText(arabic), 'مرحباً بك في منصة دبّرها AI!\nالسطر الثاني مع علامات الترقيم.');

  const english = 'Hello from DABERHA AI.\r\nSecond line cleanly formatted.';
  assert.equal(hasArabicText(english), false);
  assert.equal(detectTextDirection(english), 'ltr');
});

test('Code snippet copy preserves exact indentation, multi-line structure, and Arabic comments', () => {
  const rawCode = 'function greet(name: string) {\r\n  // تحية بالعربية\r\n  return `أهلاً ${name}`;\r\n}\r\n';
  const cleaned = formatCodeForCopy(rawCode);
  assert.equal(
    cleaned,
    'function greet(name: string) {\n  // تحية بالعربية\n  return `أهلاً ${name}`;\n}'
  );
  assert.ok(cleaned.includes('  // تحية بالعربية'), 'Leading 2-space indentation must be preserved');
});

test('Formatted answer preserves Arabic RTL rich HTML while keeping embedded code blocks LTR', () => {
  const md = [
    '## خطوات التشغيل',
    '',
    '1. ثبّت **الحزم** المطلوبة',
    '2. شغّل الأمر التالي:',
    '',
    '```ts',
    'const total = 10 + 5;',
    'console.log(total);',
    '```',
  ].join('\n');

  const html = markdownToRichHtml(md);
  assert.ok(html.includes('dir="rtl"'), 'Arabic document wrapper should be RTL');
  assert.ok(html.includes('<h2'), 'Heading should convert to semantic h2');
  assert.ok(html.includes('<ol'), 'Numbered list should convert to semantic ol');
  assert.ok(html.includes('<strong>الحزم</strong>'), 'Bold formatting must be preserved');
  assert.ok(html.includes('<pre dir="ltr"'), 'Code blocks inside Arabic answers must stay LTR');
  assert.ok(html.includes('const total = 10 + 5;'), 'Code contents must be preserved');

  const plain = markdownToCleanPlainText(md);
  assert.ok(plain.includes('خطوات التشغيل'));
  assert.ok(plain.includes('1. ثبّت الحزم المطلوبة'));
  assert.ok(plain.includes('const total = 10 + 5;'));
});

test('Tables convert cleanly to TSV (Excel/Sheets) and bordered HTML (Word/Docs) for Arabic and English', () => {
  const rows = [
    ['الأداة', 'السرعة', 'الاستخدام'],
    ['React', 'عالية', 'بناء الواجهات'],
    ['Next.js', 'ممتازة', 'تطبيقات كاملة'],
  ];

  const tsv = tableMatrixToTsv(rows);
  assert.equal(
    tsv,
    'الأداة\tالسرعة\tالاستخدام\nReact\tعالية\tبناء الواجهات\nNext.js\tممتازة\tتطبيقات كاملة'
  );

  const html = tableMatrixToHtml(rows, true);
  assert.ok(html.includes('<table dir="rtl"'), 'Arabic table should be RTL');
  assert.ok(html.includes('<thead>'), 'Table header should be wrapped in thead');
  assert.ok(html.includes('<th'), 'Header cells should use th');
  assert.ok(html.includes('<td'), 'Body cells should use td');
  assert.ok(html.includes('بناء الواجهات'), 'Arabic cell text must remain intact');

  // Markdown table inside full answer converts to both HTML table and TSV plain text
  const mdWithTable = [
    'مقارنة سريعة:',
    '',
    '| Framework | Speed | Arabic Support |',
    '| --- | --- | --- |',
    '| React | Fast | ممتاز |',
    '| Vue | Fast | ممتاز |',
  ].join('\n');

  const answerHtml = markdownToRichHtml(mdWithTable);
  assert.ok(answerHtml.includes('<table'), 'Markdown table should render to HTML table');
  const answerPlain = markdownToCleanPlainText(mdWithTable);
  assert.ok(answerPlain.includes('Framework\tSpeed\tArabic Support'));
  assert.ok(answerPlain.includes('React\tFast\tممتاز'));
});

test('HTML serialization strictly escapes untrusted HTML and rejects unsafe javascript: links', () => {
  const untrusted = '<script>alert(1)</script> [اضغط هنا](javascript:alert(1)) [موقع آمن](https://example.com)';
  const html = markdownToRichHtml(untrusted);
  assert.equal(html.includes('<script>'), false, 'Raw script tags must be escaped');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.equal(html.includes('javascript:'), false, 'Unsafe javascript: href must be blocked');
  assert.ok(html.includes('href="https://example.com"'), 'Safe https link should be kept');
});
