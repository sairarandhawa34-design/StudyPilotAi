import React, { useEffect, useState } from 'react';
import { BookOpen, Brain, Calendar, Layers, Target } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { WorkspaceNavContext, WorkspaceTab } from '../../components/WorkspaceLayout.tsx';
import type { WeaknessReport } from '../../types/index.ts';

interface AnalyticsResponse {
  report: WeaknessReport;
  flashcardStats: { total: number; correct: number; incorrect: number };
}

export function AdaptiveLearningPage({
  onNavigate,
}: {
  onNavigate: (tab: WorkspaceTab, ctx?: WorkspaceNavContext) => void;
}) {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [difficultyOverrides, setDifficultyOverrides] = useState<Record<string, 'Easy' | 'Medium' | 'Hard'>>({});

  useEffect(() => {
    void apiFetch<AnalyticsResponse>('/api/analytics')
      .then((res) => setData(res))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load adaptive learning profile.'))
      .finally(() => setLoading(false));
  }, [apiFetch]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-64 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-6 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
        {error || 'Unable to load adaptive learning path.'}
      </div>
    );
  }

  const { report } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Adaptive Learning Path</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Personalized quiz difficulty calibration, weak-topic drills, and targeted revision actions based on your real mastery history.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('student_quiz')}
          className="sp-gradient-btn inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
        >
          <Target className="w-4 h-4" />
          Launch Adaptive Practice
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">Overall Mastery</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {report.overallAveragePct}%
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">Subject Tracks</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {report.adaptivePaths.length}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">Weak Chapters (&lt;75%)</div>
          <div className="text-2xl font-bold text-red-600 dark:text-red-400 tabular-nums mt-1">
            {report.weakChapters.length}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">Targeted Drills</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {report.frequentlyMissedTopics.length}
          </div>
        </div>
      </div>

      {/* Subject Adaptive Cards */}
      <div className="space-y-4">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">Adaptive Subject Paths</h2>
        {report.adaptivePaths.length === 0 ? (
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Complete your first quiz to calibrate your personalized adaptive subject tracks.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('student_quiz')}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
            >
              Take Diagnostic Quiz
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {report.adaptivePaths.map((ap) => {
              const selectedDiff = difficultyOverrides[ap.subject] || ap.recommendedDifficulty;
              return (
                <div
                  key={ap.subject}
                  className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-base font-bold text-slate-900 dark:text-white">{ap.subject}</span>
                      <span className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                        {ap.currentMasteryPct}%
                      </span>
                    </div>

                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          ap.currentMasteryPct >= 80
                            ? 'bg-emerald-600'
                            : ap.currentMasteryPct >= 60
                            ? 'bg-blue-600'
                            : 'bg-red-600'
                        }`}
                        style={{ width: `${Math.max(4, ap.currentMasteryPct)}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Target Quiz Level:</span>
                      <select
                        value={selectedDiff}
                        onChange={(e) =>
                          setDifficultyOverrides((prev) => ({
                            ...prev,
                            [ap.subject]: e.target.value as 'Easy' | 'Medium' | 'Hard',
                          }))
                        }
                        className="px-2 py-1 text-xs font-semibold rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                      >
                        <option value="Easy">Easy (Foundational)</option>
                        <option value="Medium">Medium (Standard)</option>
                        <option value="Hard">Hard (Challenge)</option>
                      </select>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{ap.nextAction}</p>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('student_quiz', {
                          subject: ap.subject,
                          difficulty: selectedDiff,
                        })
                      }
                      className="sp-gradient-btn inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-semibold rounded-lg"
                    >
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span>Quiz</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('student_flashcards', { subject: ap.subject })}
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
                    >
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                      <span>Cards</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('student_planner', { subject: ap.subject })}
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
                    >
                      <Calendar className="w-3.5 h-3.5 shrink-0" />
                      <span>Plan</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Weak Topics + AI Tutor Reinforcement */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Priority Weak-Topic Drills</h2>
          {report.frequentlyMissedTopics.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No weak topics detected yet. Keep completing quizzes to monitor topic accuracy.
            </p>
          ) : (
            <div className="space-y-3">
              {report.frequentlyMissedTopics.map((topic) => (
                <div
                  key={topic.topic}
                  className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">{topic.topic}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Accuracy: {topic.accuracyPct}% · Missed {topic.missCount}/{topic.totalSeen} questions
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('student_assistant', {
                          prompt: `Explain ${topic.topic} simply with a step-by-step worked example from my lecture notes.`,
                        })
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-slate-800 rounded-lg"
                    >
                      <Brain className="w-3.5 h-3.5" />
                      Ask AI
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('student_quiz', {
                          chapter: topic.topic,
                          difficulty: topic.accuracyPct < 60 ? 'Easy' : 'Medium',
                        })
                      }
                      className="sp-gradient-btn px-3 py-1.5 text-xs font-semibold rounded-lg"
                    >
                      Drill
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Adaptive Study Recommendations</h2>
          {report.recommendations.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Recommendations unlock once quiz attempts are recorded.
            </p>
          ) : (
            <div className="space-y-3">
              {report.recommendations.map((rec) => (
                <div
                  key={`${rec.subject}-${rec.chapter}`}
                  className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        rec.severity === 'critical'
                          ? 'text-red-600 dark:text-red-400'
                          : rec.severity === 'moderate'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {rec.severity === 'critical' ? 'Critical Focus' : rec.severity === 'moderate' ? 'Reinforce' : 'Mastered'} · {rec.subject}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('student_quiz', {
                          subject: rec.subject,
                          chapter: rec.chapter,
                          difficulty: rec.recommendedDifficulty,
                        })
                      }
                      className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Start {rec.recommendedDifficulty} Quiz →
                    </button>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">{rec.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
