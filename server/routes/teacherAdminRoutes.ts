import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, getNumericPlatformSetting } from '../db.ts';
import { requireAuth, requireRole, logAudit, type AuthRequest } from '../auth.ts';
import { processUploadedDocument } from '../services/documentProcessor.ts';
import {
  saveUploadedFile,
  deleteStoredFile,
  validateFileSignature,
  normalizeSupportedFileExt,
  type SupportedFileType,
} from '../services/fileStorage.ts';
import { getAiRuntimeStatus } from '../services/aiService.ts';

export const teacherAdminRouter = Router();

function parsePositiveId(raw: string | number | undefined | null): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

teacherAdminRouter.use(requireAuth);

// ========================
// TEACHER PORTAL ROUTES
// ========================
teacherAdminRouter.get('/teacher/overview', requireRole('teacher'), (req: AuthRequest, res) => {
  const tid = req.user!.id;
  const courses = db
    .prepare(`
      SELECT c.*, (SELECT COUNT(*) FROM enrollments WHERE course_id = c.id) as student_count
      FROM courses c WHERE c.teacher_id = ? ORDER BY c.id DESC
    `)
    .all(tid);

  const assignments = db
    .prepare(`
      SELECT a.*, c.code as course_code, c.title as course_title,
             (SELECT COUNT(*) FROM assignment_submissions WHERE assignment_id = a.id) as submission_count
      FROM assignments a
      JOIN courses c ON c.id = a.course_id
      WHERE a.teacher_id = ?
      ORDER BY a.id DESC
    `)
    .all(tid);

  const submissions = db
    .prepare(`
      SELECT s.*, a.title as assignment_title, a.max_score, u.full_name as student_name, c.code as course_code
      FROM assignment_submissions s
      JOIN assignments a ON a.id = s.assignment_id
      JOIN courses c ON c.id = a.course_id
      JOIN users u ON u.id = s.student_id
      WHERE a.teacher_id = ?
      ORDER BY s.id DESC
    `)
    .all(tid);

  // Strict authorization: only students enrolled in courses owned by this teacher,
  // and quiz averages scoped to quizzes owned/assigned in this teacher's courses
  const students = db
    .prepare(`
      SELECT DISTINCT u.id, u.full_name, u.email, c.code as course_code, c.title as course_title, e.progress_pct,
             COALESCE((
               SELECT ROUND(AVG(qa.score_pct))
               FROM quiz_attempts qa
               JOIN quizzes q ON q.id = qa.quiz_id
               WHERE qa.user_id = u.id
                 AND (q.course_id = c.id OR q.user_id = ?)
             ), 0) as avg_quiz_score
      FROM enrollments e
      JOIN courses c ON c.id = e.course_id
      JOIN users u ON u.id = e.student_id
      WHERE c.teacher_id = ?
      ORDER BY u.full_name ASC
    `)
    .all(tid, tid);

  const materials = db
    .prepare(`
      SELECT d.id, d.title, d.original_filename, d.file_type, d.subject, d.processing_status,
             CASE WHEN d.storage_path IS NOT NULL AND d.storage_path != '' THEN 1 ELSE 0 END as has_file,
             d.created_at, c.code as course_code
      FROM documents d
      LEFT JOIN courses c ON c.id = d.course_id
      WHERE d.user_id = ?
      ORDER BY d.id DESC
    `)
    .all(tid);

  const lessons = db
    .prepare(`
      SELECT l.*, c.code as course_code, c.title as course_title
      FROM course_lessons l
      JOIN courses c ON c.id = l.course_id
      WHERE c.teacher_id = ?
      ORDER BY l.course_id ASC, l.sort_order ASC, l.id ASC
    `)
    .all(tid);

  res.json({ courses, assignments, submissions, students, materials, lessons });
});

teacherAdminRouter.post('/teacher/courses', requireRole('teacher'), (req: AuthRequest, res) => {
  const tid = req.user!.id;
  const { code, title, subject, description } = req.body as {
    code?: string;
    title?: string;
    subject?: string;
    description?: string;
  };
  if (!code?.trim() || !title?.trim() || !subject?.trim()) {
    res.status(400).json({ error: 'Course code, title, and subject are required.' });
    return;
  }
  const orgMember = db
    .prepare(
      "SELECT org_id FROM organization_members WHERE user_id = ? AND role IN ('teacher', 'org_admin') ORDER BY id DESC LIMIT 1"
    )
    .get(tid) as { org_id: number } | undefined;

  const enrollCode = `${code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const insert = db
    .prepare(
      'INSERT INTO courses (teacher_id, org_id, code, title, subject, description, enrollment_code) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(tid, orgMember?.org_id ?? null, code.trim().toUpperCase(), title.trim(), subject.trim(), description?.trim() || '', enrollCode);

  logAudit(tid, 'COURSE_CREATED', 'course', String(insert.lastInsertRowid), { orgId: orgMember?.org_id ?? null });
  res.status(201).json({ course: db.prepare('SELECT * FROM courses WHERE id = ?').get(Number(insert.lastInsertRowid)) });
});

teacherAdminRouter.post('/teacher/courses/:id/upload', requireRole('teacher'), (req: AuthRequest, res) => {
  upload.single('file')(req, res, (err) => {
    if (err || !req.file) {
      res.status(400).json({ error: err?.message || 'Lecture file is required.' });
      return;
    }
    const tid = req.user!.id;
    const courseId = parsePositiveId(req.params.id);
    if (!courseId) {
      res.status(400).json({ error: 'Invalid course ID.' });
      return;
    }
    const course = db.prepare('SELECT * FROM courses WHERE id = ? AND teacher_id = ?').get(courseId, tid) as
      | { id: number; subject: string }
      | undefined;

    if (!course) {
      res.status(403).json({ error: 'You are not authorized to upload materials to this course.' });
      return;
    }

    const file = req.file;
    const maxMb = getNumericPlatformSetting('max_upload_mb', 15, 1, 50);
    if (file.size === 0) {
      res.status(400).json({ error: 'Uploaded file is empty.' });
      return;
    }
    if (file.size > maxMb * 1024 * 1024) {
      res.status(400).json({ error: `File exceeds configured ${maxMb} MB limit.` });
      return;
    }
    const ext = normalizeSupportedFileExt(file.originalname);
    if (!ext) {
      res.status(400).json({ error: 'Only PDF, DOCX, PPTX, TXT, MD, PNG, JPG, or WEBP files are allowed.' });
      return;
    }
    const sigCheck = validateFileSignature(file.buffer, ext);
    if (!sigCheck.valid) {
      res.status(400).json({ error: sigCheck.error || 'Unsupported or corrupted file signature.' });
      return;
    }

    const title = String(req.body.title || path.basename(file.originalname, path.extname(file.originalname))).trim();
    let storagePath = '';
    try {
      storagePath = saveUploadedFile(file.buffer, file.originalname);
    } catch (storageErr) {
      res.status(400).json({ error: storageErr instanceof Error ? storageErr.message : 'Failed to save lecture file.' });
      return;
    }

    let docId = 0;
    try {
      const insert = db
        .prepare(`
          INSERT INTO documents (user_id, course_id, title, original_filename, storage_path, file_type, file_size_bytes, subject, processing_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'uploading')
        `)
        .run(tid, course.id, title, file.originalname, storagePath, ext, file.size, course.subject);
      docId = Number(insert.lastInsertRowid);
    } catch (dbErr) {
      deleteStoredFile(storagePath);
      res.status(500).json({ error: dbErr instanceof Error ? dbErr.message : 'Database insert failed.' });
      return;
    }

    setImmediate(() => {
      void processUploadedDocument(docId, file.buffer, ext as SupportedFileType);
    });

    logAudit(tid, 'TEACHER_LECTURE_UPLOADED', 'document', String(docId), { courseId });
    res.status(201).json({
      document: db
        .prepare(`
          SELECT id, user_id, course_id, title, original_filename, file_type, file_size_bytes, subject, page_count,
                 processing_status,
                 CASE WHEN storage_path IS NOT NULL AND storage_path != '' THEN 1 ELSE 0 END as has_file,
                 created_at
          FROM documents WHERE id = ?
        `)
        .get(docId),
    });
  });
});

teacherAdminRouter.post('/teacher/assignments', requireRole('teacher'), (req: AuthRequest, res) => {
  const tid = req.user!.id;
  const { courseId, title, description, dueDate, maxScore } = req.body as {
    courseId?: number;
    title?: string;
    description?: string;
    dueDate?: string;
    maxScore?: number;
  };
  const cid = Number(courseId);
  if (!Number.isInteger(cid) || cid <= 0) {
    res.status(400).json({ error: 'Please select a valid course.' });
    return;
  }
  const course = db.prepare('SELECT id FROM courses WHERE id = ? AND teacher_id = ?').get(cid, tid);
  if (!course) {
    res.status(403).json({ error: 'You are not authorized to create assignments for this course.' });
    return;
  }
  if (!title?.trim() || !dueDate?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate.trim())) {
    res.status(400).json({ error: 'Title and valid due date (YYYY-MM-DD) are required.' });
    return;
  }
  const safeMax = Math.min(Math.max(Math.round(Number(maxScore) || 100), 1), 1000);
  const insert = db
    .prepare('INSERT INTO assignments (course_id, teacher_id, title, description, due_date, max_score) VALUES (?, ?, ?, ?, ?, ?)')
    .run(cid, tid, title.trim(), description?.trim() || '', dueDate.trim(), safeMax);
  res.status(201).json({ assignment: db.prepare('SELECT * FROM assignments WHERE id = ?').get(Number(insert.lastInsertRowid)) });
});

teacherAdminRouter.post('/teacher/quizzes/assign', requireRole('teacher'), (req: AuthRequest, res) => {
  const tid = req.user!.id;
  const { courseId, title, chapter, difficulty, timeLimitMins } = req.body as {
    courseId?: number;
    title?: string;
    chapter?: string;
    difficulty?: 'Easy' | 'Medium' | 'Hard';
    timeLimitMins?: number;
  };
  const course = db.prepare('SELECT id, subject FROM courses WHERE id = ? AND teacher_id = ?').get(Number(courseId), tid) as
    | { id: number; subject: string }
    | undefined;
  if (!course) {
    res.status(403).json({ error: 'You are not authorized to assign quizzes to this course.' });
    return;
  }
  if (!title?.trim()) {
    res.status(400).json({ error: 'Quiz title is required.' });
    return;
  }
  const safeDiff = difficulty === 'Easy' || difficulty === 'Hard' ? difficulty : 'Medium';
  const quizInsert = db
    .prepare(
      'INSERT INTO quizzes (user_id, course_id, title, subject, chapter, difficulty, time_limit_mins, is_assigned) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
    )
    .run(tid, course.id, title.trim(), course.subject, chapter?.trim() || title.trim(), safeDiff, Number(timeLimitMins) || 15);
  const quizId = Number(quizInsert.lastInsertRowid);
  db.prepare(
    'INSERT INTO questions (quiz_id, question_type, prompt, options_json, correct_answer, explanation, topic_tag) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    quizId,
    'mcq',
    `Core concept check for ${chapter?.trim() || course.subject}: Which practice ensures reliable understanding before exams?`,
    JSON.stringify(['Reviewing primary lecture derivations', 'Skipping definitions', 'Guessing without examples', 'Ignoring edge cases']),
    'Reviewing primary lecture derivations',
    'Assigned diagnostic checkpoint created by your instructor.',
    chapter?.trim() || course.subject
  );
  logAudit(tid, 'TEACHER_QUIZ_ASSIGNED', 'quiz', String(quizId), { courseId: course.id });
  res.status(201).json({ quiz: db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId) });
});

teacherAdminRouter.patch('/teacher/submissions/:id/grade', requireRole('teacher'), (req: AuthRequest, res) => {
  const tid = req.user!.id;
  const subId = parsePositiveId(req.params.id);
  if (!subId) {
    res.status(400).json({ error: 'Invalid submission ID.' });
    return;
  }
  const { score, feedback } = req.body as { score?: number; feedback?: string };

  const owned = db
    .prepare(`
      SELECT s.id, a.max_score FROM assignment_submissions s
      JOIN assignments a ON a.id = s.assignment_id
      WHERE s.id = ? AND a.teacher_id = ?
    `)
    .get(subId, tid) as { id: number; max_score: number } | undefined;
  if (!owned) {
    res.status(403).json({ error: 'Not authorized to grade this submission.' });
    return;
  }

  const numericScore = Number(score);
  if (Number.isNaN(numericScore) || numericScore < 0 || numericScore > owned.max_score) {
    res.status(400).json({ error: `Score must be between 0 and ${owned.max_score}.` });
    return;
  }

  const result = db
    .prepare('UPDATE assignment_submissions SET score = ?, teacher_feedback = ? WHERE id = ?')
    .run(numericScore, feedback?.trim() || '', subId);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Submission not found.' });
    return;
  }
  logAudit(tid, 'ASSIGNMENT_GRADED', 'submission', String(subId), { score: numericScore });
  res.json({ ok: true, score: numericScore });
});

teacherAdminRouter.post('/teacher/courses/:id/lessons', requireRole('teacher'), (req: AuthRequest, res) => {
  const tid = req.user!.id;
  const courseId = parsePositiveId(req.params.id);
  if (!courseId) {
    res.status(400).json({ error: 'Invalid course ID.' });
    return;
  }
  const course = db.prepare('SELECT id FROM courses WHERE id = ? AND teacher_id = ?').get(courseId, tid);
  if (!course) {
    res.status(403).json({ error: 'Not authorized to publish lessons to this course.' });
    return;
  }
  const { title, contentMarkdown, durationMins, sortOrder } = req.body as {
    title?: string;
    contentMarkdown?: string;
    durationMins?: number;
    sortOrder?: number;
  };
  if (!title?.trim() || !contentMarkdown?.trim()) {
    res.status(400).json({ error: 'Lesson title and content are required.' });
    return;
  }
  const safeDuration = Math.min(Math.max(Math.round(Number(durationMins) || 25), 5), 240);
  const safeOrder = Math.max(1, Math.round(Number(sortOrder) || 1));

  const ins = db
    .prepare(
      'INSERT INTO course_lessons (course_id, teacher_id, title, content_markdown, duration_mins, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(courseId, tid, title.trim(), contentMarkdown.trim(), safeDuration, safeOrder);

  logAudit(tid, 'TEACHER_LESSON_CREATED', 'course_lesson', String(ins.lastInsertRowid), { courseId });
  res.status(201).json({ lesson: db.prepare('SELECT * FROM course_lessons WHERE id = ?').get(Number(ins.lastInsertRowid)) });
});

teacherAdminRouter.delete('/teacher/lessons/:lessonId', requireRole('teacher'), (req: AuthRequest, res) => {
  const tid = req.user!.id;
  const lessonId = parsePositiveId(req.params.lessonId);
  if (!lessonId) {
    res.status(400).json({ error: 'Invalid lesson ID.' });
    return;
  }
  const del = db
    .prepare(
      'DELETE FROM course_lessons WHERE id = ? AND course_id IN (SELECT id FROM courses WHERE teacher_id = ?)'
    )
    .run(lessonId, tid);
  if (del.changes === 0) {
    res.status(404).json({ error: 'Lesson not found or not owned by you.' });
    return;
  }
  logAudit(tid, 'TEACHER_LESSON_DELETED', 'course_lesson', String(lessonId));
  res.json({ ok: true });
});

teacherAdminRouter.get('/teacher/quiz-attempts', requireRole('teacher'), (req: AuthRequest, res) => {
  const tid = req.user!.id;
  const attempts = db
    .prepare(`
      SELECT DISTINCT qa.id, qa.quiz_id, qa.user_id, qa.score_pct, qa.correct_count, qa.total_questions, qa.completed_at,
             q.title as quiz_title, q.subject, q.chapter, q.course_id,
             u.full_name as student_name, u.email as student_email
      FROM quiz_attempts qa
      JOIN quizzes q ON q.id = qa.quiz_id
      JOIN users u ON u.id = qa.user_id
      LEFT JOIN courses c ON c.id = q.course_id
      WHERE (c.teacher_id = ? OR q.user_id = ?)
      ORDER BY qa.id DESC
      LIMIT 30
    `)
    .all(tid, tid) as Array<Record<string, unknown> & { id: number }>;

  const ansStmt = db.prepare(`
    SELECT a.id as answer_id, a.question_id, a.user_answer, a.is_correct, a.points_awarded,
           a.teacher_override_score, a.teacher_override_note, a.graded_by, a.feedback,
           qs.question_type, qs.prompt, qs.correct_answer, qs.max_points, qs.rubric_json
    FROM answers a
    JOIN questions qs ON qs.id = a.question_id
    WHERE a.attempt_id = ?
    ORDER BY a.id ASC
  `);

  const enriched = attempts.map((att) => ({
    ...att,
    answers: ansStmt.all(att.id),
  }));

  res.json({ attempts: enriched });
});

teacherAdminRouter.patch('/teacher/quiz-attempts/:attemptId/override', requireRole('teacher'), (req: AuthRequest, res) => {
  const tid = req.user!.id;
  const attemptId = parsePositiveId(req.params.attemptId);
  if (!attemptId) {
    res.status(400).json({ error: 'Invalid attempt ID.' });
    return;
  }

  const { answerId, overrideScore, note } = req.body as {
    answerId?: number;
    overrideScore?: number;
    note?: string;
  };
  const parsedAnsId = parsePositiveId(answerId);
  if (!parsedAnsId) {
    res.status(400).json({ error: 'Valid answer ID is required.' });
    return;
  }

  const ownership = db
    .prepare(`
      SELECT qa.id, qa.user_id as student_id, q.title as quiz_title
      FROM quiz_attempts qa
      JOIN quizzes q ON q.id = qa.quiz_id
      LEFT JOIN courses c ON c.id = q.course_id
      WHERE qa.id = ? AND (c.teacher_id = ? OR q.user_id = ?)
      LIMIT 1
    `)
    .get(attemptId, tid, tid) as { id: number; student_id: number; quiz_title: string } | undefined;

  if (!ownership) {
    res.status(403).json({ error: 'You are not authorized to override grades for this quiz attempt.' });
    return;
  }

  const answerRow = db
    .prepare(`
      SELECT a.id, qs.max_points
      FROM answers a
      JOIN questions qs ON qs.id = a.question_id
      WHERE a.id = ? AND a.attempt_id = ?
    `)
    .get(parsedAnsId, attemptId) as { id: number; max_points: number | null } | undefined;

  if (!answerRow) {
    res.status(404).json({ error: 'Answer record not found for this quiz attempt.' });
    return;
  }

  const maxPts = answerRow.max_points && answerRow.max_points > 0 ? answerRow.max_points : 10;
  const numericScore = Number(overrideScore);
  if (Number.isNaN(numericScore) || numericScore < 0 || numericScore > maxPts) {
    res.status(400).json({ error: `Override score must be between 0 and ${maxPts}.` });
    return;
  }

  const isCorrectOverride = numericScore >= maxPts * 0.5 ? 1 : 0;
  db.prepare(`
    UPDATE answers
    SET teacher_override_score = ?,
        points_awarded = ?,
        teacher_override_note = ?,
        is_correct = ?,
        graded_by = 'teacher_override'
    WHERE id = ? AND attempt_id = ?
  `).run(numericScore, numericScore, note?.trim() || 'Reviewed by instructor.', isCorrectOverride, parsedAnsId, attemptId);

  const allAnswers = db
    .prepare(`
      SELECT a.is_correct, a.points_awarded, a.teacher_override_score, qs.max_points
      FROM answers a
      JOIN questions qs ON qs.id = a.question_id
      WHERE a.attempt_id = ?
    `)
    .all(attemptId) as Array<{
    is_correct: number;
    points_awarded: number | null;
    teacher_override_score: number | null;
    max_points: number | null;
  }>;

  let earnedTotal = 0;
  let maxTotal = 0;
  let correctTotal = 0;
  for (const row of allAnswers) {
    const rowMax = row.max_points && row.max_points > 0 ? row.max_points : 10;
    const rowEarned = row.teacher_override_score ?? row.points_awarded ?? (row.is_correct ? rowMax : 0);
    earnedTotal += rowEarned;
    maxTotal += rowMax;
    if (row.is_correct) correctTotal++;
  }
  const newScorePct = maxTotal > 0 ? Math.round((earnedTotal / maxTotal) * 100) : 0;

  db.prepare('UPDATE quiz_attempts SET score_pct = ?, correct_count = ? WHERE id = ?').run(
    newScorePct,
    correctTotal,
    attemptId
  );

  db.prepare('INSERT INTO notifications (user_id, title, body, category) VALUES (?, ?, ?, ?)').run(
    ownership.student_id,
    'Quiz Grade Updated by Instructor',
    `Your instructor reviewed "${ownership.quiz_title}". Updated attempt score: ${newScorePct}%.`,
    'grade'
  );
  logAudit(tid, 'TEACHER_QUIZ_SCORE_OVERRIDDEN', 'quiz_attempt', String(attemptId), {
    answerId: parsedAnsId,
    overrideScore: numericScore,
    newScorePct,
  });

  res.json({ ok: true, scorePct: newScorePct, correctCount: correctTotal });
});

// ========================
// ADMIN CONSOLE ROUTES
// ========================
teacherAdminRouter.get('/admin/overview', requireRole('admin'), (_req: AuthRequest, res) => {
  const totalUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  const totalStudents = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'student'").get() as { c: number }).c;
  const totalTeachers = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'teacher'").get() as { c: number }).c;
  const activeUsers = (db.prepare('SELECT COUNT(*) as c FROM users WHERE is_active = 1').get() as { c: number }).c;
  const uploadedDocs = (db.prepare('SELECT COUNT(*) as c FROM documents').get() as { c: number }).c;
  const aiRequests = (db.prepare('SELECT COUNT(*) as c FROM ai_telemetry').get() as { c: number }).c;
  const quizStats = db
    .prepare('SELECT COUNT(*) as attempts, COALESCE(ROUND(AVG(score_pct)), 0) as avg_score FROM quiz_attempts')
    .get();
  const subStats = db.prepare('SELECT plan_tier, COUNT(*) as count FROM subscriptions GROUP BY plan_tier').all();

  res.json({
    stats: { totalUsers, totalStudents, totalTeachers, activeUsers, uploadedDocs, aiRequests },
    quizStats,
    subStats,
  });
});

teacherAdminRouter.get('/admin/users', requireRole('admin'), (_req: AuthRequest, res) => {
  const users = db
    .prepare(`
      SELECT u.id, u.email, u.full_name, u.role, u.is_demo, u.is_active, u.created_at,
             s.plan_tier
      FROM users u
      LEFT JOIN subscriptions s ON s.user_id = u.id
      ORDER BY u.id DESC
    `)
    .all();
  res.json({ users });
});

teacherAdminRouter.patch('/admin/users/:id', requireRole('admin'), (req: AuthRequest, res) => {
  const targetId = parsePositiveId(req.params.id);
  if (!targetId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  const { isActive, role } = req.body as { isActive?: boolean; role?: string };
  if (role !== undefined && !['student', 'teacher', 'admin'].includes(role)) {
    res.status(400).json({ error: 'Invalid user role specified.' });
    return;
  }
  if (targetId === req.user!.id && isActive === false) {
    res.status(400).json({ error: 'Cannot deactivate your own administrator account.' });
    return;
  }
  if (targetId === req.user!.id && role && role !== 'admin') {
    res.status(400).json({ error: 'Cannot demote your own administrator role.' });
    return;
  }

  const target = db.prepare('SELECT id, role, is_active FROM users WHERE id = ?').get(targetId) as
    | { id: number; role: string; is_active: number }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  if (target.role === 'admin' && target.is_active === 1 && (isActive === false || (role && role !== 'admin'))) {
    const activeAdminCount = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin' AND is_active = 1").get() as { c: number }
    ).c;
    if (activeAdminCount <= 1) {
      res.status(400).json({ error: 'Cannot suspend or demote the last active administrator.' });
      return;
    }
  }

  db.prepare(`
    UPDATE users
    SET is_active = COALESCE(?, is_active),
        role = COALESCE(?, role),
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    isActive === undefined ? null : isActive ? 1 : 0,
    role ?? null,
    targetId
  );
  logAudit(req.user!.id, 'ADMIN_USER_UPDATED', 'user', String(targetId), { isActive, role });
  res.json({ ok: true });
});

teacherAdminRouter.get('/admin/courses', requireRole('admin'), (_req: AuthRequest, res) => {
  const courses = db
    .prepare(`
      SELECT c.*, u.full_name as teacher_name,
             (SELECT COUNT(*) FROM enrollments WHERE course_id = c.id) as student_count
      FROM courses c
      JOIN users u ON u.id = c.teacher_id
      ORDER BY c.id DESC
    `)
    .all();
  res.json({ courses });
});

teacherAdminRouter.delete('/admin/courses/:id', requireRole('admin'), (req: AuthRequest, res) => {
  const cid = parsePositiveId(req.params.id);
  if (!cid) {
    res.status(400).json({ error: 'Invalid course ID.' });
    return;
  }
  const result = db.prepare('DELETE FROM courses WHERE id = ?').run(cid);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Course not found.' });
    return;
  }
  logAudit(req.user!.id, 'ADMIN_COURSE_DELETED', 'course', String(cid));
  res.json({ ok: true });
});

teacherAdminRouter.get('/admin/moderation', requireRole('admin'), (_req: AuthRequest, res) => {
  const reports = db
    .prepare(`
      SELECT r.*, p.title as post_title, p.body as post_body, p.subject,
             u.full_name as reporter_name, author.full_name as author_name
      FROM content_reports r
      JOIN discussion_posts p ON p.id = r.post_id
      JOIN users u ON u.id = r.reporter_id
      JOIN users author ON author.id = p.user_id
      ORDER BY r.id DESC
    `)
    .all();
  res.json({ reports });
});

teacherAdminRouter.patch('/admin/moderation/:reportId', requireRole('admin'), (req: AuthRequest, res) => {
  const reportId = parsePositiveId(req.params.reportId);
  if (!reportId) {
    res.status(400).json({ error: 'Invalid report ID.' });
    return;
  }
  const { action } = req.body as { action?: 'dismiss' | 'remove_post' };
  if (action !== 'dismiss' && action !== 'remove_post') {
    res.status(400).json({ error: 'Moderation action must be dismiss or remove_post.' });
    return;
  }
  const report = db.prepare('SELECT * FROM content_reports WHERE id = ?').get(reportId) as
    | { id: number; post_id: number }
    | undefined;
  if (!report) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }

  if (action === 'remove_post') {
    db.prepare('DELETE FROM discussion_posts WHERE id = ?').run(report.post_id);
  } else {
    db.prepare('UPDATE discussion_posts SET is_reported = 0 WHERE id = ?').run(report.post_id);
    db.prepare("UPDATE content_reports SET status = 'dismissed' WHERE id = ?").run(reportId);
  }
  logAudit(req.user!.id, 'CONTENT_MODERATION_ACTION', 'content_report', String(reportId), { action });
  res.json({ ok: true });
});

teacherAdminRouter.get('/admin/subscriptions', requireRole('admin'), (_req: AuthRequest, res) => {
  const subscriptions = db
    .prepare(`
      SELECT s.*, u.full_name, u.email, u.role
      FROM subscriptions s
      JOIN users u ON u.id = s.user_id
      ORDER BY s.id DESC
    `)
    .all();
  const payments = db
    .prepare(`
      SELECT p.*, u.email
      FROM payments p
      JOIN users u ON u.id = p.user_id
      ORDER BY p.id DESC LIMIT 30
    `)
    .all();
  res.json({ subscriptions, payments });
});

teacherAdminRouter.patch('/admin/subscriptions/:userId', requireRole('admin'), (req: AuthRequest, res) => {
  const targetUid = parsePositiveId(req.params.userId);
  if (!targetUid) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  const { planTier } = req.body as { planTier?: 'free' | 'premium' | 'institution' };
  if (!planTier || !['free', 'premium', 'institution'].includes(planTier)) {
    res.status(400).json({ error: 'Invalid plan tier.' });
    return;
  }
  const limits =
    planTier === 'institution' ? { doc: 250, ai: 1000 } : planTier === 'premium' ? { doc: 50, ai: 200 } : { doc: 10, ai: 30 };
  const result = db.prepare(`
    UPDATE subscriptions SET plan_tier = ?, doc_limit = ?, ai_daily_limit = ?, updated_at = datetime('now')
    WHERE user_id = ?
  `).run(planTier, limits.doc, limits.ai, targetUid);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Subscription record not found for user.' });
    return;
  }
  logAudit(req.user!.id, 'ADMIN_SUBSCRIPTION_UPDATED', 'subscription', String(targetUid), { planTier });
  res.json({ ok: true });
});

teacherAdminRouter.get('/admin/monitoring', requireRole('admin'), (_req: AuthRequest, res) => {
  const telemetry = db.prepare('SELECT * FROM ai_telemetry ORDER BY id DESC LIMIT 40').all();
  const summary = db
    .prepare(`
      SELECT
        COUNT(*) as total_calls,
        COALESCE(SUM(CASE WHEN status = 'success' OR status = 'retried_success' THEN 1 ELSE 0 END), 0) as successful_calls,
        COALESCE(SUM(CASE WHEN fallback_used = 1 THEN 1 ELSE 0 END), 0) as fallback_calls,
        COALESCE(SUM(CASE WHEN status IN ('failed', 'rate_limited') THEN 1 ELSE 0 END), 0) as failed_calls,
        COALESCE(ROUND(AVG(latency_ms)), 0) as avg_latency_ms
      FROM ai_telemetry
    `)
    .get();
  const auditLogs = db
    .prepare(`
      SELECT a.*, u.email as user_email
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.user_id
      ORDER BY a.id DESC LIMIT 40
    `)
    .all();
  const settings = db.prepare('SELECT * FROM platform_settings').all();
  const aiStatus = getAiRuntimeStatus();
  res.json({ telemetry, summary, auditLogs, settings, aiStatus });
});

teacherAdminRouter.get('/admin/organizations', requireRole('admin'), (_req: AuthRequest, res) => {
  const orgs = db
    .prepare(`
      SELECT o.*,
             (SELECT COUNT(*) FROM organization_members om WHERE om.org_id = o.id) as member_count,
             (SELECT COUNT(*) FROM courses c WHERE c.org_id = o.id) as course_count
      FROM organizations o
      ORDER BY o.id DESC
    `)
    .all() as Array<Record<string, unknown> & { id: number }>;

  const membersStmt = db.prepare(`
    SELECT om.*, u.full_name, u.email, u.role as user_role
    FROM organization_members om
    JOIN users u ON u.id = om.user_id
    WHERE om.org_id = ?
    ORDER BY om.id DESC
  `);

  const organizations = orgs.map((org) => ({
    ...org,
    members: membersStmt.all(org.id),
  }));
  res.json({ organizations });
});

teacherAdminRouter.post('/admin/organizations', requireRole('admin'), (req: AuthRequest, res) => {
  const { name, domain, country, seatLimit } = req.body as {
    name?: string;
    domain?: string;
    country?: string;
    seatLimit?: number;
  };
  if (!name?.trim() || name.trim().length < 2) {
    res.status(400).json({ error: 'Organization name must be at least 2 characters.' });
    return;
  }
  const safeSeats = Math.min(Math.max(Math.round(Number(seatLimit) || 100), 5), 10000);
  const ins = db
    .prepare('INSERT INTO organizations (name, domain, country, seat_limit, admin_user_id) VALUES (?, ?, ?, ?, ?)')
    .run(name.trim(), domain?.trim().toLowerCase() || '', country?.trim() || 'International', safeSeats, req.user!.id);

  logAudit(req.user!.id, 'ORGANIZATION_CREATED', 'organization', String(ins.lastInsertRowid));
  res.status(201).json({
    organization: db.prepare('SELECT * FROM organizations WHERE id = ?').get(Number(ins.lastInsertRowid)),
  });
});

teacherAdminRouter.post('/admin/organizations/:id/members', requireRole('admin'), (req: AuthRequest, res) => {
  const orgId = parsePositiveId(req.params.id);
  if (!orgId) {
    res.status(400).json({ error: 'Invalid organization ID.' });
    return;
  }
  const org = db.prepare('SELECT id, seat_limit FROM organizations WHERE id = ?').get(orgId) as
    | { id: number; seat_limit: number }
    | undefined;
  if (!org) {
    res.status(404).json({ error: 'Organization not found.' });
    return;
  }

  const { email, userId, role, classroomName } = req.body as {
    email?: string;
    userId?: number;
    role?: 'student' | 'teacher' | 'org_admin';
    classroomName?: string;
  };
  const memberUser = userId
    ? (db.prepare('SELECT id, email, full_name FROM users WHERE id = ?').get(Number(userId)) as
        | { id: number; email: string; full_name: string }
        | undefined)
    : email?.trim()
    ? (db.prepare('SELECT id, email, full_name FROM users WHERE email = ?').get(email.trim().toLowerCase()) as
        | { id: number; email: string; full_name: string }
        | undefined)
    : undefined;

  if (!memberUser) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }

  const currentMembers = (
    db.prepare('SELECT COUNT(*) as c FROM organization_members WHERE org_id = ?').get(orgId) as { c: number }
  ).c;
  if (currentMembers >= org.seat_limit) {
    res.status(400).json({ error: `Organization seat limit (${org.seat_limit}) reached.` });
    return;
  }

  const safeRole = role === 'teacher' || role === 'org_admin' ? role : 'student';
  db.prepare(
    'INSERT OR REPLACE INTO organization_members (org_id, user_id, role, classroom_name) VALUES (?, ?, ?, ?)'
  ).run(orgId, memberUser.id, safeRole, classroomName?.trim() || 'General Cohort');

  logAudit(req.user!.id, 'ORGANIZATION_MEMBER_ADDED', 'organization', String(orgId), {
    memberId: memberUser.id,
    role: safeRole,
  });
  res.status(201).json({ ok: true });
});

teacherAdminRouter.get('/admin/tickets', requireRole('admin'), (_req: AuthRequest, res) => {
  const tickets = db
    .prepare(`
      SELECT t.*, u.full_name as user_name, u.email as user_email, u.role as user_role
      FROM support_tickets t
      JOIN users u ON u.id = t.user_id
      ORDER BY CASE WHEN t.status = 'open' THEN 0 WHEN t.status = 'in_progress' THEN 1 ELSE 2 END, t.id DESC
    `)
    .all();
  res.json({ tickets });
});

teacherAdminRouter.patch('/admin/tickets/:id', requireRole('admin'), (req: AuthRequest, res) => {
  const ticketId = parsePositiveId(req.params.id);
  if (!ticketId) {
    res.status(400).json({ error: 'Invalid ticket ID.' });
    return;
  }
  const { status, adminReply } = req.body as {
    status?: 'open' | 'in_progress' | 'resolved';
    adminReply?: string;
  };
  if (status && !['open', 'in_progress', 'resolved'].includes(status)) {
    res.status(400).json({ error: 'Invalid ticket status.' });
    return;
  }
  const ticket = db.prepare('SELECT id, user_id, subject FROM support_tickets WHERE id = ?').get(ticketId) as
    | { id: number; user_id: number; subject: string }
    | undefined;
  if (!ticket) {
    res.status(404).json({ error: 'Support ticket not found.' });
    return;
  }

  db.prepare(`
    UPDATE support_tickets
    SET status = COALESCE(?, status),
        admin_reply = COALESCE(?, admin_reply),
        updated_at = datetime('now')
    WHERE id = ?
  `).run(status || null, adminReply?.trim() ?? null, ticketId);

  db.prepare('INSERT INTO notifications (user_id, title, body, category) VALUES (?, ?, ?, ?)').run(
    ticket.user_id,
    `Support Ticket #${ticketId} Updated`,
    `Status: ${status || 'updated'} — "${ticket.subject}". ${adminReply?.trim() ? adminReply.trim() : ''}`.trim(),
    'support'
  );
  logAudit(req.user!.id, 'ADMIN_TICKET_UPDATED', 'support_ticket', String(ticketId), { status });
  res.json({ ticket: db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(ticketId) });
});

teacherAdminRouter.put('/admin/settings', requireRole('admin'), (req: AuthRequest, res) => {
  const { primaryAiModel, fallbackAiModel, maxUploadMb, rateLimitRpm } = req.body as Record<string, string>;
  if (maxUploadMb !== undefined) {
    const mb = Number(maxUploadMb);
    if (!Number.isFinite(mb) || mb < 1 || mb > 50) {
      res.status(400).json({ error: 'Max upload size must be between 1 and 50 MB.' });
      return;
    }
  }
  if (rateLimitRpm !== undefined) {
    const rpm = Number(rateLimitRpm);
    if (!Number.isFinite(rpm) || rpm < 20 || rpm > 1000) {
      res.status(400).json({ error: 'Rate limit must be between 20 and 1000 requests per minute.' });
      return;
    }
  }
  const upsert = db.prepare("INSERT OR REPLACE INTO platform_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))");
  if (primaryAiModel?.trim()) upsert.run('primary_ai_model', primaryAiModel.trim());
  if (fallbackAiModel?.trim()) upsert.run('fallback_ai_model', fallbackAiModel.trim());
  if (maxUploadMb !== undefined) upsert.run('max_upload_mb', String(Math.round(Number(maxUploadMb))));
  if (rateLimitRpm !== undefined) upsert.run('rate_limit_rpm', String(Math.round(Number(rateLimitRpm))));
  logAudit(req.user!.id, 'PLATFORM_SETTINGS_UPDATED', 'settings', 'global');
  res.json({ settings: db.prepare('SELECT * FROM platform_settings').all() });
});

teacherAdminRouter.get('/admin/backup', requireRole('admin'), (req: AuthRequest, res) => {
  const dataDir = path.resolve(process.cwd(), 'data');
  const backupName = `studypilot-backup-${new Date().toISOString().slice(0, 10)}-${crypto.randomBytes(3).toString('hex')}.db`;
  const tempPath = path.resolve(dataDir, backupName);
  if (!tempPath.startsWith(dataDir + path.sep)) {
    res.status(400).json({ error: 'Invalid backup destination path.' });
    return;
  }

  try {
    const escapedPath = tempPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escapedPath}';`);
    logAudit(req.user!.id, 'ADMIN_DATABASE_BACKUP', 'database', backupName);
    res.download(tempPath, `studypilot-backup-${new Date().toISOString().slice(0, 10)}.db`, () => {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // Ignore cleanup failure
      }
    });
  } catch (err) {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // Ignore cleanup failure
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Database backup failed.' });
  }
});

