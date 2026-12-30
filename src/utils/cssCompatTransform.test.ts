import test from 'node:test';
import assert from 'node:assert/strict';
import { unwrapCssLayersForLegacyBrowsers } from './cssCompatTransform';

test('unwrapCssLayersForLegacyBrowsers strips statement @layer and unwraps block @layer in order', () => {
  const input = [
    '@layer theme, base, components, utilities;',
    '@layer theme{:root{--color-sky:#38bdf8;}}',
    '@layer base{body{background:#05070e;}}',
    '@layer components;',
    '@layer utilities{.flex{display:flex}@media (min-width:640px){.sm\\:p-6{padding:1.5rem}}}',
    '.custom{color:#fff}',
  ].join('');

  const output = unwrapCssLayersForLegacyBrowsers(input);

  assert.equal(output.includes('@layer'), false, 'No @layer directives should remain');
  assert.equal(output.includes('--color-sky:#38bdf8'), true);
  assert.equal(output.includes('body{background:#05070e;}'), true);
  assert.equal(output.includes('.flex{display:flex}'), true);
  assert.equal(output.includes('@media (min-width:640px){.sm\\:p-6{padding:1.5rem}}'), true);
  assert.equal(output.includes('.custom{color:#fff}'), true);

  // Verify cascade order preserved: theme -> base -> utilities -> custom
  assert.ok(output.indexOf('--color-sky') < output.indexOf('body{background:#05070e;}'));
  assert.ok(output.indexOf('body{background:#05070e;}') < output.indexOf('.flex{display:flex}'));
  assert.ok(output.indexOf('.flex{display:flex}') < output.indexOf('.custom{color:#fff}'));
});

test('unwrapCssLayersForLegacyBrowsers preserves strings, comments, and nested braces safely', () => {
  const input =
    '/* @layer comment */@layer utilities{.quote::before{content:"@layer { not a block }";}.box{border:1px solid #fff}}';
  const output = unwrapCssLayersForLegacyBrowsers(input);

  assert.equal(output.includes('/* @layer comment */'), true);
  assert.equal(output.includes('content:"@layer { not a block }"'), true);
  assert.equal(output.includes('.box{border:1px solid #fff}'), true);
});

test('unwrapCssLayersForLegacyBrowsers leaves plain CSS without @layer untouched', () => {
  const plain = 'body{background:#06070b;color:#f1f5f9;}';
  assert.equal(unwrapCssLayersForLegacyBrowsers(plain), plain);
});
