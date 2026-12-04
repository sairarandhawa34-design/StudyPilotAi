import { Router, type Response } from 'express';
import fs from 'node:fs';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, getNumericPlatformSetting } from '../db.ts';
import { requireAuth, logAudit, type AuthRequest } from '../auth.ts';
import { processUploadedDocument } from '../services/documentProcessor.ts';
import {
  saveUploadedFile,
  resolveStoredFilePath,
  deleteStoredFile,
  validateFileSignature,
  normalizeSupportedFileExt,
  type SupportedFileType,
} from '../services/fileStorage.ts';
import {
  createCheckoutOrDowngrade,
  getBillingCatalog,
  getUserSubscriptionUsage,
  normalizeCurrency,
  type PlanTier,
} from '../services/billingService.ts';
import {
  AiServiceError,
  type AssistantMode,
  type AssistantScopeMode,
  type QuizQuestionType,
  askStudyAssistant,
  buildFallbackQuizRemarks,
  compareDocumentsWithAi,
  computeWeaknessAndAdaptiveProfile,
  evaluateSubjectiveAnswerWithRubric,
  generateAiStudyPlan,
  generateFlashcardsFromText,
  generateQuizPerformanceRemarks,
  generateQuizQuestions,
  generateStudyNotes,
  getAiRuntimeStatus,
  withUserAiLock,
} from '../services/aiService.ts';

function handleAiError(err: unknown, res: Response, fallbackMsg: string): void {
  if (err instanceof AiServiceError) {
    if (err.retryAfterSeconds && err.retryAfterSeconds > 0) {
      res.setHeader('Retry-After', String(Math.ceil(err.retryAfterSeconds)));
    }
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      limitType: err.limitType,
      retryAfterSeconds: err.retryAfterSeconds,
      details: err.details,
    });
    return;
  }
  const msg = err instanceof Error ? err.message : fallbackMsg;
  if (msg.toLowerCase().includes('gemini_api_key')) {
    res.status(503).json({ error: msg, code: 'MISSING_KEY' });
    return;
  }
  res.status(502).json({ error: msg });
}

function parsePositiveId(raw: string | number | undefined | null): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function isValidIsoDate(raw: string | undefined | null): boolean {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return false;
  const [y, m, d] = raw.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function getAccessibleCompletedDocument(docId: number, uid: number) {
  return db
    .prepare(`
      SELECT * FROM documents
      WHERE id = ?
        AND (user_id = ? OR course_id IN (SELECT course_id FROM enrollments WHERE student_id = ?))
        AND processing_status = 'completed'
    `)
    .get(docId, uid, uid) as
    | { id: number; title: string; subject: string; extracted_text: string }
    | undefined;
}

export const studentRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = normalizeSupportedFileExt(file.originalname);
    if (!ext) {
      cb(new Error('Only PDF, DOCX, PPTX, TXT, MD, PNG, JPG, and WEBP files are supported.'));
      return;
    }
    cb(null, true);
  },
});

studentRouter.use(requireAuth);

// 1. STUDENT DASHBOARD
studentRouter.get('/student/dashboard', (req: AuthRequest, res) => {
  const uid = req.user!.id;

  const docCount = (db.prepare('SELECT COUNT(*) as c FROM documents WHERE user_id = ?').get(uid) as { c: number }).c;
  const completedTaskMins = (
    db.prepare('SELECT COALESCE(SUM(duration_mins), 0) as mins FROM study_tasks WHERE user_id = ? AND is_completed = 1').get(uid) as {
      mins: number;
    }
  ).mins;
  const attemptStats = db
    .prepare('SELECT COUNT(*) as count, COALESCE(ROUND(AVG(score_pct)), 0) as avg_score FROM quiz_attempts WHERE user_id = ?')
    .get(uid) as { count: number; avg_score: number };

  const studyHours = Number(((completedTaskMins + attemptStats.count * 25 + docCount * 45) / 60).toFixed(1));

  const upcomingExams = db
    .prepare('SELECT id, subject, exam_date, daily_target_mins FROM study_plans WHERE user_id = ? ORDER BY exam_date ASC LIMIT 5')
    .all(uid);

  const todaysTasks = db
    .prepare('SELECT * FROM study_tasks WHERE user_id = ? ORDER BY is_completed ASC, scheduled_date ASC LIMIT 8')
    .all(uid);

  const recentActivities = db
    .prepare('SELECT action, resource_type, created_at FROM audit_logs WHERE user_id = ? ORDER BY id DESC LIMIT 6')
    .all(uid);

  const enrolledCourses = db
    .prepare(`
      SELECT c.id, c.code, c.title, c.subject, e.progress_pct
      FROM enrollments e
      JOIN courses c ON c.id = e.course_id
      WHERE e.student_id = ?
    `)
    .all(uid);

  const weakness = computeWeaknessAndAdaptiveProfile(uid);

  res.json({
    metrics: {
      totalDocuments: docCount,
      totalStudyHours: studyHours,
      completedQuizzes: attemptStats.count,
      averageQuizScore: attemptStats.avg_score,
    },
    upcomingExams,
    todaysTasks,
    recentActivities,
    enrolledCourses,
    weakness,
  });
});

// 2. SMART DOCUMENT MANAGEMENT
studentRouter.get('/documents', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const search = String(req.query.search || '').trim();
  const subject = String(req.query.subject || '').trim();
  const includeEnrolled = String(req.query.includeEnrolled || '') === 'true';

  let sql = `
    SELECT id, user_id, course_id, title, original_filename, file_type, file_size_bytes, subject, page_count, processing_status, error_message,
           CASE WHEN storage_path IS NOT NULL AND storage_path != '' THEN 1 ELSE 0 END as has_file,
           created_at, updated_at
    FROM documents
    WHERE ${includeEnrolled ? '(user_id = ? OR course_id IN (SELECT course_id FROM enrollments WHERE student_id = ?))' : 'user_id = ?'}
  `;
  const params: Array<string | number> = includeEnrolled ? [uid, uid] : [uid];

  if (search) {
    sql += ' AND (title LIKE ? OR original_filename LIKE ? OR subject LIKE ?)';
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (subject && subject !== 'All Subjects') {
    sql += ' AND subject = ?';
    params.push(subject);
  }
  sql += ' ORDER BY id DESC';

  const docs = db.prepare(sql).all(...params);
  res.json({ documents: docs });
});

studentRouter.post('/documents/upload', (req: AuthRequest, res) => {
  upload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) {
      res.status(400).json({ error: uploadErr.message || 'Invalid file upload.' });
      return;
    }
    const uid = req.user!.id;
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select a PDF, DOCX, PPTX, TXT, MD, PNG, JPG, or WEBP file.' });
      return;
    }
    if (file.size === 0) {
      res.status(400).json({ error: 'Uploaded file is empty.' });
      return;
    }
    const maxMb = getNumericPlatformSetting('max_upload_mb', 15, 1, 50);
    if (file.size > maxMb * 1024 * 1024) {
      res.status(400).json({ error: `File exceeds the configured ${maxMb} MB limit.` });
      return;
    }

    const sub = db.prepare('SELECT doc_limit, plan_tier FROM subscriptions WHERE user_id = ?').get(uid) as
      | { doc_limit: number; plan_tier: string }
      | undefined;
    const currentDocs = (db.prepare('SELECT COUNT(*) as c FROM documents WHERE user_id = ?').get(uid) as { c: number }).c;
    if (sub && currentDocs >= sub.doc_limit) {
      res.status(403).json({
        error: `Document limit reached (${sub.doc_limit} files on ${sub.plan_tier} plan). Delete old files or upgrade your plan.`,
      });
      return;
    }

    const ext = normalizeSupportedFileExt(file.originalname);
    if (!ext) {
      res.status(400).json({ error: 'Unsupported file extension.' });
      return;
    }
    const sigCheck = validateFileSignature(file.buffer, ext);
    if (!sigCheck.valid) {
      res.status(400).json({ error: sigCheck.error || 'Unsupported or corrupted file signature.' });
      return;
    }

    const title = String(req.body.title || path.basename(file.originalname, path.extname(file.originalname))).trim();
    const subject = String(req.body.subject || 'General').trim();

    let storagePath = '';
    try {
      storagePath = saveUploadedFile(file.buffer, file.originalname);
    } catch (storageErr) {
      res.status(400).json({ error: storageErr instanceof Error ? storageErr.message : 'Failed to store uploaded file.' });
      return;
    }

    let docId = 0;
    try {
      const insert = db
        .prepare(`
          INSERT INTO documents (user_id, title, original_filename, storage_path, file_type, file_size_bytes, subject, processing_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'uploading')
        `)
        .run(uid, title || file.originalname, file.originalname, storagePath, ext, file.size, subject || 'General');
      docId = Number(insert.lastInsertRowid);
    } catch (dbErr) {
      deleteStoredFile(storagePath);
      res.status(500).json({ error: dbErr instanceof Error ? dbErr.message : 'Database insert failed.' });
      return;
    }

    logAudit(uid, 'DOCUMENT_UPLOADED', 'document', String(docId), { filename: file.originalname, subject });

    // Background processing
    setImmediate(() => {
      void processUploadedDocument(docId, file.buffer, ext);
    });

    const doc = db
      .prepare(`
        SELECT id, title, original_filename, file_type, file_size_bytes, subject, page_count, processing_status,
               CASE WHEN storage_path IS NOT NULL AND storage_path != '' THEN 1 ELSE 0 END as has_file,
               created_at
        FROM documents WHERE id = ?
      `)
      .get(docId);

    res.status(201).json({ document: doc });
  });
});

studentRouter.get('/documents/:id/download', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const role = req.user!.role;
  const docId = parsePositiveId(req.params.id);
  if (!docId) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const doc = db
    .prepare('SELECT id, user_id, course_id, original_filename, storage_path, file_type FROM documents WHERE id = ?')
    .get(docId) as
    | {
        id: number;
        user_id: number;
        course_id: number | null;
        original_filename: string;
        storage_path: string;
        file_type: string;
      }
    | undefined;

  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  let authorized = doc.user_id === uid || role === 'admin';
  if (!authorized && doc.course_id) {
    const enrolled = db
      .prepare('SELECT 1 as ok FROM enrollments WHERE course_id = ? AND student_id = ?')
      .get(doc.course_id, uid);
    authorized = Boolean(enrolled);
  }
  if (!authorized) {
    res.status(403).json({ error: 'You do not have permission to download this document.' });
    return;
  }

  const filePath = resolveStoredFilePath(doc.storage_path);
  if (!filePath) {
    res.status(404).json({ error: 'Original binary file is not stored on disk for this document.' });
    return;
  }

  res.download(filePath, path.basename(doc.original_filename));
});

studentRouter.get('/documents/:id', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const docId = parsePositiveId(req.params.id);
  if (!docId) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const doc = db
    .prepare(`
      SELECT id, user_id, course_id, title, original_filename, file_type, file_size_bytes, subject, page_count,
             processing_status, error_message, extracted_text,
             CASE WHEN storage_path IS NOT NULL AND storage_path != '' THEN 1 ELSE 0 END as has_file,
             created_at, updated_at
      FROM documents
      WHERE id = ?
        AND (user_id = ? OR course_id IN (SELECT course_id FROM enrollments WHERE student_id = ?))
    `)
    .get(docId, uid, uid);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const chunkCount = (
    db.prepare('SELECT COUNT(*) as c FROM document_chunks WHERE document_id = ?').get(docId) as { c: number }
  ).c;
  res.json({ document: doc, chunkCount });
});

studentRouter.post('/documents/:id/reprocess', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const docId = parsePositiveId(req.params.id);
  if (!docId) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const doc = db
    .prepare('SELECT id, user_id, storage_path, file_type FROM documents WHERE id = ? AND user_id = ?')
    .get(docId, uid) as { id: number; user_id: number; storage_path: string; file_type: SupportedFileType } | undefined;

  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  const filePath = resolveStoredFilePath(doc.storage_path);
  if (!filePath) {
    res.status(404).json({ error: 'Original file binary is not stored on disk for reprocessing.' });
    return;
  }

  const buffer = fs.readFileSync(filePath);
  db.prepare(
    "UPDATE documents SET processing_status = 'processing', error_message = '', updated_at = datetime('now') WHERE id = ?"
  ).run(docId);

  setImmediate(() => {
    void processUploadedDocument(docId, buffer, doc.file_type);
  });

  logAudit(uid, 'DOCUMENT_REPROCESSED', 'document', String(docId));
  res.json({
    ok: true,
    document: db
      .prepare(`
        SELECT id, user_id, course_id, title, original_filename, file_type, file_size_bytes, subject, page_count,
               processing_status, error_message,
               CASE WHEN storage_path IS NOT NULL AND storage_path != '' THEN 1 ELSE 0 END as has_file,
               created_at, updated_at
        FROM documents WHERE id = ?
      `)
      .get(docId),
  });
});

studentRouter.patch('/documents/:id', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const docId = parsePositiveId(req.params.id);
  if (!docId) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const { title, subject } = req.body as { title?: string; subject?: string };
  const existing = db.prepare('SELECT id FROM documents WHERE id = ? AND user_id = ?').get(docId, uid);
  if (!existing) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  db.prepare(`
    UPDATE documents
    SET title = COALESCE(?, title),
        subject = COALESCE(?, subject),
        updated_at = datetime('now')
    WHERE id = ? AND user_id = ?
  `).run(title?.trim() || null, subject?.trim() || null, docId, uid);

  logAudit(uid, 'DOCUMENT_UPDATED', 'document', String(docId));
  res.json({
    document: db
      .prepare(`
        SELECT id, user_id, course_id, title, original_filename, file_type, file_size_bytes, subject, page_count,
               processing_status, error_message,
               CASE WHEN storage_path IS NOT NULL AND storage_path != '' THEN 1 ELSE 0 END as has_file,
               created_at, updated_at
        FROM documents WHERE id = ?
      `)
      .get(docId),
  });
});

studentRouter.delete('/documents/:id', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const docId = parsePositiveId(req.params.id);
  if (!docId) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT id, storage_path FROM documents WHERE id = ? AND user_id = ?')
    .get(docId, uid) as { id: number; storage_path: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  const resDel = db.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?').run(docId, uid);
  if (resDel.changes === 0) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  deleteStoredFile(existing.storage_path);
  logAudit(uid, 'DOCUMENT_DELETED', 'document', String(docId));
  res.json({ ok: true });
});

studentRouter.post('/documents/compare', async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.id;
    const { docIdA, docIdB, focusTopic } = req.body as {
      docIdA?: number;
      docIdB?: number;
      focusTopic?: string;
    };
    const idA = parsePositiveId(docIdA);
    const idB = parsePositiveId(docIdB);
    if (!idA || !idB || idA === idB) {
      res.status(400).json({ error: 'Please select two distinct completed documents to compare.' });
      return;
    }
    const docA = getAccessibleCompletedDocument(idA, uid);
    const docB = getAccessibleCompletedDocument(idB, uid);
    if (!docA || !docB || !docA.extracted_text || !docB.extracted_text) {
      res.status(404).json({ error: 'One or both selected documents are unavailable or still processing.' });
      return;
    }

    const aiRes = await withUserAiLock(uid, 'document_comparison', () =>
      compareDocumentsWithAi({
        userId: uid,
        docA,
        docB,
        focusTopic,
      })
    );

    logAudit(uid, 'DOCUMENTS_COMPARED', 'document', `${idA}:${idB}`, { focusTopic: focusTopic || '' });
    res.json({
      comparison: aiRes.data,
      documents: [
        { id: docA.id, title: docA.title, subject: docA.subject },
        { id: docB.id, title: docB.title, subject: docB.subject },
      ],
      meta: { modelUsed: aiRes.modelUsed, latencyMs: aiRes.latencyMs },
    });
  } catch (err) {
    handleAiError(err, res, 'Document comparison failed.');
  }
});

studentRouter.post('/courses/enroll', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const { enrollmentCode } = req.body as { enrollmentCode?: string };
  if (!enrollmentCode || !enrollmentCode.trim()) {
    res.status(400).json({ error: 'Enrollment code is required.' });
    return;
  }
  const course = db
    .prepare('SELECT id, org_id, code, title, subject FROM courses WHERE UPPER(enrollment_code) = UPPER(?)')
    .get(enrollmentCode.trim()) as
    | { id: number; org_id: number | null; code: string; title: string; subject: string }
    | undefined;
  if (!course) {
    res.status(404).json({ error: 'No course found for that enrollment code.' });
    return;
  }
  if (course.org_id) {
    const studentOrgs = db
      .prepare('SELECT org_id FROM organization_members WHERE user_id = ?')
      .all(uid) as Array<{ org_id: number }>;
    if (studentOrgs.length > 0 && !studentOrgs.some((m) => m.org_id === course.org_id)) {
      res.status(403).json({
        error: 'Cross-organization enrollment blocked: this course belongs to a different institution workspace.',
      });
      return;
    }
  }
  const already = db
    .prepare('SELECT id FROM enrollments WHERE course_id = ? AND student_id = ?')
    .get(course.id, uid);
  if (already) {
    res.status(409).json({ error: 'You are already enrolled in this course.' });
    return;
  }
  db.prepare('INSERT INTO enrollments (course_id, student_id, progress_pct) VALUES (?, ?, 0)').run(course.id, uid);
  logAudit(uid, 'COURSE_ENROLLED', 'course', String(course.id));
  res.status(201).json({ course });
});

studentRouter.get('/assignments', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const assignments = db
    .prepare(`
      SELECT a.id, a.course_id, a.title, a.description, a.due_date, a.max_score, a.created_at,
             c.code as course_code, c.title as course_title, c.subject,
             s.id as submission_id, s.submission_text, s.score, s.teacher_feedback, s.submitted_at
      FROM assignments a
      JOIN enrollments e ON e.course_id = a.course_id AND e.student_id = ?
      JOIN courses c ON c.id = a.course_id
      LEFT JOIN assignment_submissions s ON s.assignment_id = a.id AND s.student_id = ?
      ORDER BY a.due_date ASC, a.id DESC
    `)
    .all(uid, uid);
  res.json({ assignments });
});

studentRouter.post('/assignments/:id/submit', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const assignmentId = parsePositiveId(req.params.id);
  if (!assignmentId) {
    res.status(400).json({ error: 'Invalid assignment ID.' });
    return;
  }
  const { submissionText } = req.body as { submissionText?: string };
  const text = submissionText?.trim() || '';
  if (text.length < 5 || text.length > 20000) {
    res.status(400).json({ error: 'Submission answer must be between 5 and 20,000 characters.' });
    return;
  }

  const assignment = db
    .prepare(`
      SELECT a.id, a.course_id, a.teacher_id, a.title
      FROM assignments a
      JOIN enrollments e ON e.course_id = a.course_id AND e.student_id = ?
      WHERE a.id = ?
    `)
    .get(uid, assignmentId) as { id: number; course_id: number; teacher_id: number; title: string } | undefined;

  if (!assignment) {
    res.status(404).json({ error: 'Assignment not found or you are not enrolled in this course.' });
    return;
  }

  const existing = db
    .prepare('SELECT id, score FROM assignment_submissions WHERE assignment_id = ? AND student_id = ?')
    .get(assignmentId, uid) as { id: number; score: number | null } | undefined;

  if (existing && existing.score !== null) {
    res.status(409).json({ error: 'This assignment has already been graded and cannot be modified.' });
    return;
  }

  let submissionId = 0;
  if (existing) {
    db.prepare("UPDATE assignment_submissions SET submission_text = ?, submitted_at = datetime('now') WHERE id = ?").run(
      text,
      existing.id
    );
    submissionId = existing.id;
  } else {
    const ins = db
      .prepare('INSERT INTO assignment_submissions (assignment_id, student_id, submission_text) VALUES (?, ?, ?)')
      .run(assignmentId, uid, text);
    submissionId = Number(ins.lastInsertRowid);
  }

  db.prepare('INSERT INTO notifications (user_id, title, body, category) VALUES (?, ?, ?, ?)').run(
    assignment.teacher_id,
    'Assignment Submission Received',
    `A student submitted work for "${assignment.title}".`,
    'assignment'
  );
  logAudit(uid, 'ASSIGNMENT_SUBMITTED', 'assignment_submission', String(submissionId), { assignmentId });

  const submission = db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(submissionId);
  res.status(existing ? 200 : 201).json({ submission });
});

// 3. AI STUDY ASSISTANT (RAG)
studentRouter.get('/assistant/status', (_req: AuthRequest, res) => {
  res.json(getAiRuntimeStatus());
});

studentRouter.get('/assistant/conversations', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const conversations = db
    .prepare('SELECT * FROM conversations WHERE user_id = ? ORDER BY updated_at DESC')
    .all(uid);
  res.json({ conversations });
});

studentRouter.post('/assistant/conversations', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const { title, documentId, subject } = req.body as { title?: string; documentId?: number | null; subject?: string };
  const docId = documentId ? parsePositiveId(documentId) : null;
  const insert = db
    .prepare('INSERT INTO conversations (user_id, document_id, subject, title) VALUES (?, ?, ?, ?)')
    .run(uid, docId, subject || 'All Subjects', title?.trim() || 'New Study Session');
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(Number(insert.lastInsertRowid));
  res.status(201).json({ conversation: conv });
});

studentRouter.get('/assistant/conversations/:id/messages', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const convId = parsePositiveId(req.params.id);
  if (!convId) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  const conv = db.prepare('SELECT id FROM conversations WHERE id = ? AND user_id = ?').get(convId, uid);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const messages = db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC').all(convId);
  res.json({ messages });
});

studentRouter.patch('/assistant/conversations/:id', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const convId = parsePositiveId(req.params.id);
  if (!convId) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  const { title } = req.body as { title?: string };
  const cleanTitle = title?.trim() || '';
  if (cleanTitle.length < 1 || cleanTitle.length > 120) {
    res.status(400).json({ error: 'Conversation title must be between 1 and 120 characters.' });
    return;
  }
  const result = db
    .prepare("UPDATE conversations SET title = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
    .run(cleanTitle, convId, uid);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json({ conversation: db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) });
});

studentRouter.delete('/assistant/conversations/:id/messages', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const convId = parsePositiveId(req.params.id);
  if (!convId) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  const conv = db.prepare('SELECT id FROM conversations WHERE id = ? AND user_id = ?').get(convId, uid);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(convId);
  db.prepare("UPDATE conversations SET updated_at = datetime('now') WHERE id = ?").run(convId);
  res.json({ ok: true, messages: [] });
});

studentRouter.delete('/assistant/conversations/:id', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const convId = parsePositiveId(req.params.id);
  if (!convId) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  const result = db.prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?').run(convId, uid);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json({ ok: true });
});

studentRouter.post('/assistant/ask', async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.id;
    const { conversationId, question, mode, scopeMode, documentId, subject, regenerate } = req.body as {
      conversationId?: number;
      question?: string;
      mode?: AssistantMode;
      scopeMode?: AssistantScopeMode;
      documentId?: number | null;
      subject?: string | null;
      regenerate?: boolean;
    };

    const trimmedQuestion = question?.trim() || '';
    if (trimmedQuestion.length < 2) {
      res.status(400).json({ error: 'Please enter a study question.' });
      return;
    }

    let scopedDocId: number | null = null;
    if (documentId !== null && documentId !== undefined && String(documentId).trim() !== '') {
      scopedDocId = parsePositiveId(documentId);
      if (!scopedDocId) {
        res.status(400).json({ error: 'Invalid source document ID.' });
        return;
      }
      const docRow = db
        .prepare(`
          SELECT id, processing_status, error_message
          FROM documents
          WHERE id = ?
            AND (user_id = ? OR course_id IN (SELECT course_id FROM enrollments WHERE student_id = ?))
        `)
        .get(scopedDocId, uid, uid) as
        | { id: number; processing_status: string; error_message: string }
        | undefined;
      if (!docRow) {
        res.status(404).json({ error: 'Selected lecture document was not found or is not accessible.' });
        return;
      }
      if (docRow.processing_status === 'uploading' || docRow.processing_status === 'processing') {
        res.status(409).json({
          error: 'This document is still being extracted and indexed. Please wait a few seconds and try again.',
        });
        return;
      }
      if (docRow.processing_status === 'failed') {
        res.status(400).json({
          error: docRow.error_message
            ? `Document processing failed: ${docRow.error_message}`
            : 'Text extraction failed for this document. Please re-upload it or choose another lecture.',
        });
        return;
      }
    }

    let activeConvId: number | null = null;
    let history: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    if (conversationId !== undefined && conversationId !== null) {
      const parsedConvId = parsePositiveId(conversationId);
      if (!parsedConvId) {
        res.status(400).json({ error: 'Invalid conversation ID.' });
        return;
      }
      const owns = db.prepare('SELECT id FROM conversations WHERE id = ? AND user_id = ?').get(parsedConvId, uid);
      if (!owns) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      activeConvId = parsedConvId;
      const allMsgs = db
        .prepare('SELECT id, role, content FROM messages WHERE conversation_id = ? ORDER BY id ASC')
        .all(activeConvId) as Array<{ id: number; role: 'user' | 'assistant'; content: string }>;

      if (regenerate && allMsgs.length > 0 && allMsgs[allMsgs.length - 1].role === 'assistant') {
        const trailingAssistant = allMsgs[allMsgs.length - 1];
        const priorUser = allMsgs.length >= 2 ? allMsgs[allMsgs.length - 2] : null;
        history = allMsgs
          .slice(0, priorUser && priorUser.role === 'user' ? -2 : -1)
          .map((m) => ({ role: m.role, content: m.content }));
        db.prepare('DELETE FROM messages WHERE id = ? AND conversation_id = ?').run(trailingAssistant.id, activeConvId);
      } else {
        history = allMsgs.map((m) => ({ role: m.role, content: m.content }));
      }
    }

    const validModes: readonly AssistantMode[] = [
      'standard',
      'simple',
      'beginner',
      'step_by_step',
      'examples',
      'detailed',
      'short',
      'summarize',
      'urdu',
      'english',
      'exam_prep',
    ];
    const safeMode: AssistantMode = validModes.includes(mode as AssistantMode)
      ? (mode as AssistantMode)
      : 'standard';

    const validScopes: readonly AssistantScopeMode[] = ['auto', 'general', 'documents'];
    const safeScopeMode: AssistantScopeMode = validScopes.includes(scopeMode as AssistantScopeMode)
      ? (scopeMode as AssistantScopeMode)
      : 'auto';

    const aiResponse = await withUserAiLock(uid, 'rag_assistant', () =>
      askStudyAssistant({
        userId: uid,
        question: trimmedQuestion,
        mode: safeMode,
        scopeMode: safeScopeMode,
        documentId: scopedDocId,
        subject: subject || null,
        history,
      })
    );

    if (!activeConvId) {
      const created = db
        .prepare('INSERT INTO conversations (user_id, document_id, subject, title) VALUES (?, ?, ?, ?)')
        .run(uid, scopedDocId, subject || 'All Subjects', trimmedQuestion.slice(0, 60));
      activeConvId = Number(created.lastInsertRowid);
    } else {
      db.prepare("UPDATE conversations SET document_id = ?, subject = COALESCE(?, subject), updated_at = datetime('now') WHERE id = ?").run(
        scopedDocId,
        subject || null,
        activeConvId
      );
    }

    const lastExistingMsg = db
      .prepare('SELECT id, role, content FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1')
      .get(activeConvId) as { id: number; role: string; content: string } | undefined;

    const skipDuplicateUserInsert =
      Boolean(regenerate) && lastExistingMsg?.role === 'user' && lastExistingMsg.content.trim() === trimmedQuestion;

    if (!skipDuplicateUserInsert) {
      db.prepare('INSERT INTO messages (conversation_id, role, content, mode, answer_source) VALUES (?, ?, ?, ?, ?)').run(
        activeConvId,
        'user',
        trimmedQuestion,
        safeMode,
        aiResponse.answerSource
      );
    }

    db.prepare(
      'INSERT INTO messages (conversation_id, role, content, citations_json, mode, answer_source) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      activeConvId,
      'assistant',
      aiResponse.answer,
      JSON.stringify(aiResponse.citations),
      safeMode,
      aiResponse.answerSource
    );

    const messages = db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC').all(activeConvId);
    res.json({
      conversationId: activeConvId,
      messages,
      meta: {
        modelUsed: aiResponse.modelUsed,
        latencyMs: aiResponse.latencyMs,
        fallbackUsed: aiResponse.fallbackUsed,
        retries: aiResponse.retries,
        answerSource: aiResponse.answerSource,
      },
    });
  } catch (err) {
    handleAiError(err, res, 'Assistant request failed.');
  }
});

// 4. AI NOTES GENERATOR
studentRouter.get('/notes', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const notes = db.prepare('SELECT * FROM notes WHERE user_id = ? ORDER BY updated_at DESC').all(uid);
  res.json({ notes });
});

studentRouter.post('/notes/generate', async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.id;
    const { documentId, summaryMode } = req.body as {
      documentId?: number;
      summaryMode?: 'short' | 'detailed' | 'exam';
    };
    const docId = parsePositiveId(documentId);
    const doc = docId ? getAccessibleCompletedDocument(docId, uid) : undefined;

    if (!doc || !doc.extracted_text) {
      res.status(400).json({ error: 'Please select a completed accessible document with extracted text.' });
      return;
    }

    const mode = summaryMode === 'short' || summaryMode === 'exam' ? summaryMode : 'detailed';
    const aiRes = await withUserAiLock(uid, 'notes_generation', () =>
      generateStudyNotes({
        userId: uid,
        documentTitle: doc.title,
        subject: doc.subject,
        documentText: doc.extracted_text,
        summaryMode: mode,
      })
    );

    const modeLabel = mode === 'short' ? 'Short Summary' : mode === 'exam' ? 'Exam Revision' : 'Detailed Notes';
    const insert = db
      .prepare('INSERT INTO notes (user_id, document_id, subject, title, summary_mode, content_markdown) VALUES (?, ?, ?, ?, ?, ?)')
      .run(uid, doc.id, doc.subject, `${doc.title} — ${modeLabel}`, mode, aiRes.data);

    logAudit(uid, 'NOTES_GENERATED', 'note', String(insert.lastInsertRowid), { mode });
    res.status(201).json({
      note: db.prepare('SELECT * FROM notes WHERE id = ?').get(Number(insert.lastInsertRowid)),
      meta: { modelUsed: aiRes.modelUsed, latencyMs: aiRes.latencyMs },
    });
  } catch (err) {
    handleAiError(err, res, 'Failed to generate notes.');
  }
});

studentRouter.put('/notes/:id', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const noteId = parsePositiveId(req.params.id);
  if (!noteId) {
    res.status(400).json({ error: 'Invalid note ID.' });
    return;
  }
  const { title, contentMarkdown } = req.body as { title?: string; contentMarkdown?: string };
  const result = db
    .prepare("UPDATE notes SET title = COALESCE(?, title), content_markdown = COALESCE(?, content_markdown), updated_at = datetime('now') WHERE id = ? AND user_id = ?")
    .run(title?.trim() || null, contentMarkdown ?? null, noteId, uid);

  if (result.changes === 0) {
    res.status(404).json({ error: 'Note not found.' });
    return;
  }
  res.json({ note: db.prepare('SELECT * FROM notes WHERE id = ?').get(noteId) });
});

studentRouter.delete('/notes/:id', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const noteId = parsePositiveId(req.params.id);
  if (!noteId) {
    res.status(400).json({ error: 'Invalid note ID.' });
    return;
  }
  const result = db.prepare('DELETE FROM notes WHERE id = ? AND user_id = ?').run(noteId, uid);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Note not found.' });
    return;
  }
  res.json({ ok: true });
});

// 5. AI QUIZ GENERATOR & GRADING
studentRouter.get('/quizzes', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const quizzes = db
    .prepare(`
      SELECT q.*, (SELECT COUNT(*) FROM questions WHERE quiz_id = q.id) as question_count
      FROM quizzes q
      WHERE q.user_id = ? OR q.course_id IN (SELECT course_id FROM enrollments WHERE student_id = ?)
      ORDER BY q.id DESC
    `)
    .all(uid, uid);
  const history = db
    .prepare(`
      SELECT qa.*, q.title as quiz_title, q.subject, q.chapter, q.difficulty
      FROM quiz_attempts qa
      JOIN quizzes q ON q.id = qa.quiz_id
      WHERE qa.user_id = ?
      ORDER BY qa.id DESC
    `)
    .all(uid);
  res.json({ quizzes, history });
});

studentRouter.post('/quizzes/generate', async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.id;
    const { documentId, subject, chapter, difficulty, questionCount, questionTypes, timeLimitMins } = req.body as {
      documentId?: number | null;
      subject?: string;
      chapter?: string;
      difficulty?: 'Easy' | 'Medium' | 'Hard';
      questionCount?: number;
      questionTypes?: QuizQuestionType[];
      timeLimitMins?: number;
    };

    const docId = parsePositiveId(documentId);
    const doc = docId ? getAccessibleCompletedDocument(docId, uid) : undefined;

    if (docId && (!doc || !doc.extracted_text)) {
      res.status(400).json({ error: 'Selected document is not completed or accessible.' });
      return;
    }

    if (!doc && (!subject?.trim() || !chapter?.trim())) {
      res.status(400).json({ error: 'Either select a completed lecture document or enter both a Subject and Chapter/Topic.' });
      return;
    }

    const validTypes: QuizQuestionType[] = ['mcq', 'true_false', 'short', 'long', 'fill_blank', 'coding'];
    const filteredTypes = Array.isArray(questionTypes)
      ? questionTypes.filter((t): t is QuizQuestionType => validTypes.includes(t))
      : [];
    const safeCount = Math.min(Math.max(Number(questionCount) || 5, 2), 15);
    const safeDiff = difficulty === 'Easy' || difficulty === 'Hard' ? difficulty : 'Medium';
    const safeTypes: QuizQuestionType[] = filteredTypes.length > 0 ? filteredTypes : ['mcq', 'true_false'];
    const quizSubject = subject?.trim() || doc?.subject || 'General';
    const quizChapter = chapter?.trim() || doc?.title || 'General Review';

    const aiRes = await withUserAiLock(uid, 'quiz_generation', () =>
      generateQuizQuestions({
        userId: uid,
        subject: quizSubject,
        chapter: quizChapter,
        difficulty: safeDiff,
        questionCount: safeCount,
        questionTypes: safeTypes,
        sourceText: doc?.extracted_text || '',
      })
    );

    const quizInsert = db
      .prepare(
        'INSERT INTO quizzes (user_id, document_id, title, subject, chapter, difficulty, time_limit_mins) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(uid, doc?.id ?? null, `${quizChapter} (${safeDiff})`, quizSubject, quizChapter, safeDiff, Number(timeLimitMins) || 10);

    const quizId = Number(quizInsert.lastInsertRowid);
    const insertQ = db.prepare(
      'INSERT INTO questions (quiz_id, question_type, prompt, options_json, correct_answer, explanation, topic_tag, rubric_json, max_points) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const q of aiRes.data) {
      insertQ.run(
        quizId,
        q.questionType,
        q.prompt,
        JSON.stringify(q.options),
        q.correctAnswer,
        q.explanation,
        q.topicTag,
        JSON.stringify(q.rubric || []),
        10
      );
    }

    logAudit(uid, 'QUIZ_GENERATED', 'quiz', String(quizId), { difficulty: safeDiff, count: aiRes.data.length });
    const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId);
    const questions = db.prepare('SELECT * FROM questions WHERE quiz_id = ?').all(quizId);
    res.status(201).json({ quiz, questions, meta: { modelUsed: aiRes.modelUsed, latencyMs: aiRes.latencyMs } });
  } catch (err) {
    handleAiError(err, res, 'Quiz generation failed.');
  }
});

studentRouter.get('/quizzes/attempts/:attemptId', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const attemptId = parsePositiveId(req.params.attemptId);
  if (!attemptId) {
    res.status(400).json({ error: 'Invalid attempt ID.' });
    return;
  }
  const attempt = db
    .prepare(`
      SELECT qa.*, q.title as quiz_title, q.subject, q.chapter, q.difficulty
      FROM quiz_attempts qa
      JOIN quizzes q ON q.id = qa.quiz_id
      WHERE qa.id = ? AND qa.user_id = ?
    `)
    .get(attemptId, uid) as (Record<string, unknown> & { ai_remarks_json?: string }) | undefined;

  if (!attempt) {
    res.status(404).json({ error: 'Quiz attempt not found.' });
    return;
  }

  const results = db
    .prepare(`
      SELECT a.id as answerId, a.question_id as questionId, q.prompt, q.question_type as questionType,
             a.user_answer as userAnswer, q.correct_answer as correctAnswer,
             a.is_correct as isCorrectRaw, a.points_awarded as pointsAwarded,
             a.teacher_override_score as teacherOverrideScore, a.teacher_override_note as teacherOverrideNote,
             a.graded_by as gradedBy, a.feedback,
             q.explanation, q.topic_tag as topicTag, q.rubric_json as rubricJson, q.max_points as maxPoints
      FROM answers a
      JOIN questions q ON q.id = a.question_id
      WHERE a.attempt_id = ?
      ORDER BY a.id ASC
    `)
    .all(attemptId) as Array<{
      answerId: number;
      questionId: number;
      prompt: string;
      questionType: string;
      userAnswer: string;
      correctAnswer: string;
      isCorrectRaw: number;
      pointsAwarded: number | null;
      teacherOverrideScore: number | null;
      teacherOverrideNote: string | null;
      gradedBy: string | null;
      feedback: string | null;
      explanation: string;
      topicTag: string;
      rubricJson: string | null;
      maxPoints: number | null;
    }>;

  let aiRemarks = null;
  if (attempt.ai_remarks_json && attempt.ai_remarks_json.trim()) {
    try {
      aiRemarks = JSON.parse(attempt.ai_remarks_json);
    } catch {
      aiRemarks = null;
    }
  }

  const mappedResults = results.map((r) => ({
    answerId: r.answerId,
    questionId: r.questionId,
    prompt: r.prompt,
    questionType: r.questionType,
    userAnswer: r.userAnswer,
    correctAnswer: r.correctAnswer,
    isCorrect: Boolean(r.isCorrectRaw),
    pointsAwarded: r.teacherOverrideScore ?? r.pointsAwarded ?? (r.isCorrectRaw ? r.maxPoints || 10 : 0),
    maxPoints: r.maxPoints || 10,
    teacherOverrideScore: r.teacherOverrideScore,
    teacherOverrideNote: r.teacherOverrideNote || '',
    gradedBy: r.gradedBy || 'auto',
    feedback: r.feedback || '',
    rubricJson: r.rubricJson || '',
    explanation: r.explanation,
    topicTag: r.topicTag,
  }));

  if (!aiRemarks && mappedResults.length > 0) {
    aiRemarks = buildFallbackQuizRemarks({
      subject: String(attempt.subject || 'General'),
      chapter: String(attempt.chapter || 'Quiz Review'),
      scorePct: Number(attempt.score_pct || 0),
      correctCount: Number(attempt.correct_count || 0),
      totalQuestions: Number(attempt.total_questions || mappedResults.length),
      gradedDetails: mappedResults,
    });
  }

  res.json({
    attempt,
    results: mappedResults,
    aiRemarks,
  });
});

studentRouter.get('/quizzes/:id', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const quizId = parsePositiveId(req.params.id);
  if (!quizId) {
    res.status(400).json({ error: 'Invalid quiz ID.' });
    return;
  }
  const quiz = db
    .prepare(
      'SELECT * FROM quizzes WHERE id = ? AND (user_id = ? OR course_id IN (SELECT course_id FROM enrollments WHERE student_id = ?))'
    )
    .get(quizId, uid, uid);
  if (!quiz) {
    res.status(404).json({ error: 'Quiz not found.' });
    return;
  }
  const questions = db.prepare('SELECT * FROM questions WHERE quiz_id = ?').all(quizId);
  res.json({ quiz, questions });
});

studentRouter.post('/quizzes/:id/submit', async (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const quizId = parsePositiveId(req.params.id);
  if (!quizId) {
    res.status(400).json({ error: 'Invalid quiz ID.' });
    return;
  }
  const { answers, durationSeconds } = req.body as {
    answers?: Record<string, string>;
    durationSeconds?: number;
  };
  if (answers !== undefined && (typeof answers !== 'object' || answers === null || Array.isArray(answers))) {
    res.status(400).json({ error: 'Invalid answers format.' });
    return;
  }

  const quiz = db
    .prepare(
      'SELECT * FROM quizzes WHERE id = ? AND (user_id = ? OR course_id IN (SELECT course_id FROM enrollments WHERE student_id = ?))'
    )
    .get(quizId, uid, uid) as
    | { id: number; title: string; subject: string; chapter: string; difficulty: string }
    | undefined;
  if (!quiz) {
    res.status(404).json({ error: 'Quiz not found.' });
    return;
  }

  const recentDuplicate = db
    .prepare(
      "SELECT id FROM quiz_attempts WHERE quiz_id = ? AND user_id = ? AND completed_at >= datetime('now', '-3 seconds') ORDER BY id DESC LIMIT 1"
    )
    .get(quizId, uid) as { id: number } | undefined;
  if (recentDuplicate) {
    res.status(409).json({ error: 'Quiz submission already recorded. Please view your graded results.' });
    return;
  }
  const questions = db.prepare('SELECT * FROM questions WHERE quiz_id = ?').all(quizId) as Array<{
    id: number;
    question_type: string;
    prompt: string;
    options_json: string;
    correct_answer: string;
    explanation: string;
    topic_tag: string;
    rubric_json?: string;
    max_points?: number;
  }>;

  if (!questions.length) {
    res.status(400).json({ error: 'Quiz has no questions.' });
    return;
  }

  let correctCount = 0;
  let totalPointsAwarded = 0;
  let totalMaxPoints = 0;
  const gradedDetails: Array<{
    questionId: number;
    questionType: string;
    prompt: string;
    userAnswer: string;
    correctAnswer: string;
    isCorrect: boolean;
    pointsAwarded: number;
    maxPoints: number;
    feedback: string;
    gradedBy: string;
    rubricJson: string;
    explanation: string;
    topicTag: string;
  }> = [];

  for (const q of questions) {
    const userAns = String(answers?.[String(q.id)] || '').trim();
    const evalRes = evaluateSubjectiveAnswerWithRubric({
      questionType: q.question_type,
      correctAnswer: q.correct_answer,
      rubricJson: q.rubric_json,
      userAnswer: userAns,
      maxPoints: q.max_points || 10,
    });
    if (evalRes.isCorrect) correctCount++;
    totalPointsAwarded += evalRes.pointsAwarded;
    totalMaxPoints += evalRes.maxPoints;

    gradedDetails.push({
      questionId: q.id,
      questionType: q.question_type,
      prompt: q.prompt,
      userAnswer: userAns || '(No answer)',
      correctAnswer: q.correct_answer,
      isCorrect: evalRes.isCorrect,
      pointsAwarded: evalRes.pointsAwarded,
      maxPoints: evalRes.maxPoints,
      feedback: evalRes.isCorrect ? evalRes.feedback : `${evalRes.feedback} ${q.explanation}`.trim(),
      gradedBy: evalRes.gradedBy,
      rubricJson: q.rubric_json || '',
      explanation: q.explanation,
      topicTag: q.topic_tag,
    });
  }

  const scorePct = totalMaxPoints > 0 ? Math.round((totalPointsAwarded / totalMaxPoints) * 100) : 0;
  const safeDuration = Math.max(0, Math.round(Number(durationSeconds) || 0));
  const attemptRes = db
    .prepare('INSERT INTO quiz_attempts (quiz_id, user_id, score_pct, correct_count, total_questions, duration_seconds) VALUES (?, ?, ?, ?, ?, ?)')
    .run(quizId, uid, scorePct, correctCount, questions.length, safeDuration);
  const attemptId = Number(attemptRes.lastInsertRowid);

  const insertAns = db.prepare(
    'INSERT INTO answers (attempt_id, question_id, user_answer, is_correct, feedback, points_awarded, graded_by) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  for (const d of gradedDetails) {
    insertAns.run(attemptId, d.questionId, d.userAnswer, d.isCorrect ? 1 : 0, d.feedback, d.pointsAwarded, d.gradedBy);
  }

  let aiRemarks;
  try {
    aiRemarks = await generateQuizPerformanceRemarks({
      userId: uid,
      quizTitle: quiz.title,
      subject: quiz.subject,
      chapter: quiz.chapter,
      difficulty: quiz.difficulty,
      scorePct,
      correctCount,
      totalQuestions: questions.length,
      gradedDetails,
    });
  } catch (aiErr) {
    const notice = aiErr instanceof Error ? aiErr.message : 'Live AI coaching unavailable; showing computed diagnostic analysis.';
    aiRemarks = buildFallbackQuizRemarks({
      subject: quiz.subject,
      chapter: quiz.chapter,
      scorePct,
      correctCount,
      totalQuestions: questions.length,
      gradedDetails,
      notice,
    });
  }

  db.prepare('UPDATE quiz_attempts SET ai_remarks_json = ? WHERE id = ?').run(JSON.stringify(aiRemarks), attemptId);

  logAudit(uid, 'QUIZ_SUBMITTED', 'quiz_attempt', String(attemptId), { quizId, scorePct });
  res.json({
    attemptId,
    scorePct,
    correctCount,
    totalQuestions: questions.length,
    results: gradedDetails,
    aiRemarks,
  });
});

// 6. SMART FLASHCARDS (WITH SM-2 SPACED REPETITION)
studentRouter.get('/flashcards', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const flashcards = db.prepare('SELECT * FROM flashcards WHERE user_id = ? ORDER BY next_review_at ASC, id DESC').all(uid);
  res.json({ flashcards });
});

studentRouter.post('/flashcards/generate', async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.id;
    const { documentId, subject, topic, count } = req.body as {
      documentId?: number | null;
      subject?: string;
      topic?: string;
      count?: number;
    };
    const docId = parsePositiveId(documentId);
    const doc = docId ? getAccessibleCompletedDocument(docId, uid) : undefined;

    if (docId && (!doc || !doc.extracted_text)) {
      res.status(400).json({ error: 'Selected document is not completed or accessible.' });
      return;
    }

    if (!doc && !subject?.trim()) {
      res.status(400).json({ error: 'Select a completed document or specify a Subject and Topic.' });
      return;
    }

    const cardSubject = subject?.trim() || doc?.subject || 'General';
    const safeCount = Math.min(Math.max(Number(count) || 6, 2), 15);
    const aiRes = await withUserAiLock(uid, 'flashcard_generation', () =>
      generateFlashcardsFromText({
        userId: uid,
        subject: cardSubject,
        topic: topic?.trim() || doc?.title || cardSubject,
        sourceText: doc?.extracted_text || '',
        count: safeCount,
      })
    );

    const insert = db.prepare('INSERT INTO flashcards (user_id, document_id, subject, question, answer) VALUES (?, ?, ?, ?, ?)');
    for (const card of aiRes.data) {
      insert.run(uid, doc?.id ?? null, cardSubject, card.question, card.answer);
    }

    logAudit(uid, 'FLASHCARDS_GENERATED', 'flashcard', String(doc?.id ?? 'topic'), { count: aiRes.data.length });
    const flashcards = db.prepare('SELECT * FROM flashcards WHERE user_id = ? ORDER BY id DESC').all(uid);
    res.status(201).json({ flashcards });
  } catch (err) {
    handleAiError(err, res, 'Flashcard generation failed.');
  }
});

studentRouter.post('/flashcards', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const { subject, question, answer } = req.body as { subject?: string; question?: string; answer?: string };
  if (!question?.trim() || !answer?.trim()) {
    res.status(400).json({ error: 'Question and answer are required.' });
    return;
  }
  const insert = db
    .prepare('INSERT INTO flashcards (user_id, subject, question, answer) VALUES (?, ?, ?, ?)')
    .run(uid, subject?.trim() || 'General', question.trim(), answer.trim());
  res.status(201).json({ flashcard: db.prepare('SELECT * FROM flashcards WHERE id = ?').get(Number(insert.lastInsertRowid)) });
});

studentRouter.patch('/flashcards/:id/favorite', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const cardId = parsePositiveId(req.params.id);
  if (!cardId) {
    res.status(400).json({ error: 'Invalid flashcard ID.' });
    return;
  }
  const card = db.prepare('SELECT is_favorite FROM flashcards WHERE id = ? AND user_id = ?').get(cardId, uid) as
    | { is_favorite: number }
    | undefined;
  if (!card) {
    res.status(404).json({ error: 'Flashcard not found.' });
    return;
  }
  const nextVal = card.is_favorite ? 0 : 1;
  db.prepare('UPDATE flashcards SET is_favorite = ? WHERE id = ?').run(nextVal, cardId);
  res.json({ flashcard: db.prepare('SELECT * FROM flashcards WHERE id = ?').get(cardId) });
});

studentRouter.post('/flashcards/:id/review', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const cardId = parsePositiveId(req.params.id);
  if (!cardId) {
    res.status(400).json({ error: 'Invalid flashcard ID.' });
    return;
  }
  const { quality } = req.body as { quality?: number }; // 1=Again, 3=Hard, 4=Good, 5=Easy
  const card = db.prepare('SELECT * FROM flashcards WHERE id = ? AND user_id = ?').get(cardId, uid) as
    | {
        id: number;
        ease_factor: number;
        interval_days: number;
        repetitions: number;
        correct_count: number;
        incorrect_count: number;
      }
    | undefined;
  if (!card) {
    res.status(404).json({ error: 'Flashcard not found.' });
    return;
  }

  const q = Math.min(Math.max(Number(quality) || 3, 1), 5);
  let reps = card.repetitions;
  let interval = card.interval_days;
  let ease = card.ease_factor;

  if (q < 3) {
    reps = 0;
    interval = 1;
  } else {
    if (reps === 0) interval = 1;
    else if (reps === 1) interval = 6;
    else interval = Math.round(interval * ease);
    reps++;
  }
  ease = Math.max(1.3, ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));

  const nextReview = new Date(Date.now() + interval * 86400 * 1000).toISOString();
  const isCorrect = q >= 3;

  db.prepare(`
    UPDATE flashcards
    SET ease_factor = ?,
        interval_days = ?,
        repetitions = ?,
        correct_count = correct_count + ?,
        incorrect_count = incorrect_count + ?,
        next_review_at = ?
    WHERE id = ?
  `).run(ease, interval, reps, isCorrect ? 1 : 0, isCorrect ? 0 : 1, nextReview, cardId);

  res.json({ flashcard: db.prepare('SELECT * FROM flashcards WHERE id = ?').get(cardId) });
});

studentRouter.delete('/flashcards/:id', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const cardId = parsePositiveId(req.params.id);
  if (!cardId) {
    res.status(400).json({ error: 'Invalid flashcard ID.' });
    return;
  }
  const r = db.prepare('DELETE FROM flashcards WHERE id = ? AND user_id = ?').run(cardId, uid);
  if (r.changes === 0) {
    res.status(404).json({ error: 'Flashcard not found.' });
    return;
  }
  res.json({ ok: true });
});

// 7. AI STUDY PLANNER
studentRouter.get('/planner', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const plans = db.prepare('SELECT * FROM study_plans WHERE user_id = ? ORDER BY exam_date ASC').all(uid);
  const tasks = db.prepare('SELECT * FROM study_tasks WHERE user_id = ? ORDER BY scheduled_date ASC, id DESC').all(uid);
  res.json({ plans, tasks });
});

studentRouter.post('/planner/plans', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const { subject, examDate, dailyTargetMins } = req.body as {
    subject?: string;
    examDate?: string;
    dailyTargetMins?: number;
  };
  if (!subject?.trim() || !isValidIsoDate(examDate)) {
    res.status(400).json({ error: 'Subject and a valid exam date (YYYY-MM-DD) are required.' });
    return;
  }
  const safeTarget = Math.min(Math.max(Math.round(Number(dailyTargetMins) || 90), 20), 480);
  const insert = db
    .prepare('INSERT INTO study_plans (user_id, subject, exam_date, daily_target_mins) VALUES (?, ?, ?, ?)')
    .run(uid, subject.trim(), examDate!.trim(), safeTarget);
  res.status(201).json({ plan: db.prepare('SELECT * FROM study_plans WHERE id = ?').get(Number(insert.lastInsertRowid)) });
});

studentRouter.delete('/planner/plans/:id', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const planId = parsePositiveId(req.params.id);
  if (!planId) {
    res.status(400).json({ error: 'Invalid study plan ID.' });
    return;
  }
  const del = db.prepare('DELETE FROM study_plans WHERE id = ? AND user_id = ?').run(planId, uid);
  if (del.changes === 0) {
    res.status(404).json({ error: 'Study plan not found.' });
    return;
  }
  res.json({ ok: true });
});

studentRouter.post('/planner/ai-generate', async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.id;
    const { subject, examDate, dailyTargetMins } = req.body as {
      subject?: string;
      examDate?: string;
      dailyTargetMins?: number;
    };
    if (!subject?.trim() || !isValidIsoDate(examDate)) {
      res.status(400).json({ error: 'Subject and a valid exam date (YYYY-MM-DD) are required.' });
      return;
    }
    const safeTarget = Math.min(Math.max(Math.round(Number(dailyTargetMins) || 90), 20), 480);

    const weakness = computeWeaknessAndAdaptiveProfile(uid);
    const weakTopics = weakness.frequentlyMissedTopics.map((t) => t.topic);

    const aiRes = await withUserAiLock(uid, 'study_plan_generation', () =>
      generateAiStudyPlan({
        userId: uid,
        subject: subject.trim(),
        examDate: examDate!.trim(),
        dailyTargetMins: safeTarget,
        weakTopics,
      })
    );

    const planInsert = db
      .prepare('INSERT INTO study_plans (user_id, subject, exam_date, daily_target_mins, ai_strategy_summary) VALUES (?, ?, ?, ?, ?)')
      .run(uid, subject.trim(), examDate!.trim(), safeTarget, aiRes.data.strategySummary);

    const planId = Number(planInsert.lastInsertRowid);
    const insertTask = db.prepare(
      'INSERT INTO study_tasks (plan_id, user_id, subject, title, scheduled_date, duration_mins, priority) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const t of aiRes.data.tasks) {
      insertTask.run(planId, uid, subject.trim(), t.title, t.scheduledDate, t.durationMins, t.priority);
    }

    logAudit(uid, 'STUDY_PLAN_GENERATED', 'study_plan', String(planId));
    res.status(201).json({
      plan: db.prepare('SELECT * FROM study_plans WHERE id = ?').get(planId),
      tasks: db.prepare('SELECT * FROM study_tasks WHERE plan_id = ?').all(planId),
    });
  } catch (err) {
    handleAiError(err, res, 'Failed to generate study plan.');
  }
});

studentRouter.post('/planner/tasks', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const { subject, title, scheduledDate, durationMins, priority } = req.body as {
    subject?: string;
    title?: string;
    scheduledDate?: string;
    durationMins?: number;
    priority?: string;
  };
  if (!title?.trim() || !isValidIsoDate(scheduledDate)) {
    res.status(400).json({ error: 'Task title and a valid scheduled date (YYYY-MM-DD) are required.' });
    return;
  }
  const safeDuration = Math.min(Math.max(Math.round(Number(durationMins) || 45), 5), 480);
  const safePriority = priority === 'High' || priority === 'Low' ? priority : 'Medium';
  const insert = db
    .prepare('INSERT INTO study_tasks (user_id, subject, title, scheduled_date, duration_mins, priority) VALUES (?, ?, ?, ?, ?, ?)')
    .run(uid, subject?.trim() || 'General', title.trim(), scheduledDate!.trim(), safeDuration, safePriority);
  res.status(201).json({ task: db.prepare('SELECT * FROM study_tasks WHERE id = ?').get(Number(insert.lastInsertRowid)) });
});

studentRouter.patch('/planner/tasks/:id', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const taskId = parsePositiveId(req.params.id);
  if (!taskId) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const { isCompleted, title, scheduledDate, reminderEnabled } = req.body as {
    isCompleted?: boolean;
    title?: string;
    scheduledDate?: string;
    reminderEnabled?: boolean;
  };
  if (scheduledDate !== undefined && !isValidIsoDate(scheduledDate)) {
    res.status(400).json({ error: 'Scheduled date must be YYYY-MM-DD.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM study_tasks WHERE id = ? AND user_id = ?').get(taskId, uid);
  if (!existing) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  db.prepare(`
    UPDATE study_tasks
    SET is_completed = COALESCE(?, is_completed),
        title = COALESCE(?, title),
        scheduled_date = COALESCE(?, scheduled_date),
        reminder_enabled = COALESCE(?, reminder_enabled)
    WHERE id = ? AND user_id = ?
  `).run(
    isCompleted === undefined ? null : isCompleted ? 1 : 0,
    title?.trim() || null,
    scheduledDate || null,
    reminderEnabled === undefined ? null : reminderEnabled ? 1 : 0,
    taskId,
    uid
  );
  res.json({ task: db.prepare('SELECT * FROM study_tasks WHERE id = ?').get(taskId) });
});

studentRouter.delete('/planner/tasks/:id', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const taskId = parsePositiveId(req.params.id);
  if (!taskId) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const resDel = db.prepare('DELETE FROM study_tasks WHERE id = ? AND user_id = ?').run(taskId, uid);
  if (resDel.changes === 0) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  res.json({ ok: true });
});

// 8. WEAKNESS DETECTION & ADAPTIVE ANALYTICS
studentRouter.get('/analytics', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const report = computeWeaknessAndAdaptiveProfile(uid);
  const flashcardStats = db
    .prepare('SELECT COUNT(*) as total, COALESCE(SUM(correct_count),0) as correct, COALESCE(SUM(incorrect_count),0) as incorrect FROM flashcards WHERE user_id = ?')
    .get(uid);
  res.json({ report, flashcardStats });
});

// 9. NOTIFICATIONS
studentRouter.get('/notifications', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const notifications = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 20').all(uid);
  res.json({ notifications });
});

studentRouter.patch('/notifications/:id/read', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const notifId = parsePositiveId(req.params.id);
  if (!notifId) {
    res.status(400).json({ error: 'Invalid notification ID.' });
    return;
  }
  const result = db
    .prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
    .run(notifId, uid);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Notification not found.' });
    return;
  }
  res.json({ ok: true });
});

studentRouter.post('/notifications/read-all', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0').run(uid);
  res.json({ ok: true });
});

// 10. LEARNING COMMUNITY
studentRouter.get('/community/posts', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const subject = String(req.query.subject || '').trim();
  let sql = `
    SELECT p.*, u.full_name as author_name, u.role as author_role,
           EXISTS(SELECT 1 FROM discussion_likes dl WHERE dl.post_id = p.id AND dl.user_id = ?) as liked_by_me
    FROM discussion_posts p
    JOIN users u ON u.id = p.user_id
  `;
  const params: Array<string | number> = [uid];
  if (subject && subject !== 'All Subjects') {
    sql += ' WHERE p.subject = ?';
    params.push(subject);
  }
  sql += ' ORDER BY p.id DESC';

  const posts = db.prepare(sql).all(...params) as Array<Record<string, unknown> & { id: number }>;
  const commentsStmt = db.prepare(`
    SELECT c.*, u.full_name as author_name, u.role as author_role
    FROM discussion_comments c
    JOIN users u ON u.id = c.user_id
    WHERE c.post_id = ?
    ORDER BY c.id ASC
  `);

  const enriched = posts.map((p) => ({
    ...p,
    liked_by_me: Boolean(p.liked_by_me),
    comments: commentsStmt.all(p.id),
  }));

  res.json({ posts: enriched });
});

studentRouter.post('/community/posts', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const { subject, title, body, resourceLink } = req.body as {
    subject?: string;
    title?: string;
    body?: string;
    resourceLink?: string;
  };
  if (!title?.trim() || !body?.trim()) {
    res.status(400).json({ error: 'Post title and description are required.' });
    return;
  }
  if (resourceLink && resourceLink.trim() && !/^https?:\/\//i.test(resourceLink.trim())) {
    res.status(400).json({ error: 'Resource link must start with http:// or https://' });
    return;
  }
  const insert = db
    .prepare('INSERT INTO discussion_posts (user_id, subject, title, body, resource_link) VALUES (?, ?, ?, ?, ?)')
    .run(uid, subject?.trim() || 'General', title.trim(), body.trim(), resourceLink?.trim() || '');
  logAudit(uid, 'COMMUNITY_POST_CREATED', 'discussion_post', String(insert.lastInsertRowid));
  res.status(201).json({ id: Number(insert.lastInsertRowid) });
});

studentRouter.post('/community/posts/:id/comments', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const postId = parsePositiveId(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }
  const { body } = req.body as { body?: string };
  if (!body?.trim()) {
    res.status(400).json({ error: 'Reply text cannot be empty.' });
    return;
  }
  const postExists = db.prepare('SELECT id FROM discussion_posts WHERE id = ?').get(postId);
  if (!postExists) {
    res.status(404).json({ error: 'Discussion post not found.' });
    return;
  }
  const insert = db
    .prepare('INSERT INTO discussion_comments (post_id, user_id, body) VALUES (?, ?, ?)')
    .run(postId, uid, body.trim());
  const comment = db.prepare('SELECT * FROM discussion_comments WHERE id = ?').get(Number(insert.lastInsertRowid));
  res.status(201).json({ comment });
});

studentRouter.post('/community/posts/:id/like', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const postId = parsePositiveId(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }
  const postExists = db.prepare('SELECT id FROM discussion_posts WHERE id = ?').get(postId);
  if (!postExists) {
    res.status(404).json({ error: 'Discussion post not found.' });
    return;
  }
  const alreadyLiked = db
    .prepare('SELECT 1 as ok FROM discussion_likes WHERE post_id = ? AND user_id = ?')
    .get(postId, uid);
  let likedByMe = false;
  if (alreadyLiked) {
    db.prepare('DELETE FROM discussion_likes WHERE post_id = ? AND user_id = ?').run(postId, uid);
    db.prepare('UPDATE discussion_posts SET likes_count = MAX(0, likes_count - 1) WHERE id = ?').run(postId);
    likedByMe = false;
  } else {
    db.prepare('INSERT INTO discussion_likes (post_id, user_id) VALUES (?, ?)').run(postId, uid);
    db.prepare('UPDATE discussion_posts SET likes_count = likes_count + 1 WHERE id = ?').run(postId);
    likedByMe = true;
  }
  const post = db.prepare('SELECT id, likes_count FROM discussion_posts WHERE id = ?').get(postId) as {
    id: number;
    likes_count: number;
  };
  res.json({ post: { ...post, liked_by_me: likedByMe } });
});

studentRouter.post('/community/posts/:id/report', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const postId = parsePositiveId(req.params.id);
  if (!postId) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }
  const { reason } = req.body as { reason?: string };
  const result = db.prepare('UPDATE discussion_posts SET is_reported = 1 WHERE id = ?').run(postId);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Discussion post not found.' });
    return;
  }
  db.prepare('INSERT INTO content_reports (post_id, reporter_id, reason) VALUES (?, ?, ?)').run(
    postId,
    uid,
    reason?.trim() || 'Inappropriate or off-topic content'
  );
  logAudit(uid, 'CONTENT_REPORTED', 'discussion_post', String(postId));
  res.json({ message: 'Report submitted for administrator moderation.' });
});

// 11. SUBSCRIPTION & PAYMENT ARCHITECTURE
studentRouter.get('/subscription', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const subscription = db.prepare('SELECT * FROM subscriptions WHERE user_id = ?').get(uid);
  const payments = db.prepare('SELECT * FROM payments WHERE user_id = ? ORDER BY id DESC LIMIT 25').all(uid);
  const profileRow = db.prepare('SELECT currency FROM profiles WHERE user_id = ?').get(uid) as
    | { currency?: string }
    | undefined;
  const currency = normalizeCurrency(String(req.query.currency || profileRow?.currency || 'USD'));
  const catalog = getBillingCatalog(currency);
  const usage = getUserSubscriptionUsage(uid);
  const gatewayConfigured = Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.trim().length > 0);
  res.json({ subscription, payments, gatewayConfigured, currency, catalog, usage });
});

studentRouter.post('/subscription/upgrade', async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.id;
    const { planTier, currency } = req.body as { planTier?: PlanTier; currency?: string };
    if (!planTier || !['free', 'premium', 'institution'].includes(planTier)) {
      res.status(400).json({ error: 'Invalid subscription tier.' });
      return;
    }

    const profileRow = db.prepare('SELECT currency FROM profiles WHERE user_id = ?').get(uid) as
      | { currency?: string }
      | undefined;
    const targetCurrency = normalizeCurrency(currency || profileRow?.currency || 'USD');
    const originUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;

    const outcome = await createCheckoutOrDowngrade({
      userId: uid,
      userEmail: req.user!.email,
      planTier,
      currency: targetCurrency,
      originUrl,
    });

    logAudit(uid, 'SUBSCRIPTION_CHECKOUT_INITIATED', 'subscription', planTier, {
      currency: targetCurrency,
      invoiceNumber: outcome.payload.invoiceNumber,
      activated: outcome.payload.activated,
    });
    res.status(outcome.statusCode).json(outcome.payload);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Billing checkout request failed.' });
  }
});

studentRouter.post('/subscription/cancel', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  db.prepare(
    "UPDATE subscriptions SET status = 'cancelled', plan_tier = 'free', doc_limit = 10, ai_daily_limit = 30, updated_at = datetime('now') WHERE user_id = ?"
  ).run(uid);
  logAudit(uid, 'SUBSCRIPTION_CANCELLED', 'subscription', String(uid));
  const subscription = db.prepare('SELECT * FROM subscriptions WHERE user_id = ?').get(uid);
  res.json({
    ok: true,
    subscription,
    message: 'Subscription downgraded and cancelled cleanly. You remain on the Free Starter tier.',
  });
});

// 12. GLOBAL SEARCH ACROSS LEARNING ASSETS
studentRouter.get('/search', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const q = String(req.query.q || '').trim();
  if (q.length < 2) {
    res.json({ results: [] });
    return;
  }
  const like = `%${q}%`;

  const docs = db
    .prepare(
      `SELECT id, title, subject as subtitle, 'documents' as module, 'Document' as kind FROM documents
       WHERE (user_id = ? OR course_id IN (SELECT course_id FROM enrollments WHERE student_id = ?))
         AND (title LIKE ? OR original_filename LIKE ? OR subject LIKE ?)
       ORDER BY id DESC LIMIT 5`
    )
    .all(uid, uid, like, like, like) as Array<Record<string, unknown>>;

  const notes = db
    .prepare(
      `SELECT id, title, subject as subtitle, 'notes' as module, 'Note' as kind FROM notes
       WHERE user_id = ? AND (title LIKE ? OR subject LIKE ? OR content_markdown LIKE ?)
       ORDER BY id DESC LIMIT 5`
    )
    .all(uid, like, like, like) as Array<Record<string, unknown>>;

  const quizzes = db
    .prepare(
      `SELECT id, title, subject as subtitle, 'quizzes' as module, 'Quiz' as kind FROM quizzes
       WHERE (user_id = ? OR course_id IN (SELECT course_id FROM enrollments WHERE student_id = ?))
         AND (title LIKE ? OR chapter LIKE ? OR subject LIKE ?)
       ORDER BY id DESC LIMIT 5`
    )
    .all(uid, uid, like, like, like) as Array<Record<string, unknown>>;

  const flashcards = db
    .prepare(
      `SELECT id, question as title, subject as subtitle, 'flashcards' as module, 'Flashcard' as kind FROM flashcards
       WHERE user_id = ? AND (question LIKE ? OR answer LIKE ? OR subject LIKE ?)
       ORDER BY id DESC LIMIT 5`
    )
    .all(uid, like, like, like) as Array<Record<string, unknown>>;

  const chats = db
    .prepare(
      `SELECT id, title, subject as subtitle, 'assistant' as module, 'Chat' as kind FROM conversations
       WHERE user_id = ? AND (title LIKE ? OR subject LIKE ?)
       ORDER BY id DESC LIMIT 4`
    )
    .all(uid, like, like) as Array<Record<string, unknown>>;

  const community = db
    .prepare(
      `SELECT id, title, subject as subtitle, 'community' as module, 'Community Post' as kind FROM discussion_posts
       WHERE title LIKE ? OR body LIKE ? OR subject LIKE ?
       ORDER BY id DESC LIMIT 4`
    )
    .all(like, like, like) as Array<Record<string, unknown>>;

  res.json({
    results: [...docs, ...notes, ...quizzes, ...flashcards, ...chats, ...community].slice(0, 20),
  });
});

// 13. PRACTICAL LMS: COURSE LESSONS, PROGRESS & CERTIFICATES
studentRouter.get('/courses/:id/lessons', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const role = req.user!.role;
  const courseId = parsePositiveId(req.params.id);
  if (!courseId) {
    res.status(400).json({ error: 'Invalid course ID.' });
    return;
  }

  const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId) as
    | { id: number; teacher_id: number; title: string; code: string; subject: string }
    | undefined;
  if (!course) {
    res.status(404).json({ error: 'Course not found.' });
    return;
  }

  const enrolled = db
    .prepare('SELECT progress_pct FROM enrollments WHERE course_id = ? AND student_id = ?')
    .get(courseId, uid) as { progress_pct: number } | undefined;

  if (!enrolled && course.teacher_id !== uid && role !== 'admin') {
    res.status(403).json({ error: 'Enroll in this course to access its lessons.' });
    return;
  }

  const lessons = db
    .prepare(`
      SELECT l.*,
             EXISTS(SELECT 1 FROM lesson_progress lp WHERE lp.lesson_id = l.id AND lp.student_id = ?) as completed
      FROM course_lessons l
      WHERE l.course_id = ?
      ORDER BY l.sort_order ASC, l.id ASC
    `)
    .all(uid, courseId) as Array<Record<string, unknown>>;

  const certificate = db
    .prepare('SELECT * FROM certificates WHERE user_id = ? AND course_id = ?')
    .get(uid, courseId);

  res.json({
    course,
    progressPct: enrolled?.progress_pct ?? 0,
    lessons: lessons.map((l) => ({ ...l, completed: Boolean(l.completed) })),
    certificate: certificate || null,
  });
});

studentRouter.post('/lessons/:id/complete', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const lessonId = parsePositiveId(req.params.id);
  if (!lessonId) {
    res.status(400).json({ error: 'Invalid lesson ID.' });
    return;
  }

  const lesson = db.prepare('SELECT id, course_id, title FROM course_lessons WHERE id = ?').get(lessonId) as
    | { id: number; course_id: number; title: string }
    | undefined;
  if (!lesson) {
    res.status(404).json({ error: 'Lesson not found.' });
    return;
  }

  const enrolled = db
    .prepare('SELECT id FROM enrollments WHERE course_id = ? AND student_id = ?')
    .get(lesson.course_id, uid);
  if (!enrolled) {
    res.status(403).json({ error: 'You must be enrolled in this course to mark lessons complete.' });
    return;
  }

  db.prepare('INSERT OR IGNORE INTO lesson_progress (lesson_id, student_id) VALUES (?, ?)').run(lessonId, uid);

  const totals = db
    .prepare(`
      SELECT COUNT(*) as total,
             SUM(CASE WHEN EXISTS(SELECT 1 FROM lesson_progress lp WHERE lp.lesson_id = cl.id AND lp.student_id = ?) THEN 1 ELSE 0 END) as done
      FROM course_lessons cl WHERE cl.course_id = ?
    `)
    .get(uid, lesson.course_id) as { total: number; done: number };

  const progressPct = totals.total > 0 ? Math.round((totals.done / totals.total) * 100) : 100;
  db.prepare('UPDATE enrollments SET progress_pct = ? WHERE course_id = ? AND student_id = ?').run(
    progressPct,
    lesson.course_id,
    uid
  );

  let certificate = db
    .prepare('SELECT * FROM certificates WHERE user_id = ? AND course_id = ?')
    .get(uid, lesson.course_id);

  if (progressPct >= 100 && !certificate) {
    const code = `CERT-SP-${lesson.course_id}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    db.prepare('INSERT OR IGNORE INTO certificates (user_id, course_id, certificate_code) VALUES (?, ?, ?)').run(
      uid,
      lesson.course_id,
      code
    );
    certificate = db.prepare('SELECT * FROM certificates WHERE user_id = ? AND course_id = ?').get(uid, lesson.course_id);
    db.prepare('INSERT INTO notifications (user_id, title, body, category) VALUES (?, ?, ?, ?)').run(
      uid,
      'Course Completion Certificate Earned!',
      `Congratulations! You completed all modules and unlocked certificate ${code}.`,
      'certificate'
    );
    logAudit(uid, 'CERTIFICATE_ISSUED', 'certificate', code, { courseId: lesson.course_id });
  }

  res.json({ ok: true, progressPct, certificate: certificate || null });
});

studentRouter.get('/certificates', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const certificates = db
    .prepare(`
      SELECT cert.*, c.code as course_code, c.title as course_title, c.subject, u.full_name as student_name
      FROM certificates cert
      JOIN courses c ON c.id = cert.course_id
      JOIN users u ON u.id = cert.user_id
      WHERE cert.user_id = ?
      ORDER BY cert.id DESC
    `)
    .all(uid);
  res.json({ certificates });
});

// 14. SUPPORT TICKETS
studentRouter.get('/support/tickets', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const tickets = db.prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY id DESC').all(uid);
  res.json({ tickets });
});

studentRouter.post('/support/tickets', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const { subject, category, message } = req.body as {
    subject?: string;
    category?: string;
    message?: string;
  };
  if (!subject?.trim() || subject.trim().length < 3) {
    res.status(400).json({ error: 'Ticket subject must be at least 3 characters.' });
    return;
  }
  if (!message?.trim() || message.trim().length < 10) {
    res.status(400).json({ error: 'Please describe your issue in at least 10 characters.' });
    return;
  }
  const safeCat = ['technical', 'billing', 'academic', 'account'].includes(String(category || '').toLowerCase())
    ? String(category).toLowerCase()
    : 'technical';

  const ins = db
    .prepare('INSERT INTO support_tickets (user_id, subject, category, message) VALUES (?, ?, ?, ?)')
    .run(uid, subject.trim(), safeCat, message.trim());
  const ticketId = Number(ins.lastInsertRowid);

  const admins = db.prepare("SELECT id FROM users WHERE role = 'admin' AND is_active = 1").all() as Array<{ id: number }>;
  const insertNotif = db.prepare('INSERT INTO notifications (user_id, title, body, category) VALUES (?, ?, ?, ?)');
  for (const adm of admins) {
    insertNotif.run(adm.id, 'New Support Ticket', `${req.user!.fullName} opened ticket #${ticketId}: ${subject.trim()}`, 'support');
  }

  logAudit(uid, 'SUPPORT_TICKET_CREATED', 'support_ticket', String(ticketId));
  res.status(201).json({ ticket: db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(ticketId) });
});
