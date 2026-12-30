/**
 * DABERHA AI — Smart Copy Experience Logic
 *
 * Pure formatting, rich-clipboard serialization (HTML + clean plain text / TSV),
 * Arabic RTL directionality handling, independent code/table copy helpers,
 * and privacy-safe explicit sharing (no unauthorized link storage).
 */

import { formatShareMessageText } from './geminiHelpers.ts';

export interface SmartCopyResult {
  ok: boolean;
  mode: 'rich-html' | 'plain-text' | 'legacy-fallback' | 'error';
  plainText: string;
  html?: string;
}

export interface SmartShareResult {
  ok: boolean;
  method: 'native-share' | 'clipboard' | 'cancelled' | 'error';
}

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const ARABIC_CHAR_GLOBAL_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g;
const LATIN_CHAR_GLOBAL_RE = /[A-Za-z]/g;

/**
 * Detects whether text contains Arabic script.
 */
export function hasArabicText(text: string): boolean {
  return ARABIC_CHAR_RE.test(text || '');
}

/**
 * Determines primary reading direction for rich HTML clipboard output.
 * Arabic-dominant or Arabic-containing prose defaults to RTL so Arabic punctuation,
 * bullets, and tables paste cleanly into Word, Google Docs, and email clients.
 */
export function detectTextDirection(text: string): 'rtl' | 'ltr' {
  if (!text) return 'rtl';
  const arabicCount = (text.match(ARABIC_CHAR_GLOBAL_RE) || []).length;
  if (arabicCount === 0) return 'ltr';
  const latinCount = (text.match(LATIN_CHAR_GLOBAL_RE) || []).length;
  return arabicCount >= Math.min(4, latinCount) || arabicCount * 2 >= latinCount ? 'rtl' : 'ltr';
}

/**
 * Normalizes newlines and Unicode composition (NFC) while preserving Arabic diacritics,
 * indentation, and structured whitespace.
 */
export function normalizeCopyText(raw: string): string {
  if (!raw) return '';
  return raw
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/\uFEFF/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Prepares code blocks for exact clipboard copying: preserves all indentation and UTF-8
 * characters while normalizing CRLF line endings and stripping only a single trailing newline.
 */
export function formatCodeForCopy(code: string): string {
  if (!code) return '';
  return code
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/\uFEFF/g, '')
    .replace(/\n$/, '');
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeSafeHref(url: string): string | null {
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return null;
}

/**
 * Parses a single GFM pipe table row into trimmed cell strings.
 */
export function parseMarkdownTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
    } else if (ch === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function isMarkdownTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  const cells = parseMarkdownTableRow(trimmed);
  if (cells.length === 0) return false;
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, url: string) => {
      const safe = sanitizeSafeHref(url);
      return safe ? `${label} (${safe})` : label;
    });
}

function renderInlineMarkdownHtml(text: string): string {
  // Protect inline code spans first so inner symbols are not altered
  const codeTokens: string[] = [];
  const withCodePlaceholders = text.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const idx = codeTokens.length;
    codeTokens.push(
      `<code dir="ltr" style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:#f1f5f9;color:#0f172a;padding:1px 5px;border-radius:4px;font-size:0.9em;">${escapeHtml(code)}</code>`
    );
    return `\u0000CODE${idx}\u0000`;
  });

  let html = escapeHtml(withCodePlaceholders);

  // Links [label](url)
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, rawUrl: string) => {
    const safe = sanitizeSafeHref(rawUrl);
    if (!safe) return label;
    return `<a href="${escapeHtml(safe)}" style="color:#0284c7;text-decoration:underline;">${label}</a>`;
  });

  // Bold, italic, strikethrough
  html = html
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/~~([^~\n]+)~~/g, '<del>$1</del>');

  // Restore inline code tokens
  html = html.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx: string) => codeTokens[Number(idx)] ?? '');
  return html;
}

/**
 * Converts a 2D table matrix into clean TSV (Tab-Separated Values) ready for Excel,
 * Google Sheets, and clean plain-text editors, preserving Arabic & English UTF-8 text.
 */
export function tableMatrixToTsv(rows: string[][]): string {
  return rows
    .filter((row) => row.length > 0)
    .map((row) =>
      row
        .map((cell) =>
          normalizeCopyText(cell)
            .replace(/\t+/g, ' ')
            .replace(/\n+/g, ' ')
        )
        .join('\t')
    )
    .join('\n');
}

/**
 * Converts a 2D table matrix into a clean, bordered HTML table suitable for Word,
 * Google Docs, Notion, and email clients with automatic RTL/LTR alignment.
 */
export function tableMatrixToHtml(rows: string[][], hasHeader = true): string {
  const cleanRows = rows.filter((row) => row.length > 0);
  if (cleanRows.length === 0) return '';

  const fullText = cleanRows.flat().join(' ');
  const dir = detectTextDirection(fullText);
  const align = dir === 'rtl' ? 'right' : 'left';

  const headerRow = hasHeader ? cleanRows[0] : null;
  const bodyRows = hasHeader ? cleanRows.slice(1) : cleanRows;

  const theadHtml = headerRow
    ? `<thead><tr>${headerRow
        .map(
          (cell) =>
            `<th style="border:1px solid #cbd5e1;background:#f1f5f9;color:#0f172a;font-weight:700;padding:8px 12px;text-align:${align};">${renderInlineMarkdownHtml(normalizeCopyText(cell))}</th>`
        )
        .join('')}</tr></thead>`
    : '';

  const tbodyHtml =
    bodyRows.length > 0
      ? `<tbody>${bodyRows
          .map(
            (row) =>
              `<tr>${row
                .map(
                  (cell) =>
                    `<td style="border:1px solid #cbd5e1;color:#1e293b;padding:8px 12px;text-align:${align};vertical-align:top;">${renderInlineMarkdownHtml(normalizeCopyText(cell))}</td>`
                )
                .join('')}</tr>`
          )
          .join('')}</tbody>`
      : '';

  return `<table dir="${dir}" style="border-collapse:collapse;width:100%;margin:12px 0;font-family:system-ui,-apple-system,'Segoe UI',Tahoma,Arial,sans-serif;font-size:14px;">${theadHtml}${tbodyHtml}</table>`;
}

/**
 * Converts Markdown (Arabic, English, mixed, code blocks, lists, headings, GFM tables)
 * into clean, readable plain text that preserves formatting when pasted into plain-text
 * apps (WhatsApp, Notepad, terminals, etc.) and turns GFM tables into clean TSV rows.
 */
export function markdownToCleanPlainText(markdown: string): string {
  const normalized = normalizeCopyText(markdown);
  if (!normalized) return '';

  const lines = normalized.split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block — keep exact code lines cleanly separated
    const fenceMatch = line.match(/^```([\w.+-]*)\s*$/);
    if (fenceMatch) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing ```
      out.push(codeLines.join('\n'));
      continue;
    }

    // Markdown table -> clean TSV block
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isMarkdownTableSeparator(lines[i + 1])
    ) {
      const tableRows: string[][] = [parseMarkdownTableRow(line).map(stripInlineMarkdown)];
      i += 2; // skip header + separator
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        tableRows.push(parseMarkdownTableRow(lines[i]).map(stripInlineMarkdown));
        i += 1;
      }
      out.push(tableMatrixToTsv(tableRows));
      continue;
    }

    // Headings
    const headingMatch = line.match(/^#{1,6}\s+(.*)$/);
    if (headingMatch) {
      out.push(stripInlineMarkdown(headingMatch[1].trim()));
      i += 1;
      continue;
    }

    // Blockquote
    const quoteMatch = line.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      out.push(`> ${stripInlineMarkdown(quoteMatch[1])}`);
      i += 1;
      continue;
    }

    // Unordered list
    const ulMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
    if (ulMatch) {
      out.push(`${ulMatch[1]}• ${stripInlineMarkdown(ulMatch[2])}`);
      i += 1;
      continue;
    }

    // Ordered list
    const olMatch = line.match(/^(\s*)(\d+)\.\s+(.*)$/);
    if (olMatch) {
      out.push(`${olMatch[1]}${olMatch[2]}. ${stripInlineMarkdown(olMatch[3])}`);
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      out.push('──────────');
      i += 1;
      continue;
    }

    out.push(stripInlineMarkdown(line));
    i += 1;
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Converts Markdown into XSS-safe, styled rich HTML for clipboard pasting into Word,
 * Google Docs, Notion, and Email while keeping Arabic RTL and code blocks LTR.
 */
export function markdownToRichHtml(markdown: string): string {
  const normalized = normalizeCopyText(markdown);
  if (!normalized) return '';

  const dir = detectTextDirection(normalized);
  const align = dir === 'rtl' ? 'right' : 'left';
  const lines = normalized.split('\n');
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code block (always LTR for clean code rendering)
    const fenceMatch = line.match(/^```([\w.+-]*)\s*$/);
    if (fenceMatch) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        `<pre dir="ltr" style="background:#0f172a;color:#f8fafc;padding:12px 14px;border-radius:8px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;line-height:1.55;text-align:left;margin:10px 0;"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`
      );
      continue;
    }

    // GFM Table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isMarkdownTableSeparator(lines[i + 1])
    ) {
      const tableRows: string[][] = [parseMarkdownTableRow(line)];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        tableRows.push(parseMarkdownTableRow(lines[i]));
        i += 1;
      }
      blocks.push(tableMatrixToHtml(tableRows, true));
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const level = Math.min(4, headingMatch[1].length);
      const sizes = ['20px', '18px', '16px', '15px'];
      blocks.push(
        `<h${level} style="font-size:${sizes[level - 1]};font-weight:700;margin:14px 0 6px;text-align:${align};">${renderInlineMarkdownHtml(headingMatch[2].trim())}</h${level}>`
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }
      const borderSide = dir === 'rtl' ? 'border-right' : 'border-left';
      blocks.push(
        `<blockquote style="margin:10px 0;padding:8px 12px;${borderSide}:3px solid #6366f1;background:#f8fafc;color:#334155;">${quoteLines.map(renderInlineMarkdownHtml).join('<br />')}</blockquote>`
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
        i += 1;
      }
      blocks.push(
        `<ul style="margin:8px 0;padding-${dir === 'rtl' ? 'right' : 'left'}:22px;">${items
          .map((item) => `<li style="margin:4px 0;">${renderInlineMarkdownHtml(item)}</li>`)
          .join('')}</ul>`
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        `<ol style="margin:8px 0;padding-${dir === 'rtl' ? 'right' : 'left'}:22px;">${items
          .map((item) => `<li style="margin:4px 0;">${renderInlineMarkdownHtml(item)}</li>`)
          .join('')}</ol>`
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      blocks.push('<hr style="border:none;border-top:1px solid #cbd5e1;margin:12px 0;" />');
      i += 1;
      continue;
    }

    // Regular paragraph (group contiguous non-special lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i]) &&
      !/^#{1,6}\s+/.test(lines[i]) &&
      !/^>\s?/.test(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isMarkdownTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push(
        `<p style="margin:0 0 10px;line-height:1.75;text-align:${align};">${paraLines.map(renderInlineMarkdownHtml).join('<br />')}</p>`
      );
    }
  }

  return `<div dir="${dir}" style="font-family:system-ui,-apple-system,'Segoe UI',Tahoma,Arial,sans-serif;font-size:15px;line-height:1.75;color:#0f172a;">${blocks.join('')}</div>`;
}

/**
 * Extracts clean text rows from a rendered DOM <table> element.
 */
export function extractTableMatrixFromElement(tableEl: HTMLTableElement | null): {
  rows: string[][];
  hasHeader: boolean;
} {
  if (!tableEl) return { rows: [], hasHeader: false };
  const hasHeader = Boolean(tableEl.querySelector('thead tr'));
  const trNodes = Array.from(tableEl.querySelectorAll('tr'));
  const rows = trNodes
    .map((tr) =>
      Array.from(tr.querySelectorAll('th, td')).map((cell) =>
        normalizeCopyText(cell.textContent || '')
      )
    )
    .filter((row) => row.length > 0);
  return { rows, hasHeader };
}

function legacyCopyTextFallback(plainText: string): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = plainText;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, plainText.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

async function writeSmartClipboard(plainText: string, html?: string): Promise<SmartCopyResult> {
  if (!plainText && !html) {
    return { ok: false, mode: 'error', plainText: '' };
  }

  // 1. Rich ClipboardItem (preserves HTML formatting for Word/Docs/Excel + clean plain text)
  if (
    html &&
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      const item = new ClipboardItem({
        'text/plain': new Blob([plainText], { type: 'text/plain;charset=utf-8' }),
        'text/html': new Blob([html], { type: 'text/html;charset=utf-8' }),
      });
      await navigator.clipboard.write([item]);
      return { ok: true, mode: 'rich-html', plainText, html };
    } catch {
      // Fall through cleanly to writeText (e.g. iframe policy or browser quirk)
    }
  }

  // 2. Standard Async Clipboard API writeText
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(plainText);
      return { ok: true, mode: 'plain-text', plainText, html };
    } catch {
      // Fall through to legacy textarea fallback
    }
  }

  // 3. Legacy execCommand fallback
  if (legacyCopyTextFallback(plainText)) {
    return { ok: true, mode: 'legacy-fallback', plainText, html };
  }

  return { ok: false, mode: 'error', plainText, html };
}

/**
 * Copies a full assistant answer preserving rich formatting (HTML for Word/Docs/Email)
 * and clean structured plain text (for WhatsApp/Notepad/etc.).
 */
export async function copyFormattedAnswer(markdown: string): Promise<SmartCopyResult> {
  const plainText = markdownToCleanPlainText(markdown);
  const html = markdownToRichHtml(markdown);
  return writeSmartClipboard(plainText, html);
}

/**
 * Copies an independent code snippet verbatim with normalized newlines and exact indentation.
 */
export async function copyCodeSnippet(code: string): Promise<SmartCopyResult> {
  const exactCode = formatCodeForCopy(code);
  return writeSmartClipboard(exactCode);
}

/**
 * Copies a table matrix with BOTH TSV plain text (Excel/Google Sheets native columns)
 * and clean bordered HTML table (Word/Google Docs).
 */
export async function copyTableMatrix(
  rows: string[][],
  hasHeader = true
): Promise<SmartCopyResult> {
  const tsv = tableMatrixToTsv(rows);
  const html = tableMatrixToHtml(rows, hasHeader);
  return writeSmartClipboard(tsv, html);
}

/**
 * Privacy-safe explicit answer sharing:
 * - Never stores private conversation data on a server or creates unauthenticated links.
 * - Uses native Web Share API when available on explicit user click; otherwise copies
 *   the formatted share text directly to the clipboard.
 */
export async function shareFormattedAnswer(
  content: string,
  modelUsed?: string | null
): Promise<SmartShareResult> {
  const shareMarkdown = formatShareMessageText(content, modelUsed);
  const sharePlain = markdownToCleanPlainText(shareMarkdown);

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function'
  ) {
    try {
      await navigator.share({
        title: 'إجابة من DABERHA AI',
        text: sharePlain,
      });
      return { ok: true, method: 'native-share' };
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return { ok: false, method: 'cancelled' };
      }
      // Fall through to formatted clipboard copy if navigator.share is disallowed in iframe
    }
  }

  const copyRes = await copyFormattedAnswer(shareMarkdown);
  return copyRes.ok
    ? { ok: true, method: 'clipboard' }
    : { ok: false, method: 'error' };
}
