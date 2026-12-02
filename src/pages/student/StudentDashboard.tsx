import React, { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Brain, Calendar, CheckSquare, FileText, Layers, Square } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { WorkspaceTab } from '../../components/WorkspaceLayout.tsx';
import type { StudentAssignmentItem, StudyPlan, StudyTask, WeaknessReport } from '../../types/index.ts';

interface DashboardData {
  metrics: {
    totalDocuments: number;
    totalStudyHours: number;
    completedQuizzes: number;
    averageQuizScore: number;
  };
  upcomingExams: StudyPlan[];
  todaysTasks: StudyTask[];
  recentActivities: Array<{ action: string; resource_type: string; created_at: string }>;
  enrolledCourses: Array<{ id: number; code: string; title: string; subject: string; progress_pct: number }>;
  weakness: WeaknessReport;
}

export function StudentDashboard({ onNavigate }: { onNavigate: (tab: WorkspaceTab) => void }) {
  const { user, apiFetch } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [assignments, setAssignments] = useState<StudentAssignmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [enrollCode, setEnrollCode] = useState('');
  const [enrollMsg, setEnrollMsg] = useState('');

  const [activeAssignmentId, setActiveAssignmentId] = useState<number | null>(null);
  const [submissionDraft, setSubmissionDraft] = useState('');
  const [submittingAsg, setSubmittingAsg] = useState(false);
  const [asgMsg, setAsgMsg] = useState('');
  const [asgErr, setAsgErr] = useState('');

  const loadDashboard = async () => {
    try {
      setLoading(true);
      const [res, asgRes] = await Promise.all([
        apiFetch<DashboardData>('/api/student/dashboard'),
        apiFetch<{ assignments: StudentAssignmentItem[] }>('/api/assignments'),
      ]);
      setData(res);
      setAssignments(asgRes.assignments || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, []);

  const toggleTask = async (task: StudyTask) => {
    setActionError('');
    try {
      await apiFetch(`/api/planner/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isCompleted: !task.is_completed }),
      });
      await loadDashboard();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update task status.');
    }
  };

  const handleEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollCode.trim()) return;
    setActionError('');
    setEnrollMsg('');
    try {
      const res = await apiFetch<{ course: { code: string; title: string } }>('/api/courses/enroll', {
        method: 'POST',
        body: JSON.stringify({ enrollmentCode: enrollCode.trim() }),
      });
      setEnrollCode('');
      setEnrollMsg(`Enrolled in ${res.course.code} · ${res.course.title}`);
      await loadDashboard();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Course enrollment failed.');
    }
  };

  const handleSubmitAssignment = async (assignmentId: number) => {
    if (submissionDraft.trim().length < 5) {
      setAsgErr('Submission response must be at least 5 characters.');
      return;
    }
    setAsgErr('');
    setAsgMsg('');
    setSubmittingAsg(true);
    try {
      await apiFetch(`/api/assignments/${assignmentId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ submissionText: submissionDraft.trim() }),
      });
      setActiveAssignmentId(null);
      setSubmissionDraft('');
      setAsgMsg('Assignment submitted successfully.');
      await loadDashboard();
    } catch (err) {
      setAsgErr(err instanceof Error ? err.message : 'Failed to submit assignment.');
    } finally {
      setSubmittingAsg(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-64 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 h-80 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="lg:col-span-4 h-80 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
        {error || 'Unable to load dashboard.'}
      </div>
    );
  }

  const trendPoints = data.weakness.trendHistory.slice(-6);

  return (
    <div className="space-y-8">
      {/* Welcome & Quick Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Welcome back, {user?.fullName.split(' ')[0]}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Track your study momentum, review weak chapters, and launch AI study tools.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('student_documents')}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0"
          >
            Upload Lecture
          </button>
          <button
            type="button"
            onClick={() => onNavigate('student_assistant')}
            className="px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
          >
            Ask AI Assistant
          </button>
        </div>
      </div>

      {/* 4 KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Uploaded Documents', value: String(data.metrics.totalDocuments), sub: 'Indexed PDF & DOCX files' },
          { label: 'Total Study Hours', value: `${data.metrics.totalStudyHours}h`, sub: 'Completed tasks & reviews' },
          { label: 'Completed Quizzes', value: String(data.metrics.completedQuizzes), sub: 'Graded assessment runs' },
          { label: 'Average Quiz Score', value: `${data.metrics.averageQuizScore}%`, sub: 'Across attempted topics' },
        ].map((kpi) => (
          <div key={kpi.label} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</div>
            <div className="text-3xl font-bold text-slate-900 dark:text-white tabular-nums">{kpi.value}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* Main 2-Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 8 cols: Quiz Score Trajectory + Weakness Recommendations + Learning Progress + Today's Tasks */}
        <div className="lg:col-span-8 space-y-6">
          {/* Interactive Quiz Trajectory Chart */}
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Quiz Accuracy & Study Trajectory</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Recent assessment percentages across subjects</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('student_analytics')}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Full Analytics
              </button>
            </div>

            {trendPoints.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Complete your first quiz to plot your score accuracy trajectory.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="w-full overflow-x-auto">
                  <svg viewBox="0 0 600 170" className="w-full h-44 min-w-[420px]" role="img" aria-label="Quiz accuracy bar chart">
                    {[0, 25, 50, 75, 100].map((tick) => {
                      const y = 135 - (tick / 100) * 110;
                      return (
                        <g key={tick}>
                          <line x1="36" y1={y} x2="585" y2={y} className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="3 3" />
                          <text x="6" y={y + 4} className="fill-slate-400 text-[10px] font-mono">
                            {tick}%
                          </text>
                        </g>
                      );
                    })}
                    {trendPoints.map((pt, idx) => {
                      const slotWidth = 535 / Math.max(trendPoints.length, 1);
                      const barW = Math.min(48, slotWidth * 0.55);
                      const x = 44 + idx * slotWidth + (slotWidth - barW) / 2;
                      const barH = Math.max(4, (pt.scorePct / 100) * 110);
                      const y = 135 - barH;
                      const fillClass =
                        pt.scorePct >= 80
                          ? 'fill-emerald-600 dark:fill-emerald-500'
                          : pt.scorePct >= 60
                          ? 'fill-blue-600 dark:fill-blue-500'
                          : 'fill-red-600 dark:fill-red-500';
                      return (
                        <g key={`${pt.quizTitle}-${idx}`}>
                          <rect x={x} y={y} width={barW} height={barH} rx="5" className={fillClass} />
                          <text x={x + barW / 2} y={y - 5} textAnchor="middle" className="fill-slate-700 dark:fill-slate-200 text-[10px] font-mono font-bold">
                            {pt.scorePct}%
                          </text>
                          <text x={x + barW / 2} y={155} textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[10px]">
                            {pt.quizTitle.slice(0, 12)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>
            )}
          </div>

          {/* Weakness Detection Highlights */}
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Recommended Focus Topics</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Computed directly from your quiz attempt history</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('student_analytics')}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Weakness Report
              </button>
            </div>

            {data.weakness.recommendations.length === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Complete your first quiz to unlock automated weakness detection and adaptive difficulty recommendations.
              </p>
            ) : (
              <div className="space-y-3">
                {data.weakness.recommendations.map((rec) => (
                  <div
                    key={`${rec.subject}-${rec.chapter}`}
                    className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <span
                          className={
                            rec.severity === 'critical'
                              ? 'text-red-600 dark:text-red-400'
                              : rec.severity === 'moderate'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {rec.severity === 'critical' ? 'Needs Revision' : rec.severity === 'moderate' ? 'Developing' : 'Mastered'}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-600 dark:text-slate-300">{rec.subject}</span>
                      </div>
                      <p className="text-sm text-slate-800 dark:text-slate-200">{rec.message}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('student_quiz')}
                      className="px-3 py-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-blue-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      Practice ({rec.recommendedDifficulty})
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Course Learning Progress & Enrollment */}
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Subject & Course Progress</h2>
              <form onSubmit={handleEnroll} className="flex items-center gap-2">
                <input
                  type="text"
                  value={enrollCode}
                  onChange={(e) => setEnrollCode(e.target.value)}
                  placeholder="Course join code"
                  className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-36"
                />
                <button
                  type="submit"
                  className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap"
                >
                  Join Course
                </button>
              </form>
            </div>
            {actionError && (
              <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {actionError}
              </div>
            )}
            {enrollMsg && (
              <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
                {enrollMsg}
              </div>
            )}
            {data.enrolledCourses.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No formal course enrollments yet. Upload personal PDFs or join a teacher's course.
              </p>
            ) : (
              <div className="space-y-4">
                {data.enrolledCourses.map((c) => (
                  <div key={c.id} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-slate-900 dark:text-white">
                        {c.code} · {c.title}
                      </span>
                      <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                        {c.progress_pct}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-blue-600 rounded-full" style={{ width: `${c.progress_pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Course Assignments & Submissions */}
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Course Assignments & Submissions</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  View published coursework from enrolled classes, submit responses, and check grades.
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">{assignments.length} active</span>
            </div>

            {asgErr && (
              <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {asgErr}
              </div>
            )}
            {asgMsg && (
              <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
                {asgMsg}
              </div>
            )}

            {assignments.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No assignments published for your enrolled courses yet.
              </p>
            ) : (
              <div className="space-y-3">
                {assignments.map((a) => {
                  const isGraded = a.score !== null && a.score !== undefined;
                  const isSubmitted = Boolean(a.submission_id);
                  const isOpen = activeAssignmentId === a.id;
                  return (
                    <div
                      key={a.id}
                      className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-semibold text-blue-600 dark:text-blue-400">{a.course_code}</span>
                            <span className="mx-1.5">·</span>
                            <span className="font-mono tabular-nums">Due {a.due_date}</span>
                            <span className="mx-1.5">·</span>
                            <span className="font-mono tabular-nums">Max {a.max_score} pts</span>
                          </div>
                          <div className="text-sm font-semibold text-slate-900 dark:text-white">{a.title}</div>
                          {a.description && (
                            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{a.description}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-xs font-semibold ${
                              isGraded
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : isSubmitted
                                ? 'text-blue-600 dark:text-blue-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {isGraded ? `Graded: ${a.score}/${a.max_score}` : isSubmitted ? 'Submitted' : 'Pending'}
                          </span>
                          {!isGraded && (
                            <button
                              type="button"
                              onClick={() => {
                                setAsgErr('');
                                setAsgMsg('');
                                if (isOpen) {
                                  setActiveAssignmentId(null);
                                  setSubmissionDraft('');
                                } else {
                                  setActiveAssignmentId(a.id);
                                  setSubmissionDraft(a.submission_text || '');
                                }
                              }}
                              className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                            >
                              {isOpen ? 'Close' : isSubmitted ? 'Edit Submission' : 'Submit Work'}
                            </button>
                          )}
                        </div>
                      </div>

                      {isGraded && a.teacher_feedback && (
                        <div className="p-2.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
                          <span className="font-semibold">Instructor Feedback:</span> {a.teacher_feedback}
                        </div>
                      )}

                      {isSubmitted && !isOpen && a.submission_text && (
                        <div className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                          <span className="font-semibold text-slate-700 dark:text-slate-300">Your response:</span> {a.submission_text}
                        </div>
                      )}

                      {isOpen && !isGraded && (
                        <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                          <textarea
                            rows={3}
                            value={submissionDraft}
                            onChange={(e) => setSubmissionDraft(e.target.value)}
                            placeholder="Write your complete assignment answer or solution summary..."
                            className="w-full p-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              disabled={submittingAsg}
                              onClick={() => void handleSubmitAssignment(a.id)}
                              className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg"
                            >
                              {submittingAsg ? 'Submitting...' : isSubmitted ? 'Update Submission' : 'Submit Assignment'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Today's Study Tasks */}
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Today's Study Tasks</h2>
              <button
                type="button"
                onClick={() => onNavigate('student_planner')}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
              >
                Open Planner
              </button>
            </div>
            {data.todaysTasks.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">No study tasks scheduled yet.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.todaysTasks.map((task) => (
                  <div key={task.id} className="py-3 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => void toggleTask(task)}
                      className="flex items-center gap-3 text-left min-w-0"
                    >
                      {task.is_completed ? (
                        <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className={`text-sm font-medium truncate ${task.is_completed ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                          {task.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {task.subject} · {task.scheduled_date} · {task.duration_mins} min
                        </div>
                      </div>
                    </button>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">{task.priority}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right 4 cols: Quick AI Tools + Upcoming Exams + Recent Activity */}
        <div className="lg:col-span-4 space-y-6">
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Quick AI Tools</h2>
            <div className="space-y-2">
              {[
                { tab: 'student_assistant' as const, label: 'AI Study Assistant (RAG)', icon: Brain },
                { tab: 'student_notes' as const, label: 'Generate Exam Notes', icon: FileText },
                { tab: 'student_quiz' as const, label: 'Create Timed Quiz', icon: BookOpen },
                { tab: 'student_flashcards' as const, label: 'Spaced Flashcards', icon: Layers },
                { tab: 'student_planner' as const, label: 'AI Study Schedule', icon: Calendar },
              ].map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.tab}
                    type="button"
                    onClick={() => onNavigate(tool.tab)}
                    className="w-full flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-950 hover:bg-blue-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-sm font-medium text-slate-800 dark:text-slate-200 transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      {tool.label}
                    </span>
                    <ArrowRight className="w-4 h-4 text-slate-400" />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Upcoming Examinations</h2>
            {data.upcomingExams.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Add an exam date in Study Planner.</p>
            ) : (
              <div className="space-y-3">
                {data.upcomingExams.map((ex) => (
                  <div key={ex.id} className="flex items-center justify-between text-sm border-b border-slate-100 dark:border-slate-800 pb-2 last:border-0 last:pb-0">
                    <div>
                      <div className="font-medium text-slate-900 dark:text-white">{ex.subject}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{ex.daily_target_mins} min/day target</div>
                    </div>
                    <div className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                      {ex.exam_date}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Recent Activity</h2>
            <div className="space-y-2.5">
              {data.recentActivities.map((act, idx) => (
                <div key={idx} className="text-xs flex items-center justify-between gap-2 text-slate-600 dark:text-slate-400">
                  <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                    {act.action.replace(/_/g, ' ')}
                  </span>
                  <span className="font-mono shrink-0 tabular-nums">{act.created_at.slice(0, 10)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
