import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock, Eye, Play, XCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { DocumentItem, QuestionItem, QuizItem } from '../../types/index.ts';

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

interface GradedResult {
  attemptId: number;
  scorePct: number;
  correctCount: number;
  totalQuestions: number;
  results: Array<{
    questionId: number;
    prompt: string;
    userAnswer: string;
    correctAnswer: string;
    isCorrect: boolean;
    explanation: string;
    topicTag: string;
  }>;
}

interface AttemptInspection {
  attempt: QuizAttemptRow;
  results: GradedResult['results'];
}

export function QuizPage() {
  const { apiFetch } = useAuth();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [quizzes, setQuizzes] = useState<QuizItem[]>([]);
  const [history, setHistory] = useState<QuizAttemptRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [docId, setDocId] = useState('');
  const [chapter, setChapter] = useState('');
  const [difficulty, setDifficulty] = useState<'Easy' | 'Medium' | 'Hard'>('Medium');
  const [questionCount, setQuestionCount] = useState(5);
  const [types, setTypes] = useState<Array<'mcq' | 'true_false' | 'short' | 'long'>>(['mcq', 'true_false']);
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
        setChapter(completed[0].title);
      }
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

  const toggleType = (t: 'mcq' | 'true_false' | 'short' | 'long') => {
    setTypes((prev) => (prev.includes(t) ? (prev.length > 1 ? prev.filter((x) => x !== t) : prev) : [...prev, t]));
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docId) {
      setError('Select a processed lecture document first.');
      return;
    }
    setError('');
    setGenerating(true);
    try {
      const doc = documents.find((d) => String(d.id) === docId);
      const res = await apiFetch<{ quiz: QuizItem; questions: QuestionItem[] }>('/api/quizzes/generate', {
        method: 'POST',
        body: JSON.stringify({
          documentId: Number(docId),
          subject: doc?.subject || 'General',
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
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-blue-600 dark:text-blue-400">
              {activeQuiz.subject} · {activeQuiz.difficulty}
            </div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{activeQuiz.title}</h1>
          </div>
          <div className="flex items-center gap-4">
            {!graded && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-mono text-sm font-semibold tabular-nums">
                <Clock className="w-4 h-4 text-blue-600" />
                <span>{formatTime(secondsLeft)}</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setActiveQuiz(null);
                setGraded(null);
              }}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700"
            >
              Exit Quiz
            </button>
          </div>
        </div>

        {graded ? (
          <div className="space-y-6">
            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Automatic Grading Complete</div>
                <div className="text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-1">
                  {graded.scorePct}% ({graded.correctCount}/{graded.totalQuestions} correct)
                </div>
              </div>
              <button
                type="button"
                onClick={() => startQuizSession(activeQuiz, questions)}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
              >
                Retake Quiz
              </button>
            </div>

            <div className="space-y-4">
              {graded.results.map((r, i) => (
                <div key={r.questionId} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {i + 1}. {r.prompt}
                    </div>
                    <span className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${r.isCorrect ? 'text-emerald-600' : 'text-red-600'}`}>
                      {r.isCorrect ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                      {r.isCorrect ? 'Correct' : 'Incorrect'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    <span className="font-semibold">Your answer:</span> {r.userAnswer}
                  </div>
                  {!r.isCorrect && (
                    <div className="text-xs text-emerald-700 dark:text-emerald-400">
                      <span className="font-semibold">Correct answer:</span> {r.correctAnswer}
                    </div>
                  )}
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-300">
                    <span className="font-semibold">Explanation ({r.topicTag}):</span> {r.explanation}
                  </div>
                </div>
              ))}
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
                <div key={q.id} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Question {idx + 1} · {q.question_type.toUpperCase()} · {q.topic_tag}
                  </div>
                  <div className="text-base font-semibold text-slate-900 dark:text-white">{q.prompt}</div>

                  {opts.length > 0 ? (
                    <div className="space-y-2">
                      {opts.map((opt) => (
                        <label
                          key={opt}
                          className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer text-sm ${
                            answers[String(q.id)] === opt
                              ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-slate-900 dark:text-white'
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
                      rows={q.question_type === 'long' ? 5 : 2}
                      value={answers[String(q.id)] || ''}
                      onChange={(e) => setAnswers({ ...answers, [String(q.id)]: e.target.value })}
                      placeholder="Write your answer here..."
                      className="w-full p-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  )}
                </div>
              );
            })}

            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmitQuiz()}
              className="px-6 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg"
            >
              {submitting ? 'Grading Quiz...' : 'Submit & Grade Answers'}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">AI Quiz Generator</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Generate timed MCQs, True/False, Short, and Long questions from your lecture documents with automatic grading.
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
          <div key={k.label} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">{k.label}</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">{k.value}</div>
          </div>
        ))}
      </div>

      {/* Generator Form */}
      <form
        onSubmit={handleGenerate}
        className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Source Document</label>
            <select
              value={docId}
              onChange={(e) => {
                setDocId(e.target.value);
                const found = documents.find((d) => String(d.id) === e.target.value);
                if (found) setChapter(found.title);
              }}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {documents.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.subject} · {d.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Chapter / Topic</label>
            <input
              type="text"
              value={chapter}
              onChange={(e) => setChapter(e.target.value)}
              placeholder="e.g. Database Normalization"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Difficulty</label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as 'Easy' | 'Medium' | 'Hard')}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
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
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => toggleType(t.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  types.includes(t.id)
                    ? 'bg-blue-600 text-white border-blue-600'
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
              disabled={generating || !docId}
              className="px-5 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg whitespace-nowrap"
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
          <div className="lg:col-span-6 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Saved & Assigned Quizzes</h2>
            <div className="space-y-3">
              {quizzes.map((q) => (
                <div key={q.id} className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">{q.title}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {q.subject} · {q.difficulty} · {q.question_count || 0} questions · {q.time_limit_mins} min
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void startQuizById(q.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shrink-0"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Start
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Quiz History & Scores</h2>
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
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-3xl w-full max-h-[85vh] flex flex-col">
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
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Close
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4">
              {inspectedAttempt.results.map((r, i) => (
                <div key={r.questionId} className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {i + 1}. {r.prompt}
                    </div>
                    <span className={`text-xs font-semibold shrink-0 ${r.isCorrect ? 'text-emerald-600' : 'text-red-600'}`}>
                      {r.isCorrect ? 'Correct' : 'Incorrect'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    <span className="font-semibold">Your answer:</span> {r.userAnswer}
                  </div>
                  {!r.isCorrect && (
                    <div className="text-xs text-emerald-700 dark:text-emerald-400">
                      <span className="font-semibold">Correct answer:</span> {r.correctAnswer}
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
      )}
    </div>
  );
}
