import React, { isValidElement, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, Table2, Terminal } from 'lucide-react';
import { useBrandExperience } from '../context/BrandExperienceContext';
import {
  copyCodeSnippet,
  copyTableMatrix,
  extractTableMatrixFromElement,
} from '../utils/smartCopyLogic';

interface MarkdownRendererProps {
  content: string;
}

function extractTextFromChildren(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractTextFromChildren).join('');
  }
  if (isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractTextFromChildren(node.props.children);
  }
  return '';
}

function CodeBlock({ code, className }: { code: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const { playSound } = useBrandExperience();
  const lang = (className || '').replace(/^language-/, '') || 'code';
  const lineCount = code ? code.split('\n').length : 0;

  const handleCopy = async () => {
    const res = await copyCodeSnippet(code);
    if (res.ok) {
      setCopied(true);
      playSound('success');
      window.setTimeout(() => setCopied(false), 1800);
    } else {
      playSound('alert');
    }
  };

  return (
    <div
      className={`daberha-code-frame my-4 rounded-xl overflow-hidden transition-all ${
        copied ? 'daberha-copy-success-ring' : ''
      }`}
      dir="ltr"
    >
      <div className="h-[2px] w-full bg-gradient-to-r from-sky-400/80 via-indigo-400/70 to-violet-500/80" />
      <div className="daberha-code-header flex items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-white/10 bg-white/[0.03] text-xs text-slate-300">
        <span className="inline-flex items-center gap-2 font-mono text-sky-300 min-w-0 truncate">
          <Terminal className="w-3.5 h-3.5 text-violet-400 shrink-0" />
          <span className="font-medium truncate">{lang}</span>
          {lineCount > 1 && (
            <span className="text-[11px] text-slate-500 tabular-nums shrink-0">· {lineCount} lines</span>
          )}
        </span>
        <button
          type="button"
          data-sound-custom="true"
          data-smart-copy="code"
          onClick={() => void handleCopy()}
          aria-label="نسخ الكود"
          className={`daberha-action-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-lg border text-xs font-medium shrink-0 ${
            copied
              ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
              : 'bg-white/[0.05] hover:bg-sky-400/15 border-white/10 hover:border-sky-400/40 text-slate-200 hover:text-sky-200'
          }`}
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-emerald-400 daberha-icon-pop" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          <span>{copied ? 'تم النسخ' : 'نسخ الكود'}</span>
        </button>
      </div>
      <pre className="p-3.5 sm:p-4 overflow-x-auto text-[13px] sm:text-[13.5px] leading-relaxed text-slate-100 font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function SmartTableBlock({ children }: { children?: React.ReactNode }) {
  const tableRef = useRef<HTMLTableElement | null>(null);
  const [copied, setCopied] = useState(false);
  const { playSound } = useBrandExperience();

  const handleCopyTable = async () => {
    const { rows, hasHeader } = extractTableMatrixFromElement(tableRef.current);
    if (rows.length === 0) return;
    const res = await copyTableMatrix(rows, hasHeader);
    if (res.ok) {
      setCopied(true);
      playSound('success');
      window.setTimeout(() => setCopied(false), 1800);
    } else {
      playSound('alert');
    }
  };

  return (
    <div
      className={`my-4 rounded-xl border border-sky-400/20 bg-[#070B17]/80 shadow-[0_8px_24px_-16px_rgba(139,92,246,0.3)] overflow-hidden transition-all ${
        copied ? 'daberha-copy-success-ring' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-sky-400/15 bg-white/[0.03] text-xs">
        <span className="inline-flex items-center gap-1.5 text-sky-200/90 font-medium">
          <Table2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>جدول منسّق</span>
        </span>
        <button
          type="button"
          data-sound-custom="true"
          data-smart-copy="table"
          onClick={() => void handleCopyTable()}
          aria-label="نسخ الجدول"
          title="نسخ الجدول بالتنسيق (جاهز لـ Excel و Word)"
          className={`daberha-action-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-lg border text-xs font-medium shrink-0 ${
            copied
              ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
              : 'bg-white/[0.05] hover:bg-sky-400/15 border-white/10 hover:border-sky-400/40 text-slate-200 hover:text-sky-200'
          }`}
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-emerald-400 daberha-icon-pop" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          <span>{copied ? 'تم نسخ الجدول' : 'نسخ الجدول'}</span>
        </button>
      </div>
      <div className="overflow-x-auto">
        <table ref={tableRef} className="w-full text-sm text-right border-collapse">
          {children}
        </table>
      </div>
    </div>
  );
}

const REMARK_PLUGINS = [remarkGfm];

const MARKDOWN_COMPONENTS: React.ComponentProps<typeof ReactMarkdown>['components'] = {
  h1: ({ children }) => (
    <h1 className="font-display text-xl font-bold text-white mt-5 mb-2 pb-1.5 border-b border-sky-400/20">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="font-display text-lg font-bold text-sky-200 mt-5 mb-2">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="font-display text-base font-semibold text-violet-300 mt-4 mb-1.5">{children}</h3>
  ),
  p: ({ children }) => <p className="text-slate-200 leading-7">{children}</p>,
  ul: ({ children }) => <ul className="list-disc pr-5 space-y-1.5 text-slate-200 marker:text-sky-400">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pr-5 space-y-1.5 text-slate-200 marker:text-violet-400">{children}</ol>,
  li: ({ children }) => <li className="leading-7">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 pr-4 pl-3 py-2 rounded-lg border-r-2 border-violet-400 bg-violet-500/[0.08] text-slate-200">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-4 border-white/10" />,
  a: ({ href, children }) => {
    const safe = href && (href.startsWith('https://') || href.startsWith('http://')) ? href : '#';
    return (
      <a
        href={safe}
        target="_blank"
        rel="noopener noreferrer"
        className="text-sky-400 hover:text-sky-300 underline underline-offset-4"
      >
        {children}
      </a>
    );
  },
  table: ({ children }) => <SmartTableBlock>{children}</SmartTableBlock>,
  thead: ({ children }) => (
    <thead className="bg-gradient-to-l from-sky-500/15 via-indigo-500/10 to-violet-500/15">{children}</thead>
  ),
  tbody: ({ children }) => <tbody className="divide-y divide-white/[0.06]">{children}</tbody>,
  tr: ({ children }) => <tr className="hover:bg-white/[0.03] transition-colors">{children}</tr>,
  th: ({ children }) => (
    <th className="px-3.5 py-2.5 border-b border-sky-400/20 font-semibold text-sky-100 whitespace-nowrap">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="px-3.5 py-2.5 text-slate-200 align-top">{children}</td>
  ),
  pre: ({ children }) => {
    if (isValidElement<{ className?: string; children?: React.ReactNode }>(children)) {
      const raw = extractTextFromChildren(children.props.children).replace(/\n$/, '');
      return <CodeBlock code={raw} className={children.props.className} />;
    }
    const rawFallback = extractTextFromChildren(children).replace(/\n$/, '');
    return <CodeBlock code={rawFallback} />;
  },
  code: ({ className, children }) => {
    const raw = extractTextFromChildren(children).replace(/\n$/, '');
    const isBlock = Boolean(className) || raw.includes('\n');
    if (isBlock) {
      return <CodeBlock code={raw} className={className} />;
    }
    return (
      <code
        dir="ltr"
        className="px-1.5 py-0.5 rounded-md bg-sky-400/10 border border-sky-400/20 text-sky-300 font-mono text-[13px]"
      >
        {children}
      </code>
    );
  },
};

export const MarkdownRenderer = React.memo(function MarkdownRenderer({
  content,
}: MarkdownRendererProps) {
  return (
    <div className="prose-dabberha text-[15px] leading-7 text-slate-100 space-y-3 break-words">
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={MARKDOWN_COMPONENTS}>
        {content}
      </ReactMarkdown>
    </div>
  );
});
