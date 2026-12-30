import test from 'node:test';
import assert from 'node:assert/strict';
import { getRedesignCopy, interpolateCopy } from './redesignCopy';
import { formatBrandedModelTier } from '../design/designSystem';

test('getRedesignCopy returns complete Arabic pack for ar and regional Arabic', () => {
  const ar = getRedesignCopy('ar');
  assert.equal(ar.sidebar.home, 'الرئيسية');
  assert.equal(ar.sidebar.newChat, 'محادثة جديدة');
  assert.equal(ar.home.quickTools.length, 5);
  assert.equal(ar.home.suggestions.length, 5);
  assert.equal(ar.home.models.length, 4);
  assert.equal(ar.home.trustPillars.length, 4);

  const arIq = getRedesignCopy('ar-IQ');
  assert.equal(arIq.sidebar.home, 'الرئيسية');
});

test('getRedesignCopy returns complete English pack for en and unknown fallback codes', () => {
  const en = getRedesignCopy('en');
  assert.equal(en.sidebar.home, 'Home');
  assert.equal(en.sidebar.favorites, 'Favorites');
  assert.equal(en.home.quickTools.length, 5);

  const fallback = getRedesignCopy('haw');
  assert.equal(fallback.sidebar.home, 'Home');
});

test('getRedesignCopy merges localized overrides cleanly for world languages', () => {
  const fr = getRedesignCopy('fr');
  assert.equal(fr.sidebar.home, 'Accueil');
  assert.equal(fr.home.quickTools.length, 5);

  const tr = getRedesignCopy('tr');
  assert.equal(tr.sidebar.home, 'Ana Sayfa');
  assert.ok(tr.discover.title.length > 0);
});

test('interpolateCopy substitutes template tokens safely', () => {
  assert.equal(interpolateCopy('أهلاً بعودتك، {name}', { name: 'أحمد' }), 'أهلاً بعودتك، أحمد');
  assert.equal(interpolateCopy('{count} messages', { count: 14 }), '14 messages');
});

test('formatBrandedModelTier never leaks internal upstream vendor names', () => {
  const samples = ['groq-llama-3', 'openrouter-claude', 'gemini-2.5-flash', 'ultra-reasoning', 'pro-code'];
  for (const s of samples) {
    const res = formatBrandedModelTier(s);
    assert.ok(res.label.startsWith('DABERHA '));
    assert.equal(/groq|gemini|openrouter|openai|claude|anthropic/i.test(res.label), false);
  }
});
