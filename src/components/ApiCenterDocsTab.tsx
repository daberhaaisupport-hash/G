import { useState } from 'react';
import { AlertTriangle, BookOpen, Check, Copy, ShieldCheck, Terminal, Zap } from 'lucide-react';

interface ApiCenterDocsTabProps {
  lang: 'ar' | 'en';
  gatewayInfo?: {
    baseUrl: string;
    isPreviewProxy: boolean;
    isPublicReady: boolean;
  } | null;
}

type CodeLang = 'curl' | 'javascript' | 'python';

export function ApiCenterDocsTab({ lang, gatewayInfo }: ApiCenterDocsTabProps) {
  const [codeLang, setCodeLang] = useState<CodeLang>('javascript');
  const [streamExample, setStreamExample] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const isAr = lang === 'ar';
  const fallbackOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://api.daberha.ai';
  const baseUrl = (gatewayInfo?.baseUrl || fallbackOrigin).replace(/\/+$/, '');
  const isPreviewProxy =
    gatewayInfo?.isPreviewProxy ??
    /^https?:\/\/ais-(?:dev|pre)-[a-z0-9.-]+\.run\.app$/i.test(baseUrl);

  const copyCode = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  const snippets: Record<CodeLang, { standard: string; streaming: string }> = {
    curl: {
      standard: `curl -X POST "${baseUrl}/api/v1/chat/completions" \\
  -H "Authorization: Bearer YOUR_DABERHA_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "auto",
    "messages": [
      { "role": "system", "content": "أنت مساعد تسويقي محترف." },
      { "role": "user", "content": "اكتب إعلاناً تسويقياً قصيراً لمتجر إلكتروني" }
    ],
    "stream": false
  }'`,
      streaming: `curl -N -X POST "${baseUrl}/api/v1/chat/completions" \\
  -H "Authorization: Bearer YOUR_DABERHA_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "auto",
    "messages": [
      { "role": "user", "content": "اشرح الذكاء الاصطناعي في 3 نقاط" }
    ],
    "stream": true
  }'`,
    },
    javascript: {
      standard: `const response = await fetch("${baseUrl}/api/v1/chat/completions", {
  method: "POST",
  headers: {
    "Authorization": "Bearer YOUR_DABERHA_API_KEY",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    model: "auto",
    messages: [
      { role: "user", content: "اكتب إعلاناً تسويقياً قصيراً لمتجر هواتف" }
    ],
    stream: false,
  }),
});

if (!response.ok) {
  const err = await response.json();
  throw new Error(\`[\${response.status}] \${err.error?.code}: \${err.error?.message}\`);
}

const data = await response.json();
console.log("Model used:", data.model);
console.log("Latency (ms):", data.daberha?.latency_ms);
console.log("Remaining daily quota:", response.headers.get("X-RateLimit-Remaining-Daily"));
console.log("Reply:", data.choices[0].message.content);`,
      streaming: `const response = await fetch("${baseUrl}/api/v1/chat/completions", {
  method: "POST",
  headers: {
    "Authorization": "Bearer YOUR_DABERHA_API_KEY",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    model: "auto",
    messages: [
      { role: "user", content: "اكتب خطة عمل مختصرة لمشروع برمجي" }
    ],
    stream: true,
  }),
});

const reader = response.body.getReader();
const decoder = new TextDecoder("utf-8");
let buffer = "";

while (true) {
  const { value, done } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  const lines = buffer.split("\\n");
  buffer = lines.pop() || "";

  for (const line of lines) {
    if (!line.startsWith("data: ")) continue;
    const payload = line.slice(6).trim();
    if (payload === "[DONE]") break;
    const chunk = JSON.parse(payload);
    const token = chunk.choices?.[0]?.delta?.content;
    if (token) process.stdout.write(token);
  }
}`,
    },
    python: {
      standard: `import requests

url = "${baseUrl}/api/v1/chat/completions"
headers = {
    "Authorization": "Bearer YOUR_DABERHA_API_KEY",
    "Content-Type": "application/json",
}
payload = {
    "model": "auto",
    "messages": [
        {"role": "user", "content": "اكتب إعلاناً تسويقياً قصيراً لتطبيق توصيل"}
    ],
    "stream": False,
}

res = requests.post(url, headers=headers, json=payload, timeout=45)
res.raise_for_status()
data = res.json()

print("Model used:", data["model"])
print("Latency ms:", data.get("daberha", {}).get("latency_ms"))
print("Daily remaining:", res.headers.get("X-RateLimit-Remaining-Daily"))
print("Reply:", data["choices"][0]["message"]["content"])`,
      streaming: `import json
import requests

url = "${baseUrl}/api/v1/chat/completions"
headers = {
    "Authorization": "Bearer YOUR_DABERHA_API_KEY",
    "Content-Type": "application/json",
}
payload = {
    "model": "auto",
    "messages": [
        {"role": "user", "content": "اكتب 3 نصائح لتحسين أداء تطبيقات الويب"}
    ],
    "stream": True,
}

with requests.post(url, headers=headers, json=payload, stream=True, timeout=60) as res:
    res.raise_for_status()
    for raw_line in res.iter_lines(decode_unicode=True):
        if not raw_line or not raw_line.startswith("data: "):
            continue
        data_str = raw_line[6:].strip()
        if data_str == "[DONE]":
            break
        chunk = json.loads(data_str)
        delta = chunk["choices"][0]["delta"].get("content", "")
        if delta:
            print(delta, end="", flush=True)`,
    },
  };

  const usageCurl = `curl -X GET "${baseUrl}/api/v1/usage" \\
  -H "Authorization: Bearer YOUR_DABERHA_API_KEY"`;

  const modelsCurl = `curl -X GET "${baseUrl}/api/v1/models"`;

  const activeSnippet = streamExample ? snippets[codeLang].streaming : snippets[codeLang].standard;

  const errorRows = [
    {
      status: '400',
      code: 'invalid_request_error',
      ar: 'خطأ في بنية الطلب أو الحقول المرسلة (لا يُخصم من الحصة اليومية).',
      en: 'Malformed JSON or invalid messages/parameters (does NOT consume daily quota).',
    },
    {
      status: '401',
      code: 'invalid_api_key / api_key_revoked',
      ar: 'مفتاح API غير صالح أو تم إلغاؤه (لا يُخصم من الحصة اليومية).',
      en: 'Invalid, missing, or revoked API key (does NOT consume daily quota).',
    },
    {
      status: '403',
      code: 'paid_model_not_allowed / api_access_suspended',
      ar: 'طلب نموذج مدفوع محظور أو تعليق صلاحية API للحساب.',
      en: 'Paid model requested (strictly forbidden) or account API access suspended.',
    },
    {
      status: '429',
      code: 'daily_quota_exceeded / rpm_limit_exceeded',
      ar: 'انتهاء الحصة اليومية المشتركة للحساب (تُعاد عند 00:00 بتوقيت بغداد) أو تجاوز حد الطلبات في الدقيقة.',
      en: 'Shared daily account quota reached (resets 00:00 Asia/Baghdad) or RPM exceeded.',
    },
    {
      status: '503',
      code: 'no_free_model_available',
      ar: 'نفاد الحصة المجانية للمزود حالياً (لا يتم التحويل لأي نموذج مدفوع ولا يُحتسب ضمن حصتك).',
      en: 'Free upstream provider temporarily exhausted (zero paid fallback; quota refunded).',
    },
  ];

  return (
    <div className="space-y-6" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Intro & Endpoint Card */}
      <div className="rounded-2xl glass-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-cyan-400" />
            <h2 className="font-display text-lg font-bold text-white">
              {isAr ? 'توثيق DABERHA AI API الرسمي (متوافق مع OpenAI)' : 'Official DABERHA AI API Documentation (OpenAI-Compatible)'}
            </h2>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-semibold">
            {isAr ? 'مجاني 100% · $0.00 · UTF-8' : '100% Free · $0.00 · UTF-8'}
          </span>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">
          {isAr
            ? 'توفر بوابة DABERHA AI API نقطة نهاية موحدة متوافقة مع صيغة OpenAI Chat Completions للربط الفوري مع المواقع وتطبيقات الجوال والأنظمة الخلفية، مع مصادقة عبر مفتاح API وحصة يومية مشتركة لكل حساب تتجدد عند منتصف الليل بتوقيت بغداد (Asia/Baghdad).'
            : 'The DABERHA AI API Gateway provides a unified OpenAI-compatible Chat Completions endpoint for seamless integration with websites, mobile apps, and backend services. All API keys under your account share a single daily quota resetting at midnight Asia/Baghdad.'}
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl bg-slate-950/70 border border-white/10 p-3.5 space-y-1">
            <div className="text-slate-400 font-medium">{isAr ? 'نقطة المحادثة الأساسية' : 'Chat Completions Endpoint'}</div>
            <div className="font-mono text-cyan-300 break-all" dir="ltr">
              POST {baseUrl}/api/v1/chat/completions
            </div>
          </div>
          <div className="rounded-xl bg-slate-950/70 border border-white/10 p-3.5 space-y-1">
            <div className="text-slate-400 font-medium">{isAr ? 'المصادقة (Bearer Token)' : 'Authentication Header'}</div>
            <div className="font-mono text-amber-300 break-all" dir="ltr">
              Authorization: Bearer YOUR_DABERHA_API_KEY
            </div>
          </div>
          <div className="rounded-xl bg-slate-950/70 border border-white/10 p-3.5 space-y-1">
            <div className="text-slate-400 font-medium">{isAr ? 'النماذج والاستهلاك' : 'Models & Quota Endpoints'}</div>
            <div className="font-mono text-violet-300 break-all" dir="ltr">
              GET /api/v1/models · GET /api/v1/usage
            </div>
          </div>
        </div>

        {isPreviewProxy && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 p-3.5 flex items-start gap-2.5 text-xs text-amber-100 leading-relaxed">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div>
              <strong className="text-amber-200">
                {isAr
                  ? 'تنبيه نطاق المعاينة (AI Studio Preview): '
                  : 'AI Studio Preview Domain Notice: '}
              </strong>
              {isAr
                ? 'أنت تتصفح حالياً عبر نطاق معاينة خاص (ais-dev / ais-pre) محمي بصفحة Cookie Check من Google AI Studio. لكي تنجح الطلبات الخارجية من Hoppscotch أو Postman أو ReqBin أو تطبيقاتك، استخدم رابط الخدمة المنشورة العام على Cloud Run أو نطاقك المخصص واضبط المتغير PUBLIC_API_BASE_URL.'
                : 'You are viewing a private AI Studio preview host (ais-dev / ais-pre) protected by Google AI Studio Cookie Check. For external HTTP clients (Hoppscotch, Postman, ReqBin, production apps), use your published public Cloud Run URL or custom domain and set PUBLIC_API_BASE_URL.'}
            </div>
          </div>
        )}
      </div>

      {/* Step-by-Step Quickstart */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        {[
          {
            step: '01',
            titleAr: 'إنشاء مفتاح API',
            titleEn: 'Create an API Key',
            descAr: 'افتح تبويب "مفاتيح API"، سمِّ المفتاح وانسخه فوراً (يُعرض مرة واحدة فقط ولا يُحفظ في المتصفح).',
            descEn: 'Open "API Keys", give it a label, and copy it immediately (shown once only, never stored in browser storage).',
          },
          {
            step: '02',
            titleAr: 'إرسال الطلب الأول',
            titleEn: 'Send Your First Request',
            descAr: 'استخدم ترويسة Authorization: Bearer وأرسل مصفوفة messages إلى /api/v1/chat/completions.',
            descEn: 'Pass Authorization: Bearer and send a messages array to /api/v1/chat/completions.',
          },
          {
            step: '03',
            titleAr: 'اختيار النموذج أو Auto',
            titleEn: 'Choose Model or Auto',
            descAr: 'استخدم "auto" لاختيار أفضل محرك مجاني متاح أو حدّد daberha-groq-free / daberha-gemini-free.',
            descEn: 'Use "auto" for the best verified free model, or pick daberha-groq-free / daberha-gemini-free.',
          },
          {
            step: '04',
            titleAr: 'الإلغاء والتدوير الآمن',
            titleEn: 'Revoke & Rotate Safely',
            descAr: 'عند تسريب أي مفتاح، ألغِه فوراً من لوحة المفاتيح أو إعدادات الأمان وسيتوقف خلال لحظات.',
            descEn: 'If a key leaks, revoke it immediately from API Keys or Security Settings; access stops instantly.',
          },
        ].map((item) => (
          <div key={item.step} className="rounded-2xl glass-panel p-4 space-y-2">
            <span className="font-mono text-xs font-bold text-cyan-400">{item.step}</span>
            <h3 className="font-bold text-sm text-white">{isAr ? item.titleAr : item.titleEn}</h3>
            <p className="text-xs text-slate-400 leading-relaxed">{isAr ? item.descAr : item.descEn}</p>
          </div>
        ))}
      </div>

      {/* Interactive Code Playground / Examples */}
      <div className="rounded-2xl glass-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-violet-300" />
            <h3 className="font-display text-base font-bold text-white">
              {isAr ? 'أمثلة عملية جاهزة للتشغيل' : 'Runnable Production Examples'}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(['javascript', 'python', 'curl'] as CodeLang[]).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setCodeLang(l)}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition-all cursor-pointer ${
                  codeLang === l
                    ? 'neon-btn-primary text-white'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {l === 'javascript' ? 'JavaScript' : l === 'python' ? 'Python' : 'cURL'}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setStreamExample((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                streamExample
                  ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{streamExample ? 'Streaming (SSE: true)' : 'Standard (JSON)'}</span>
            </button>
          </div>
        </div>

        <div className="relative rounded-xl bg-slate-950/90 border border-white/10 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2 border-b border-white/10 bg-white/[0.02]">
            <span className="font-mono text-[11px] text-slate-400" dir="ltr">
              {codeLang.toUpperCase()} · {streamExample ? 'SSE Streaming' : 'JSON Response'}
            </span>
            <button
              type="button"
              onClick={() => void copyCode('main-example', activeSnippet)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/15 text-xs text-slate-200 cursor-pointer"
            >
              {copiedId === 'main-example' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{isAr ? 'تم النسخ' : 'Copied'}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>{isAr ? 'نسخ الكود' : 'Copy'}</span>
                </>
              )}
            </button>
          </div>
          <pre
            className="p-4 text-xs font-mono text-cyan-100 overflow-x-auto leading-relaxed"
            dir="ltr"
          >
            <code>{activeSnippet}</code>
          </pre>
        </div>

        {/* Reading Quota & Listing Models */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl bg-slate-950/80 border border-white/10 overflow-hidden">
            <div className="flex items-center justify-between px-3.5 py-2 border-b border-white/10">
              <span className="text-xs font-semibold text-slate-200">
                {isAr ? 'قراءة الحصة اليومية المتبقية' : 'Read Remaining Daily Quota'}
              </span>
              <button
                type="button"
                onClick={() => void copyCode('usage-curl', usageCurl)}
                className="text-xs text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedId === 'usage-curl' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedId === 'usage-curl' ? (isAr ? 'نُسخ' : 'Copied') : (isAr ? 'نسخ' : 'Copy')}</span>
              </button>
            </div>
            <pre className="p-3.5 text-xs font-mono text-emerald-200 overflow-x-auto" dir="ltr">
              <code>{usageCurl}</code>
            </pre>
          </div>

          <div className="rounded-xl bg-slate-950/80 border border-white/10 overflow-hidden">
            <div className="flex items-center justify-between px-3.5 py-2 border-b border-white/10">
              <span className="text-xs font-semibold text-slate-200">
                {isAr ? 'استعراض النماذج المجانية المتاحة' : 'List Available Free Models'}
              </span>
              <button
                type="button"
                onClick={() => void copyCode('models-curl', modelsCurl)}
                className="text-xs text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedId === 'models-curl' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedId === 'models-curl' ? (isAr ? 'نُسخ' : 'Copied') : (isAr ? 'نسخ' : 'Copy')}</span>
              </button>
            </div>
            <pre className="p-3.5 text-xs font-mono text-violet-200 overflow-x-auto" dir="ltr">
              <code>{modelsCurl}</code>
            </pre>
          </div>
        </div>
      </div>

      {/* Response Headers & Error Handling */}
      <div className="rounded-2xl glass-panel p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <h3 className="font-display text-base font-bold text-white">
            {isAr ? 'ترويسات الاستجابة وأكواد الأخطاء القياسية' : 'Response Headers & Standard Error Codes'}
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs" dir="ltr">
          {[
            ['X-Daberha-Model', 'Actual free model used'],
            ['X-Daberha-Latency-Ms', 'Server execution latency'],
            ['X-RateLimit-Limit-Daily', 'Shared daily account quota'],
            ['X-RateLimit-Remaining-Daily', 'Remaining requests today'],
          ].map(([hdr, desc]) => (
            <div key={hdr} className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
              <div className="font-mono text-cyan-300 font-semibold">{hdr}</div>
              <div className="text-slate-400 mt-1">{desc}</div>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>HTTP</th>
                <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>Error Code</th>
                <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>
                  {isAr ? 'الوصف وطريقة المعالجة' : 'Description & Handling'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-slate-200">
              {errorRows.map((row) => (
                <tr key={row.status}>
                  <td className="py-2.5 font-mono font-bold text-amber-300" dir="ltr">
                    {row.status}
                  </td>
                  <td className="py-2.5 font-mono text-cyan-300" dir="ltr">
                    {row.code}
                  </td>
                  <td className="py-2.5 text-slate-300">{isAr ? row.ar : row.en}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
