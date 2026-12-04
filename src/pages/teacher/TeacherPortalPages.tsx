import React, { useEffect, useRef, useState } from 'react';
import { BookOpenCheck, Copy, Download, Eye, Plus, Search, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { WorkspaceTab } from '../../components/WorkspaceLayout.tsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { UNIVERSAL_SUBJECTS } from '../../constants/subjects.ts';
import type { CourseLesson } from '../../types/index.ts';

interface TeacherQuizAttempt {
  id: number;
  quiz_title: string;
  subject: string;
  score_pct: number;
  correct_count: number;
  total_questions: number;
  student_name: string;
  student_email: string;
  completed_at: string;
  answers: Array<{
    answer_id: number;
    prompt: string;
    question_type: string;
    user_answer: string;
    correct_answer: string;
    is_correct: number;
    points_awarded: number | null;
    teacher_override_score: number | null;
    teacher_override_note: string | null;
    graded_by: string | null;
    max_points: number | null;
  }>;
}

interface TeacherOverview {
  courses: Array<{
    id: number;
    code: string;
    title: string;
    subject: string;
    description: string;
    enrollment_code: string;
    student_count: number;
  }>;
  assignments: Array<{
    id: number;
    course_code: string;
    course_title: string;
    title: string;
    description: string;
    due_date: string;
    max_score: number;
    submission_count: number;
  }>;
  submissions: Array<{
    id: number;
    assignment_title: string;
    max_score: number;
    student_name: string;
    course_code: string;
    submission_text: string;
    score: number | null;
    teacher_feedback: string;
  }>;
  students: Array<{
    id: number;
    full_name: string;
    email: string;
    course_code: string;
    course_title: string;
    progress_pct: number;
    avg_quiz_score: number;
  }>;
  materials: Array<{
    id: number;
    title: string;
    original_filename: string;
    file_type: string;
    subject: string;
    processing_status: string;
    course_code: string;
    has_file?: number | boolean;
    created_at: string;
  }>;
  lessons?: CourseLesson[];
}

export function TeacherPortalPages({
  activeTab,
  onNavigate,
}: {
  activeTab: WorkspaceTab;
  onNavigate: (tab: WorkspaceTab) => void;
}) {
  const { apiFetch, token } = useAuth();
  const [data, setData] = useState<TeacherOverview | null>(null);
  const [quizAttempts, setQuizAttempts] = useState<TeacherQuizAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Create Course state
  const [courseCode, setCourseCode] = useState('');
  const [courseTitle, setCourseTitle] = useState('');
  const [courseSubject, setCourseSubject] = useState('');
  const [courseDesc, setCourseDesc] = useState('');

  // Lesson Publisher state
  const [lessonCourseId, setLessonCourseId] = useState('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonDuration, setLessonDuration] = useState(25);
  const [lessonOrder, setLessonOrder] = useState(1);
  const [lessonMarkdown, setLessonMarkdown] = useState('');

  // Upload Material state
  const [uploadCourseId, setUploadCourseId] = useState('');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  // Assignment state
  const [asgCourseId, setAsgCourseId] = useState('');
  const [asgTitle, setAsgTitle] = useState('');
  const [asgDesc, setAsgDesc] = useState('');
  const [asgDue, setAsgDue] = useState('2026-12-22');

  // Assign Course Quiz state
  const [quizCourseId, setQuizCourseId] = useState('');
  const [quizTitle, setQuizTitle] = useState('');
  const [quizChapter, setQuizChapter] = useState('');
  const [quizDifficulty, setQuizDifficulty] = useState<'Easy' | 'Medium' | 'Hard'>('Medium');
  const [quizTimeLimit, setQuizTimeLimit] = useState(15);

  // Grading & Override state
  const [gradeInputs, setGradeInputs] = useState<Record<number, { score: string; feedback: string }>>({});
  const [overrideInputs, setOverrideInputs] = useState<Record<number, { score: string; note: string }>>({});
  const [studentSearch, setStudentSearch] = useState('');
  const [previewMaterial, setPreviewMaterial] = useState<{ title: string; subject: string; extracted_text: string } | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [materialToDelete, setMaterialToDelete] = useState<TeacherOverview['materials'][number] | null>(null);
  const [lessonToDelete, setLessonToDelete] = useState<CourseLesson | null>(null);

  const loadOverview = async () => {
    try {
      const [res, attRes] = await Promise.all([
        apiFetch<TeacherOverview>('/api/teacher/overview'),
        apiFetch<{ attempts: TeacherQuizAttempt[] }>('/api/teacher/quiz-attempts').catch(() => ({ attempts: [] })),
      ]);
      setData(res);
      setQuizAttempts(attRes.attempts || []);
      if (res.courses.length > 0) {
        if (!uploadCourseId) setUploadCourseId(String(res.courses[0].id));
        if (!asgCourseId) setAsgCourseId(String(res.courses[0].id));
        if (!quizCourseId) setQuizCourseId(String(res.courses[0].id));
        if (!lessonCourseId) setLessonCourseId(String(res.courses[0].id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load teacher portal.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  useEffect(() => {
    const hasPending = data?.materials?.some(
      (m) => m.processing_status === 'uploading' || m.processing_status === 'processing'
    );
    if (!hasPending) return;
    const timer = setInterval(() => {
      void loadOverview();
    }, 2500);
    return () => clearInterval(timer);
  }, [data]);

  useEffect(() => {
    if (!previewMaterial) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewMaterial(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewMaterial]);

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyAction) return;
    setError('');
    setSuccess('');
    setBusyAction('create_course');
    try {
      await apiFetch('/api/teacher/courses', {
        method: 'POST',
        body: JSON.stringify({
          code: courseCode,
          title: courseTitle,
          subject: courseSubject,
          description: courseDesc,
        }),
      });
      setCourseCode('');
      setCourseTitle('');
      setCourseSubject('');
      setCourseDesc('');
      setSuccess('Course created successfully.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create course.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonCourseId || busyAction) return;
    setError('');
    setSuccess('');
    setBusyAction('create_lesson');
    try {
      await apiFetch(`/api/teacher/courses/${lessonCourseId}/lessons`, {
        method: 'POST',
        body: JSON.stringify({
          title: lessonTitle.trim(),
          contentMarkdown: lessonMarkdown.trim(),
          durationMins: lessonDuration,
          sortOrder: lessonOrder,
        }),
      });
      setLessonTitle('');
      setLessonMarkdown('');
      setLessonOrder((v) => v + 1);
      setSuccess('Course lesson published.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not publish lesson.');
    } finally {
      setBusyAction(null);
    }
  };

  const confirmDeleteLesson = async () => {
    if (!lessonToDelete || busyAction) return;
    setError('');
    setSuccess('');
    setBusyAction(`del_lesson_${lessonToDelete.id}`);
    try {
      await apiFetch(`/api/teacher/lessons/${lessonToDelete.id}`, { method: 'DELETE' });
      setLessonToDelete(null);
      setSuccess('Lesson deleted.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete lesson.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUploadMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyAction) return;
    if (!uploadFile || !uploadCourseId) {
      setError('Select a course and file.');
      return;
    }
    setError('');
    setSuccess('');
    setBusyAction('upload_material');
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('title', uploadTitle.trim() || uploadFile.name);
      await apiFetch(`/api/teacher/courses/${uploadCourseId}/upload`, {
        method: 'POST',
        body: fd,
      });
      setUploadFile(null);
      setUploadTitle('');
      if (uploadInputRef.current) uploadInputRef.current.value = '';
      setSuccess('Course lecture material uploaded and queued for extraction.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyAction) return;
    setError('');
    setSuccess('');
    setBusyAction('create_asg');
    try {
      await apiFetch('/api/teacher/assignments', {
        method: 'POST',
        body: JSON.stringify({
          courseId: Number(asgCourseId),
          title: asgTitle,
          description: asgDesc,
          dueDate: asgDue,
        }),
      });
      setAsgTitle('');
      setAsgDesc('');
      setSuccess('Assignment published to course.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create assignment.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAssignQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyAction) return;
    setError('');
    setSuccess('');
    setBusyAction('assign_quiz');
    try {
      await apiFetch('/api/teacher/quizzes/assign', {
        method: 'POST',
        body: JSON.stringify({
          courseId: Number(quizCourseId),
          title: quizTitle,
          chapter: quizChapter,
          difficulty: quizDifficulty,
          timeLimitMins: quizTimeLimit,
        }),
      });
      setQuizTitle('');
      setQuizChapter('');
      setSuccess('Quiz assigned to enrolled students in the selected course.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not assign quiz.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGrade = async (subId: number) => {
    const input = gradeInputs[subId];
    if (!input || busyAction) return;
    setError('');
    setSuccess('');
    setBusyAction(`grade_${subId}`);
    try {
      await apiFetch(`/api/teacher/submissions/${subId}/grade`, {
        method: 'PATCH',
        body: JSON.stringify({ score: Number(input.score), feedback: input.feedback }),
      });
      setSuccess('Submission graded and feedback saved.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save grade.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleOverrideQuizScore = async (attemptId: number, answerId: number) => {
    const input = overrideInputs[answerId];
    if (!input || busyAction) return;
    setError('');
    setSuccess('');
    setBusyAction(`override_${answerId}`);
    try {
      const res = await apiFetch<{ scorePct: number }>(`/api/teacher/quiz-attempts/${attemptId}/override`, {
        method: 'PATCH',
        body: JSON.stringify({
          answerId,
          overrideScore: Number(input.score),
          note: input.note.trim() || 'Reviewed by instructor.',
        }),
      });
      setSuccess(`Quiz score overridden. Attempt updated to ${res.scorePct}%.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Score override failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadMaterial = async (material: TeacherOverview['materials'][number]) => {
    setError('');
    try {
      const res = await fetch(`/api/documents/${material.id}/download`, {
        credentials: 'same-origin',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = material.original_filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const confirmDeleteMaterial = async () => {
    if (!materialToDelete || busyAction) return;
    const id = materialToDelete.id;
    setError('');
    setSuccess('');
    setBusyAction(`delete_${id}`);
    try {
      await apiFetch(`/api/documents/${id}`, { method: 'DELETE' });
      setMaterialToDelete(null);
      setSuccess('Lecture material deleted.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete material.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePreviewMaterial = async (id: number) => {
    setError('');
    try {
      const res = await apiFetch<{ document: { title: string; subject: string; extracted_text: string } }>(`/api/documents/${id}`);
      setPreviewMaterial(res.document);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to preview material.');
    }
  };

  const copyJoinCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setSuccess(`Enrollment code ${code} copied to clipboard.`);
    } catch {
      setSuccess(`Enrollment code: ${code}`);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-64 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      </div>
    );
  }
  if (!data) return <div className="p-6 text-sm text-red-600">{error || 'Access restricted.'}</div>;

  return (
    <div className="space-y-6">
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

      {/* TEACHER DASHBOARD */}
      {activeTab === 'teacher_dashboard' && (
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Teacher Classroom Overview</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Manage only your authorized courses, structured lessons, uploaded materials, assignments, and enrolled students.
            </p>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Active Courses', value: data.courses.length, tab: 'teacher_courses' as const },
              { label: 'Enrolled Students', value: data.students.length, tab: 'teacher_students' as const },
              { label: 'Published Assignments', value: data.assignments.length, tab: 'teacher_assignments' as const },
              { label: 'Course Materials', value: data.materials.length, tab: 'teacher_uploads' as const },
            ].map((k) => (
              <button
                key={k.label}
                type="button"
                onClick={() => onNavigate(k.tab)}
                className="text-start p-5 rounded-xl bg-white dark:bg-[#0E162B] border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 transition-colors"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">{k.label}</div>
                <div className="text-3xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">{k.value}</div>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">My Courses</h2>
                <button type="button" onClick={() => onNavigate('teacher_courses')} className="text-xs font-semibold text-blue-600">
                  Manage
                </button>
              </div>
              {data.courses.length === 0 ? (
                <p className="text-sm text-slate-500">No courses created yet.</p>
              ) : (
                data.courses.map((c) => (
                  <div key={c.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">{c.code} · {c.title}</div>
                      <div className="text-xs text-slate-500">Code: {c.enrollment_code}</div>
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">{c.student_count} students</div>
                  </div>
                ))
              )}
            </div>

            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Student Performance Snapshot</h2>
                <button type="button" onClick={() => onNavigate('teacher_students')} className="text-xs font-semibold text-blue-600">
                  View All
                </button>
              </div>
              {data.students.length === 0 ? (
                <p className="text-sm text-slate-500">No students enrolled yet.</p>
              ) : (
                data.students.map((st, i) => (
                  <div key={i} className="flex items-center justify-between text-sm border-b border-slate-100 dark:border-slate-800 pb-2 last:border-0">
                    <div>
                      <div className="font-medium text-slate-900 dark:text-white">{st.full_name}</div>
                      <div className="text-xs text-slate-500">{st.course_code} · Progress {st.progress_pct}%</div>
                    </div>
                    <div className="font-mono text-xs font-bold tabular-nums">{st.avg_quiz_score}% avg</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MY COURSES & STRUCTURED LESSONS */}
      {activeTab === 'teacher_courses' && (
        <div className="space-y-6">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">My Courses &amp; Structured Lessons</h1>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleCreateCourse} className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Create New Course</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={courseCode}
                  onChange={(e) => setCourseCode(e.target.value)}
                  placeholder="Course Code (CS-401)"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="text"
                  required
                  value={courseTitle}
                  onChange={(e) => setCourseTitle(e.target.value)}
                  placeholder="Course Title"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="text"
                  list="teacher-universal-subjects"
                  required
                  value={courseSubject}
                  onChange={(e) => setCourseSubject(e.target.value)}
                  placeholder="Subject Area"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <datalist id="teacher-universal-subjects">
                  {UNIVERSAL_SUBJECTS.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
              <input
                type="text"
                value={courseDesc}
                onChange={(e) => setCourseDesc(e.target.value)}
                placeholder="Syllabus description"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={busyAction === 'create_course'}
                className="sp-gradient-btn px-5 py-2 text-sm font-semibold disabled:opacity-50 rounded-lg"
              >
                {busyAction === 'create_course' ? 'Creating...' : 'Create Course'}
              </button>
            </form>

            {/* Publish Course Lesson */}
            <form onSubmit={handleCreateLesson} className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center gap-2">
                <BookOpenCheck className="w-4 h-4 text-blue-600 dark:text-violet-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Publish Structured Course Lesson</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <select
                  value={lessonCourseId}
                  onChange={(e) => setLessonCourseId(e.target.value)}
                  disabled={data.courses.length === 0}
                  className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {data.courses.map((c) => (
                    <option key={c.id} value={String(c.id)}>{c.code} · {c.title}</option>
                  ))}
                </select>
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={lessonDuration}
                  onChange={(e) => setLessonDuration(Number(e.target.value))}
                  title="Estimated minutes"
                  placeholder="Mins"
                  className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={lessonOrder}
                  onChange={(e) => setLessonOrder(Number(e.target.value))}
                  title="Lesson sequence number"
                  placeholder="Order"
                  className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <input
                type="text"
                required
                value={lessonTitle}
                onChange={(e) => setLessonTitle(e.target.value)}
                placeholder="Lesson title (e.g. Week 2: Normal Forms & Decomposition)"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <textarea
                rows={3}
                required
                value={lessonMarkdown}
                onChange={(e) => setLessonMarkdown(e.target.value)}
                placeholder="Lesson study content in Markdown (supports headings, formulas, and bullet points)..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={data.courses.length === 0 || busyAction === 'create_lesson'}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                {busyAction === 'create_lesson' ? 'Publishing...' : 'Publish Lesson'}
              </button>
            </form>
          </div>

          {data.courses.length === 0 ? (
            <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
              No courses yet. Use the form above to launch your first course.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {data.courses.map((c) => (
                <div key={c.id} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-semibold text-blue-600 dark:text-blue-400">{c.code} · {c.subject}</span>
                    <button
                      type="button"
                      onClick={() => void copyJoinCode(c.enrollment_code)}
                      className="inline-flex items-center gap-1 font-mono text-slate-500 hover:text-blue-600 dark:hover:text-blue-400"
                      title="Copy enrollment code"
                    >
                      <span>Join Code: {c.enrollment_code}</span>
                      <Copy className="w-3 h-3" />
                    </button>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{c.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{c.description}</p>
                  <div className="text-xs font-mono text-slate-500 tabular-nums">{c.student_count} enrolled students</div>
                </div>
              ))}
            </div>
          )}

          {/* Published Lessons Table */}
          {data.lessons && data.lessons.length > 0 && (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-bold text-slate-900 dark:text-white">
                Published Course Lessons ({data.lessons.length})
              </div>
              <table className="w-full text-start text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4">Course</th>
                    <th className="py-2.5 px-4">Order</th>
                    <th className="py-2.5 px-4">Lesson Title</th>
                    <th className="py-2.5 px-4">Duration</th>
                    <th className="py-2.5 px-4 text-end">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {data.lessons.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2.5 px-4 font-semibold text-blue-600 dark:text-blue-400">{l.course_code}</td>
                      <td className="py-2.5 px-4 font-mono">#{l.sort_order}</td>
                      <td className="py-2.5 px-4 font-medium">{l.title}</td>
                      <td className="py-2.5 px-4 font-mono">{l.duration_mins} min</td>
                      <td className="py-2.5 px-4 text-end">
                        <button
                          type="button"
                          onClick={() => setLessonToDelete(l)}
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                          title="Delete lesson"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* LECTURE UPLOADS */}
      {activeTab === 'teacher_uploads' && (
        <div className="space-y-6">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Course Lecture Uploads</h1>
          {data.courses.length === 0 && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-4">
              <span>Create a course in My Courses before uploading materials, publishing assignments, or assigning quizzes.</span>
              <button
                type="button"
                onClick={() => onNavigate('teacher_courses')}
                className="px-3 py-1 font-semibold rounded-lg bg-amber-600 text-white shrink-0"
              >
                Go to My Courses
              </button>
            </div>
          )}
          <form onSubmit={handleUploadMaterial} className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <select
                value={uploadCourseId}
                onChange={(e) => setUploadCourseId(e.target.value)}
                disabled={data.courses.length === 0}
                className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
              >
                {data.courses.map((c) => (
                  <option key={c.id} value={String(c.id)}>{c.code} · {c.title}</option>
                ))}
              </select>
              <input
                type="text"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Material title"
                className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                ref={uploadInputRef}
                type="file"
                accept=".pdf,.docx,.pptx,.txt,.md,.png,.jpg,.jpeg,.webp"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="text-xs text-slate-600 dark:text-slate-300"
              />
            </div>
            <button
              type="submit"
              disabled={data.courses.length === 0 || busyAction === 'upload_material'}
              className="sp-gradient-btn inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold disabled:opacity-50 rounded-lg"
            >
              <Upload className="w-4 h-4" />
              {busyAction === 'upload_material' ? 'Uploading...' : 'Upload Course Material (Docs & OCR Images)'}
            </button>
          </form>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
            {data.materials.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No lecture materials uploaded yet.</div>
            ) : (
              <table className="w-full text-start text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Title</th>
                    <th className="py-3 px-4">Course</th>
                    <th className="py-3 px-4">Format</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-end">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {data.materials.map((m) => (
                    <tr key={m.id}>
                      <td className="py-3 px-4 font-medium">{m.title}</td>
                      <td className="py-3 px-4 text-xs">{m.course_code || m.subject}</td>
                      <td className="py-3 px-4 font-mono text-xs uppercase">{m.file_type}</td>
                      <td className="py-3 px-4 text-xs font-semibold capitalize">{m.processing_status}</td>
                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handlePreviewMaterial(m.id)}
                            title="Preview extracted text"
                            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {Boolean(m.has_file) && (
                            <button
                              type="button"
                              onClick={() => void handleDownloadMaterial(m)}
                              title="Download file"
                              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setMaterialToDelete(m)}
                            title="Delete material"
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ASSIGNMENTS, ASSIGN QUIZ, GRADING & SCORE OVERRIDES */}
      {activeTab === 'teacher_assignments' && (
        <div className="space-y-6">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Assignments, Quizzes &amp; Grading</h1>
          {data.courses.length === 0 && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-4">
              <span>Create a course in My Courses before uploading materials, publishing assignments, or assigning quizzes.</span>
              <button
                type="button"
                onClick={() => onNavigate('teacher_courses')}
                className="px-3 py-1 font-semibold rounded-lg bg-amber-600 text-white shrink-0"
              >
                Go to My Courses
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleCreateAssignment} className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Publish Written Assignment</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={asgCourseId}
                  onChange={(e) => setAsgCourseId(e.target.value)}
                  disabled={data.courses.length === 0}
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
                >
                  {data.courses.map((c) => (
                    <option key={c.id} value={String(c.id)}>{c.code} · {c.title}</option>
                  ))}
                </select>
                <input
                  type="date"
                  required
                  value={asgDue}
                  onChange={(e) => setAsgDue(e.target.value)}
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <input
                type="text"
                required
                value={asgTitle}
                onChange={(e) => setAsgTitle(e.target.value)}
                placeholder="Assignment title"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <textarea
                rows={2}
                value={asgDesc}
                onChange={(e) => setAsgDesc(e.target.value)}
                placeholder="Assignment instructions..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={data.courses.length === 0 || busyAction === 'create_asg'}
                className="sp-gradient-btn px-5 py-2 text-sm font-semibold disabled:opacity-50 rounded-lg"
              >
                {busyAction === 'create_asg' ? 'Publishing...' : 'Publish Assignment'}
              </button>
            </form>

            <form onSubmit={handleAssignQuiz} className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Assign Course Quiz Checkpoint</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={quizCourseId}
                  onChange={(e) => setQuizCourseId(e.target.value)}
                  disabled={data.courses.length === 0}
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
                >
                  {data.courses.map((c) => (
                    <option key={c.id} value={String(c.id)}>{c.code} · {c.title}</option>
                  ))}
                </select>
                <select
                  value={quizDifficulty}
                  onChange={(e) => setQuizDifficulty(e.target.value as 'Easy' | 'Medium' | 'Hard')}
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="Easy">Easy</option>
                  <option value="Medium">Medium</option>
                  <option value="Hard">Hard</option>
                </select>
              </div>
              <input
                type="text"
                required
                value={quizTitle}
                onChange={(e) => setQuizTitle(e.target.value)}
                placeholder="Quiz title (e.g. Week 4 B-Tree Checkpoint)"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  value={quizChapter}
                  onChange={(e) => setQuizChapter(e.target.value)}
                  placeholder="Chapter / Topic"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="number"
                  min={5}
                  max={60}
                  value={quizTimeLimit}
                  onChange={(e) => setQuizTimeLimit(Number(e.target.value))}
                  placeholder="Minutes"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <button
                type="submit"
                disabled={data.courses.length === 0 || busyAction === 'assign_quiz'}
                className="px-5 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
              >
                {busyAction === 'assign_quiz' ? 'Assigning...' : 'Assign Quiz to Class'}
              </button>
            </form>
          </div>

          <div className="space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Written Assignment Submissions</h2>
            {data.submissions.length === 0 ? (
              <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
                No student submissions awaiting review.
              </div>
            ) : (
              data.submissions.map((s) => {
                const g = gradeInputs[s.id] || { score: String(s.score ?? ''), feedback: s.teacher_feedback || '' };
                return (
                  <div key={s.id} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-semibold text-slate-900 dark:text-white">{s.student_name} · {s.course_code}</span>
                      <span>{s.assignment_title} (Max {s.max_score})</span>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-3 rounded-lg">
                      {s.submission_text}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={s.max_score}
                        value={g.score}
                        onChange={(e) => setGradeInputs({ ...gradeInputs, [s.id]: { ...g, score: e.target.value } })}
                        placeholder="Score"
                        className="w-24 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        value={g.feedback}
                        onChange={(e) => setGradeInputs({ ...gradeInputs, [s.id]: { ...g, feedback: e.target.value } })}
                        placeholder="Provide constructive feedback..."
                        className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        disabled={busyAction === `grade_${s.id}`}
                        onClick={() => void handleGrade(s.id)}
                        className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 disabled:opacity-50 rounded-lg"
                      >
                        {busyAction === `grade_${s.id}` ? 'Saving...' : 'Save Grade'}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Quiz Attempt Review & Teacher Score Override */}
          <div className="space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Student Quiz Attempts &amp; Rubric Score Overrides ({quizAttempts.length})
            </h2>
            {quizAttempts.length === 0 ? (
              <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
                No quiz attempts from your enrolled students yet.
              </div>
            ) : (
              quizAttempts.slice(0, 10).map((att) => (
                <div key={att.id} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">{att.student_name}</span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="text-blue-600 dark:text-blue-400 font-semibold">{att.quiz_title}</span>
                    </div>
                    <span className="font-mono font-bold tabular-nums">
                      Score: {att.score_pct}% ({att.correct_count}/{att.total_questions})
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {att.answers.map((ans) => {
                      const maxPts = ans.max_points || 10;
                      const currentPts = ans.teacher_override_score ?? ans.points_awarded ?? (ans.is_correct ? maxPts : 0);
                      const draft = overrideInputs[ans.answer_id] || {
                        score: String(currentPts),
                        note: ans.teacher_override_note || '',
                      };
                      return (
                        <div key={ans.answer_id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              [{ans.question_type.toUpperCase()}] {ans.prompt}
                            </span>
                            <span className="font-mono shrink-0">
                              {currentPts}/{maxPts} pts ({ans.graded_by || 'auto'})
                            </span>
                          </div>
                          <div className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                            <span className="font-semibold">Student answer:</span> {ans.user_answer}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <input
                              type="number"
                              min={0}
                              max={maxPts}
                              value={draft.score}
                              onChange={(e) =>
                                setOverrideInputs({ ...overrideInputs, [ans.answer_id]: { ...draft, score: e.target.value } })
                              }
                              className="w-20 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                              title={`Override points (0-${maxPts})`}
                            />
                            <input
                              type="text"
                              value={draft.note}
                              onChange={(e) =>
                                setOverrideInputs({ ...overrideInputs, [ans.answer_id]: { ...draft, note: e.target.value } })
                              }
                              placeholder="Instructor override feedback note..."
                              className="flex-1 min-w-[180px] px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            />
                            <button
                              type="button"
                              disabled={busyAction === `override_${ans.answer_id}`}
                              onClick={() => void handleOverrideQuizScore(att.id, ans.answer_id)}
                              className="px-3 py-1 font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50"
                            >
                              {busyAction === `override_${ans.answer_id}` ? 'Saving...' : 'Override Score'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* STUDENT PERFORMANCE */}
      {activeTab === 'teacher_students' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Authorized Student Performance</h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Showing only students currently enrolled in courses you teach.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Search student or course..."
                className="w-full ps-9 pe-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          </div>
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
            {data.students.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No enrolled students found in your courses.</div>
            ) : (
              <table className="w-full text-start text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Student</th>
                    <th className="py-3 px-4">Course</th>
                    <th className="py-3 px-4 text-end">Course Progress</th>
                    <th className="py-3 px-4 text-end">Average Quiz Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {data.students
                    .filter((st) => {
                      if (!studentSearch.trim()) return true;
                      const q = studentSearch.toLowerCase();
                      return (
                        st.full_name.toLowerCase().includes(q) ||
                        st.email.toLowerCase().includes(q) ||
                        st.course_code.toLowerCase().includes(q) ||
                        st.course_title.toLowerCase().includes(q)
                      );
                    })
                    .map((st, idx) => (
                      <tr key={idx}>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900 dark:text-white">{st.full_name}</div>
                          <div className="text-xs text-slate-500">{st.email}</div>
                        </td>
                        <td className="py-3 px-4 text-xs">{st.course_code} · {st.course_title}</td>
                        <td className="py-3 px-4 text-end font-mono tabular-nums">{st.progress_pct}%</td>
                        <td className="py-3 px-4 text-end font-mono font-bold tabular-nums">{st.avg_quiz_score}%</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(materialToDelete)}
        title="Delete Lecture Material?"
        message={materialToDelete ? `Permanently delete "${materialToDelete.title}"?` : ''}
        confirmLabel="Delete Material"
        busy={busyAction !== null}
        onConfirm={() => void confirmDeleteMaterial()}
        onCancel={() => setMaterialToDelete(null)}
      />

      <ConfirmDialog
        open={Boolean(lessonToDelete)}
        title="Delete Course Lesson?"
        message={lessonToDelete ? `Remove lesson "${lessonToDelete.title}" from the course curriculum?` : ''}
        confirmLabel="Delete Lesson"
        busy={busyAction !== null}
        onConfirm={() => void confirmDeleteLesson()}
        onCancel={() => setLessonToDelete(null)}
      />

      {previewMaterial && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          onClick={() => setPreviewMaterial(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full max-h-[80vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">{previewMaterial.title}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">{previewMaterial.subject}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewMaterial(null)}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Close
              </button>
            </div>
            <div className="p-6 overflow-y-auto text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap font-mono leading-relaxed">
              {previewMaterial.extracted_text || 'No extracted text available.'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
