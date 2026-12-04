import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Play,
  Sparkles,
  Target,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { WorkspaceNavContext, WorkspaceTab } from '../../components/WorkspaceLayout.tsx';
import { UNIVERSAL_SUBJECTS } from '../../constants/subjects.ts';
import type { DocumentItem, QuestionItem, QuizAiRemarks, QuizItem } from '../../types/index.ts';

interface QuizAttemptRow {
  id: number;
  quiz_title: string;
  subject: string;
  chapter: string;
  difficulty: string;
  score_pct: number;
  correct_count: number;
  total_questions: number;
  duration_seconds: number;
  completed_at: string;
}

interface GradedResultItem {
  questionId: number;
  questionType?: string;
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  pointsAwarded?: number;
  maxPoints?: number;
  gradedBy?: string;
  teacherOverrideNote?: string;
  feedback?: string;
  rubricJson?: string;
  explanation: string;
  topicTag: string;
}

interface GradedResult {
  attemptId: number;
  scorePct: number;
  correctCount: number;
  totalQuestions: number;
  results: GradedResultItem[];
  aiRemarks?: QuizAiRemarks | null;
}

interface AttemptInspection {
  attempt: QuizAttemptRow;
  results: GradedResult['results'];
  aiRemarks?: QuizAiRemarks | null;
}

function QuizRemarksCard({
  remarks,
  subject,
  onPracticeTopic,
  onAskTutor,
}: {
  remarks: QuizAiRemarks;
  subject: string;
  onPracticeTopic: (topic: string, subjectName: string) => void;
  onAskTutor?: (topic: string, subjectName: string) => void;
}) {
  return (
    <div className="p-6 rounded-2xl bg-gradient-to-br from-[#F5F3FF] via-white to-blue-50/70 dark:from-[#0E162B] dark:via-[#0B1224] dark:to-violet-950/30 border border-violet-200 dark:border-violet-800/60 space-y-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300">
            <Sparkles className="w-4 h-4" />
            AI Performance Analysis &amp; Coaching Remarks
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">{remarks.summary}</p>
          {remarks.generatedBy === 'diagnostic_fallback' && remarks.notice && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
              Computed topic diagnostics ({remarks.notice})
            </p>
          )}
        </div>
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          {remarks.generatedBy === 'gemini_ai' ? 'Gemini AI Insights' : 'Diagnostic Engine'}
        </span>
      </div>

      {/* Topic Breakdown Bars */}
      {remarks.topicBreakdown && remarks.topicBreakdown.length > 0 && (
        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">Topic-by-Topic Accuracy</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {remarks.topicBreakdown.map((t) => {
              const barColor =
                t.status === 'strong'
                  ? 'bg-emerald-500'
                  : t.status === 'moderate'
                  ? 'bg-amber-500'
                  : 'bg-rose-500';
              const textColor =
                t.status === 'strong'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : t.status === 'moderate'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-rose-700 dark:text-rose-400';
              return (
                <div
                  key={t.topic}
                  className="p-3 rounded-xl bg-white/90 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{t.topic}</span>
                    <span className={`font-mono font-bold tabular-nums shrink-0 ${textColor}`}>
                      {t.accuracyPct}% ({t.correct}/{t.total})
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div className={`h-full rounded-full ${barColor}`} style={{ width: `${t.accuracyPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Strengths & Weak Topics */}
      {(() => {
        const strengths = Array.isArray(remarks.strengths) ? remarks.strengths : [];
        const weakTopics = Array.isArray(remarks.weakTopics) ? remarks.weakTopics : [];
        const practiceSuggestions = Array.isArray(remarks.practiceSuggestions) ? remarks.practiceSuggestions : [];
        return (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-white/80 dark:bg-slate-950/70 border border-emerald-200/80 dark:border-emerald-900/50 space-y-2">
                <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  Strengths Demonstrated
                </div>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc ps-4">
                  {(strengths.length > 0 ? strengths : ['Completed assessment within time limit.']).map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ul>
              </div>

              <div className="p-4 rounded-xl bg-white/80 dark:bg-slate-950/70 border border-rose-200/80 dark:border-rose-900/50 space-y-2">
                <div className="text-xs font-bold text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4" />
                  Weak Topics Needing Review
                </div>
                {weakTopics.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    No major weak topics detected in this quiz—consider trying a Hard challenge next.
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc ps-4">
                    {weakTopics.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* Practice Suggestions + Next Topic CTA */}
            <div className="p-4 rounded-xl bg-white/90 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Target className="w-4 h-4 text-blue-600 dark:text-violet-400" />
                Recommended Study &amp; Practice Plan
              </div>
              <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc ps-4">
                {practiceSuggestions.map((p, idx) => (
                  <li key={idx}>{p}</li>
                ))}
              </ul>
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-700 dark:text-slate-300">
            <span className="font-semibold">Next Recommended Focus:</span> {remarks.nextTopic}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onAskTutor && (
              <button
                type="button"
                onClick={() => onAskTutor(remarks.nextTopic, subject)}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-violet-300 dark:border-violet-700 text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/40"
              >
                Review with AI Tutor
              </button>
            )}
            <button
              type="button"
              onClick={() => onPracticeTopic(remarks.nextTopic, subject)}
              className="sp-gradient-btn px-3.5 py-1.5 text-xs font-semibold rounded-lg"
            >
              Practice Next Topic
            </button>
          </div>
        </div>
      </div>
          </>
        );
      })()}
    </div>
  );
}

export function QuizPage({
  navContext,
  onNavigate,
}: {
  navContext?: WorkspaceNavContext | null;
  onNavigate?: (tab: WorkspaceTab, ctx?: WorkspaceNavContext) => void;
}) {
  const { apiFetch } = useAuth();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [quizzes, setQuizzes] = useState<QuizItem[]>([]);
  const [history, setHistory] = useState<QuizAttemptRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [sourceMode, setSourceMode] = useState<'document' | 'topic'>('topic');
  const [docId, setDocId] = useState('');
  const [subject, setSubject] = useState('General');
  const [chapter, setChapter] = useState('');
  const [difficulty, setDifficulty] = useState<'Easy' | 'Medium' | 'Hard'>('Medium');
  const [questionCount, setQuestionCount] = useState(5);
  const [types, setTypes] = useState<Array<'mcq' | 'true_false' | 'short' | 'long' | 'fill_blank' | 'coding'>>([
    'mcq',
    'true_false',
  ]);
  const [timeLimitMins, setTimeLimitMins] = useState(10);

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');

  // Active Quiz Runner State
  const [activeQuiz, setActiveQuiz] = useState<QuizItem | null>(null);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [graded, setGraded] = useState<GradedResult | null>(null);

  const answersRef = useRef<Record<string, string>>({});
  const elapsedRef = useRef(0);
  const submittingRef = useRef(false);
  const timerArmedRef = useRef(false);
  const initialModeSetRef = useRef(false);

  // Historical Attempt Inspection Modal
  const [inspectedAttempt, setInspectedAttempt] = useState<AttemptInspection | null>(null);

  const loadData = async () => {
    try {
      const [docsRes, quizRes] = await Promise.all([
        apiFetch<{ documents: DocumentItem[] }>('/api/documents?includeEnrolled=true'),
        apiFetch<{ quizzes: QuizItem[]; history: QuizAttemptRow[] }>('/api/quizzes'),
      ]);
      const completed = docsRes.documents.filter((d) => d.processing_status === 'completed');
      setDocuments(completed);
      if (completed.length > 0 && !docId) {
        setDocId(String(completed[0].id));
        if (!initialModeSetRef.current) {
          setSourceMode('document');
          setSubject(completed[0].subject);
          setChapter(completed[0].title);
        }
      }
      initialModeSetRef.current = true;
      setQuizzes(quizRes.quizzes);
      setHistory(quizRes.history);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load quizzes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    if (!navContext) return;
    if (navContext.difficulty) {
      setDifficulty(navContext.difficulty);
    }
    if (navContext.chapter) {
      setChapter(navContext.chapter);
    }
    if (navContext.subject) {
      setSubject(navContext.subject);
    }
    if (navContext.docId && documents.some((d) => d.id === navContext.docId)) {
      setSourceMode('document');
      setDocId(String(navContext.docId));
    } else if (navContext.subject && documents.length > 0) {
      const match = documents.find((d) =>
        d.subject.toLowerCase().includes(navContext.subject!.toLowerCase())
      );
      if (match) {
        setSourceMode('document');
        setDocId(String(match.id));
        if (!navContext.chapter) setChapter(match.title);
      } else {
        setSourceMode('topic');
      }
    }
  }, [navContext, documents]);

  useEffect(() => {
    if (!inspectedAttempt) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectedAttempt(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectedAttempt]);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    if (!activeQuiz || graded) return;
    const timer = setInterval(() => {
      elapsedRef.current += 1;
      setElapsedSeconds(elapsedRef.current);
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [activeQuiz, graded]);

  const toggleType = (t: 'mcq' | 'true_false' | 'short' | 'long' | 'fill_blank' | 'coding') => {
    setTypes((prev) => (prev.includes(t) ? (prev.length > 1 ? prev.filter((x) => x !== t) : prev) : [...prev, t]));
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sourceMode === 'document' && !docId) {
      setError('Select a processed lecture document or switch to Subject & Topic mode.');
      return;
    }
    if (sourceMode === 'topic' && (!subject.trim() || !chapter.trim())) {
      setError('Please enter both a Subject and Chapter/Topic to generate your quiz.');
      return;
    }
    setError('');
    setGenerating(true);
    try {
      const doc = sourceMode === 'document' ? documents.find((d) => String(d.id) === docId) : undefined;
      const res = await apiFetch<{ quiz: QuizItem; questions: QuestionItem[] }>('/api/quizzes/generate', {
        method: 'POST',
        body: JSON.stringify({
          documentId: doc ? Number(doc.id) : null,
          subject: subject.trim() || doc?.subject || 'General',
          chapter: chapter.trim() || doc?.title || 'Chapter Quiz',
          difficulty,
          questionCount,
          questionTypes: types,
          timeLimitMins,
        }),
      });
      await loadData();
      startQuizSession(res.quiz, res.questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quiz generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const startQuizById = async (quizId: number) => {
    try {
      const res = await apiFetch<{ quiz: QuizItem; questions: QuestionItem[] }>(`/api/quizzes/${quizId}`);
      startQuizSession(res.quiz, res.questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open quiz.');
    }
  };

  const openAttemptReview = async (attemptId: number) => {
    try {
      const res = await apiFetch<AttemptInspection>(`/api/quizzes/attempts/${attemptId}`);
      setInspectedAttempt(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load attempt review.');
    }
  };

  const startQuizSession = (quiz: QuizItem, qs: QuestionItem[]) => {
    answersRef.current = {};
    elapsedRef.current = 0;
    timerArmedRef.current = true;
    setActiveQuiz(quiz);
    setQuestions(qs);
    setAnswers({});
    setGraded(null);
    setElapsedSeconds(0);
    setSecondsLeft(Math.max(1, quiz.time_limit_mins || 10) * 60);
  };

  const handleSubmitQuiz = useCallback(async () => {
    if (!activeQuiz || submittingRef.current) return;
    submittingRef.current = true;
    timerArmedRef.current = false;
    setSubmitting(true);
    try {
      const res = await apiFetch<GradedResult>(`/api/quizzes/${activeQuiz.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          answers: answersRef.current,
          durationSeconds: Math.max(elapsedSeconds, elapsedRef.current),
        }),
      });
      setGraded(res);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quiz submission failed.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [activeQuiz, apiFetch, elapsedSeconds]);

  useEffect(() => {
    if (activeQuiz && !graded && timerArmedRef.current && secondsLeft === 0 && !submitting) {
      void handleSubmitQuiz();
    }
  }, [activeQuiz, graded, secondsLeft, submitting, handleSubmitQuiz]);

  const handlePracticeNextTopic = (nextTopic: string, subj: string) => {
    setActiveQuiz(null);
    setGraded(null);
    setInspectedAttempt(null);
    setSourceMode('topic');
    setSubject(subj || 'General');
    setChapter(nextTopic);
  };

  const handleAskTutorAboutTopic = (topic: string, subj: string) => {
    if (!onNavigate) return;
    setActiveQuiz(null);
    setGraded(null);
    setInspectedAttempt(null);
    onNavigate('student_assistant', {
      subject: subj,
      prompt: `Explain "${topic}" in ${subj} step-by-step with clear examples and common exam pitfalls.`,
    });
  };

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const avgScore =
    history.length > 0 ? Math.round(history.reduce((sum, h) => sum + h.score_pct, 0) / history.length) : 0;
  const bestScore = history.length > 0 ? Math.max(...history.map((h) => h.score_pct)) : 0;
  const recommendedDiff = avgScore >= 85 ? 'Hard' : avgScore >= 65 ? 'Medium' : 'Easy';

  if (activeQuiz) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        <div className="p-5 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 shadow-sm">
          <div>
            <div className="text-xs font-semibold text-blue-600 dark:text-violet-400">
              {activeQuiz.subject} · {activeQuiz.difficulty}
            </div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{activeQuiz.title}</h1>
          </div>
          <div className="flex items-center gap-4">
            {!graded && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-mono text-sm font-semibold tabular-nums">
                <Clock className="w-4 h-4 text-blue-600 dark:text-violet-400" />
                <span>{formatTime(secondsLeft)}</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setActiveQuiz(null);
                setGraded(null);
              }}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Exit Quiz
            </button>
          </div>
        </div>

        {graded ? (
          <div className="space-y-6">
            <div className="p-6 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Automatic Grading Complete</div>
                <div className="text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-1">
                  {graded.scorePct}% ({graded.correctCount}/{graded.totalQuestions} correct)
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => startQuizSession(activeQuiz, questions)}
                  className="sp-gradient-btn px-4 py-2 text-xs font-semibold rounded-lg"
                >
                  Retake Quiz
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveQuiz(null);
                    setGraded(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Back to Quiz Library
                </button>
              </div>
            </div>

            {graded.aiRemarks && (
              <QuizRemarksCard
                remarks={graded.aiRemarks}
                subject={activeQuiz.subject}
                onPracticeTopic={handlePracticeNextTopic}
                onAskTutor={onNavigate ? handleAskTutorAboutTopic : undefined}
              />
            )}

            <div className="space-y-4">
              {graded.results.map((r, i) => {
                let rubricItems: string[] = [];
                try {
                  const parsed = r.rubricJson ? (JSON.parse(r.rubricJson) as unknown) : [];
                  if (Array.isArray(parsed)) rubricItems = parsed.map(String);
                } catch {
                  rubricItems = [];
                }
                return (
                  <div key={r.questionId} className="p-5 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        {i + 1}. {r.prompt}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {typeof r.pointsAwarded === 'number' && typeof r.maxPoints === 'number' && (
                          <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                            {r.pointsAwarded}/{r.maxPoints} pts
                          </span>
                        )}
                        <span className={`inline-flex items-center gap-1 text-xs font-semibold ${r.isCorrect ? 'text-emerald-600' : 'text-red-600'}`}>
                          {r.isCorrect ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                          {r.isCorrect ? 'Correct' : 'Needs Review'}
                        </span>
                      </div>
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap">
                      <span className="font-semibold">Your answer:</span> {r.userAnswer}
                    </div>
                    {!r.isCorrect && (
                      <div className="text-xs text-emerald-700 dark:text-emerald-400 whitespace-pre-wrap">
                        <span className="font-semibold">Reference answer:</span> {r.correctAnswer}
                      </div>
                    )}
                    {r.feedback && (
                      <div className="text-xs text-blue-700 dark:text-blue-300">
                        <span className="font-semibold">Evaluation ({r.gradedBy || 'auto'}):</span> {r.feedback}
                      </div>
                    )}
                    {rubricItems.length > 0 && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-semibold">Rubric Checkpoints:</span> {rubricItems.join(' · ')}
                      </div>
                    )}
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-300">
                      <span className="font-semibold">Explanation ({r.topicTag}):</span> {r.explanation}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {questions.map((q, idx) => {
              let opts: string[] = [];
              try {
                opts = JSON.parse(q.options_json || '[]') as string[];
              } catch {
                opts = [];
              }
              return (
                <div key={q.id} className="p-5 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Question {idx + 1} · {q.question_type.toUpperCase()} · {q.topic_tag}
                  </div>
                  <div className="text-base font-semibold text-slate-900 dark:text-white">{q.prompt}</div>

                  {opts.length > 0 ? (
                    <div className="space-y-2">
                      {opts.map((opt) => (
                        <label
                          key={opt}
                          className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer text-sm transition-colors ${
                            answers[String(q.id)] === opt
                              ? 'border-blue-600 bg-blue-50 dark:bg-violet-950/40 text-slate-900 dark:text-white'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`q-${q.id}`}
                            value={opt}
                            checked={answers[String(q.id)] === opt}
                            onChange={(e) => setAnswers({ ...answers, [String(q.id)]: e.target.value })}
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <textarea
                      rows={q.question_type === 'long' || q.question_type === 'coding' ? 6 : 2}
                      value={answers[String(q.id)] || ''}
                      onChange={(e) => setAnswers({ ...answers, [String(q.id)]: e.target.value })}
                      placeholder={
                        q.question_type === 'coding'
                          ? 'Write your code or algorithm implementation here...'
                          : q.question_type === 'fill_blank'
                          ? 'Type the exact missing term or phrase...'
                          : 'Write your answer here...'
                      }
                      className={`w-full p-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white ${
                        q.question_type === 'coding' ? 'font-mono text-xs' : ''
                      }`}
                    />
                  )}
                </div>
              );
            })}

            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmitQuiz()}
              className="sp-gradient-btn px-6 py-2.5 text-sm font-semibold rounded-lg disabled:opacity-60"
            >
              {submitting ? 'Grading & Generating AI Remarks...' : 'Submit & Grade Answers'}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">AI Quiz Generator &amp; Performance Coach</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Generate timed MCQs, True/False, Short, and Long questions from any academic subject or uploaded lecture file—with automatic grading and personalized AI feedback.
        </p>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Attempts', value: String(history.length) },
          { label: 'Best Score', value: `${bestScore}%` },
          { label: 'Average Score', value: `${avgScore}%` },
          { label: 'Recommended Level', value: recommendedDiff },
        ].map((k) => (
          <div key={k.label} className="p-4 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="text-xs text-slate-500 dark:text-slate-400">{k.label}</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">{k.value}</div>
          </div>
        ))}
      </div>

      {/* Generator Form */}
      <form
        onSubmit={handleGenerate}
        className="p-6 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-bold text-slate-900 dark:text-white">Create a Custom Quiz</div>
          <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSourceMode('document')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                sourceMode === 'document'
                  ? 'bg-white dark:bg-[#0E162B] text-blue-700 dark:text-violet-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              From Document ({documents.length})
            </button>
            <button
              type="button"
              onClick={() => setSourceMode('topic')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                sourceMode === 'topic'
                  ? 'bg-white dark:bg-[#0E162B] text-blue-700 dark:text-violet-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              By Subject &amp; Topic
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {sourceMode === 'document' ? (
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Source Lecture Document</label>
              <select
                value={docId}
                onChange={(e) => {
                  setDocId(e.target.value);
                  const found = documents.find((d) => String(d.id) === e.target.value);
                  if (found) {
                    setSubject(found.subject);
                    setChapter(found.title);
                  }
                }}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                {documents.length === 0 ? (
                  <option value="">No processed documents yet — switch to Subject &amp; Topic</option>
                ) : (
                  documents.map((d) => (
                    <option key={d.id} value={String(d.id)}>
                      {d.subject} · {d.title}
                    </option>
                  ))
                )}
              </select>
            </div>
          ) : (
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Academic Subject</label>
              <input
                type="text"
                list="quiz-universal-subjects"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Biology, English Grammar, Physics, Python..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
              <datalist id="quiz-universal-subjects">
                {UNIVERSAL_SUBJECTS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Chapter / Topic</label>
            <input
              type="text"
              value={chapter}
              onChange={(e) => setChapter(e.target.value)}
              placeholder="e.g. Photosynthesis, English Tenses, Binary Search"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Difficulty</label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as 'Easy' | 'Medium' | 'Hard')}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            >
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Question Types:</span>
            {[
              { id: 'mcq' as const, label: 'MCQs' },
              { id: 'true_false' as const, label: 'True / False' },
              { id: 'short' as const, label: 'Short Answer' },
              { id: 'long' as const, label: 'Long Answer' },
              { id: 'fill_blank' as const, label: 'Fill in the Blank' },
              { id: 'coding' as const, label: 'Coding Task' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => toggleType(t.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  types.includes(t.id)
                    ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white border-transparent'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-4">
            <label className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-2">
              Questions:
              <input
                type="number"
                min={2}
                max={15}
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="w-16 px-2 py-1 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-2">
              Minutes:
              <input
                type="number"
                min={2}
                max={60}
                value={timeLimitMins}
                onChange={(e) => setTimeLimitMins(Number(e.target.value))}
                className="w-16 px-2 py-1 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <button
              type="submit"
              disabled={generating || (sourceMode === 'document' ? !docId : !subject.trim() || !chapter.trim())}
              className="sp-gradient-btn px-5 py-2 text-sm font-semibold rounded-lg whitespace-nowrap disabled:opacity-50"
            >
              {generating ? 'Generating Quiz...' : 'Generate & Start'}
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
      </form>

      {/* Available Quizzes & Attempt History */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 h-64 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="lg:col-span-6 h-64 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 p-6 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 space-y-4 shadow-xs">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Saved &amp; Assigned Quizzes</h2>
            {quizzes.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No quizzes generated yet. Choose a document or any subject &amp; topic above to create your first quiz.
              </p>
            ) : (
              <div className="space-y-3">
                {quizzes.map((q) => (
                  <div key={q.id} className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 hover:border-blue-300 dark:hover:border-violet-700 transition-colors">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">{q.title}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {q.subject} · {q.difficulty} · {q.question_count || 0} questions · {q.time_limit_mins} min
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void startQuizById(q.id)}
                      className="sp-gradient-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg shrink-0"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Start
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-6 p-6 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 space-y-4 shadow-xs">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Quiz History &amp; AI Feedback</h2>
            {history.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">No quiz attempts recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {history.map((h) => (
                  <div key={h.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-white truncate">{h.quiz_title}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {h.subject} · {h.correct_count}/{h.total_questions} correct · {h.completed_at.slice(0, 10)}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`font-mono text-sm font-bold tabular-nums ${
                          h.score_pct >= 80
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : h.score_pct >= 60
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {h.score_pct}%
                      </span>
                      <button
                        type="button"
                        onClick={() => void openAttemptReview(h.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Review
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Historical Attempt Inspection Modal */}
      {inspectedAttempt && (
        <div
          onClick={() => setInspectedAttempt(null)}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-3xl w-full max-h-[88vh] flex flex-col shadow-2xl"
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {inspectedAttempt.attempt.quiz_title}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  Score: {inspectedAttempt.attempt.score_pct}% ({inspectedAttempt.attempt.correct_count}/{inspectedAttempt.attempt.total_questions}) · Completed {inspectedAttempt.attempt.completed_at.slice(0, 10)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedAttempt(null)}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Close
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-5">
              {inspectedAttempt.aiRemarks && (
                <QuizRemarksCard
                  remarks={inspectedAttempt.aiRemarks}
                  subject={inspectedAttempt.attempt.subject}
                  onPracticeTopic={handlePracticeNextTopic}
                  onAskTutor={onNavigate ? handleAskTutorAboutTopic : undefined}
                />
              )}

              <div className="space-y-3">
                {inspectedAttempt.results.map((r, i) => (
                  <div key={r.questionId} className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        {i + 1}. {r.prompt}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {typeof r.pointsAwarded === 'number' && typeof r.maxPoints === 'number' && (
                          <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                            {r.pointsAwarded}/{r.maxPoints} pts
                          </span>
                        )}
                        <span className={`text-xs font-semibold ${r.isCorrect ? 'text-emerald-600' : 'text-red-600'}`}>
                          {r.isCorrect ? 'Correct' : 'Incorrect'}
                        </span>
                      </div>
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap">
                      <span className="font-semibold">Your answer:</span> {r.userAnswer}
                    </div>
                    {!r.isCorrect && (
                      <div className="text-xs text-emerald-700 dark:text-emerald-400 whitespace-pre-wrap">
                        <span className="font-semibold">Reference answer:</span> {r.correctAnswer}
                      </div>
                    )}
                    {r.gradedBy === 'teacher_override' && (
                      <div className="p-2 rounded bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 text-xs text-indigo-800 dark:text-indigo-200">
                        <span className="font-semibold">Instructor Override:</span> {r.teacherOverrideNote || 'Score adjusted by instructor.'}
                      </div>
                    )}
                    {r.feedback && (
                      <div className="text-xs text-blue-700 dark:text-blue-300">
                        <span className="font-semibold">Grading Note:</span> {r.feedback}
                      </div>
                    )}
                    <div className="text-xs text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200 dark:border-slate-800">
                      <span className="font-semibold">Explanation ({r.topicTag}):</span> {r.explanation}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
