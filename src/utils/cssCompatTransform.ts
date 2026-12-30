/**
 * Pure CSS Compatibility Transformer for Android TV / TV Box / Legacy Chromium (64–98)
 *
 * Tailwind CSS v4 wraps its emitted theme, base, components, and utilities inside
 * `@layer ... { ... }` blocks, which Chromium < 99 (Android TV 8/9/10/11 WebView and
 * Downloader app browsers) completely drops — causing unstyled / blank white screens.
 *
 * Because Tailwind v4 emits layers in exact cascade order (`properties`, `theme`, `base`,
 * `components`, `utilities`) followed by unlayered custom CSS, safely unwrapping `@layer`
 * blocks preserves the cascade on modern browsers while making 100% of Tailwind utilities
 * work natively on Chromium 64–98.
 */

const LEGACY_TW_VAR_DEFAULTS =
  '*,:before,:after{--tw-translate-x:0;--tw-translate-y:0;--tw-translate-z:0;--tw-border-style:solid;--tw-shadow:0 0 #0000;--tw-inset-shadow:0 0 #0000;--tw-ring-shadow:0 0 #0000;--tw-inset-ring-shadow:0 0 #0000;--tw-ring-offset-shadow:0 0 #0000;--tw-ring-offset-width:0px;--tw-ring-offset-color:#fff;}';

/**
 * Unwraps top-level and nested `@layer name { ... }` blocks and strips statement-only
 * `@layer a, b;` declarations while preserving strings, comments, and inner `@media`/`@supports` blocks.
 */
export function unwrapCssLayersForLegacyBrowsers(css: string): string {
  if (!css || !css.includes('@layer')) {
    return css;
  }

  const out: string[] = [];
  const len = css.length;
  let i = 0;
  let unwrappedAny = false;

  while (i < len) {
    // Preserve block comments verbatim
    if (css[i] === '/' && css[i + 1] === '*') {
      const endComment = css.indexOf('*/', i + 2);
      if (endComment === -1) {
        out.push(css.slice(i));
        break;
      }
      out.push(css.slice(i, endComment + 2));
      i = endComment + 2;
      continue;
    }

    // Preserve quoted strings verbatim
    if (css[i] === '"' || css[i] === "'") {
      const quote = css[i];
      let j = i + 1;
      while (j < len) {
        if (css[j] === '\\') {
          j += 2;
          continue;
        }
        if (css[j] === quote) {
          j += 1;
          break;
        }
        j += 1;
      }
      out.push(css.slice(i, j));
      i = j;
      continue;
    }

    // Detect `@layer` at-rule
    if (
      css[i] === '@' &&
      css.slice(i, i + 6).toLowerCase() === '@layer' &&
      (i + 6 >= len || /[\s{;]/.test(css[i + 6]))
    ) {
      let j = i + 6;
      // Scan until `{` or `;`
      while (j < len && css[j] !== '{' && css[j] !== ';') {
        j += 1;
      }
      if (j >= len) {
        out.push(css.slice(i));
        break;
      }

      // Statement-only `@layer a, b, c;` -> strip safely
      if (css[j] === ';') {
        unwrappedAny = true;
        i = j + 1;
        continue;
      }

      // Block `@layer name { ... }` -> locate matching closing `}`
      let depth = 1;
      let k = j + 1;
      while (k < len && depth > 0) {
        const ch = css[k];
        if (ch === '/' && css[k + 1] === '*') {
          const endComment = css.indexOf('*/', k + 2);
          k = endComment === -1 ? len : endComment + 2;
          continue;
        }
        if (ch === '"' || ch === "'") {
          const q = ch;
          k += 1;
          while (k < len) {
            if (css[k] === '\\') {
              k += 2;
              continue;
            }
            if (css[k] === q) {
              k += 1;
              break;
            }
            k += 1;
          }
          continue;
        }
        if (ch === '{') depth += 1;
        else if (ch === '}') depth -= 1;
        k += 1;
      }

      if (depth === 0) {
        const inner = css.slice(j + 1, k - 1);
        unwrappedAny = true;
        // Recursively unwrap any nested @layer inside the block
        out.push(unwrapCssLayersForLegacyBrowsers(inner));
        i = k;
        continue;
      }
    }

    out.push(css[i]);
    i += 1;
  }

  const transformed = out.join('');
  if (unwrappedAny && !transformed.includes(LEGACY_TW_VAR_DEFAULTS)) {
    return `${LEGACY_TW_VAR_DEFAULTS}${transformed}`;
  }
  return transformed;
}
