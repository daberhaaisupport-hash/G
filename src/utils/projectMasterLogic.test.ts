import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyAgentForPrompt,
  computeLineDiff,
  computeProjectProgress,
  extractJsonObjectSafe,
  PM_AGENTS,
  safeFilenameSlug,
  validatePublicResearchUrl,
} from './projectMasterLogic.ts';

describe('Project Master 5.0 Pure Logic', () => {
  it('defines all 9 specialized AI agents with goals, tools, and permissions', () => {
    assert.equal(PM_AGENTS.length, 9);
    const keys = new Set(PM_AGENTS.map((a) => a.key));
    for (const expected of [
      'research',
      'coding',
      'website',
      'design',
      'business',
      'content',
      'education',
      'data_analysis',
      'project_manager',
    ]) {
      assert.ok(keys.has(expected as never), `Missing agent: ${expected}`);
    }
  });

  it('routes Auto Mode prompts to the right specialized agent', () => {
    assert.equal(classifyAgentForPrompt('أريد إنشاء موقع شركة عقارات بصفحة هبوط'), 'website');
    assert.equal(classifyAgentForPrompt('Fix this TypeScript API SQL bug'), 'coding');
    assert.equal(classifyAgentForPrompt('صمم شعار ولوحة ألوان وهوية بصرية لمقهى'), 'design');
    assert.equal(classifyAgentForPrompt('دراسة جدوى وخطة عمل وتحليل المنافسين'), 'business');
    assert.equal(classifyAgentForPrompt('اكتب سكربت يوتيوب وشورتس مع هاشتاغات'), 'content');
    assert.equal(classifyAgentForPrompt('حلل جدول بيانات إكسل واستخرج مؤشرات KPI'), 'data_analysis');
    assert.equal(classifyAgentForPrompt('أعطني بحث موثق ومصادر حول الطاقة الشمسية'), 'research');
    assert.equal(classifyAgentForPrompt('نظّم جدول مراحل المشروع الجديد'), 'project_manager');
  });

  it('blocks SSRF internal/metadata URLs and allows public HTTPS URLs', () => {
    assert.equal(validatePublicResearchUrl('https://developer.mozilla.org/en-US/').ok, true);
    assert.equal(validatePublicResearchUrl('http://127.0.0.1:3000/api/health').ok, false);
    assert.equal(validatePublicResearchUrl('http://localhost:8080').ok, false);
    assert.equal(validatePublicResearchUrl('http://169.254.169.254/latest/meta-data/').ok, false);
    assert.equal(validatePublicResearchUrl('http://10.0.0.5/internal').ok, false);
    assert.equal(validatePublicResearchUrl('http://192.168.1.1/admin').ok, false);
    assert.equal(validatePublicResearchUrl('http://172.16.0.10/secret').ok, false);
    assert.equal(validatePublicResearchUrl('http://[::1]:3000/').ok, false);
    assert.equal(validatePublicResearchUrl('file:///etc/passwd').ok, false);
    assert.equal(validatePublicResearchUrl('https://user:pass@example.com').ok, false);
  });

  it('computes accurate LCS line-by-line diffs for Code Lab', () => {
    const before = 'const a = 1;\nconst b = 2;\nreturn a + b;';
    const after = 'const a = 1;\nconst b = 5;\nconst c = 10;\nreturn a + b + c;';
    const diff = computeLineDiff(before, after);
    assert.equal(diff.unchangedCount, 1);
    assert.equal(diff.removedCount, 2);
    assert.equal(diff.addedCount, 3);
    assert.equal(diff.lines[0].type, 'same');
  });

  it('extracts JSON safely from fenced LLM responses', () => {
    const raw = 'إليك النتيجة:\n```json\n{"title":"متجر ذكي","steps":[1,2]}\n```\nبالتوفيق!';
    const parsed = extractJsonObjectSafe<{ title: string; steps: number[] }>(raw);
    assert.deepEqual(parsed, { title: 'متجر ذكي', steps: [1, 2] });
  });

  it('creates ASCII-safe download filename slugs and calculates task progress', () => {
    assert.equal(safeFilenameSlug('My Awesome Store! 2026'), 'my-awesome-store-2026');
    assert.equal(safeFilenameSlug('متجر عربي', 'project-export'), 'project-export');
    assert.equal(
      computeProjectProgress([{ status: 'completed' }, { status: 'completed' }, { status: 'pending' }, { status: 'failed' }]),
      50
    );
  });
});
