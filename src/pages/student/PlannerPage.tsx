import React, { useEffect, useState } from 'react';
import { Bell, Calendar as CalIcon, CheckSquare, Pencil, Plus, Save, Square, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { WorkspaceNavContext } from '../../components/WorkspaceLayout.tsx';
import { UNIVERSAL_SUBJECTS } from '../../constants/subjects.ts';
import type { StudyPlan, StudyTask } from '../../types/index.ts';

function getNext7Days(): string[] {
  const days: string[] = [];
  const base = new Date();
  for (let i = 0; i < 7; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

export function PlannerPage({ navContext }: { navContext?: WorkspaceNavContext | null }) {
  const { apiFetch } = useAuth();
  const [plans, setPlans] = useState<StudyPlan[]>([]);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [loading, setLoading] = useState(true);

  const [subject, setSubject] = useState('General');
  const [examDate, setExamDate] = useState('2026-12-20');
  const [dailyTargetMins, setDailyTargetMins] = useState(90);

  const [taskTitle, setTaskTitle] = useState('');
  const [taskSubject, setTaskSubject] = useState('General');
  const [taskDate, setTaskDate] = useState(new Date().toISOString().slice(0, 10));
  const [taskDuration, setTaskDuration] = useState(45);
  const [taskPriority, setTaskPriority] = useState('High');

  const [editingTaskId, setEditingTaskId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDate, setEditDate] = useState('');

  const [generating, setGenerating] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [addingTask, setAddingTask] = useState(false);
  const [busyTaskId, setBusyTaskId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadPlanner = async () => {
    try {
      const res = await apiFetch<{ plans: StudyPlan[]; tasks: StudyTask[] }>('/api/planner');
      setPlans(res.plans);
      setTasks(res.tasks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load study planner.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPlanner();
  }, []);

  useEffect(() => {
    if (navContext?.subject) {
      setSubject(navContext.subject);
      setTaskSubject(navContext.subject);
    }
  }, [navContext]);

  const handleSaveStudyPlan = async () => {
    if (!subject.trim() || !examDate) {
      setError('Please enter a subject and exam date.');
      return;
    }
    setError('');
    setSuccess('');
    setSavingPlan(true);
    try {
      await apiFetch('/api/planner/plans', {
        method: 'POST',
        body: JSON.stringify({
          subject: subject.trim(),
          examDate,
          dailyTargetMins,
        }),
      });
      await loadPlanner();
      setSuccess(`Study plan saved for ${subject.trim()} (${examDate}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save study plan.');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleDeletePlan = async (planId: number) => {
    setError('');
    setSuccess('');
    try {
      await apiFetch(`/api/planner/plans/${planId}`, { method: 'DELETE' });
      await loadPlanner();
      setSuccess('Study plan removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove study plan.');
    }
  };

  const handleGenerateAiPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setGenerating(true);
    try {
      await apiFetch('/api/planner/ai-generate', {
        method: 'POST',
        body: JSON.stringify({ subject, examDate, dailyTargetMins }),
      });
      await loadPlanner();
      setSuccess('AI exam study schedule generated and saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate AI plan.');
    } finally {
      setGenerating(false);
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim() || addingTask) return;
    setError('');
    setSuccess('');
    setAddingTask(true);
    try {
      await apiFetch('/api/planner/tasks', {
        method: 'POST',
        body: JSON.stringify({
          subject: taskSubject,
          title: taskTitle,
          scheduledDate: taskDate,
          durationMins: taskDuration,
          priority: taskPriority,
        }),
      });
      setTaskTitle('');
      await loadPlanner();
      setSuccess('Study task added.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add study task.');
    } finally {
      setAddingTask(false);
    }
  };

  const toggleTask = async (t: StudyTask) => {
    if (busyTaskId === t.id) return;
    setError('');
    setBusyTaskId(t.id);
    try {
      await apiFetch(`/api/planner/tasks/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isCompleted: !t.is_completed }),
      });
      await loadPlanner();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update task.');
    } finally {
      setBusyTaskId(null);
    }
  };

  const saveEditTask = async (id: number) => {
    if (!editTitle.trim() || busyTaskId === id) return;
    setError('');
    setBusyTaskId(id);
    try {
      await apiFetch(`/api/planner/tasks/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: editTitle.trim(), scheduledDate: editDate }),
      });
      setEditingTaskId(null);
      await loadPlanner();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save task edits.');
    } finally {
      setBusyTaskId(null);
    }
  };

  const toggleReminder = async (t: StudyTask) => {
    if (busyTaskId === t.id) return;
    setError('');
    setBusyTaskId(t.id);
    try {
      await apiFetch(`/api/planner/tasks/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ reminderEnabled: !t.reminder_enabled }),
      });
      await loadPlanner();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update reminder.');
    } finally {
      setBusyTaskId(null);
    }
  };

  const deleteTask = async (id: number) => {
    if (busyTaskId === id) return;
    setError('');
    setBusyTaskId(id);
    try {
      await apiFetch(`/api/planner/tasks/${id}`, { method: 'DELETE' });
      await loadPlanner();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete task.');
    } finally {
      setBusyTaskId(null);
    }
  };

  const groupedDates = Array.from(new Set(tasks.map((t) => t.scheduled_date))).sort();
  const completedCount = tasks.filter((t) => t.is_completed).length;
  const weekDays = getNext7Days();

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">AI Study Planner</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Balance upcoming exam dates, daily study targets, and detected weak chapters.
          </p>
        </div>
        <div className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums">
          Completed sessions: {completedCount} / {tasks.length}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
          {success}
        </div>
      )}

      {/* AI Plan Generator + Manual Task Form */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleGenerateAiPlan}
          className="p-6 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 space-y-4 shadow-xs"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Generate AI Exam Study Plan</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Subject</label>
              <input
                type="text"
                list="planner-universal-subjects"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <datalist id="planner-universal-subjects">
                {UNIVERSAL_SUBJECTS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Exam Date</label>
              <input
                type="date"
                required
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Daily Target (min)</label>
              <input
                type="number"
                min={20}
                max={480}
                value={dailyTargetMins}
                onChange={(e) => setDailyTargetMins(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleSaveStudyPlan()}
              disabled={savingPlan || generating}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 rounded-lg"
            >
              <Save className="w-4 h-4" />
              {savingPlan ? 'Saving Plan...' : 'Save Study Plan'}
            </button>
            <button
              type="submit"
              disabled={generating || savingPlan}
              className="sp-gradient-btn px-4 py-2 text-sm font-semibold disabled:opacity-50 rounded-lg"
            >
              {generating ? 'Building Schedule...' : 'Generate AI Plan (Weakness-Aware)'}
            </button>
          </div>
        </form>

        <form
          onSubmit={handleAddTask}
          className="p-6 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 space-y-4 shadow-xs"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Add Study Task</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Task description"
              className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              list="planner-universal-subjects"
              value={taskSubject}
              onChange={(e) => setTaskSubject(e.target.value)}
              placeholder="Subject"
              className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="flex gap-2">
              <input
                type="date"
                value={taskDate}
                onChange={(e) => setTaskDate(e.target.value)}
                className="flex-1 px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="number"
                min={5}
                max={480}
                value={taskDuration}
                onChange={(e) => setTaskDuration(Number(e.target.value))}
                className="w-16 px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value)}
                className="px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
          </div>
          <button
            type="submit"
            disabled={addingTask}
            className="sp-gradient-btn inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold disabled:opacity-50 rounded-lg"
          >
            <Plus className="w-4 h-4" />
            {addingTask ? 'Adding...' : 'Add Task'}
          </button>
        </form>
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="h-36 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="h-64 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        </div>
      ) : (
        <>
          {/* 7-Day Weekly Calendar Matrix */}
          <div className="p-6 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">7-Day Study Matrix</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
              {weekDays.map((day) => {
                const dayTasks = tasks.filter((t) => t.scheduled_date === day);
                const label = new Date(`${day}T00:00:00`).toLocaleDateString('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                });
                return (
                  <div key={day} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 min-h-[120px]">
                    <div className="text-[11px] font-mono font-semibold text-blue-600 dark:text-blue-400">{label}</div>
                    {dayTasks.length === 0 ? (
                      <div className="text-[11px] text-slate-400">Open slot</div>
                    ) : (
                      <div className="space-y-1.5">
                        {dayTasks.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => void toggleTask(t)}
                            title="Click to toggle completion"
                            className={`w-full text-start p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 text-[11px] transition-colors ${
                              t.is_completed ? 'opacity-60 line-through' : ''
                            }`}
                          >
                            <div className="font-semibold text-slate-900 dark:text-white truncate">{t.title}</div>
                            <div className="text-slate-500 tabular-nums">{t.duration_mins}m · {t.priority}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Exam Roadmap Strategies */}
          {plans.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {plans.map((p) => (
                <div key={p.id} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-blue-600 dark:text-blue-400">{p.subject}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-slate-500 tabular-nums">
                        Exam: {p.exam_date} · {p.daily_target_mins}m/day
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeletePlan(p.id)}
                        title="Remove study plan"
                        className="p-1 rounded text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {p.ai_strategy_summary && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{p.ai_strategy_summary}</p>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Chronological Task List with Inline Editing */}
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <CalIcon className="w-4 h-4 text-blue-600" />
              <span>All Scheduled Study Tasks</span>
            </div>

            {groupedDates.length === 0 ? (
              <p className="text-sm text-slate-500">No tasks scheduled yet.</p>
            ) : (
              <div className="space-y-4">
                {groupedDates.map((dateStr) => {
                  const dayTasks = tasks.filter((t) => t.scheduled_date === dateStr);
                  return (
                    <div key={dateStr} className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                      <div className="px-4 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-mono font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                        {dateStr}
                      </div>
                      <div className="divide-y divide-slate-200 dark:divide-slate-800">
                        {dayTasks.map((t) => (
                          <div key={t.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                            {editingTaskId === t.id ? (
                              <div className="flex-1 flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={editTitle}
                                  onChange={(e) => setEditTitle(e.target.value)}
                                  className="flex-1 min-w-[180px] px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                />
                                <input
                                  type="date"
                                  value={editDate}
                                  onChange={(e) => setEditDate(e.target.value)}
                                  className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                />
                                <button
                                  type="button"
                                  onClick={() => void saveEditTask(t.id)}
                                  className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 rounded"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingTaskId(null)}
                                  className="px-2 py-1 text-xs text-slate-500"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void toggleTask(t)}
                                  className="flex items-center gap-3 text-start min-w-0 flex-1"
                                >
                                  {t.is_completed ? (
                                    <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                                  ) : (
                                    <Square className="w-4 h-4 text-slate-400 shrink-0" />
                                  )}
                                  <div className="min-w-0">
                                    <div className={`text-sm font-medium ${t.is_completed ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                                      {t.title}
                                    </div>
                                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                      {t.subject} · {t.duration_mins} min · {t.priority}
                                    </div>
                                  </div>
                                </button>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTaskId(t.id);
                                      setEditTitle(t.title);
                                      setEditDate(t.scheduled_date);
                                    }}
                                    title="Edit task"
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void toggleReminder(t)}
                                    title="Toggle reminder"
                                    className={`p-1.5 rounded-lg ${t.reminder_enabled ? 'text-blue-600' : 'text-slate-400'}`}
                                  >
                                    <Bell className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void deleteTask(t.id)}
                                    title="Delete task"
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
