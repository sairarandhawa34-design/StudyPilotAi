import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, getNumericPlatformSetting } from '../db.ts';
import { requireAuth, requireRole, logAudit, type AuthRequest } from '../auth.ts';
import { processUploadedDocument } from '../services/documentProcessor.ts';
import { saveUploadedFile, deleteStoredFile } from '../services/fileStorage.ts';

export const teacherAdminRouter = Router();

function parsePositiveId(raw: string | undefined): number | null {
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

  // Strict authorization: only students enrolled in courses owned by this teacher
  const students = db
    .prepare(`
      SELECT DISTINCT u.id, u.full_name, u.email, c.code as course_code, c.title as course_title, e.progress_pct,
             COALESCE((SELECT ROUND(AVG(qa.score_pct)) FROM quiz_attempts qa WHERE qa.user_id = u.id), 0) as avg_quiz_score
      FROM enrollments e
      JOIN courses c ON c.id = e.course_id
      JOIN users u ON u.id = e.student_id
      WHERE c.teacher_id = ?
      ORDER BY u.full_name ASC
    `)
    .all(tid);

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

  res.json({ courses, assignments, submissions, students, materials });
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
  const enrollCode = `${code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const insert = db
    .prepare('INSERT INTO courses (teacher_id, code, title, subject, description, enrollment_code) VALUES (?, ?, ?, ?, ?, ?)')
    .run(tid, code.trim().toUpperCase(), title.trim(), subject.trim(), description?.trim() || '', enrollCode);

  logAudit(tid, 'COURSE_CREATED', 'course', String(insert.lastInsertRowid));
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
    const ext = path.extname(file.originalname).toLowerCase().slice(1);
    if (!['pdf', 'docx', 'txt', 'md'].includes(ext)) {
      res.status(400).json({ error: 'Only PDF, DOCX, TXT, or MD files are allowed.' });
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
      void processUploadedDocument(docId, file.buffer, ext as 'pdf' | 'docx' | 'txt' | 'md');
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
  res.json({ telemetry, summary, auditLogs, settings });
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
