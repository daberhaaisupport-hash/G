import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileUp,
  Layers,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  Send,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { parseJsonResponse } from '../../utils/safeJson';

export interface ModalityCapabilityItem {
  modality: string;
  supported: boolean;
  engineNoteAr: string;
}

interface PendingUploadFile {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  base64Data: string;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذّر قراءة الملف.'));
    reader.readAsDataURL(file);
  });
}

export function MultimodalPanel({
  uiLang,
  modalities,
}: {
  uiLang: 'ar' | 'en';
  modalities: ModalityCapabilityItem[];
}) {
  const { apiFetch } = useAuth();
  const isEn = uiLang === 'en';

  const [files, setFiles] = useState<PendingUploadFile[]>([]);
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    analysisMarkdown: string;
    processedFiles: Array<{ fileName: string; modality: string; sizeBytes: number }>;
    engineUsed: string;
    durationMs: number;
  } | null>(null);

  const handleFileChange = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    const incoming: PendingUploadFile[] = [];
    for (const f of Array.from(fileList).slice(0, 5 - files.length)) {
      if (f.size > 12 * 1024 * 1024) {
        setErrorMsg(`حجم الملف "${f.name}" يتجاوز 12MB.`);
        continue;
      }
      const dataUrl = await readFileAsDataUrl(f);
      incoming.push({
        fileName: f.name,
        mimeType: f.type || 'application/octet-stream',
        sizeBytes: f.size,
        base64Data: dataUrl,
      });
    }
    setFiles((prev) => [...prev, ...incoming].slice(0, 5));
  };

  const handleAnalyze = async () => {
    if (files.length === 0 || loading) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch('/api/super/multimodal/analyze', {
        method: 'POST',
        body: JSON.stringify({
          prompt: prompt.trim(),
          language: uiLang,
          files: files.map((f) => ({
            fileName: f.fileName,
            mimeType: f.mimeType,
            base64Data: f.base64Data,
          })),
        }),
      });
      const parsed = await parseJsonResponse<{
        analysisMarkdown: string;
        processedFiles: Array<{ fileName: string; modality: string; sizeBytes: number }>;
        engineUsed: string;
        durationMs: number;
      }>(res, 'تعذّر تحليل الملفات.');
      if (!parsed.ok || !parsed.data) {
        setErrorMsg(parsed.errorAr || 'تعذّر تحليل الملفات.');
        return;
      }
      setResult(parsed.data);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-5">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Layers className="w-5 h-5 text-cyan-400" />
            <span>
              {isEn ? 'Multimodal File & Media Intelligence' : 'ذكاء الوسائط المتعددة وتحليل عدة ملفات معاً'}
            </span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {isEn
              ? 'Analyze up to 5 files together (PDF, DOCX, XLSX, PPTX, CSV, TXT, Images/OCR, Audio, Video) with strict pre-dispatch capability checks.'
              : 'ارفع وحلّل حتى 5 ملفات دفعة واحدة (PDF، Word، Excel، PowerPoint، CSV، صور/OCR، صوت، فيديو قصير) مع تحقق مسبق من قدرات المحرك.'}
          </p>
        </div>

        {/* Live Modality Capability Matrix */}
        {modalities.length > 0 && (
          <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
            {modalities.map((m) => (
              <div
                key={m.modality}
                title={m.engineNoteAr}
                className="rounded-lg bg-[#070C18] border border-slate-800 px-2.5 py-2 text-center"
              >
                <div className="text-[11px] font-mono font-bold text-slate-200 uppercase">
                  {m.modality}
                </div>
                <div
                  className={`text-[10px] mt-0.5 ${
                    m.supported ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {m.supported ? (isEn ? 'Active' : 'متاح') : isEn ? 'Needs Key' : 'غير مفعّل'}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* File Dropzone */}
        <label className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-700 bg-[#070C18] hover:border-cyan-400/60 p-6 cursor-pointer transition-colors">
          <FileUp className="w-6 h-6 text-cyan-400" />
          <span className="text-xs font-semibold text-slate-200">
            {isEn
              ? 'Click to select up to 5 files (PDF, DOCX, XLSX, PPTX, CSV, Images, Audio, Video)'
              : 'اختر حتى 5 ملفات للتحليل الموحد (PDF, DOCX, XLSX, PPTX, CSV, صور, صوت, فيديو)'}
          </span>
          <span className="text-[11px] text-slate-500">Max 10MB docs/images/audio · 12MB short video</span>
          <input
            type="file"
            multiple
            accept=".pdf,.docx,.xlsx,.pptx,.csv,.txt,.json,.md,image/*,audio/*,video/*"
            onChange={(e) => void handleFileChange(e.target.files)}
            className="hidden"
          />
        </label>

        {files.length > 0 && (
          <div className="space-y-2">
            {files.map((f, idx) => (
              <div
                key={`${f.fileName}-${idx}`}
                className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-[#070C18] border border-slate-800 text-xs"
              >
                <span className="text-slate-200 truncate">{f.fileName}</span>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-slate-500 tabular-nums">
                    {(f.sizeBytes / 1024).toFixed(1)} KB
                  </span>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="إزالة الملف"
                    className="text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            isEn
              ? 'What would you like to extract, compare, or summarize across these files?'
              : 'ما الذي تريد استخراجه أو مقارنته أو تلخيصه من الملفات المرفقة؟'
          }
          className="w-full rounded-lg bg-[#070C18] border border-slate-800 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/70"
        />

        <button
          type="button"
          onClick={handleAnalyze}
          disabled={loading || files.length === 0}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-sm cursor-pointer"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
          <span>{isEn ? 'Analyze Multimodal Bundle' : 'تحليل الملفات الآن'}</span>
        </button>

        {errorMsg && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {result && (
        <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 border-b border-slate-800 pb-2.5">
            <span>
              {isEn ? 'Processed Files:' : 'الملفات المعالجة:'}{' '}
              {result.processedFiles.map((f) => f.fileName).join(' · ')}
            </span>
            <span className="tabular-nums">{(result.durationMs / 1000).toFixed(1)}s</span>
          </div>
          <div className="text-sm text-slate-200 whitespace-pre-wrap leading-8">
            {result.analysisMarkdown}
          </div>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// VOICE AI PANEL (FREE BROWSER WEB SPEECH API + SERVER AI TURN + AUDIO UPLOAD)
// =========================================================================

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function VoiceAiPanel({
  uiLang,
  serverTranscriptionSupported,
}: {
  uiLang: 'ar' | 'en';
  serverTranscriptionSupported: boolean;
}) {
  const { apiFetch } = useAuth();
  const isEn = uiLang === 'en';

  const [dialect, setDialect] = useState<'ar-SA' | 'ar-IQ' | 'en-US'>(isEn ? 'en-US' : 'ar-SA');
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [pausedSpeech, setPausedSpeech] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState('');

  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const hasSpeechRecognition =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
        (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
          .webkitSpeechRecognition
    );

  const hasSpeechSynthesis = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    if (!hasSpeechSynthesis) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      setVoices(list);
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.cancel();
    };
  }, [hasSpeechSynthesis]);

  const speakText = (text: string) => {
    if (!hasSpeechSynthesis || !text.trim()) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = dialect === 'ar-IQ' ? 'ar-SA' : dialect;
    if (selectedVoiceUri) {
      const chosen = voices.find((v) => v.voiceURI === selectedVoiceUri);
      if (chosen) utter.voice = chosen;
    }
    utter.onstart = () => {
      setSpeaking(true);
      setPausedSpeech(false);
    };
    utter.onend = () => {
      setSpeaking(false);
      setPausedSpeech(false);
    };
    utter.onerror = () => {
      setSpeaking(false);
      setPausedSpeech(false);
    };
    window.speechSynthesis.speak(utter);
  };

  const handleTogglePauseSpeech = () => {
    if (!hasSpeechSynthesis) return;
    if (pausedSpeech) {
      window.speechSynthesis.resume();
      setPausedSpeech(false);
    } else {
      window.speechSynthesis.pause();
      setPausedSpeech(true);
    }
  };

  const handleStopSpeech = () => {
    if (!hasSpeechSynthesis) return;
    window.speechSynthesis.cancel();
    setSpeaking(false);
    setPausedSpeech(false);
  };

  const sendVoiceTurn = async (transcript: string) => {
    const clean = transcript.trim();
    if (!clean || sending) return;
    setSending(true);
    setErrorMsg(null);
    const nextHistory = [...messages, { role: 'user' as const, text: clean }];
    setMessages(nextHistory);
    setInputText('');

    try {
      const res = await apiFetch('/api/super/voice/turn', {
        method: 'POST',
        body: JSON.stringify({
          transcript: clean,
          dialect,
          history: nextHistory.slice(-8),
        }),
      });
      const parsed = await parseJsonResponse<{
        replyText: string;
        spokenText: string;
      }>(res, 'تعذّر توليد الرد الصوتي.');
      if (!parsed.ok || !parsed.data) {
        setErrorMsg(parsed.errorAr || 'تعذّر توليد الرد الصوتي.');
        return;
      }
      setMessages((prev) => [...prev, { role: 'assistant', text: parsed.data!.replyText }]);
      if (autoSpeak) {
        speakText(parsed.data.spokenText);
      }
    } finally {
      setSending(false);
    }
  };

  const toggleMic = () => {
    if (!hasSpeechRecognition) {
      setErrorMsg(
        isEn
          ? 'Browser SpeechRecognition is unavailable here. Type below or upload an audio file.'
          : 'الميكروفون المباشر غير مدعوم في هذا المتصفح. يمكنك الكتابة أو رفع ملف صوتي.'
      );
      return;
    }

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    setErrorMsg(null);
    const Ctor =
      (window as unknown as { SpeechRecognition?: new () => BrowserSpeechRecognition }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => BrowserSpeechRecognition })
        .webkitSpeechRecognition;
    if (!Ctor) return;

    const rec = new Ctor();
    rec.lang = dialect;
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript?.trim() || '';
      if (spoken) {
        void sendVoiceTurn(spoken);
      }
    };
    rec.onerror = (ev) => {
      setListening(false);
      if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setErrorMsg(`تعذّر التقاط الصوت (${ev.error}). تأكد من منح إذن الميكروفون.`);
      }
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleUploadAudio = async (file: File | null) => {
    if (!file) return;
    setTranscribing(true);
    setErrorMsg(null);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await apiFetch('/api/super/voice/transcribe', {
        method: 'POST',
        body: JSON.stringify({
          base64Data: dataUrl,
          mimeType: file.type || 'audio/webm',
          language: dialect === 'en-US' ? 'en' : 'ar',
        }),
      });
      const parsed = await parseJsonResponse<{ transcript: string }>(res, 'تعذّر تفريغ الصوت.');
      if (!parsed.ok || !parsed.data) {
        setErrorMsg(parsed.errorAr || 'تعذّر تفريغ الصوت.');
        return;
      }
      setInputText(parsed.data.transcript);
    } finally {
      setTranscribing(false);
    }
  };

  return (
    <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Mic className="w-5 h-5 text-cyan-400" />
            <span>{isEn ? 'DABERHA Voice AI (Live Conversation)' : 'المساعد الصوتي التفاعلي (Voice AI)'}</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {isEn
              ? 'Free live browser voice recognition & speech synthesis with Arabic, Iraqi, and English support.'
              : 'تحدث مباشرة بالميكروفون واستمع للرد الفوري مجاناً (العربية الفصحى، اللهجة العراقية، والإنجليزية) مع تحكم كامل بالتوقف والاستئناف.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={dialect}
            onChange={(e) => setDialect(e.target.value as 'ar-SA' | 'ar-IQ' | 'en-US')}
            aria-label="اللغة واللهجة الصوتية"
            className="rounded-lg bg-[#070C18] border border-slate-800 px-3 py-1.5 text-xs text-slate-200"
          >
            <option value="ar-SA">العربية الفصحى (ar-SA)</option>
            <option value="ar-IQ">العراقية العربية (ar-IQ)</option>
            <option value="en-US">English (en-US)</option>
          </select>

          {voices.length > 0 && (
            <select
              value={selectedVoiceUri}
              onChange={(e) => setSelectedVoiceUri(e.target.value)}
              aria-label="اختيار الصوت"
              className="rounded-lg bg-[#070C18] border border-slate-800 px-3 py-1.5 text-xs text-slate-200 max-w-[180px]"
            >
              <option value="">{isEn ? 'Default Voice' : 'الصوت الافتراضي'}</option>
              {voices.slice(0, 25).map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setAutoSpeak((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${
              autoSpeak
                ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-300'
                : 'border-slate-800 bg-[#070C18] text-slate-400'
            }`}
          >
            {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{autoSpeak ? (isEn ? 'Auto-Speak On' : 'نطق تلقائي') : isEn ? 'Muted' : 'صامت'}</span>
          </button>
        </div>
      </div>

      {/* Voice Controls Bar */}
      <div className="flex flex-wrap items-center gap-3 p-4 rounded-xl bg-[#070C18] border border-slate-800">
        <button
          type="button"
          onClick={toggleMic}
          className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-lg font-bold text-sm transition-colors cursor-pointer ${
            listening
              ? 'bg-rose-500 text-white'
              : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
          }`}
        >
          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          <span>
            {listening
              ? isEn
                ? 'Listening... Stop'
                : 'جاري الاستماع... إيقاف'
              : isEn
                ? 'Start Voice Mic'
                : 'تحدث بالميكروفون'}
          </span>
        </button>

        {speaking && (
          <>
            <button
              type="button"
              onClick={handleTogglePauseSpeech}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-700 bg-slate-900 text-xs text-slate-200 cursor-pointer"
            >
              {pausedSpeech ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              <span>{pausedSpeech ? (isEn ? 'Resume' : 'استئناف النطق') : isEn ? 'Pause' : 'إيقاف مؤقت'}</span>
            </button>
            <button
              type="button"
              onClick={handleStopSpeech}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-500/40 text-xs text-rose-300 cursor-pointer"
            >
              <span>{isEn ? 'Stop Audio' : 'إنهاء الصوت'}</span>
            </button>
          </>
        )}

        {serverTranscriptionSupported && (
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-800 bg-slate-900/70 hover:border-slate-700 text-xs text-slate-300 cursor-pointer ms-auto">
            {transcribing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            <span>{isEn ? 'Transcribe Audio File' : 'تفريغ ملف صوتي'}</span>
            <input
              type="file"
              accept="audio/*"
              onChange={(e) => void handleUploadAudio(e.target.files?.[0] || null)}
              className="hidden"
            />
          </label>
        )}
      </div>

      {/* Transcript & Messages */}
      <div className="min-h-[220px] max-h-[380px] overflow-y-auto space-y-3 rounded-xl bg-[#070C18] border border-slate-800 p-4">
        {messages.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-12">
            {isEn
              ? 'Press "Start Voice Mic" or type a message below to begin a live Voice AI session.'
              : 'اضغط "تحدث بالميكروفون" أو اكتب رسالتك أدناه لبدء محادثة صوتية تفاعلية مع DABERHA AI.'}
          </p>
        ) : (
          messages.map((m, idx) => (
            <div
              key={idx}
              className={`rounded-lg p-3 text-sm leading-7 ${
                m.role === 'user'
                  ? 'bg-slate-800/80 text-white ms-8'
                  : 'bg-[#0B1120] border border-slate-800 text-slate-200 me-8'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1 text-[11px] text-slate-400">
                <span>{m.role === 'user' ? (isEn ? 'You' : 'أنت') : 'DABERHA Voice AI'}</span>
                {m.role === 'assistant' && hasSpeechSynthesis && (
                  <button
                    type="button"
                    onClick={() => speakText(m.text)}
                    className="text-cyan-400 hover:text-cyan-300 cursor-pointer"
                  >
                    {isEn ? 'Play' : 'استماع'}
                  </button>
                )}
              </div>
              <div className="whitespace-pre-wrap">{m.text}</div>
            </div>
          ))
        )}
      </div>

      {/* Text input fallback */}
      <div className="flex gap-2">
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void sendVoiceTurn(inputText)}
          placeholder={isEn ? 'Type or edit transcribed speech...' : 'اكتب رسالتك أو عدّل النص المفرّغ صوتياً...'}
          className="flex-1 rounded-lg bg-[#070C18] border border-slate-800 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/70"
        />
        <button
          type="button"
          onClick={() => void sendVoiceTurn(inputText)}
          disabled={sending || !inputText.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-sm cursor-pointer"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>{isEn ? 'Send' : 'إرسال'}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
