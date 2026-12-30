import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNonDuplicateAgentWaves,
  checkModalitySupport,
  detectSensitiveMemoryContent,
  extractStructuredWebPage,
  generateSrtSubtitles,
  getSuperAgentModeSpec,
  MULTI_AGENT_ROSTER,
  rankRelevantMemories,
  SUPER_AGENT_MODES,
  validateSandboxCodeSafety,
} from './superPlatformLogic.ts';

test('Super Agent defines all 5 required execution modes and all 8 specialized multi-agents', () => {
  const modeIds = SUPER_AGENT_MODES.map((m) => m.id);
  assert.deepEqual(modeIds, ['quick', 'smart', 'deep_research', 'professional', 'autonomous']);

  const agentIds = MULTI_AGENT_ROSTER.map((a) => a.id);
  assert.deepEqual(agentIds, [
    'planning',
    'research',
    'coding',
    'creative',
    'data',
    'review',
    'security',
    'final_judge',
  ]);
  assert.equal(getSuperAgentModeSpec('unknown').id, 'smart');
});

test('buildNonDuplicateAgentWaves prevents duplicate agent execution and separates parallel waves', () => {
  const waves = buildNonDuplicateAgentWaves({
    mode: 'professional',
    requestedAgents: ['research', 'planning', 'coding', 'coding', 'data', 'review', 'security', 'final_judge'],
    goal: 'Build a secure analytics API',
  });

  const flattened = waves.flat();
  assert.equal(flattened.length, new Set(flattened).size, 'No duplicate agents allowed');
  assert.deepEqual(waves[0], ['research', 'planning']);
  assert.deepEqual(waves[1], ['coding', 'data']);
  assert.deepEqual(waves[2], ['review', 'security']);
  assert.deepEqual(waves[3], ['final_judge']);
});

test('detectSensitiveMemoryContent blocks API keys, passwords, OTP codes, private keys, and card numbers', () => {
  assert.equal(detectSensitiveMemoryContent('مفتاحي هو gsk_1234567890abcdefghij').blocked, true);
  assert.equal(detectSensitiveMemoryContent('sk-1234567890abcdefghijklmnop').blocked, true);
  assert.equal(detectSensitiveMemoryContent('password: MySecretPassword123').blocked, true);
  assert.equal(detectSensitiveMemoryContent('رمز التحقق: 482910').blocked, true);
  assert.equal(detectSensitiveMemoryContent('-----BEGIN PRIVATE KEY-----').blocked, true);
  assert.equal(detectSensitiveMemoryContent('أفضّل الردود باللهجة العراقية وبأسلوب تقني مختصر').blocked, false);
});

test('rankRelevantMemories retrieves preferences and query-matching entries first', () => {
  const ranked = rankRelevantMemories(
    'تطوير موقع تجارة إلكترونية بلغة TypeScript',
    [
      { id: 1, title: 'وصفة طبخ', content: 'مكونات البرياني العراقي', category: 'fact', scope: 'user' },
      { id: 2, title: 'تفضيل اللغة', content: 'أفضل التطوير باستخدام TypeScript و React', category: 'preference', scope: 'user' },
      { id: 3, title: 'مشروع المتجر', content: 'موقع تجارة إلكترونية مع دفع محلي', category: 'context', scope: 'project' },
    ],
    2
  );
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].id, 2);
  assert.equal(ranked[1].id, 3);
});

test('extractStructuredWebPage parses title, published date, tables, links, and strips scripts', () => {
  const html = `<!doctype html><html><head>
    <title>تقرير الذكاء الاصطناعي 2026</title>
    <meta name="description" content="ملخص شامل للتقنيات الحديثة" />
    <meta property="article:published_time" content="2026-05-10" />
    <script>console.log("secret")</script>
  </head><body>
    <h1>النتائج</h1>
    <table>
      <tr><th>المحرك</th><th>السرعة</th></tr>
      <tr><td>DABERHA Flash</td><td>0.8s</td></tr>
    </table>
    <a href="/report">التقرير الكامل</a>
    <a href="javascript:alert(1)">خطير</a>
  </body></html>`;

  const extracted = extractStructuredWebPage(html, 'https://example.org/news', '2026-12-06T00:00:00.000Z');
  assert.equal(extracted.title, 'تقرير الذكاء الاصطناعي 2026');
  assert.equal(extracted.description, 'ملخص شامل للتقنيات الحديثة');
  assert.equal(extracted.publishedDate, '2026-05-10');
  assert.equal(extracted.tables.length, 1);
  assert.deepEqual(extracted.tables[0].headers, ['المحرك', 'السرعة']);
  assert.deepEqual(extracted.tables[0].rows, [['DABERHA Flash', '0.8s']]);
  assert.equal(extracted.links.length, 1);
  assert.equal(extracted.links[0].url, 'https://example.org/report');
  assert.equal(extracted.cleanText.includes('secret'), false);
});

test('validateSandboxCodeSafety allows pure JS logic and blocks host OS/fs/process escapes', () => {
  assert.equal(validateSandboxCodeSafety('const add = (a, b) => a + b; assert.equal(add(2, 3), 5);').safe, true);
  assert.equal(validateSandboxCodeSafety('process.env.SMTP_PASS').safe, false);
  assert.equal(validateSandboxCodeSafety("require('child_process').execSync('ls')").safe, false);
  assert.equal(validateSandboxCodeSafety("import fs from 'node:fs'").safe, false);
  assert.equal(validateSandboxCodeSafety('({}).constructor.constructor("return process")()').safe, false);
});

test('checkModalitySupport validates vision/audio/video support honestly before dispatching', () => {
  assert.equal(checkModalitySupport({ modality: 'image', hasGeminiKey: false, hasTextEngine: true }).supported, false);
  assert.equal(checkModalitySupport({ modality: 'image', hasGeminiKey: true, hasTextEngine: true }).supported, true);
  assert.equal(checkModalitySupport({ modality: 'audio', hasGeminiKey: false, hasTextEngine: true }).supported, false);
  assert.equal(checkModalitySupport({ modality: 'pdf', hasGeminiKey: false, hasTextEngine: true }).supported, true);
});

test('generateSrtSubtitles formats valid SRT cues with proper timestamps', () => {
  const srt = generateSrtSubtitles([
    { startSeconds: 0, endSeconds: 3.5, text: 'مرحباً بكم في DABERHA AI' },
    { startSeconds: 3.5, endSeconds: 7, text: 'منصة الذكاء الاصطناعي الشاملة' },
  ]);
  assert.match(srt, /^1\n00:00:00,000 --> 00:00:03,500\nمرحباً بكم في DABERHA AI/);
  assert.match(srt, /2\n00:00:03,500 --> 00:00:07,000\nمنصة الذكاء الاصطناعي الشاملة/);
});
