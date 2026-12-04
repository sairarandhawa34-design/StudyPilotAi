# StudyPilot AI — System Architecture & Operations Guide

## 1. System Overview

StudyPilot AI is a full-stack EdTech SaaS platform running on a single-port Node.js process (`server.ts`, default `PORT=3000`):

- **Frontend**: React + TypeScript + Vite SPA styled with Tailwind CSS, localized for English (`LTR`) and Urdu (`RTL`), timezone-aware formatting, and multi-currency price display (`USD`, `EUR`, `GBP`, `PKR`).
- **Backend API**: Express 4 router mounted under `/api/*` with Vite middleware in development (`tsx server.ts`) and static `dist/` serving in production (`npm run build && npm start`).
- **Database**: Embedded SQLite via `node:sqlite` (`data/studypilot.db`) configured with `WAL` mode and `PRAGMA foreign_keys = ON`.
- **File Storage**: Local disk storage under `data/uploads/<userId>/` with strict extension + magic-byte validation (`PDF`, `DOCX`, `PPTX`, `TXT`, `MD`, `PNG`, `JPG`, `WEBP`).

---

## 2. Database Schema & Performance Indexes

### Core & SaaS/LMS Tables (`server/db.ts`)
- **Identity & RBAC**: `users` (with `token_version`, `is_demo`, `is_active`), `profiles` (`preferred_language`, `timezone`, `currency`, `email_verified`, `daily_study_target_mins`), `revoked_tokens`, `password_resets`, `audit_logs`.
- **Organizations & Multi-Classroom LMS**: `organizations`, `organization_members` (`student | teacher | org_admin`), `courses` (`org_id`, `enrollment_code`), `enrollments` (`progress_pct`), `course_lessons`, `lesson_progress`, `certificates` (`certificate_code` issued automatically upon 100% lesson completion), `assignments`, `assignment_submissions`.
- **Documents & RAG Index**: `documents` (`file_type` including image formats `png | jpg | webp`), `document_chunks` (`page_number`, `content`, `embedding_json`).
- **AI Tutor & Study Tools**: `conversations`, `messages` (`citations_json`, `answer_source`), `notes`, `quizzes`, `questions` (`mcq | true_false | short | long | fill_blank | coding`, `rubric_json`, `max_points`), `quiz_attempts`, `answers` (`points_awarded`, `teacher_override_score`, `teacher_override_note`, `graded_by`), `flashcards` (SM-2 spaced repetition fields), `study_plans`, `study_tasks`.
- **Billing, Support & Community**: `subscriptions`, `payments` (`invoice_number`, `gateway_status`), `support_tickets`, `discussion_posts`, `discussion_comments`, `discussion_likes`, `content_reports`, `notifications`, `ai_telemetry`, `platform_settings`, `contact_messages`.

### Performance Indexes
1. `idx_chunks_doc` on `document_chunks(document_id)`
2. `idx_revoked_tokens_expires` on `revoked_tokens(expires_at)`
3. `idx_docs_user` on `documents(user_id)`
4. `idx_convs_user` on `conversations(user_id)`
5. `idx_msgs_conv` on `messages(conversation_id)`
6. `idx_attempts_user` on `quiz_attempts(user_id)`
7. `idx_tasks_user_date` on `study_tasks(user_id, scheduled_date)`
8. `idx_notifs_user_read` on `notifications(user_id, is_read)`
9. `idx_telemetry_user_date` on `ai_telemetry(user_id, created_at)`
10. `idx_audit_created` on `audit_logs(created_at)`
11. `idx_lessons_course` on `course_lessons(course_id, sort_order)`
12. `idx_org_members_org` on `organization_members(org_id)`

---

## 3. REST API Reference (`/api`)

### Public & Auth / GDPR Privacy (`server/routes/authRoutes.ts`)
- `GET /api/health` — Server health, Gemini key status, Stripe config status, upload limit.
- `POST /api/auth/register` — Public student/teacher signup (`scrypt` salted password hash + default Free plan).
- `POST /api/auth/login` — Credential verification issuing HMAC-signed token + `HttpOnly` cookie.
- `POST /api/auth/logout` — Revokes active token in `revoked_tokens` and clears cookie.
- `POST /api/auth/forgot-password` / `POST /api/auth/reset-password` — Reset token workflow (requires `SMTP_HOST` or `RESEND_API_KEY` for live email delivery).
- `GET /api/auth/me` — Authenticated user, profile, subscription, unread notification count.
- `PUT /api/profile` — Updates profile, `preferredLanguage`, `timezone`, `currency`, and optional password change (rotates `token_version`).
- `GET /api/privacy/export` — GDPR JSON archive of user profile, documents metadata, notes, quiz attempts, flashcards, plans, and conversations.
- `DELETE /api/privacy/account` — Password-verified account erasure (protects demo users and last active admin; deletes uploaded files from disk, revokes token, cascades DB records).
- `POST /api/contact` — Public inquiry persistence.

### Student LMS, Documents, AI, Billing & Support (`server/routes/studentRoutes.ts`)
- **Dashboard & Search**: `GET /api/student/dashboard`, `GET /api/search?q=...`, `GET /api/analytics`.
- **Courses, Lessons & Certificates**: `POST /api/courses/enroll`, `GET /api/courses/:id/lessons`, `POST /api/lessons/:id/complete`, `GET /api/certificates`, `GET /api/assignments`, `POST /api/assignments/:id/submit`.
- **Documents & Comparison**: `GET /api/documents`, `POST /api/documents/upload`, `GET /api/documents/:id`, `GET /api/documents/:id/download`, `POST /api/documents/:id/reprocess`, `PATCH /api/documents/:id`, `DELETE /api/documents/:id`, `POST /api/documents/compare`.
- **AI Assistant (RAG + Hybrid)**: `GET /api/assistant/status`, `GET/POST /api/assistant/conversations`, `GET/PATCH /api/assistant/conversations/:id`, `GET/DELETE /api/assistant/conversations/:id/messages`, `POST /api/assistant/ask`.
- **Study Modules**:
  - Notes: `GET /api/notes`, `POST /api/notes/generate`, `PUT /api/notes/:id`, `DELETE /api/notes/:id`
  - Quizzes: `GET /api/quizzes`, `POST /api/quizzes/generate` (supports `mcq`, `true_false`, `short`, `long`, `fill_blank`, `coding` + rubrics), `GET /api/quizzes/:id`, `POST /api/quizzes/:id/submit`, `GET /api/quizzes/attempts/:attemptId`
  - Flashcards: `GET /api/flashcards`, `POST /api/flashcards/generate`, `POST /api/flashcards`, `PATCH /api/flashcards/:id/favorite`, `POST /api/flashcards/:id/review`, `DELETE /api/flashcards/:id`
  - Planner: `GET /api/planner`, `POST /api/planner/plans`, `DELETE /api/planner/plans/:id`, `POST /api/planner/ai-generate`, `POST/PATCH/DELETE /api/planner/tasks`
- **Billing, Notifications, Community & Support**: `GET /api/subscription`, `POST /api/subscription/upgrade`, `POST /api/subscription/cancel`, `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all`, `GET/POST /api/community/posts`, `POST /api/community/posts/:id/comments|like|report`, `GET/POST /api/support/tickets`.

### Teacher & Admin Portals (`server/routes/teacherAdminRoutes.ts`)
- **Teacher (`requireRole('teacher')`)**:
  - `GET /api/teacher/overview`, `POST /api/teacher/courses`, `POST /api/teacher/courses/:id/upload`
  - `POST /api/teacher/courses/:id/lessons`, `DELETE /api/teacher/lessons/:lessonId`
  - `POST /api/teacher/assignments`, `PATCH /api/teacher/submissions/:id/grade`, `POST /api/teacher/quizzes/assign`
  - `GET /api/teacher/quiz-attempts`, `PATCH /api/teacher/quiz-attempts/:attemptId/override`
- **Admin (`requireRole('admin')`)**:
  - `GET /api/admin/overview`, `GET/PATCH /api/admin/users`, `GET/DELETE /api/admin/courses`
  - `GET/PATCH /api/admin/moderation`, `GET/PATCH /api/admin/subscriptions`
  - `GET /api/admin/monitoring` (includes live `aiStatus` cooldown/provider telemetry), `PUT /api/admin/settings`
  - `GET/POST /api/admin/organizations`, `POST /api/admin/organizations/:id/members`
  - `GET/PATCH /api/admin/tickets`

---

## 4. Environment Variables (`.env.example`)

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for AI & Vision OCR) | Google Gemini API key injected server-side |
| `FALLBACK_AI_MODEL` | Optional | Secondary Gemini model (default `gemini-3.1-flash-lite`) |
| `OPENAI_API_KEY` | Optional | Enables secondary `OpenAiCompatibleProvider` fallback when configured |
| `OPENAI_MODEL` | Optional | Model name for OpenAI-compatible provider (default `gpt-4o-mini`) |
| `STRIPE_SECRET_KEY` | Optional (for live billing) | Enables Stripe Checkout Sessions (`POST /api/subscription/upgrade`) |
| `JWT_SECRET` | Recommended in Prod | Secret for signing auth tokens |
| `SMTP_HOST` / `RESEND_API_KEY` | Optional | Live transactional email for password reset workflows |
| `APP_URL` | Runtime URL | Redirect target for Stripe Checkout success/cancel URLs |

---

## 5. AI Provider Abstraction, Self-Healing & RAG Pipeline

- **Provider Layer (`server/services/aiService.ts`)**: `GeminiAiProvider` (primary) and `OpenAiCompatibleProvider` (active only when `OPENAI_API_KEY` is provided).
- **Self-Healing Rate-Limit Handling**: Respects `Retry-After` headers, performs controlled exponential backoff with jitter on `429` / `503`, prevents duplicate in-flight requests per user+operation, caches query embeddings in memory, tracks active model cooldowns (`getAiRuntimeStatus()`), and reports honest rate-limit/quota errors without fabricating mock AI answers.
- **Document & Vision OCR Pipeline (`server/services/documentProcessor.ts`)**:
  - Parses `PDF`, `DOCX`, `PPTX`, `TXT`, and `MD` locally, preserving `[Page N]` markers.
  - Processes `PNG`, `JPG`, and `WEBP` study captures via Gemini Vision OCR (`extractImageTextViaGeminiVision`) when `GEMINI_API_KEY` is available.
  - Chunks extracted text, generates embeddings (`gemini-embedding-2` with lexical + vector hybrid fallback), and returns page-level citations in RAG responses.

---

## 6. Security, Privacy & Backup/Recovery

- **Authentication & Authorization**: `crypto.scryptSync` + `timingSafeEqual` password verification, `HttpOnly` SameSite cookies + Bearer token auth, `revoked_tokens` blacklist checked on every request, `token_version` bump on password changes, server-side `requireRole` and strict `user_id` / `teacher_id` ownership checks on every resource query.
- **Upload Safety**: 1–50 MB configurable ceiling, extension normalization, and binary magic-byte validation (`validateFileSignature`).
- **Backup & Recovery Procedure**:
  1. Perform an online SQLite backup (`sqlite3 data/studypilot.db ".backup 'studypilot-backup.db'"` or copy while server is quiesced to capture `-wal`/`-shm` cleanly).
  2. Archive `data/uploads/` together with the database backup so document `storage_path` references stay synchronized.
  3. Restore by stopping `server.ts`, replacing `data/studypilot.db` and `data/uploads/`, and restarting `tsx server.ts` (`initDatabase()` runs idempotent migrations safely on startup).

---

## 7. Commercial-Readiness Gap Report

- **Stripe Checkout Billing (`STRIPE_SECRET_KEY`)**: The billing catalog, invoice numbers (`INV-YYYYMM-XXXXXX`), and Stripe Checkout session builder are implemented. Without `STRIPE_SECRET_KEY`, paid upgrades return HTTP `402` (`configuration_required`) and record the request honestly rather than faking payment activation. A Stripe webhook handler for post-checkout automatic plan elevation should also be added alongside the live key in production.
- **Transactional Email (`SMTP_HOST` / `RESEND_API_KEY`)**: Password-reset tokens and hashes are implemented, and the API transparently reports when email transport secrets are absent (`emailServiceConfigured: false`).
- **AI Quota Tiers (`GEMINI_API_KEY` / `OPENAI_API_KEY`)**: Free-tier Gemini keys enforce strict daily RPD limits (e.g., 20 requests/day on preview models). Upgrading `GEMINI_API_KEY` to a paid tier and/or supplying `OPENAI_API_KEY` unlocks sustained multi-user commercial throughput.
