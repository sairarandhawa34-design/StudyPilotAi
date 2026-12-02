import { Router, type Response } from 'express';
import fs from 'node:fs';
import multer from 'multer';
import path from 'node:path';
import { db, getNumericPlatformSetting } from '../db.ts';
import { requireAuth, logAudit, type AuthRequest } from '../auth.ts';
import { processUploadedDocument } from '../services/documentProcessor.ts';
import { saveUploadedFile, resolveStoredFilePath, deleteStoredFile } from '../services/fileStorage.ts';
import {
  AiServiceError,
  askStudyAssistant,
  computeWeaknessAndAdaptiveProfile,
  generateAiStudyPlan,
  generateFlashcardsFromText,
  generateQuizQuestions,
  generateStudyNotes,
} from '../services/aiService.ts';

function handleAiError(err: unknown, res: Response, fallbackMsg: string): void {
  if (err instanceof AiServiceError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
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
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = ['.pdf', '.docx', '.txt', '.md'];
    if (!allowed.includes(ext)) {
      cb(new Error('Only PDF, DOCX, TXT, and MD files are supported.'));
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
      res.status(400).json({ error: 'Please select a PDF, DOCX, TXT, or MD file.' });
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

    const ext = path.extname(file.originalname).toLowerCase().slice(1) as 'pdf' | 'docx' | 'txt' | 'md';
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
    .get(docId, uid) as { id: number; user_id: number; storage_path: string; file_type: 'pdf' | 'docx' | 'txt' | 'md' } | undefined;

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

studentRouter.post('/courses/enroll', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const { enrollmentCode } = req.body as { enrollmentCode?: string };
  if (!enrollmentCode || !enrollmentCode.trim()) {
    res.status(400).json({ error: 'Enrollment code is required.' });
    return;
  }
  const course = db
    .prepare('SELECT id, code, title, subject FROM courses WHERE UPPER(enrollment_code) = UPPER(?)')
    .get(enrollmentCode.trim()) as { id: number; code: string; title: string; subject: string } | undefined;
  if (!course) {
    res.status(404).json({ error: 'No course found for that enrollment code.' });
    return;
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

studentRouter.post('/assistant/ask', async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.id;
    const { conversationId, question, mode, documentId, subject } = req.body as {
      conversationId?: number;
      question?: string;
      mode?: 'standard' | 'simple' | 'step_by_step' | 'examples' | 'summarize' | 'urdu';
      documentId?: number | null;
      subject?: string | null;
    };

    if (!question || question.trim().length < 2) {
      res.status(400).json({ error: 'Please enter a study question.' });
      return;
    }

    let activeConvId = conversationId;
    if (!activeConvId) {
      const created = db
        .prepare('INSERT INTO conversations (user_id, document_id, subject, title) VALUES (?, ?, ?, ?)')
        .run(uid, documentId || null, subject || 'All Subjects', question.trim().slice(0, 60));
      activeConvId = Number(created.lastInsertRowid);
    } else {
      const owns = db.prepare('SELECT id FROM conversations WHERE id = ? AND user_id = ?').get(activeConvId, uid);
      if (!owns) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
    }

    const history = db
      .prepare('SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY id ASC')
      .all(activeConvId) as Array<{ role: 'user' | 'assistant'; content: string }>;

    db.prepare('INSERT INTO messages (conversation_id, role, content, mode) VALUES (?, ?, ?, ?)').run(
      activeConvId,
      'user',
      question.trim(),
      mode || 'standard'
    );

    const aiResponse = await askStudyAssistant({
      userId: uid,
      question: question.trim(),
      mode: mode || 'standard',
      documentId: documentId || null,
      subject: subject || null,
      history,
    });

    db.prepare('INSERT INTO messages (conversation_id, role, content, citations_json, mode) VALUES (?, ?, ?, ?, ?)').run(
      activeConvId,
      'assistant',
      aiResponse.answer,
      JSON.stringify(aiResponse.citations),
      mode || 'standard'
    );
    db.prepare("UPDATE conversations SET updated_at = datetime('now') WHERE id = ?").run(activeConvId);

    const messages = db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC').all(activeConvId);
    res.json({
      conversationId: activeConvId,
      messages,
      meta: {
        modelUsed: aiResponse.modelUsed,
        latencyMs: aiResponse.latencyMs,
        fallbackUsed: aiResponse.fallbackUsed,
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
    const aiRes = await generateStudyNotes({
      userId: uid,
      documentTitle: doc.title,
      subject: doc.subject,
      documentText: doc.extracted_text,
      summaryMode: mode,
    });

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
      documentId?: number;
      subject?: string;
      chapter?: string;
      difficulty?: 'Easy' | 'Medium' | 'Hard';
      questionCount?: number;
      questionTypes?: Array<'mcq' | 'true_false' | 'short' | 'long'>;
      timeLimitMins?: number;
    };

    const docId = parsePositiveId(documentId);
    const doc = docId ? getAccessibleCompletedDocument(docId, uid) : undefined;

    if (!doc || !doc.extracted_text) {
      res.status(400).json({ error: 'Select a completed accessible document to generate questions from.' });
      return;
    }

    const safeCount = Math.min(Math.max(Number(questionCount) || 5, 2), 15);
    const safeDiff = difficulty === 'Easy' || difficulty === 'Hard' ? difficulty : 'Medium';
    const safeTypes = Array.isArray(questionTypes) && questionTypes.length > 0 ? questionTypes : ['mcq', 'true_false'];
    const quizSubject = subject?.trim() || doc.subject;
    const quizChapter = chapter?.trim() || doc.title;

    const aiRes = await generateQuizQuestions({
      userId: uid,
      subject: quizSubject,
      chapter: quizChapter,
      difficulty: safeDiff,
      questionCount: safeCount,
      questionTypes: safeTypes as Array<'mcq' | 'true_false' | 'short' | 'long'>,
      sourceText: doc.extracted_text,
    });

    const quizInsert = db
      .prepare(
        'INSERT INTO quizzes (user_id, document_id, title, subject, chapter, difficulty, time_limit_mins) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(uid, doc.id, `${quizChapter} (${safeDiff})`, quizSubject, quizChapter, safeDiff, Number(timeLimitMins) || 10);

    const quizId = Number(quizInsert.lastInsertRowid);
    const insertQ = db.prepare(
      'INSERT INTO questions (quiz_id, question_type, prompt, options_json, correct_answer, explanation, topic_tag) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const q of aiRes.data) {
      insertQ.run(quizId, q.questionType, q.prompt, JSON.stringify(q.options), q.correctAnswer, q.explanation, q.topicTag);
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
    .get(attemptId, uid);

  if (!attempt) {
    res.status(404).json({ error: 'Quiz attempt not found.' });
    return;
  }

  const results = db
    .prepare(`
      SELECT a.question_id as questionId, q.prompt, q.question_type as questionType,
             a.user_answer as userAnswer, q.correct_answer as correctAnswer,
             a.is_correct as isCorrectRaw, q.explanation, q.topic_tag as topicTag
      FROM answers a
      JOIN questions q ON q.id = a.question_id
      WHERE a.attempt_id = ?
      ORDER BY a.id ASC
    `)
    .all(attemptId) as Array<{
      questionId: number;
      prompt: string;
      questionType: string;
      userAnswer: string;
      correctAnswer: string;
      isCorrectRaw: number;
      explanation: string;
      topicTag: string;
    }>;

  res.json({
    attempt,
    results: results.map((r) => ({
      questionId: r.questionId,
      prompt: r.prompt,
      questionType: r.questionType,
      userAnswer: r.userAnswer,
      correctAnswer: r.correctAnswer,
      isCorrect: Boolean(r.isCorrectRaw),
      explanation: r.explanation,
      topicTag: r.topicTag,
    })),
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

studentRouter.post('/quizzes/:id/submit', (req: AuthRequest, res) => {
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

  const quiz = db
    .prepare(
      'SELECT * FROM quizzes WHERE id = ? AND (user_id = ? OR course_id IN (SELECT course_id FROM enrollments WHERE student_id = ?))'
    )
    .get(quizId, uid, uid);
  if (!quiz) {
    res.status(404).json({ error: 'Quiz not found.' });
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
  }>;

  if (!questions.length) {
    res.status(400).json({ error: 'Quiz has no questions.' });
    return;
  }

  let correctCount = 0;
  const gradedDetails: Array<{
    questionId: number;
    prompt: string;
    userAnswer: string;
    correctAnswer: string;
    isCorrect: boolean;
    explanation: string;
    topicTag: string;
  }> = [];

  for (const q of questions) {
    const userAns = String(answers?.[String(q.id)] || '').trim();
    let isCorrect = false;
    if (q.question_type === 'mcq' || q.question_type === 'true_false') {
      isCorrect = userAns.toLowerCase() === q.correct_answer.trim().toLowerCase();
    } else {
      // Keyword overlap grading for short/long free-text answers
      const refWords = q.correct_answer
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 3);
      const ansLower = userAns.toLowerCase();
      const matched = refWords.filter((w) => ansLower.includes(w)).length;
      isCorrect = userAns.length > 8 && (refWords.length === 0 || matched / Math.min(refWords.length, 6) >= 0.4);
    }
    if (isCorrect) correctCount++;
    gradedDetails.push({
      questionId: q.id,
      prompt: q.prompt,
      userAnswer: userAns || '(No answer)',
      correctAnswer: q.correct_answer,
      isCorrect,
      explanation: q.explanation,
      topicTag: q.topic_tag,
    });
  }

  const scorePct = Math.round((correctCount / questions.length) * 100);
  const safeDuration = Math.max(0, Math.round(Number(durationSeconds) || 0));
  const attemptRes = db
    .prepare('INSERT INTO quiz_attempts (quiz_id, user_id, score_pct, correct_count, total_questions, duration_seconds) VALUES (?, ?, ?, ?, ?, ?)')
    .run(quizId, uid, scorePct, correctCount, questions.length, safeDuration);
  const attemptId = Number(attemptRes.lastInsertRowid);

  const insertAns = db.prepare('INSERT INTO answers (attempt_id, question_id, user_answer, is_correct, feedback) VALUES (?, ?, ?, ?, ?)');
  for (const d of gradedDetails) {
    insertAns.run(attemptId, d.questionId, d.userAnswer, d.isCorrect ? 1 : 0, d.isCorrect ? 'Correct.' : d.explanation);
  }

  logAudit(uid, 'QUIZ_SUBMITTED', 'quiz_attempt', String(attemptId), { quizId, scorePct });
  res.json({
    attemptId,
    scorePct,
    correctCount,
    totalQuestions: questions.length,
    results: gradedDetails,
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
    const docId = parsePositiveId(documentId);
    const doc = docId ? getAccessibleCompletedDocument(docId, uid) : undefined;

    if (!doc || !doc.extracted_text) {
      res.status(400).json({ error: 'Select a completed accessible document first.' });
      return;
    }

    const safeCount = Math.min(Math.max(Number(count) || 6, 2), 15);
    const aiRes = await generateFlashcardsFromText({
      userId: uid,
      subject: doc.subject,
      sourceText: doc.extracted_text,
      count: safeCount,
    });

    const insert = db.prepare('INSERT INTO flashcards (user_id, document_id, subject, question, answer) VALUES (?, ?, ?, ?, ?)');
    for (const card of aiRes.data) {
      insert.run(uid, doc.id, doc.subject, card.question, card.answer);
    }

    logAudit(uid, 'FLASHCARDS_GENERATED', 'flashcard', String(doc.id), { count: aiRes.data.length });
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

    const aiRes = await generateAiStudyPlan({
      userId: uid,
      subject: subject.trim(),
      examDate: examDate!.trim(),
      dailyTargetMins: safeTarget,
      weakTopics,
    });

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
  const payments = db.prepare('SELECT * FROM payments WHERE user_id = ? ORDER BY id DESC').all(uid);
  const gatewayConfigured = Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.trim().length > 0);
  res.json({ subscription, payments, gatewayConfigured });
});

studentRouter.post('/subscription/upgrade', (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const { planTier } = req.body as { planTier?: 'free' | 'premium' | 'institution' };
  if (!planTier || !['free', 'premium', 'institution'].includes(planTier)) {
    res.status(400).json({ error: 'Invalid subscription tier.' });
    return;
  }

  if (planTier === 'free') {
    db.prepare("UPDATE subscriptions SET plan_tier = 'free', doc_limit = 10, ai_daily_limit = 30, updated_at = datetime('now') WHERE user_id = ?").run(uid);
    res.json({ message: 'Switched to Free Plan.', activated: true });
    return;
  }

  const amountCents = planTier === 'premium' ? 1200 : 4900;
  const gatewayConfigured = Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.trim().length > 0);

  if (!gatewayConfigured) {
    // Do NOT simulate successful real payment! Record honest configuration_required state.
    db.prepare(
      'INSERT INTO payments (user_id, plan_tier, amount_cents, currency, gateway_status, gateway_reference) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(uid, planTier, amountCents, 'USD', 'configuration_required', 'STRIPE_SECRET_KEY_MISSING');

    res.status(402).json({
      activated: false,
      configurationRequired: true,
      error:
        'Live payment processing requires a configured payment gateway credential (STRIPE_SECRET_KEY in environment secrets). Your checkout intent has been logged without simulating a real charge.',
    });
    return;
  }

  res.status(501).json({
    activated: false,
    error: 'Payment gateway secret detected. Connect your webhook/checkout session URL to finalize live billing.',
  });
});
