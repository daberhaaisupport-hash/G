import React, { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Loader2,
  RefreshCw,
  RotateCw,
  Square,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAbortableTask } from '../../hooks/useAbortableTask';
import { requireJsonResponse } from '../../utils/safeJson';
import { MarkdownRenderer } from '../MarkdownRenderer';

interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

interface FlashcardItem {
  front: string;
  back: string;
}

const EDU_SERVICES = [
  { id: 'lesson', label: 'شرح درس' },
  { id: 'solve', label: 'حل سؤال' },
  { id: 'math', label: 'مسألة رياضية' },
  { id: 'summary', label: 'تلخيص كتاب' },
  { id: 'quiz', label: 'اختبار MCQ تفاعلي' },
  { id: 'flashcards', label: 'بطاقات مراجعة' },
  { id: 'language', label: 'تعلم اللغات' },
  { id: 'schedule', label: 'جدول دراسي' },
] as const;

const LEVELS = [
  'المرحلة الابتدائية',
  'المرحلة المتوسطة',
  'المرحلة الإعدادية / السادس الإعدادي',
  'المرحلة الجامعية',
  'تعلم ذاتي ومهني',
];

export function EducationAssistantView() {
  const { apiFetch, refreshProfile } = useAuth();
  const [service, setService] = useState<(typeof EDU_SERVICES)[number]['id']>('lesson');
  const [level, setLevel] = useState(LEVELS[2]);
  const [topic, setTopic] = useState('');
  const task = useAbortableTask(38_000);

  const [markdownResult, setMarkdownResult] = useState<string | null>(null);
  const [quizData, setQuizData] = useState<{ titleAr: string; questions: QuizQuestion[] } | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [flashcards, setFlashcards] = useState<{ titleAr: string; cards: FlashcardItem[] } | null>(null);
  const [flipped, setFlipped] = useState<Record<number, boolean>>({});

  const executeEducation = async () => {
    if (topic.trim().length < 3) {
      task.setError('يرجى كتابة موضوع الدرس أو السؤال.');
      return;
    }
    setMarkdownResult(null);
    setQuizData(null);
    setFlashcards(null);
    setAnswers({});
    setFlipped({});

    await task.run(async (signal) => {
      const res = await apiFetch('/api/ai/education', {
        method: 'POST',
        signal,
        body: JSON.stringify({ service, level, topic: topic.trim() }),
      });
      const data = await requireJsonResponse<{
        mode?: string;
        quiz?: { titleAr: string; questions: QuizQuestion[] };
        flashcards?: { titleAr: string; cards: FlashcardItem[] };
        content?: string;
      }>(res, 'تعذّر تنفيذ الطلب التعليمي.');

      if (data.mode === 'quiz' && data.quiz) {
        setQuizData(data.quiz);
      } else if (data.mode === 'flashcards' && data.flashcards) {
        setFlashcards(data.flashcards);
      } else {
        setMarkdownResult(data.content || '');
      }
      void refreshProfile();
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeEducation();
  };

  const quizScore = quizData
    ? quizData.questions.reduce((acc, q, i) => (answers[i] === q.correctIndex ? acc + 1 : acc), 0)
    : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 rounded-2xl bg-[#0D1018] border border-white/10 p-5 space-y-4 h-fit"
      >
        <div>
          <span className="block text-xs font-medium text-slate-300 mb-2">الخدمة التعليمية</span>
          <div className="grid grid-cols-2 gap-1.5">
            {EDU_SERVICES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setService(item.id)}
                className={`px-3 py-2 rounded-lg text-xs text-right border transition-colors ${
                  service === item.id
                    ? 'bg-sky-400/15 border-sky-400/40 text-sky-200 font-semibold'
                    : 'bg-[#07090F] border-white/[0.08] text-slate-400 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="edu-level" className="block text-xs font-medium text-slate-300 mb-1.5">
            المستوى الدراسي
          </label>
          <select
            id="edu-level"
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
          >
            {LEVELS.map((lv) => (
              <option key={lv} value={lv}>
                {lv}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="edu-topic" className="block text-xs font-medium text-slate-300 mb-1.5">
            موضوع الدرس أو السؤال أو النص
          </label>
          <textarea
            id="edu-topic"
            rows={5}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="مثال: اشرح قانون أوم مع مثال حسابي، أو أنشئ اختباراً عن التفاضل والتكامل..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
        </div>

        {task.error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{task.error}</span>
            </div>
            <button
              type="button"
              onClick={() => void executeEducation()}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>إعادة المحاولة</span>
            </button>
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={task.busy}
            className="flex-1 py-2.5 px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {task.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookOpen className="w-4 h-4" />}
            <span>{task.busy ? `جارٍ التحضير (${task.elapsedSec}ث)...` : 'ابدأ الشرح أو التوليد'}</span>
          </button>
          {task.busy && (
            <button
              type="button"
              onClick={task.stop}
              className="px-4 py-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>إيقاف</span>
            </button>
          )}
        </div>
      </form>

      <div className="lg:col-span-7 rounded-2xl bg-[#0D1018] border border-white/10 p-5 sm:p-6">
        {quizData ? (
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <h2 className="font-display text-xl font-bold text-white">{quizData.titleAr}</h2>
              <span className="text-xs font-mono text-sky-400 tabular-nums">
                النتيجة: {quizScore} / {quizData.questions.length}
              </span>
            </div>
            {quizData.questions.map((q, qIdx) => {
              const chosen = answers[qIdx];
              const answered = chosen !== undefined;
              return (
                <div key={qIdx} className="rounded-xl bg-[#07090F] border border-white/[0.08] p-4 space-y-3">
                  <p className="text-sm font-semibold text-white">
                    {qIdx + 1}. {q.question}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {q.options.map((opt, oIdx) => {
                      const isCorrect = oIdx === q.correctIndex;
                      const isSelected = chosen === oIdx;
                      let style = 'bg-[#0D1018] border-white/10 text-slate-300 hover:border-sky-400/50';
                      if (answered) {
                        if (isCorrect) style = 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200';
                        else if (isSelected) style = 'bg-rose-500/15 border-rose-400/50 text-rose-200';
                      }
                      return (
                        <button
                          key={oIdx}
                          type="button"
                          onClick={() => setAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                          className={`px-3.5 py-2.5 rounded-lg border text-xs text-right flex items-center justify-between gap-2 transition-colors ${style}`}
                        >
                          <span>{opt}</span>
                          {answered && isCorrect && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                          {answered && isSelected && !isCorrect && <XCircle className="w-4 h-4 text-rose-400 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                  {answered && (
                    <p className="text-xs text-slate-400 pt-1">التفسير: {q.explanation}</p>
                  )}
                </div>
              );
            })}
          </div>
        ) : flashcards ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <h2 className="font-display text-xl font-bold text-white">{flashcards.titleAr}</h2>
              <span className="text-xs text-slate-400">اضغط على أي بطاقة لقلبها</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {flashcards.cards.map((card, idx) => {
                const isFlipped = Boolean(flipped[idx]);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setFlipped((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                    className={`min-h-[150px] p-5 rounded-xl border text-right flex flex-col justify-between transition-colors ${
                      isFlipped
                        ? 'bg-sky-500/10 border-sky-400/40'
                        : 'bg-[#07090F] border-white/10 hover:border-violet-400/50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>{isFlipped ? 'الإجابة' : `بطاقة ${idx + 1}`}</span>
                      <RotateCw className="w-3.5 h-3.5 text-sky-400" />
                    </div>
                    <p className="text-sm text-white leading-7 mt-3">
                      {isFlipped ? card.back : card.front}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        ) : markdownResult ? (
          <MarkdownRenderer content={markdownResult} />
        ) : (
          <div className="py-16 text-center max-w-md mx-auto space-y-2">
            <BookOpen className="w-8 h-8 text-sky-400 mx-auto mb-3" />
            <h2 className="font-display text-lg font-bold text-white">مساعدك الدراسي الذكي</h2>
            <p className="text-sm text-slate-400 leading-7">
              اختر الخدمة المناسبة ومستواك الدراسي للحصول على شرح مبسط، حل مسائل رياضية خطوة بخطوة، اختبارات MCQ تفاعلية، أو بطاقات مراجعة فورية.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
