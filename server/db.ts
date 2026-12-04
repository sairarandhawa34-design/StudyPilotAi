import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'studypilot.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'admin')),
      is_demo INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      token_version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      avatar_url TEXT DEFAULT '',
      institution TEXT DEFAULT 'BSCS Computer Science Department',
      academic_level TEXT DEFAULT 'Undergraduate',
      daily_study_target_mins INTEGER NOT NULL DEFAULT 120,
      preferred_language TEXT NOT NULL DEFAULT 'English',
      bio TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      enrollment_code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS enrollments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      progress_pct INTEGER NOT NULL DEFAULT 0,
      enrolled_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(course_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      storage_path TEXT DEFAULT '',
      file_type TEXT NOT NULL CHECK (file_type IN ('pdf', 'docx', 'pptx', 'txt', 'md')),
      file_size_bytes INTEGER NOT NULL,
      subject TEXT NOT NULL,
      page_count INTEGER NOT NULL DEFAULT 1,
      processing_status TEXT NOT NULL CHECK (processing_status IN ('uploading', 'processing', 'completed', 'failed')),
      error_message TEXT DEFAULT '',
      extracted_text TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS document_chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL,
      page_number INTEGER NOT NULL DEFAULT 1,
      content TEXT NOT NULL,
      token_count INTEGER NOT NULL DEFAULT 0,
      embedding_json TEXT DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_chunks_doc ON document_chunks(document_id);

    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
      subject TEXT DEFAULT 'All Subjects',
      title TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      citations_json TEXT DEFAULT '[]',
      mode TEXT DEFAULT 'standard',
      answer_source TEXT DEFAULT 'document_rag',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
      subject TEXT NOT NULL,
      title TEXT NOT NULL,
      summary_mode TEXT NOT NULL CHECK (summary_mode IN ('short', 'detailed', 'exam')),
      content_markdown TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS quizzes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
      document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      chapter TEXT NOT NULL,
      difficulty TEXT NOT NULL CHECK (difficulty IN ('Easy', 'Medium', 'Hard')),
      time_limit_mins INTEGER NOT NULL DEFAULT 10,
      is_assigned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      question_type TEXT NOT NULL CHECK (question_type IN ('mcq', 'true_false', 'short', 'long')),
      prompt TEXT NOT NULL,
      options_json TEXT DEFAULT '[]',
      correct_answer TEXT NOT NULL,
      explanation TEXT NOT NULL,
      topic_tag TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quiz_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      score_pct INTEGER NOT NULL,
      correct_count INTEGER NOT NULL,
      total_questions INTEGER NOT NULL,
      duration_seconds INTEGER NOT NULL DEFAULT 0,
      ai_remarks_json TEXT DEFAULT '',
      completed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id INTEGER NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      user_answer TEXT NOT NULL,
      is_correct INTEGER NOT NULL,
      feedback TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS flashcards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
      subject TEXT NOT NULL,
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      ease_factor REAL NOT NULL DEFAULT 2.5,
      interval_days INTEGER NOT NULL DEFAULT 1,
      repetitions INTEGER NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0,
      incorrect_count INTEGER NOT NULL DEFAULT 0,
      next_review_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS study_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      exam_date TEXT NOT NULL,
      daily_target_mins INTEGER NOT NULL DEFAULT 90,
      ai_strategy_summary TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS study_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER REFERENCES study_plans(id) ON DELETE SET NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      title TEXT NOT NULL,
      scheduled_date TEXT NOT NULL,
      duration_mins INTEGER NOT NULL DEFAULT 45,
      priority TEXT NOT NULL DEFAULT 'Medium',
      is_completed INTEGER NOT NULL DEFAULT 0,
      reminder_enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      plan_tier TEXT NOT NULL CHECK (plan_tier IN ('free', 'premium', 'institution')),
      status TEXT NOT NULL DEFAULT 'active',
      doc_limit INTEGER NOT NULL DEFAULT 10,
      ai_daily_limit INTEGER NOT NULL DEFAULT 30,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_tier TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      gateway_status TEXT NOT NULL CHECK (gateway_status IN ('configuration_required', 'pending', 'succeeded', 'failed')),
      gateway_reference TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS discussion_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      resource_link TEXT DEFAULT '',
      likes_count INTEGER NOT NULL DEFAULT 0,
      is_reported INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS discussion_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES discussion_posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT DEFAULT '',
      metadata_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      due_date TEXT NOT NULL,
      max_score INTEGER NOT NULL DEFAULT 100,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS assignment_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      submission_text TEXT NOT NULL,
      score INTEGER,
      teacher_feedback TEXT DEFAULT '',
      submitted_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_telemetry (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      operation TEXT NOT NULL,
      model_used TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'gemini',
      latency_ms INTEGER NOT NULL DEFAULT 0,
      retry_count INTEGER NOT NULL DEFAULT 0,
      fallback_used INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK (status IN ('success', 'retried_success', 'failed', 'rate_limited')),
      error_message TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS content_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES discussion_posts(id) ON DELETE CASCADE,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS discussion_likes (
      post_id INTEGER NOT NULL REFERENCES discussion_posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS revoked_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      revoked_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires ON revoked_tokens(expires_at);

    CREATE TABLE IF NOT EXISTS organizations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      domain TEXT DEFAULT '',
      country TEXT DEFAULT 'International',
      seat_limit INTEGER NOT NULL DEFAULT 100,
      admin_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS organization_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'teacher', 'org_admin')),
      classroom_name TEXT DEFAULT 'General Cohort',
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(org_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS course_lessons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      content_markdown TEXT NOT NULL,
      duration_mins INTEGER NOT NULL DEFAULT 25,
      sort_order INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS lesson_progress (
      lesson_id INTEGER NOT NULL REFERENCES course_lessons(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      completed_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (lesson_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS certificates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      certificate_code TEXT NOT NULL UNIQUE,
      issued_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, course_id)
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'technical',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
      admin_reply TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_docs_user ON documents(user_id);
    CREATE INDEX IF NOT EXISTS idx_convs_user ON conversations(user_id);
    CREATE INDEX IF NOT EXISTS idx_msgs_conv ON messages(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_attempts_user ON quiz_attempts(user_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_user_date ON study_tasks(user_id, scheduled_date);
    CREATE INDEX IF NOT EXISTS idx_notifs_user_read ON notifications(user_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_telemetry_user_date ON ai_telemetry(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_lessons_course ON course_lessons(course_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_org_members_org ON organization_members(org_id);
    CREATE INDEX IF NOT EXISTS idx_enrollments_student ON enrollments(student_id);
    CREATE INDEX IF NOT EXISTS idx_quizzes_course ON quizzes(course_id);
    CREATE INDEX IF NOT EXISTS idx_certificates_user ON certificates(user_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_user ON support_tickets(user_id);
  `);

  // Safe schema migrations for pre-existing local SQLite databases
  const docCols = db.prepare('PRAGMA table_info(documents)').all() as Array<{ name: string }>;
  if (!docCols.some((c) => c.name === 'storage_path')) {
    db.exec("ALTER TABLE documents ADD COLUMN storage_path TEXT DEFAULT '';");
  }

  const docSchema = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'documents'")
    .get() as { sql?: string } | undefined;
  if (docSchema?.sql && (!docSchema.sql.includes("'pptx'") || !docSchema.sql.includes("'png'"))) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE documents_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
          title TEXT NOT NULL,
          original_filename TEXT NOT NULL,
          storage_path TEXT DEFAULT '',
          file_type TEXT NOT NULL CHECK (file_type IN ('pdf', 'docx', 'pptx', 'txt', 'md', 'png', 'jpg', 'webp')),
          file_size_bytes INTEGER NOT NULL,
          subject TEXT NOT NULL,
          page_count INTEGER NOT NULL DEFAULT 1,
          processing_status TEXT NOT NULL CHECK (processing_status IN ('uploading', 'processing', 'completed', 'failed')),
          error_message TEXT DEFAULT '',
          extracted_text TEXT DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO documents_new (id, user_id, course_id, title, original_filename, storage_path, file_type, file_size_bytes, subject, page_count, processing_status, error_message, extracted_text, created_at, updated_at)
        SELECT id, user_id, course_id, title, original_filename, COALESCE(storage_path, ''), file_type, file_size_bytes, subject, page_count, processing_status, COALESCE(error_message, ''), COALESCE(extracted_text, ''), created_at, updated_at FROM documents;
        DROP TABLE documents;
        ALTER TABLE documents_new RENAME TO documents;
        CREATE INDEX IF NOT EXISTS idx_docs_user ON documents(user_id);
      `);
      db.exec('COMMIT;');
    } catch (migrationErr) {
      db.exec('ROLLBACK;');
      throw migrationErr;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  const qSchema = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'questions'")
    .get() as { sql?: string } | undefined;
  if (qSchema?.sql && !qSchema.sql.includes("'fill_blank'")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE questions_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
          question_type TEXT NOT NULL CHECK (question_type IN ('mcq', 'true_false', 'short', 'long', 'fill_blank', 'coding')),
          prompt TEXT NOT NULL,
          options_json TEXT DEFAULT '[]',
          correct_answer TEXT NOT NULL,
          explanation TEXT NOT NULL,
          topic_tag TEXT NOT NULL,
          rubric_json TEXT DEFAULT '',
          max_points INTEGER NOT NULL DEFAULT 10
        );
        INSERT INTO questions_new (id, quiz_id, question_type, prompt, options_json, correct_answer, explanation, topic_tag)
        SELECT id, quiz_id, question_type, prompt, COALESCE(options_json, '[]'), correct_answer, explanation, topic_tag FROM questions;
        DROP TABLE questions;
        ALTER TABLE questions_new RENAME TO questions;
      `);
      db.exec('COMMIT;');
    } catch (qErr) {
      db.exec('ROLLBACK;');
      throw qErr;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  const msgCols = db.prepare('PRAGMA table_info(messages)').all() as Array<{ name: string }>;
  if (!msgCols.some((c) => c.name === 'answer_source')) {
    db.exec("ALTER TABLE messages ADD COLUMN answer_source TEXT DEFAULT 'document_rag';");
  }

  const attemptCols = db.prepare('PRAGMA table_info(quiz_attempts)').all() as Array<{ name: string }>;
  if (!attemptCols.some((c) => c.name === 'ai_remarks_json')) {
    db.exec("ALTER TABLE quiz_attempts ADD COLUMN ai_remarks_json TEXT DEFAULT '';");
  }

  const ansCols = db.prepare('PRAGMA table_info(answers)').all() as Array<{ name: string }>;
  if (!ansCols.some((c) => c.name === 'points_awarded')) {
    db.exec('ALTER TABLE answers ADD COLUMN points_awarded REAL;');
    db.exec('ALTER TABLE answers ADD COLUMN teacher_override_score REAL;');
    db.exec("ALTER TABLE answers ADD COLUMN teacher_override_note TEXT DEFAULT '';");
    db.exec("ALTER TABLE answers ADD COLUMN graded_by TEXT DEFAULT 'auto';");
  }

  const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!userCols.some((c) => c.name === 'token_version')) {
    db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;');
  }

  const profileCols = db.prepare('PRAGMA table_info(profiles)').all() as Array<{ name: string }>;
  if (!profileCols.some((c) => c.name === 'timezone')) {
    db.exec("ALTER TABLE profiles ADD COLUMN timezone TEXT NOT NULL DEFAULT 'UTC';");
    db.exec("ALTER TABLE profiles ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD';");
    db.exec('ALTER TABLE profiles ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;');
  }

  const courseCols = db.prepare('PRAGMA table_info(courses)').all() as Array<{ name: string }>;
  if (!courseCols.some((c) => c.name === 'org_id')) {
    db.exec('ALTER TABLE courses ADD COLUMN org_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL;');
  }

  const payCols = db.prepare('PRAGMA table_info(payments)').all() as Array<{ name: string }>;
  if (!payCols.some((c) => c.name === 'invoice_number')) {
    db.exec("ALTER TABLE payments ADD COLUMN invoice_number TEXT DEFAULT '';");
  }

  const subCols = db.prepare('PRAGMA table_info(subscriptions)').all() as Array<{ name: string }>;
  if (!subCols.some((c) => c.name === 'stripe_customer_id')) {
    db.exec("ALTER TABLE subscriptions ADD COLUMN stripe_customer_id TEXT DEFAULT '';");
    db.exec("ALTER TABLE subscriptions ADD COLUMN stripe_subscription_id TEXT DEFAULT '';");
  }

  seedDemoData();
  ensureSaasLmsSeeds();
  ensureCompletedDocumentsChunked();
}

function ensureCompletedDocumentsChunked(): void {
  const missingDocs = db.prepare(`
    SELECT d.id, d.extracted_text
    FROM documents d
    WHERE d.processing_status = 'completed'
      AND length(trim(COALESCE(d.extracted_text, ''))) > 0
      AND NOT EXISTS (SELECT 1 FROM document_chunks dc WHERE dc.document_id = d.id)
  `).all() as Array<{ id: number; extracted_text: string }>;

  if (missingDocs.length === 0) return;

  const insertChunk = db.prepare(
    'INSERT INTO document_chunks (document_id, chunk_index, page_number, content, token_count, embedding_json) VALUES (?, ?, ?, ?, ?, ?)'
  );

  for (const doc of missingDocs) {
    const raw = doc.extracted_text.trim();
    const pageMatches = Array.from(raw.matchAll(/\[Page\s+(\d+)\]\s*([\s\S]*?)(?=(?:\[Page\s+\d+\])|$)/g));
    const segments: Array<{ pageNumber: number; content: string }> = [];

    if (pageMatches.length > 0) {
      for (const m of pageMatches) {
        const pageNum = Math.max(1, Number(m[1]) || 1);
        const body = (m[2] || '').trim();
        if (body) segments.push({ pageNumber: pageNum, content: body });
      }
    } else {
      const blocks = raw.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
      blocks.forEach((b, idx) => {
        segments.push({ pageNumber: idx + 1, content: b });
      });
    }

    let chunkIdx = 0;
    for (const seg of segments) {
      if (seg.content.length <= 900) {
        insertChunk.run(doc.id, chunkIdx++, seg.pageNumber, seg.content, seg.content.split(/\s+/).length, '[]');
      } else {
        for (let start = 0; start < seg.content.length; start += 760) {
          const slice = seg.content.slice(start, start + 900).trim();
          if (slice) {
            insertChunk.run(doc.id, chunkIdx++, seg.pageNumber, slice, slice.split(/\s+/).length, '[]');
          }
        }
      }
    }
  }
}

function ensureSaasLmsSeeds(): void {
  const teacher = db.prepare("SELECT id FROM users WHERE role = 'teacher' ORDER BY id ASC LIMIT 1").get() as
    | { id: number }
    | undefined;
  const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1").get() as
    | { id: number }
    | undefined;
  const students = db.prepare("SELECT id FROM users WHERE role = 'student' ORDER BY id ASC LIMIT 2").all() as Array<{
    id: number;
  }>;

  const lessonCount = (db.prepare('SELECT COUNT(*) as c FROM course_lessons').get() as { c: number }).c;
  if (lessonCount === 0 && teacher) {
    const courses = db.prepare('SELECT id, code, title, subject FROM courses WHERE teacher_id = ?').all(teacher.id) as Array<{
      id: number;
      code: string;
      title: string;
      subject: string;
    }>;
    const insertLesson = db.prepare(
      'INSERT INTO course_lessons (course_id, teacher_id, title, content_markdown, duration_mins, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const c of courses) {
      insertLesson.run(
        c.id,
        teacher.id,
        `Module 1: Foundations of ${c.subject}`,
        `# ${c.code}: ${c.title}\n\n## Learning Objectives\n- Understand core concepts and terminology in **${c.subject}**.\n- Review lecture slides and complete the diagnostic checkpoint quiz.\n\n## Key Focus Areas\n1. Conceptual framework and first-principles definitions.\n2. Worked problem solving and error-analysis patterns.`,
        30,
        1
      );
      insertLesson.run(
        c.id,
        teacher.id,
        `Module 2: Applied Problem Solving in ${c.subject}`,
        `# Applied Practice — ${c.title}\n\n## Guided Practice Steps\n- Break complex exam questions into smaller verifiable sub-steps.\n- Compare your written solution against the marking rubric before submission.`,
        35,
        2
      );
    }
  }

  const orgCount = (db.prepare('SELECT COUNT(*) as c FROM organizations').get() as { c: number }).c;
  if (orgCount === 0 && admin) {
    const orgId = Number(
      db
        .prepare('INSERT INTO organizations (name, domain, country, seat_limit, admin_user_id) VALUES (?, ?, ?, ?, ?)')
        .run('National University of Sciences & Tech', 'nust.edu.pk', 'Pakistan', 250, admin.id).lastInsertRowid
    );
    const insertMember = db.prepare(
      'INSERT OR IGNORE INTO organization_members (org_id, user_id, role, classroom_name) VALUES (?, ?, ?, ?)'
    );
    insertMember.run(orgId, admin.id, 'org_admin', 'Administration');
    if (teacher) {
      insertMember.run(orgId, teacher.id, 'teacher', 'CS-301 / CS-302 Cohort');
      db.prepare('UPDATE courses SET org_id = ? WHERE teacher_id = ? AND org_id IS NULL').run(orgId, teacher.id);
    }
    for (const st of students) {
      insertMember.run(orgId, st.id, 'student', 'BSCS Semester 6');
    }
  }
}

export function getNumericPlatformSetting(key: string, fallback: number, min: number, max: number): number {
  try {
    const row = db.prepare('SELECT value FROM platform_settings WHERE key = ?').get(key) as { value: string } | undefined;
    if (!row) return fallback;
    const parsed = Number(row.value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(Math.max(Math.round(parsed), min), max);
  } catch {
    return fallback;
  }
}

function seedDemoData(): void {
  const existing = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  if (existing.count > 0) return;

  const demoPass = hashPassword('StudyPilot123!');

  const insertUser = db.prepare(
    'INSERT INTO users (email, password_hash, full_name, role, is_demo) VALUES (?, ?, ?, ?, 1)'
  );
  const studentRes = insertUser.run('student@studypilot.demo', demoPass, 'Aisha Khan (Demo Student)', 'student');
  const teacherRes = insertUser.run('teacher@studypilot.demo', demoPass, 'Dr. Sara Ahmed (Demo Teacher)', 'teacher');
  const adminRes = insertUser.run('admin@studypilot.demo', demoPass, 'Zainab Tariq (Demo Admin)', 'admin');
  const student2Res = insertUser.run('daniel@studypilot.demo', demoPass, 'Daniel Brooks (Demo Student)', 'student');

  const studentId = Number(studentRes.lastInsertRowid);
  const teacherId = Number(teacherRes.lastInsertRowid);
  const adminId = Number(adminRes.lastInsertRowid);
  const student2Id = Number(student2Res.lastInsertRowid);

  const insertProfile = db.prepare(
    'INSERT INTO profiles (user_id, avatar_url, institution, academic_level, daily_study_target_mins, bio) VALUES (?, ?, ?, ?, ?, ?)'
  );
  insertProfile.run(studentId, '/src/assets/images/avatar_student_aisha_1796224327245.jpg', 'National University of Sciences & Tech', 'BSCS — Semester 6', 150, 'Final-year Computer Science undergraduate focusing on Database Systems and Machine Learning.');
  insertProfile.run(teacherId, '/src/assets/images/avatar_professor_sara_1796224327613.jpg', 'National University of Sciences & Tech', 'Associate Professor', 60, 'Teaching Relational Databases, Query Optimization, and Algorithms.');
  insertProfile.run(adminId, '', 'StudyPilot AI Operations', 'Platform Administrator', 60, 'Platform reliability, content moderation, and AI service monitoring.');
  insertProfile.run(student2Id, '/src/assets/images/avatar_student_daniel_1796224326701.jpg', 'National University of Sciences & Tech', 'BSCS — Semester 6', 120, 'Engineering student studying Operating Systems and Algorithms.');

  const insertSub = db.prepare(
    'INSERT INTO subscriptions (user_id, plan_tier, status, doc_limit, ai_daily_limit) VALUES (?, ?, ?, ?, ?)'
  );
  insertSub.run(studentId, 'premium', 'active', 50, 200);
  insertSub.run(teacherId, 'institution', 'active', 250, 1000);
  insertSub.run(adminId, 'institution', 'active', 999, 9999);
  insertSub.run(student2Id, 'free', 'active', 10, 30);

  // Courses
  const insertCourse = db.prepare(
    'INSERT INTO courses (teacher_id, code, title, subject, description, enrollment_code) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const c1 = Number(insertCourse.run(teacherId, 'CS-301', 'Database Management Systems', 'Database Systems', 'Relational algebra, ER modeling, SQL, Normalization (1NF-BCNF), B+ Trees, and ACID transactions.', 'CS301-FALL').lastInsertRowid);
  const c2 = Number(insertCourse.run(teacherId, 'CS-302', 'Design & Analysis of Algorithms', 'Algorithms', 'Divide and conquer, dynamic programming, greedy algorithms, graph traversal, and NP-completeness.', 'CS302-FALL').lastInsertRowid);
  const c3 = Number(insertCourse.run(teacherId, 'CS-305', 'Operating Systems Concepts', 'Operating Systems', 'Process scheduling, deadlocks, virtual memory paging, and file system internals.', 'CS305-FALL').lastInsertRowid);

  const insertEnroll = db.prepare('INSERT INTO enrollments (course_id, student_id, progress_pct) VALUES (?, ?, ?)');
  insertEnroll.run(c1, studentId, 68);
  insertEnroll.run(c2, studentId, 82);
  insertEnroll.run(c3, studentId, 54);
  insertEnroll.run(c1, student2Id, 74);
  insertEnroll.run(c2, student2Id, 61);

  // Seed Lecture Documents + Chunks
  const dbTextP1 = `Chapter 4: Database Normalization and Functional Dependencies.
Normalization is the systematic process of organizing relational database tables to minimize data redundancy and eliminate insertion, update, and deletion anomalies.
A functional dependency X -> Y holds on relation R if whenever two tuples agree on attribute set X, they also agree on attribute set Y.
First Normal Form (1NF): A relation is in 1NF if every attribute domain contains only atomic (indivisible) values and there are no repeating groups or nested arrays.`;

  const dbTextP2 = `Second Normal Form (2NF): A relation is in 2NF if it is in 1NF and every non-prime attribute is fully functionally dependent on the entire primary key. Partial dependencies—where a non-prime attribute depends on only part of a composite candidate key—violate 2NF.
Third Normal Form (3NF): A relation is in 3NF if it is in 2NF and has no transitive dependencies of non-prime attributes on the primary key. Formally, for every non-trivial functional dependency X -> A, either X is a superkey or A is a prime attribute.
Boyce-Codd Normal Form (BCNF): Every non-trivial functional dependency X -> Y requires X to be a superkey.`;

  const dbTextP3 = `Chapter 5: B+ Tree Indexing & Query Execution.
A B+ Tree is a balanced search tree optimized for disk-based database indexes. Unlike standard B-Trees, B+ Trees store data pointers exclusively in leaf nodes, while internal nodes hold only routing keys to maximize fan-out. All leaf nodes are linked sequentially in a doubly-linked list, enabling efficient range queries (e.g., BETWEEN 100 AND 500) in O(log_B N + K) disk I/O operations.`;

  const algoTextP1 = `Dynamic Programming & Optimal Substructure.
Dynamic programming solves complex optimization problems by breaking them into overlapping subproblems and storing intermediate solutions (memoization or bottom-up tabulation) so each subproblem is solved once.
Two key properties must hold: Optimal Substructure and Overlapping Subproblems.
Classic examples include 0/1 Knapsack (O(nW)), Longest Common Subsequence (O(mn)), and Matrix Chain Multiplication.`;

  const algoTextP2 = `Dijkstra's Shortest Path Algorithm.
Dijkstra's algorithm finds the shortest path from a single source vertex to all reachable vertices in a weighted graph with non-negative edge weights. Using a binary min-heap priority queue, its time complexity is O((V + E) log V). It fails if negative-weight edges exist, in which case Bellman-Ford (O(VE)) must be used.`;

  const osTextP1 = `CPU Scheduling and Virtual Memory Paging.
Preemptive scheduling algorithms such as Round Robin assign a fixed time quantum q to each ready process in a circular queue, balancing response time and context-switch overhead.
Virtual memory separates logical user memory from physical RAM using fixed-size pages and page frames. When a referenced page is absent from physical memory, the MMU triggers a page fault interrupt handled by the OS kernel.`;

  const insertDoc = db.prepare(`
    INSERT INTO documents (user_id, course_id, title, original_filename, file_type, file_size_bytes, subject, page_count, processing_status, extracted_text)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)
  `);
  const d1 = Number(insertDoc.run(studentId, c1, 'Lecture 04-05: Normalization & B+ Trees', 'CS301_Normalization_BTrees.pdf', 'pdf', 428500, 'Database Systems', 3, `${dbTextP1}\n\n${dbTextP2}\n\n${dbTextP3}`).lastInsertRowid);
  const d2 = Number(insertDoc.run(studentId, c2, 'Lecture 07: Dynamic Programming & Shortest Paths', 'CS302_DP_Dijkstra.pdf', 'pdf', 312000, 'Algorithms', 2, `${algoTextP1}\n\n${algoTextP2}`).lastInsertRowid);
  const d3 = Number(insertDoc.run(studentId, c3, 'Lecture 06: Scheduling & Virtual Memory', 'CS305_Scheduling_Paging.docx', 'docx', 214000, 'Operating Systems', 1, osTextP1).lastInsertRowid);

  // Teacher-uploaded official course packets
  const d4 = Number(insertDoc.run(teacherId, c1, 'CS-301 Official Relational Algebra & Normalization Slides', 'CS301_Week04_Official.pdf', 'pdf', 512000, 'Database Systems', 3, `${dbTextP1}\n\n${dbTextP2}`).lastInsertRowid);
  const d5 = Number(insertDoc.run(teacherId, c2, 'CS-302 Dynamic Programming & Graph Theory Lab Sheet', 'CS302_Week07_Lab.docx', 'docx', 275000, 'Algorithms', 2, `${algoTextP1}\n\n${algoTextP2}`).lastInsertRowid);

  const insertChunk = db.prepare(
    'INSERT INTO document_chunks (document_id, chunk_index, page_number, content, token_count, embedding_json) VALUES (?, ?, ?, ?, ?, ?)'
  );
  insertChunk.run(d1, 0, 1, dbTextP1, dbTextP1.split(/\s+/).length, '[]');
  insertChunk.run(d1, 1, 2, dbTextP2, dbTextP2.split(/\s+/).length, '[]');
  insertChunk.run(d1, 2, 3, dbTextP3, dbTextP3.split(/\s+/).length, '[]');
  insertChunk.run(d2, 0, 1, algoTextP1, algoTextP1.split(/\s+/).length, '[]');
  insertChunk.run(d2, 1, 2, algoTextP2, algoTextP2.split(/\s+/).length, '[]');
  insertChunk.run(d3, 0, 1, osTextP1, osTextP1.split(/\s+/).length, '[]');
  insertChunk.run(d4, 0, 1, dbTextP1, dbTextP1.split(/\s+/).length, '[]');
  insertChunk.run(d4, 1, 2, dbTextP2, dbTextP2.split(/\s+/).length, '[]');
  insertChunk.run(d5, 0, 1, algoTextP1, algoTextP1.split(/\s+/).length, '[]');
  insertChunk.run(d5, 1, 2, algoTextP2, algoTextP2.split(/\s+/).length, '[]');

  // Seed Sample RAG Conversation & Cited Messages
  const convId = Number(
    db.prepare('INSERT INTO conversations (user_id, document_id, subject, title) VALUES (?, ?, ?, ?)').run(
      studentId,
      d1,
      'Database Systems',
      'Difference between 2NF and 3NF'
    ).lastInsertRowid
  );
  db.prepare('INSERT INTO messages (conversation_id, role, content, citations_json, mode) VALUES (?, ?, ?, ?, ?)').run(
    convId,
    'user',
    'Explain the difference between 2NF and 3NF based on my uploaded Database Systems lecture.',
    '[]',
    'standard'
  );
  db.prepare('INSERT INTO messages (conversation_id, role, content, citations_json, mode) VALUES (?, ?, ?, ?, ?)').run(
    convId,
    'assistant',
    'Based on your lecture notes [Lecture 04-05: Normalization & B+ Trees, p. 2]:\n\n1. Second Normal Form (2NF) requires the table to already be in 1NF and ensures every non-prime attribute depends on the entire primary key (eliminating partial dependencies on composite keys).\n2. Third Normal Form (3NF) requires the table to be in 2NF and eliminates transitive dependencies, meaning no non-prime attribute may depend on another non-prime attribute.',
    JSON.stringify([
      {
        documentId: d1,
        documentTitle: 'Lecture 04-05: Normalization & B+ Trees',
        originalFilename: 'CS301_Normalization_BTrees.pdf',
        pageNumber: 2,
        excerpt: 'Second Normal Form (2NF): A relation is in 2NF if it is in 1NF and every non-prime attribute is fully functionally dependent on the entire primary key...',
      },
    ]),
    'standard'
  );

  // Seed Sample Saved Notes (short, detailed, exam modes)
  const insertNote = db.prepare(`
    INSERT INTO notes (user_id, document_id, subject, title, summary_mode, content_markdown)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertNote.run(
    studentId,
    d1,
    'Database Systems',
    'Database Normalization Revision Guide (1NF–BCNF)',
    'exam',
    `# Database Normalization Exam Notes\n\n## Core Definitions\n- **1NF**: Atomic values only; no repeating groups.\n- **2NF**: 1NF + no partial functional dependency on a composite primary key.\n- **3NF**: 2NF + no transitive dependency (non-prime -> non-prime).\n- **BCNF**: Every determinant X in X -> Y must be a superkey.\n\n## Likely Short Questions\n1. Explain the difference between partial and transitive dependency with an example.\n2. Why does BCNF eliminate anomalies that 3NF allows?`
  );
  insertNote.run(
    studentId,
    d2,
    'Algorithms',
    'Dynamic Programming & Shortest Paths Detailed Notes',
    'detailed',
    `# Dynamic Programming & Dijkstra's Algorithm\n\n## Key Properties\n- **Optimal Substructure**: Optimal solution can be constructed from optimal solutions of subproblems.\n- **Overlapping Subproblems**: Subproblems recur multiple times and are cached via memoization or tabulation.\n\n## Complexity Summary\n- 0/1 Knapsack: O(nW)\n- Dijkstra (Binary Min-Heap): O((V + E) log V) for non-negative weights\n- Bellman-Ford: O(VE) supporting negative edge weights`
  );
  insertNote.run(
    studentId,
    d3,
    'Operating Systems',
    'CPU Scheduling & Paging Quick Summary',
    'short',
    `# CPU Scheduling & Virtual Memory\n\n- **Round Robin**: Preemptive scheduling using fixed time quantum q.\n- **Virtual Memory**: Separates logical pages from physical RAM frames.\n- **Page Fault**: Interrupt raised by the MMU when a referenced page is not in physical memory.`
  );

  // Seed Quizzes & Actual Quiz Attempts
  const insertQuiz = db.prepare(
    'INSERT INTO quizzes (user_id, course_id, document_id, title, subject, chapter, difficulty, time_limit_mins, is_assigned) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const q1 = Number(insertQuiz.run(studentId, c1, d1, 'Database Normalization Diagnostic', 'Database Systems', 'Database Normalization', 'Medium', 10, 1).lastInsertRowid);
  const q2 = Number(insertQuiz.run(studentId, c2, d2, 'Dynamic Programming & Graph Paths', 'Algorithms', 'Dynamic Programming', 'Medium', 15, 0).lastInsertRowid);
  const q3 = Number(insertQuiz.run(studentId, c3, d3, 'CPU Scheduling & Paging Check', 'Operating Systems', 'Virtual Memory Paging', 'Easy', 10, 0).lastInsertRowid);

  const insertQ = db.prepare(
    'INSERT INTO questions (quiz_id, question_type, prompt, options_json, correct_answer, explanation, topic_tag) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const qq1 = Number(insertQ.run(q1, 'mcq', 'Which normal form explicitly eliminates partial dependencies on a composite primary key?', JSON.stringify(['1NF', '2NF', '3NF', '4NF']), '2NF', '2NF requires every non-prime attribute to be fully functionally dependent on the entire primary key.', 'Database Normalization (2NF)').lastInsertRowid);
  const qq2 = Number(insertQ.run(q1, 'mcq', 'A relation in 2NF with a transitive dependency A -> B -> C (where B is non-prime) violates which normal form?', JSON.stringify(['1NF', '2NF', '3NF', 'UNF']), '3NF', '3NF forbids transitive dependencies of non-prime attributes on the primary key.', 'Database Normalization (3NF)').lastInsertRowid);
  const qq3 = Number(insertQ.run(q1, 'true_false', 'In Boyce-Codd Normal Form (BCNF), every determinant of a non-trivial functional dependency must be a superkey.', JSON.stringify(['True', 'False']), 'True', 'BCNF requires X to be a superkey for every non-trivial FD X -> Y.', 'Database Normalization (BCNF)').lastInsertRowid);
  const qq4 = Number(insertQ.run(q1, 'mcq', 'Why does 1NF disallow multi-valued or repeating attribute columns?', JSON.stringify(['To reduce disk speed', 'To ensure attribute atomicity', 'To allow null keys', 'To enable B+ trees']), 'To ensure attribute atomicity', '1NF requires every cell in a relation to contain a single atomic value.', 'Database Normalization (1NF)').lastInsertRowid);

  const qq5 = Number(insertQ.run(q2, 'mcq', 'What are the two defining requirements for applying Dynamic Programming?', JSON.stringify(['Greedy choice & sorting', 'Optimal substructure & overlapping subproblems', 'Binary search & hashing', 'Backtracking & recursion']), 'Optimal substructure & overlapping subproblems', 'DP caches overlapping subproblems that build up an optimal solution.', 'Dynamic Programming').lastInsertRowid);
  const qq6 = Number(insertQ.run(q2, 'mcq', 'Which algorithm is required for shortest paths when negative edge weights exist?', JSON.stringify(['Dijkstra', 'Prim', 'Bellman-Ford', 'Kruskal']), 'Bellman-Ford', 'Dijkstra assumes non-negative edges; Bellman-Ford handles negative weights.', 'Shortest Paths').lastInsertRowid);

  const qq7 = Number(insertQ.run(q3, 'mcq', 'What hardware/OS event occurs when a process accesses a virtual page not currently loaded in physical RAM?', JSON.stringify(['Deadlock', 'Page fault', 'Thrashing', 'Segmentation']), 'Page fault', 'The MMU raises a page fault interrupt so the OS loads the missing page from disk.', 'Virtual Memory Paging').lastInsertRowid);

  const insertAttempt = db.prepare(
    'INSERT INTO quiz_attempts (quiz_id, user_id, score_pct, correct_count, total_questions, duration_seconds, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const a1 = Number(insertAttempt.run(q1, studentId, 45, 2, 4, 340, '2026-11-28 14:20:00').lastInsertRowid);
  const a2 = Number(insertAttempt.run(q2, studentId, 88, 2, 2, 210, '2026-11-30 10:15:00').lastInsertRowid);
  const a3 = Number(insertAttempt.run(q3, studentId, 76, 1, 1, 125, '2026-12-01 16:40:00').lastInsertRowid);

  const insertAns = db.prepare(
    'INSERT INTO answers (attempt_id, question_id, user_answer, is_correct, feedback) VALUES (?, ?, ?, ?, ?)'
  );
  insertAns.run(a1, qq1, '3NF', 0, 'Partial dependency is resolved by 2NF, whereas transitive dependency is resolved by 3NF.');
  insertAns.run(a1, qq2, '2NF', 0, 'Transitive dependencies violate 3NF.');
  insertAns.run(a1, qq3, 'True', 1, 'Correct.');
  insertAns.run(a1, qq4, 'To ensure attribute atomicity', 1, 'Correct.');
  insertAns.run(a2, qq5, 'Optimal substructure & overlapping subproblems', 1, 'Correct.');
  insertAns.run(a2, qq6, 'Bellman-Ford', 1, 'Correct.');
  insertAns.run(a3, qq7, 'Page fault', 1, 'Correct.');

  // Seed Flashcards (8 cards across 3 subjects)
  const insertCard = db.prepare(
    'INSERT INTO flashcards (user_id, document_id, subject, question, answer, is_favorite, ease_factor, interval_days, repetitions, correct_count, incorrect_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertCard.run(studentId, d1, 'Database Systems', 'What distinguishes 3NF from BCNF?', '3NF allows X -> A if A is a prime attribute, whereas BCNF strictly requires X to be a superkey for every non-trivial functional dependency.', 1, 2.5, 1, 0, 1, 2);
  insertCard.run(studentId, d1, 'Database Systems', 'Where are record pointers stored in a B+ Tree?', 'Only in the leaf nodes, which are linked sequentially for fast range scans.', 0, 2.6, 4, 2, 4, 0);
  insertCard.run(studentId, d1, 'Database Systems', 'What violates Second Normal Form (2NF)?', 'A partial functional dependency where a non-prime attribute depends on only a proper subset of a composite candidate key.', 1, 2.4, 1, 0, 1, 1);
  insertCard.run(studentId, d2, 'Algorithms', 'What is the time complexity of Dijkstra with a binary min-heap?', 'O((V + E) log V), valid only for graphs with non-negative edge weights.', 1, 2.5, 3, 1, 3, 0);
  insertCard.run(studentId, d2, 'Algorithms', 'When do we prefer Bellman-Ford over Dijkstra?', 'When the graph contains negative-weight edges or when detecting negative-weight cycles.', 0, 2.5, 2, 1, 2, 0);
  insertCard.run(studentId, d2, 'Algorithms', 'What are the two core requirements of Dynamic Programming?', 'Optimal Substructure and Overlapping Subproblems.', 0, 2.6, 5, 2, 5, 0);
  insertCard.run(studentId, d3, 'Operating Systems', 'What is a Page Fault?', 'An interrupt raised by the MMU when a referenced virtual memory page is not mapped to a valid physical RAM frame.', 0, 2.5, 1, 0, 2, 1);
  insertCard.run(studentId, d3, 'Operating Systems', 'How does Round Robin CPU scheduling prevent starvation?', 'Every ready process receives a fixed time quantum q in circular FIFO order.', 0, 2.5, 2, 1, 3, 0);

  // Seed Study Plans & Tasks
  const p1 = Number(db.prepare(
    'INSERT INTO study_plans (user_id, subject, exam_date, daily_target_mins, ai_strategy_summary) VALUES (?, ?, ?, ?, ?)'
  ).run(studentId, 'Database Systems', '2026-12-14', 90, 'Prioritize 1NF, 2NF, 3NF, and BCNF decomposition drills before B+ Tree range-query practice based on your 45% diagnostic score.').lastInsertRowid);
  const p2 = Number(db.prepare(
    'INSERT INTO study_plans (user_id, subject, exam_date, daily_target_mins, ai_strategy_summary) VALUES (?, ?, ?, ?, ?)'
  ).run(studentId, 'Algorithms', '2026-12-18', 60, 'Maintain mastery with timed Dynamic Programming recurrence problems.').lastInsertRowid);

  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const dayAfter = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const dayPlus3 = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);

  const insertTask = db.prepare(
    'INSERT INTO study_tasks (plan_id, user_id, subject, title, scheduled_date, duration_mins, priority, is_completed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertTask.run(p1, studentId, 'Database Systems', 'Revise 1NF, 2NF, and 3NF dependency examples', today, 45, 'High', 0);
  insertTask.run(p1, studentId, 'Database Systems', 'Retake Database Normalization quiz (target >= 80%)', today, 30, 'High', 0);
  insertTask.run(p2, studentId, 'Algorithms', 'Review 0/1 Knapsack bottom-up table derivation', tomorrow, 45, 'Medium', 0);
  insertTask.run(p1, studentId, 'Operating Systems', 'Practice Round Robin Gantt chart calculations', dayAfter, 40, 'Medium', 1);
  insertTask.run(p2, studentId, 'Algorithms', 'Solve 3 Dijkstra & Bellman-Ford trace problems', dayPlus3, 50, 'Medium', 0);

  // Seed Assignments & Submissions (Teacher Portal)
  const asg1 = Number(db.prepare(
    'INSERT INTO assignments (course_id, teacher_id, title, description, due_date, max_score) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(c1, teacherId, 'Schema Normalization Lab 03', 'Decompose the provided University Enrollment relation into 3NF and BCNF showing functional dependencies.', '2026-12-10', 100).lastInsertRowid);
  const asg2 = Number(db.prepare(
    'INSERT INTO assignments (course_id, teacher_id, title, description, due_date, max_score) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(c2, teacherId, 'Dynamic Programming Recurrence Set', 'Provide recurrence relations and bottom-up complexity proofs for LCS and Matrix Chain Multiplication.', '2026-12-15', 100).lastInsertRowid);

  db.prepare(
    'INSERT INTO assignment_submissions (assignment_id, student_id, submission_text, score, teacher_feedback) VALUES (?, ?, ?, ?, ?)'
  ).run(asg1, student2Id, 'R1(StudentID, StudentName), R2(CourseID, Title), R3(StudentID, CourseID, Grade). Verified lossless join.', 92, 'Clean decomposition and lossless-join verification.');
  db.prepare(
    'INSERT INTO assignment_submissions (assignment_id, student_id, submission_text, score, teacher_feedback) VALUES (?, ?, ?, ?, ?)'
  ).run(asg1, studentId, 'Decomposed into Student(SID, Name), Course(CID, Title), Enrollment(SID, CID, Grade) in 3NF and BCNF.', null, '');
  db.prepare(
    'INSERT INTO assignment_submissions (assignment_id, student_id, submission_text, score, teacher_feedback) VALUES (?, ?, ?, ?, ?)'
  ).run(asg2, studentId, 'LCS recurrence: dp[i][j] = 1 + dp[i-1][j-1] on match, else max(dp[i-1][j], dp[i][j-1]). O(mn) time.', 95, 'Well-structured derivation.');

  // Seed Community Discussions + Sample Moderation Report
  const post1 = Number(db.prepare(
    'INSERT INTO discussion_posts (user_id, subject, title, body, resource_link, likes_count) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(studentId, 'Database Systems', 'How to quickly spot a 2NF vs 3NF violation on exam questions?', 'I always mix up partial dependency and transitive dependency when the primary key has two attributes. Any reliable checklist?', '', 7).lastInsertRowid);

  db.prepare(
    'INSERT INTO discussion_posts (user_id, subject, title, body, resource_link, likes_count) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(teacherId, 'Algorithms', 'CS-302 Week 7 Practice Sheet Posted', 'Focus on identifying subproblem states before writing recurrence transitions for Matrix Chain Multiplication.', '', 12);

  const post3 = Number(db.prepare(
    'INSERT INTO discussion_posts (user_id, subject, title, body, resource_link, likes_count, is_reported) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(student2Id, 'Operating Systems', 'Off-topic promotional link test post (Sample Moderation Item)', 'Check out unrelated external giveaway links here.', '', 0, 1).lastInsertRowid);

  db.prepare(
    'INSERT INTO discussion_comments (post_id, user_id, body) VALUES (?, ?, ?)'
  ).run(post1, teacherId, 'Check the left-hand side of every FD: if LHS is a proper subset of a candidate key, it breaks 2NF. If LHS is non-prime and RHS is non-prime, it breaks 3NF.');

  db.prepare(
    'INSERT INTO content_reports (post_id, reporter_id, reason, status) VALUES (?, ?, ?, ?)'
  ).run(post3, studentId, 'Off-topic promotional content outside Operating Systems study group.', 'open');

  // Seed Notifications
  const insertNotif = db.prepare('INSERT INTO notifications (user_id, title, body, category) VALUES (?, ?, ?, ?)');
  insertNotif.run(studentId, 'Weak Topic Alert: Database Normalization', 'You scored 45% in Database Normalization. We recommend revising 1NF, 2NF, and 3NF before attempting the next quiz.', 'weakness');
  insertNotif.run(studentId, 'Upcoming Exam: Database Systems', 'Your CS-301 examination is scheduled for 2026-12-14.', 'planner');
  insertNotif.run(teacherId, 'New Assignment Submission', 'Aisha Khan submitted Schema Normalization Lab 03 for grading.', 'course');
  insertNotif.run(adminId, 'Moderation Queue: 1 Open Report', 'A community post in Operating Systems was flagged for administrator review.', 'moderation');

  // Seed Platform Settings
  const insertSetting = db.prepare('INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)');
  insertSetting.run('primary_ai_model', 'gemini-4-hydrogen');
  insertSetting.run('fallback_ai_model', 'gemini-3.1-flash-lite');
  insertSetting.run('max_upload_mb', '15');
  insertSetting.run('rate_limit_rpm', '60');
  insertSetting.run('payment_gateway_configured', process.env.STRIPE_SECRET_KEY ? 'true' : 'false');

  // Seed Initial AI Telemetry & Audit Logs for Admin Monitoring
  const insertTelemetry = db.prepare(
    'INSERT INTO ai_telemetry (user_id, operation, model_used, latency_ms, retry_count, fallback_used, status, error_message) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertTelemetry.run(studentId, 'rag_assistant', 'gemini-4-hydrogen', 840, 0, 0, 'success', '');
  insertTelemetry.run(studentId, 'notes_generation', 'gemini-4-hydrogen', 1290, 0, 0, 'success', '');
  insertTelemetry.run(studentId, 'quiz_generation', 'gemini-3.1-flash-lite', 1620, 1, 1, 'retried_success', 'Transient 503 on primary; recovered automatically via fallback.');

  const insertAudit = db.prepare('INSERT INTO audit_logs (user_id, action, resource_type, resource_id, metadata_json) VALUES (?, ?, ?, ?, ?)');
  insertAudit.run(adminId, 'SYSTEM_BOOTSTRAP', 'database', 'init', JSON.stringify({ demoAccountsSeeded: true }));
  insertAudit.run(teacherId, 'COURSE_CREATED', 'course', String(c1), JSON.stringify({ code: 'CS-301' }));
  insertAudit.run(studentId, 'DOCUMENT_UPLOADED', 'document', String(d1), JSON.stringify({ subject: 'Database Systems' }));
  insertAudit.run(studentId, 'QUIZ_SUBMITTED', 'quiz_attempt', String(a1), JSON.stringify({ scorePct: 45 }));
}
