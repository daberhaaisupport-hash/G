import { useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  GitCompare,
  Globe,
  Loader2,
  Search,
  ShieldAlert,
  Table2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { parseJsonResponse } from '../../utils/safeJson';

interface ExtractedTable {
  headers: string[];
  rows: string[][];
}

interface SearchResultState {
  query: string;
  searchedAtIso: string;
  liveSearchUsed: boolean;
  statusNoticeAr: string;
  summaryMarkdown: string;
  sources: Array<{ title: string; url: string; snippet?: string }>;
  durationMs: number;
}

interface InspectResultState {
  page: {
    url: string;
    title: string;
    description: string;
    publishedDate: string | null;
    fetchedAtIso: string;
    tables: ExtractedTable[];
    links: Array<{ text: string; url: string }>;
  };
  analysisMarkdown: string;
  durationMs: number;
}

interface CompareResultState {
  goal: string;
  comparedAtIso: string;
  pages: Array<{
    url: string;
    ok: boolean;
    title?: string;
    publishedDate?: string | null;
    tablesCount?: number;
    error?: string;
  }>;
  comparisonMarkdown: string;
  durationMs: number;
}

export function AiBrowserPanel({ uiLang }: { uiLang: 'ar' | 'en' }) {
  const { apiFetch } = useAuth();
  const isEn = uiLang === 'en';

  const [subTab, setSubTab] = useState<'search' | 'inspect' | 'compare'>('search');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Search state
  const [query, setQuery] = useState('');
  const [depth, setDepth] = useState<'quick' | 'deep'>('deep');
  const [searchResult, setSearchResult] = useState<SearchResultState | null>(null);

  // Inspect state
  const [targetUrl, setTargetUrl] = useState('');
  const [inspectQuestion, setInspectQuestion] = useState('');
  const [userApproved, setUserApproved] = useState(false);
  const [inspectResult, setInspectResult] = useState<InspectResultState | null>(null);

  // Compare state
  const [compareUrls, setCompareUrls] = useState(['', '', '']);
  const [compareGoal, setCompareGoal] = useState('');
  const [compareApproved, setCompareApproved] = useState(false);
  const [compareResult, setCompareResult] = useState<CompareResultState | null>(null);

  const handleSearch = async () => {
    if (!query.trim() || loading) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch('/api/super/browser/search', {
        method: 'POST',
        body: JSON.stringify({ query: query.trim(), depth, language: uiLang }),
      });
      const parsed = await parseJsonResponse<SearchResultState>(res, 'تعذّر تنفيذ البحث الحي.');
      if (!parsed.ok || !parsed.data) {
        setErrorMsg(parsed.errorAr || 'تعذّر تنفيذ البحث الحي.');
        return;
      }
      setSearchResult(parsed.data);
    } finally {
      setLoading(false);
    }
  };

  const handleInspect = async () => {
    if (!targetUrl.trim() || loading) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch('/api/super/browser/inspect', {
        method: 'POST',
        body: JSON.stringify({
          url: targetUrl.trim(),
          question: inspectQuestion.trim(),
          userApproved,
          language: uiLang,
        }),
      });
      const parsed = await parseJsonResponse<InspectResultState>(res, 'تعذّر قراءة الصفحة.');
      if (!parsed.ok || !parsed.data) {
        setErrorMsg(parsed.errorAr || 'تعذّر قراءة الصفحة.');
        return;
      }
      setInspectResult(parsed.data);
    } finally {
      setLoading(false);
    }
  };

  const handleCompare = async () => {
    const validUrls = compareUrls.map((u) => u.trim()).filter(Boolean);
    if (validUrls.length < 2 || loading) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch('/api/super/browser/compare', {
        method: 'POST',
        body: JSON.stringify({
          urls: validUrls,
          goal: compareGoal.trim(),
          userApproved: compareApproved,
          language: uiLang,
        }),
      });
      const parsed = await parseJsonResponse<CompareResultState>(res, 'تعذّر مقارنة المصادر.');
      if (!parsed.ok || !parsed.data) {
        setErrorMsg(parsed.errorAr || 'تعذّر مقارنة المصادر.');
        return;
      }
      setCompareResult(parsed.data);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Globe className="w-5 h-5 text-cyan-400" />
              <span>{isEn ? 'DABERHA AI Browser & Research' : 'متصفح الذكاء الاصطناعي والبحث الموثّق'}</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              {isEn
                ? 'Live web search, SSRF-safe page reading, HTML table extraction, and multi-source comparison with explicit approval.'
                : 'بحث ويب حي، قراءة الصفحات واستخراج الجداول والروابط والتواريخ، ومقارنة المصادر بحماية SSRF وموافقة صريحة.'}
            </p>
          </div>

          <div className="flex items-center gap-1.5 bg-[#070C18] p-1 rounded-lg border border-slate-800">
            {[
              { id: 'search' as const, label: isEn ? 'Live Search' : 'بحث الويب', icon: Search },
              { id: 'inspect' as const, label: isEn ? 'Inspect URL' : 'قراءة رابط وجداوله', icon: Table2 },
              { id: 'compare' as const, label: isEn ? 'Compare Sources' : 'مقارنة المصادر', icon: GitCompare },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSubTab(t.id);
                    setErrorMsg(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    subTab === t.id
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sub-tab 1: Search */}
        {subTab === 'search' && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleSearch()}
                placeholder={isEn ? 'Search live web topics, facts, or market trends...' : 'ابحث عن موضوع، أسعار، أخبار تقنية، أو مقارنة...'}
                className="flex-1 rounded-lg bg-[#070C18] border border-slate-800 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/70"
              />
              <select
                value={depth}
                onChange={(e) => setDepth(e.target.value as 'quick' | 'deep')}
                aria-label="عمق البحث"
                className="rounded-lg bg-[#070C18] border border-slate-800 px-3 py-2.5 text-xs text-slate-200"
              >
                <option value="deep">{isEn ? 'Deep Research' : 'بحث عميق'}</option>
                <option value="quick">{isEn ? 'Quick Search' : 'بحث سريع'}</option>
              </select>
              <button
                type="button"
                onClick={handleSearch}
                disabled={loading || query.trim().length < 2}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-sm cursor-pointer"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                <span>{isEn ? 'Search' : 'ابحث الآن'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Sub-tab 2: Inspect URL */}
        {subTab === 'inspect' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="url"
                dir="ltr"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                placeholder="https://example.com/article"
                className="rounded-lg bg-[#070C18] border border-slate-800 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/70"
              />
              <input
                type="text"
                value={inspectQuestion}
                onChange={(e) => setInspectQuestion(e.target.value)}
                placeholder={isEn ? 'Optional focus question...' : 'سؤال محدد حول الصفحة (اختياري)...'}
                className="rounded-lg bg-[#070C18] border border-slate-800 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/70"
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={userApproved}
                onChange={(e) => setUserApproved(e.target.checked)}
                className="mt-0.5 accent-cyan-500"
              />
              <span>
                {isEn
                  ? 'I explicitly approve DABERHA AI Browser to fetch and inspect this public URL.'
                  : 'أوافق صراحةً على قيام متصفح DABERHA AI بالاتصال بهذا الرابط العام وقراءة محتواه وجداوله.'}
              </span>
            </label>

            <button
              type="button"
              onClick={handleInspect}
              disabled={loading || !targetUrl.trim() || !userApproved}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-sm cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Table2 className="w-4 h-4" />}
              <span>{isEn ? 'Fetch & Extract Page' : 'قراءة الصفحة واستخراج البيانات'}</span>
            </button>
          </div>
        )}

        {/* Sub-tab 3: Compare URLs */}
        {subTab === 'compare' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {compareUrls.map((u, idx) => (
                <input
                  key={idx}
                  type="url"
                  dir="ltr"
                  value={u}
                  onChange={(e) => {
                    const next = [...compareUrls];
                    next[idx] = e.target.value;
                    setCompareUrls(next);
                  }}
                  placeholder={`https://source-${idx + 1}.com`}
                  className="rounded-lg bg-[#070C18] border border-slate-800 px-3.5 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/70"
                />
              ))}
            </div>
            <input
              type="text"
              value={compareGoal}
              onChange={(e) => setCompareGoal(e.target.value)}
              placeholder={isEn ? 'Comparison focus (prices, specs, accuracy)...' : 'معيار المقارنة (المميزات، الأسعار، الدقة)...'}
              className="w-full rounded-lg bg-[#070C18] border border-slate-800 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/70"
            />
            <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={compareApproved}
                onChange={(e) => setCompareApproved(e.target.checked)}
                className="mt-0.5 accent-cyan-500"
              />
              <span>
                {isEn
                  ? 'I explicitly approve fetching these public URLs for side-by-side comparison.'
                  : 'أوافق صراحةً على جلب الروابط العامة أعلاه لمقارنتها.'}
              </span>
            </label>
            <button
              type="button"
              onClick={handleCompare}
              disabled={loading || compareUrls.filter((u) => u.trim()).length < 2 || !compareApproved}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-sm cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitCompare className="w-4 h-4" />}
              <span>{isEn ? 'Compare Sources' : 'مقارنة المصادر الآن'}</span>
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3.5 text-xs text-rose-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Search Output */}
      {subTab === 'search' && searchResult && (
        <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 border-b border-slate-800 pb-3">
            <span>{searchResult.statusNoticeAr}</span>
            <span className="tabular-nums">{new Date(searchResult.searchedAtIso).toLocaleString()}</span>
          </div>
          <div className="text-sm text-slate-200 whitespace-pre-wrap leading-8">
            {searchResult.summaryMarkdown}
          </div>
          {searchResult.sources.length > 0 && (
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <h3 className="text-xs font-bold text-slate-300">
                {isEn ? 'Citations' : `المصادر (${searchResult.sources.length})`}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {searchResult.sources.map((s, idx) => (
                  <a
                    key={`${s.url}-${idx}`}
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#070C18] border border-slate-800 hover:border-cyan-400/50 text-xs text-cyan-300"
                  >
                    <span className="truncate">{s.title || s.url}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Inspect Output */}
      {subTab === 'inspect' && inspectResult && (
        <div className="space-y-4">
          <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-white">{inspectResult.page.title}</h3>
                <a
                  href={inspectResult.page.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  dir="ltr"
                  className="text-xs text-cyan-400 hover:underline break-all"
                >
                  {inspectResult.page.url}
                </a>
              </div>
              <div className="text-[11px] text-slate-400 tabular-nums text-end">
                <div>{isEn ? 'Published:' : 'تاريخ النشر:'} {inspectResult.page.publishedDate || '—'}</div>
                <div>{isEn ? 'Fetched:' : 'وقت الجلب:'} {new Date(inspectResult.page.fetchedAtIso).toLocaleTimeString()}</div>
              </div>
            </div>

            <div className="text-sm text-slate-200 whitespace-pre-wrap leading-8">
              {inspectResult.analysisMarkdown}
            </div>
          </div>

          {inspectResult.page.tables.length > 0 && (
            <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Table2 className="w-4 h-4 text-cyan-400" />
                <span>
                  {isEn
                    ? `Extracted Tables (${inspectResult.page.tables.length})`
                    : `الجداول المستخرجة تلقائياً (${inspectResult.page.tables.length})`}
                </span>
              </h3>
              {inspectResult.page.tables.map((tbl, tIdx) => (
                <div key={tIdx} className="overflow-x-auto rounded-lg border border-slate-800">
                  <table className="w-full text-xs text-start border-collapse">
                    <thead className="bg-slate-900 text-slate-300">
                      <tr>
                        {tbl.headers.map((h, hIdx) => (
                          <th key={hIdx} className="px-3 py-2 border-b border-slate-800 font-semibold">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 text-slate-200">
                      {tbl.rows.slice(0, 15).map((row, rIdx) => (
                        <tr key={rIdx} className="bg-[#070C18]">
                          {row.map((cell, cIdx) => (
                            <td key={cIdx} className="px-3 py-2">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Compare Output */}
      {subTab === 'compare' && compareResult && (
        <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {compareResult.pages.map((p, idx) => (
              <div
                key={`${p.url}-${idx}`}
                className="rounded-lg bg-[#070C18] border border-slate-800 p-3 text-xs space-y-1"
              >
                <div className="font-bold text-slate-100 truncate">
                  [{idx + 1}] {p.title || p.url}
                </div>
                <div className={p.ok ? 'text-emerald-400' : 'text-rose-400'}>
                  {p.ok
                    ? `${isEn ? 'Fetched' : 'تم الجلب'} · ${p.tablesCount || 0} ${isEn ? 'tables' : 'جداول'}`
                    : p.error}
                </div>
              </div>
            ))}
          </div>
          <div className="text-sm text-slate-200 whitespace-pre-wrap leading-8">
            {compareResult.comparisonMarkdown}
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-800/80 bg-[#070C18] px-4 py-3 text-[11px] text-slate-400 flex items-center gap-2">
        <ShieldAlert className="w-4 h-4 text-cyan-400 shrink-0" />
        <span>
          {isEn
            ? 'Security Guard: Private/internal IPs (localhost, 127.0.0.1, 10.x, 192.168.x, metadata endpoints) are strictly blocked on the server.'
            : 'حماية SSRF مفعّلة: يتم حظر الروابط الداخلية والشبكات الخاصة وعناوين الخادم الداخلية تلقائياً قبل أي اتصال خارجي.'}
        </span>
      </div>
    </div>
  );
}
