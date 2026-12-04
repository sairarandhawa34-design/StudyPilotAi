import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { WorkspaceNavContext, WorkspaceTab } from '../../components/WorkspaceLayout.tsx';
import type { WeaknessReport } from '../../types/index.ts';

interface AnalyticsResponse {
  report: WeaknessReport;
  flashcardStats: { total: number; correct: number; incorrect: number };
}

export function AnalyticsPage({
  onNavigate,
}: {
  onNavigate?: (tab: WorkspaceTab, ctx?: WorkspaceNavContext) => void;
}) {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    void apiFetch<AnalyticsResponse>('/api/analytics')
      .then((res) => setData(res))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load analytics.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-72 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      </div>
    );
  }
  if (!data) return <div className="p-6 text-sm text-red-600">{error || 'Unable to load analytics.'}</div>;

  const { report, flashcardStats } = data;
  const trend = report.trendHistory;

  const chartPoints = trend.map((item, idx) => {
    const x = trend.length === 1 ? 300 : 48 + (idx / (trend.length - 1)) * 520;
    const y = 140 - (item.scorePct / 100) * 115;
    return { x, y, ...item };
  });

  const linePath = chartPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const areaPath =
    chartPoints.length > 0
      ? `${linePath} L ${chartPoints[chartPoints.length - 1].x} 140 L ${chartPoints[0].x} 140 Z`
      : '';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          Performance Analytics & Weakness Detection
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Transparent diagnostics computed exclusively from your recorded quiz attempts and flashcard reviews.
        </p>
      </div>

      {/* Top Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate?.('student_quiz')}
          className="text-start p-5 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 transition-colors"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Overall Average</div>
          <div className="text-3xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {report.overallAveragePct}%
          </div>
        </button>
        <button
          type="button"
          onClick={() => onNavigate?.('student_quiz')}
          className="text-start p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 transition-colors"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Quiz Attempts</div>
          <div className="text-3xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {report.totalAttempts}
          </div>
        </button>
        <button
          type="button"
          onClick={() => onNavigate?.('student_adaptive')}
          className="text-start p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 transition-colors"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Weak Chapters (&lt;75%)</div>
          <div className="text-3xl font-bold text-red-600 dark:text-red-400 tabular-nums mt-1">
            {report.weakChapters.length}
          </div>
        </button>
        <button
          type="button"
          onClick={() => onNavigate?.('student_flashcards')}
          className="text-start p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 transition-colors"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Flashcard Recall</div>
          <div className="text-3xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {flashcardStats.correct + flashcardStats.incorrect > 0
              ? `${Math.round((flashcardStats.correct / (flashcardStats.correct + flashcardStats.incorrect)) * 100)}%`
              : '—'}
          </div>
        </button>
      </div>

      {/* SVG Line/Area Trend Visualization */}
      {trend.length > 0 && (
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Mastery Trend Curve</h2>
          <div className="w-full overflow-x-auto">
            <svg viewBox="0 0 600 175" className="w-full h-48 min-w-[420px]" role="img" aria-label="Score trend line chart">
              <defs>
                <linearGradient id="scoreAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#2563eb" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {[0, 25, 50, 75, 100].map((tick) => {
                const y = 140 - (tick / 100) * 115;
                return (
                  <g key={tick}>
                    <line x1="40" y1={y} x2="580" y2={y} className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="3 3" />
                    <text x="6" y={y + 4} className="fill-slate-400 text-[10px] font-mono">
                      {tick}%
                    </text>
                  </g>
                );
              })}
              {chartPoints.length > 1 && <path d={areaPath} fill="url(#scoreAreaGrad)" />}
              {chartPoints.length > 1 && (
                <path d={linePath} fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinejoin="round" />
              )}
              {chartPoints.map((pt, idx) => (
                <g key={idx}>
                  <circle cx={pt.x} cy={pt.y} r="4.5" className="fill-blue-600 stroke-white dark:stroke-slate-900" strokeWidth="2" />
                  <text x={pt.x} y={pt.y - 10} textAnchor="middle" className="fill-slate-700 dark:fill-slate-200 text-[10px] font-mono font-bold">
                    {pt.scorePct}%
                  </text>
                  <text x={pt.x} y={162} textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[10px]">
                    {pt.date}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        </div>
      )}

      {/* Personalized Weakness Recommendations */}
      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          AI Weakness Detection & Revision Recommendations
        </h2>
        {report.recommendations.length === 0 ? (
          <p className="text-sm text-slate-500">Complete at least one quiz to generate diagnostic insights.</p>
        ) : (
          <div className="space-y-3">
            {report.recommendations.map((rec) => (
              <div
                key={`${rec.subject}-${rec.chapter}`}
                className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="text-xs font-semibold">
                    <span
                      className={
                        rec.severity === 'critical'
                          ? 'text-red-600 dark:text-red-400'
                          : rec.severity === 'moderate'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }
                    >
                      {rec.severity === 'critical' ? 'Critical Priority' : rec.severity === 'moderate' ? 'Needs Practice' : 'On Track'}
                    </span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="text-slate-600 dark:text-slate-300">{rec.subject}</span>
                  </div>
                  <p className="text-sm text-slate-900 dark:text-white font-medium">{rec.message}</p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
                    Next Difficulty: <span className="font-bold text-blue-600 dark:text-blue-400">{rec.recommendedDifficulty}</span>
                  </div>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('student_quiz', {
                          subject: rec.subject,
                          chapter: rec.chapter,
                          difficulty: rec.recommendedDifficulty,
                        })
                      }
                      className="sp-gradient-btn px-3 py-1.5 text-xs font-semibold rounded-lg"
                    >
                      Practice
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Score Trend Breakdown + Frequently Missed Topics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Attempt Breakdown by Quiz</h2>
          {report.trendHistory.length === 0 ? (
            <p className="text-sm text-slate-500">No trend data yet.</p>
          ) : (
            <div className="space-y-3">
              {report.trendHistory.map((item, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {item.quizTitle} ({item.date})
                    </span>
                    <span className="font-mono font-bold tabular-nums">{item.scorePct}%</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        item.scorePct >= 80 ? 'bg-emerald-600' : item.scorePct >= 60 ? 'bg-amber-500' : 'bg-red-600'
                      }`}
                      style={{ width: `${item.scorePct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Frequently Incorrect Topics</h2>
          {report.frequentlyMissedTopics.length === 0 ? (
            <p className="text-sm text-slate-500">No missed topics recorded yet.</p>
          ) : (
            <table className="w-full text-start text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-2">Topic</th>
                  <th className="py-2 text-end">Missed</th>
                  <th className="py-2 text-end">Accuracy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {report.frequentlyMissedTopics.map((t) => (
                  <tr key={t.topic}>
                    <td className="py-2.5 font-medium text-slate-900 dark:text-white">{t.topic}</td>
                    <td className="py-2.5 text-end font-mono tabular-nums text-red-600 dark:text-red-400">
                      {t.missCount}/{t.totalSeen}
                    </td>
                    <td className="py-2.5 text-end font-mono tabular-nums">{t.accuracyPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Adaptive Learning Engine */}
      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Adaptive Learning Path</h2>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('student_adaptive')}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              Open Adaptive Learning Workspace →
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {report.adaptivePaths.map((ap) => (
            <div key={ap.subject} className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">{ap.subject}</span>
                  <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                    {ap.currentMasteryPct}% Mastery
                  </span>
                </div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Recommended Quiz Level: {ap.recommendedDifficulty}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{ap.nextAction}</p>
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() =>
                    onNavigate('student_quiz', {
                      subject: ap.subject,
                      difficulty: ap.recommendedDifficulty,
                    })
                  }
                  className="w-full py-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-slate-800 rounded-lg"
                >
                  Start {ap.recommendedDifficulty} Quiz
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
