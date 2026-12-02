import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const BASE = 'http://localhost:3000';
const DB_PATH = path.resolve(process.cwd(), 'data', 'studypilot.db');
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');

function createMinimalPdfBuffer(text: string): Buffer {
  const safe = text.replace(/[()\\]/g, ' ');
  const stream = `BT /F1 12 Tf 72 720 Td (${safe}) Tj ET`;
  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(stream, 'utf8')} >> stream\n${stream}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += obj;
  }
  const xrefPos = Buffer.byteLength(body, 'utf8');
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, 'utf8');
}

async function req(urlPath: string, init: RequestInit = {}, token?: string) {
  const headers = new Headers(init.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!(init.body instanceof FormData) && init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${BASE}${urlPath}`, { ...init, headers });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, data: json, rawText: text };
}

async function main() {
  const ts = Date.now();
  const createdUserIds: number[] = [];
  const createdCourseIds: number[] = [];
  const uploadedFilesToVerifyClean: string[] = [];

  try {
    console.log('1. Checking /api/health & /api/contact...');
    const health = await req('/api/health');
    assert.equal(health.status, 200, 'health should return 200');
    assert.equal(health.data.status, 'ok');
    assert.equal(typeof health.data.maxUploadMb, 'number');
    console.log('   Health OK:', health.data);

    const badContact = await req('/api/contact', {
      method: 'POST',
      body: JSON.stringify({ name: 'A', email: 'bad', message: 'hi' }),
    });
    assert.equal(badContact.status, 400);

    const okContact = await req('/api/contact', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Audit Test',
        email: `audit_contact_${ts}@example.com`,
        subject: 'Audit Inquiry',
        message: 'Testing end-to-end contact route validation and persistence.',
      }),
    });
    assert.equal(okContact.status, 201);

    console.log('2. Testing Registration, Role Hardening, Login, Forgot Password, Profile Password Rotation & Logout...');
    const regAdminAttempt = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Audit Student A',
        email: `audit_student_a_${ts}@example.com`,
        password: 'Password123!',
        role: 'admin',
        institution: 'Audit University',
      }),
    });
    assert.equal(regAdminAttempt.status, 201);
    assert.equal(regAdminAttempt.data.user.role, 'student', 'admin self-registration must be downgraded to student');
    let studentAToken = regAdminAttempt.data.token as string;
    const studentAId = regAdminAttempt.data.user.id as number;
    createdUserIds.push(studentAId);

    const regStudentB = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Audit Student B',
        email: `audit_student_b_${ts}@example.com`,
        password: 'Password123!',
        role: 'student',
      }),
    });
    assert.equal(regStudentB.status, 201);
    const studentBToken = regStudentB.data.token as string;
    createdUserIds.push(regStudentB.data.user.id);

    const regTeacher1 = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Audit Teacher 1',
        email: `audit_teacher_1_${ts}@example.com`,
        password: 'Password123!',
        role: 'teacher',
      }),
    });
    assert.equal(regTeacher1.status, 201);
    assert.equal(regTeacher1.data.user.role, 'teacher');
    const teacher1Token = regTeacher1.data.token as string;
    createdUserIds.push(regTeacher1.data.user.id);

    const regTeacher2 = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Audit Teacher 2',
        email: `audit_teacher_2_${ts}@example.com`,
        password: 'Password123!',
        role: 'teacher',
      }),
    });
    assert.equal(regTeacher2.status, 201);
    const teacher2Token = regTeacher2.data.token as string;
    createdUserIds.push(regTeacher2.data.user.id);

    const adminLogin = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@studypilot.demo', password: 'StudyPilot123!' }),
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token as string;
    const adminId = adminLogin.data.user.id as number;

    const meRes = await req('/api/auth/me', {}, studentAToken);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.user.id, studentAId);

    const forgotRes = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: `audit_student_a_${ts}@example.com` }),
    });
    assert.equal(forgotRes.status, 200);
    assert.equal(forgotRes.data.previewResetCode, undefined, 'must never leak reset code');

    // Profile password change requires currentPassword & rotates token_version
    const badPassUpdate = await req(
      '/api/profile',
      { method: 'PUT', body: JSON.stringify({ newPassword: 'NewPassword456!' }) },
      studentAToken
    );
    assert.equal(badPassUpdate.status, 400);

    const wrongCurrPass = await req(
      '/api/profile',
      {
        method: 'PUT',
        body: JSON.stringify({ currentPassword: 'WrongPassword!', newPassword: 'NewPassword456!' }),
      },
      studentAToken
    );
    assert.equal(wrongCurrPass.status, 400);

    const goodPassUpdate = await req(
      '/api/profile',
      {
        method: 'PUT',
        body: JSON.stringify({
          fullName: 'Audit Student A Updated',
          currentPassword: 'Password123!',
          newPassword: 'NewPassword456!',
        }),
      },
      studentAToken
    );
    assert.equal(goodPassUpdate.status, 200);
    assert.ok(goodPassUpdate.data.token, 'rotated token should be returned');
    const oldTokenCheck = await req('/api/auth/me', {}, studentAToken);
    assert.equal(oldTokenCheck.status, 401, 'old token must be invalidated by token_version rotation');
    studentAToken = goodPassUpdate.data.token;
    const rotatedMe = await req('/api/auth/me', {}, studentAToken);
    assert.equal(rotatedMe.status, 200);

    const logoutRes = await req('/api/auth/logout', { method: 'POST' }, studentAToken);
    assert.equal(logoutRes.status, 200);
    const postLogoutMe = await req('/api/auth/me', {}, studentAToken);
    assert.equal(postLogoutMe.status, 401, 'token must be revoked after logout');

    const reLoginA = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: `audit_student_a_${ts}@example.com`, password: 'NewPassword456!' }),
    });
    assert.equal(reLoginA.status, 200);
    studentAToken = reLoginA.data.token;

    console.log('3. Testing Role Boundaries, Last-Admin Guard & Dynamic Upload Limit...');
    assert.equal((await req('/api/teacher/overview', {}, studentAToken)).status, 403);
    assert.equal((await req('/api/admin/overview', {}, studentAToken)).status, 403);
    assert.equal((await req('/api/admin/overview', {}, teacher1Token)).status, 403);
    assert.equal(
      (await req(`/api/admin/users/${adminId}`, { method: 'PATCH', body: JSON.stringify({ isActive: false }) }, adminToken)).status,
      400,
      'admin cannot deactivate own/last active admin'
    );

    // Dynamic upload limit test
    const set1Mb = await req(
      '/api/admin/settings',
      {
        method: 'PUT',
        body: JSON.stringify({
          primaryAiModel: 'gemini-4-hydrogen',
          fallbackAiModel: 'gemini-3.1-flash-lite',
          maxUploadMb: 1,
          rateLimitRpm: 60,
        }),
      },
      adminToken
    );
    assert.equal(set1Mb.status, 200);
    const h1Mb = await req('/api/health');
    assert.equal(h1Mb.data.maxUploadMb, 1);

    const oversizeFd = new FormData();
    oversizeFd.append('file', new Blob([Buffer.alloc(1.2 * 1024 * 1024, 'a')]), 'large.txt');
    oversizeFd.append('subject', 'Database Systems');
    const oversizeRes = await req('/api/documents/upload', { method: 'POST', body: oversizeFd }, studentAToken);
    assert.equal(oversizeRes.status, 400, 'file over dynamic max_upload_mb=1 must be rejected');

    // Restore max_upload_mb = 15 and temporarily raise rateLimitRpm for localhost suite
    const restore15Mb = await req(
      '/api/admin/settings',
      {
        method: 'PUT',
        body: JSON.stringify({
          primaryAiModel: 'gemini-4-hydrogen',
          fallbackAiModel: 'gemini-3.1-flash-lite',
          maxUploadMb: 15,
          rateLimitRpm: 500,
        }),
      },
      adminToken
    );
    assert.equal(restore15Mb.status, 200);

    console.log('4. Testing File Upload Validation, TXT & PDF Extraction, Download, Rename, Reprocess, Delete & Disk Cleanup...');
    const exeFd = new FormData();
    exeFd.append('file', new Blob([Buffer.from('MZfake')]), 'bad.exe');
    assert.equal((await req('/api/documents/upload', { method: 'POST', body: exeFd }, studentAToken)).status, 400);

    const emptyFd = new FormData();
    emptyFd.append('file', new Blob([]), 'empty.txt');
    assert.equal((await req('/api/documents/upload', { method: 'POST', body: emptyFd }, studentAToken)).status, 400);

    // Upload TXT lecture doc
    const txtContent = `Database Indexing and B+ Trees Lecture.\nA B+ Tree keeps all record pointers in leaf nodes linked sequentially for fast range scans.\nACID properties stand for Atomicity, Consistency, Isolation, and Durability.\nThird Normal Form eliminates transitive functional dependencies.`;
    const txtFd = new FormData();
    txtFd.append('file', new Blob([txtContent], { type: 'text/plain' }), 'btree_lecture.txt');
    txtFd.append('title', 'Week 6: B+ Trees & Normalization');
    txtFd.append('subject', 'Database Systems');
    const txtUpRes = await req('/api/documents/upload', { method: 'POST', body: txtFd }, studentAToken);
    assert.equal(txtUpRes.status, 201);
    const txtDocId = txtUpRes.data.document.id as number;

    // Upload valid minimal PDF
    const pdfBuf = createMinimalPdfBuffer('Binary Search Trees have O(log n) average search complexity.');
    const pdfFd = new FormData();
    pdfFd.append('file', new Blob([pdfBuf], { type: 'application/pdf' }), 'bst_lecture.pdf');
    pdfFd.append('title', 'BST Lecture PDF');
    pdfFd.append('subject', 'Algorithms');
    const pdfUpRes = await req('/api/documents/upload', { method: 'POST', body: pdfFd }, studentAToken);
    assert.equal(pdfUpRes.status, 201);
    const pdfDocId = pdfUpRes.data.document.id as number;

    // Poll until completed
    let txtReady = false;
    let pdfReady = false;
    for (let i = 0; i < 30; i++) {
      const list = await req('/api/documents', {}, studentAToken);
      if (list.status !== 200 || !Array.isArray(list.data?.documents)) {
        throw new Error(`Unexpected GET /api/documents response (${list.status}): ${JSON.stringify(list.data)}`);
      }
      const dTxt = list.data.documents.find((d: any) => d.id === txtDocId);
      const dPdf = list.data.documents.find((d: any) => d.id === pdfDocId);
      txtReady = dTxt?.processing_status === 'completed';
      pdfReady = dPdf?.processing_status === 'completed';
      if (txtReady && pdfReady) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    assert.ok(txtReady, 'TXT doc processing must complete');
    assert.ok(pdfReady, 'PDF doc processing must complete');

    const previewTxt = await req(`/api/documents/${txtDocId}`, {}, studentAToken);
    assert.equal(previewTxt.status, 200);
    assert.ok(previewTxt.data.chunkCount > 0);
    assert.ok(previewTxt.data.document.extracted_text.includes('B+ Tree'));

    const dlTxt = await req(`/api/documents/${txtDocId}/download`, {}, studentAToken);
    assert.equal(dlTxt.status, 200);
    assert.equal(dlTxt.rawText, txtContent);

    const renameRes = await req(
      `/api/documents/${pdfDocId}`,
      { method: 'PATCH', body: JSON.stringify({ title: 'BST Lecture PDF Renamed' }) },
      studentAToken
    );
    assert.equal(renameRes.status, 200);

    const reprocessRes = await req(`/api/documents/${pdfDocId}/reprocess`, { method: 'POST' }, studentAToken);
    assert.equal(reprocessRes.status, 200);
    await new Promise((r) => setTimeout(r, 400));

    // Check IDOR on Student A's doc by Student B
    assert.ok([403, 404].includes((await req(`/api/documents/${txtDocId}`, {}, studentBToken)).status));
    assert.ok([403, 404].includes((await req(`/api/documents/${txtDocId}/download`, {}, studentBToken)).status));
    assert.ok([403, 404].includes((await req(`/api/documents/${txtDocId}`, { method: 'DELETE' }, studentBToken)).status));

    // Verify stored filename before deleting pdfDocId
    const dbCheck = new DatabaseSync(DB_PATH);
    dbCheck.exec('PRAGMA busy_timeout = 5000;');
    const pdfRow = dbCheck.prepare('SELECT storage_path FROM documents WHERE id = ?').get(pdfDocId) as
      | { storage_path: string }
      | undefined;
    const txtRow = dbCheck.prepare('SELECT storage_path FROM documents WHERE id = ?').get(txtDocId) as
      | { storage_path: string }
      | undefined;
    if (txtRow?.storage_path) uploadedFilesToVerifyClean.push(txtRow.storage_path);
    dbCheck.close();

    const delPdfRes = await req(`/api/documents/${pdfDocId}`, { method: 'DELETE' }, studentAToken);
    assert.equal(delPdfRes.status, 200);
    if (pdfRow?.storage_path) {
      const pdfDisk = path.isAbsolute(pdfRow.storage_path) ? pdfRow.storage_path : path.join(UPLOADS_DIR, path.basename(pdfRow.storage_path));
      assert.equal(fs.existsSync(pdfDisk), false, 'deleted doc file must be unlinked from disk');
    }

    console.log('5. Testing Cross-Role Course -> Upload -> Assignment -> Enrollment -> Submission -> Grading -> Lock...');
    const createCourse = await req(
      '/api/teacher/courses',
      {
        method: 'POST',
        body: JSON.stringify({
          code: `AUD-${String(ts).slice(-4)}`,
          title: 'Audit Systems Course',
          subject: 'Systems',
          description: 'End-to-end audit course',
        }),
      },
      teacher1Token
    );
    assert.equal(createCourse.status, 201);
    const courseId = createCourse.data.course.id as number;
    const enrollCode = createCourse.data.course.enrollment_code as string;
    createdCourseIds.push(courseId);

    // Cross-teacher upload/assignment denial
    const t2Asg = await req(
      '/api/teacher/assignments',
      {
        method: 'POST',
        body: JSON.stringify({ courseId, title: 'Unauthorized', description: 'Nope', dueDate: '2026-12-28' }),
      },
      teacher2Token
    );
    assert.equal(t2Asg.status, 403);

    // Teacher 1 uploads course material
    const tUploadFd = new FormData();
    tUploadFd.append('file', new Blob(['Course Material: Virtual memory paging and TLB lookups.']), 'vm_slides.txt');
    tUploadFd.append('title', 'Week 2: Virtual Memory');
    const tUploadRes = await req(`/api/teacher/courses/${courseId}/upload`, { method: 'POST', body: tUploadFd }, teacher1Token);
    assert.equal(tUploadRes.status, 201);
    const courseDocId = tUploadRes.data.document.id as number;
    await new Promise((r) => setTimeout(r, 350));

    // Teacher 1 creates assignment + assigns quiz
    const tAsgRes = await req(
      '/api/teacher/assignments',
      {
        method: 'POST',
        body: JSON.stringify({
          courseId,
          title: 'TLB & Page Table Lab',
          description: 'Explain two-level paging.',
          dueDate: '2026-12-28',
          maxScore: 100,
        }),
      },
      teacher1Token
    );
    assert.equal(tAsgRes.status, 201);
    const assignmentId = tAsgRes.data.assignment.id as number;

    const tQuizRes = await req(
      '/api/teacher/quizzes/assign',
      {
        method: 'POST',
        body: JSON.stringify({
          courseId,
          title: 'Virtual Memory Checkpoint',
          chapter: 'Paging',
          difficulty: 'Medium',
          timeLimitMins: 15,
        }),
      },
      teacher1Token
    );
    assert.equal(tQuizRes.status, 201);
    const courseQuizId = tQuizRes.data.quiz.id as number;

    // Student B (not enrolled) cannot submit assignment or quiz
    const unEnrolledSub = await req(
      `/api/assignments/${assignmentId}/submit`,
      { method: 'POST', body: JSON.stringify({ submissionText: 'Attempt from unenrolled student' }) },
      studentBToken
    );
    assert.ok([403, 404].includes(unEnrolledSub.status));
    const unEnrolledQuiz = await req(
      `/api/quizzes/${courseQuizId}/submit`,
      { method: 'POST', body: JSON.stringify({ answers: {}, durationSeconds: 5 }) },
      studentBToken
    );
    assert.ok([403, 404].includes(unEnrolledQuiz.status));

    // Student A enrolls
    const enrollRes = await req('/api/courses/enroll', { method: 'POST', body: JSON.stringify({ enrollmentCode: enrollCode }) }, studentAToken);
    assert.ok([200, 201].includes(enrollRes.status));

    const enrolledDocs = await req('/api/documents?includeEnrolled=true', {}, studentAToken);
    assert.ok(enrolledDocs.data.documents.some((d: any) => d.id === courseDocId), 'student sees enrolled teacher material');

    const studentAsgList = await req('/api/assignments', {}, studentAToken);
    assert.ok(studentAsgList.data.assignments.some((a: any) => a.id === assignmentId), 'student sees assignment');

    const sub1 = await req(
      `/api/assignments/${assignmentId}/submit`,
      { method: 'POST', body: JSON.stringify({ submissionText: 'Two-level page tables reduce contiguous memory overhead.' }) },
      studentAToken
    );
    assert.equal(sub1.status, 201);
    const submissionId = sub1.data.submission.id as number;

    // Update draft before grading
    const subEdit = await req(
      `/api/assignments/${assignmentId}/submit`,
      { method: 'POST', body: JSON.stringify({ submissionText: 'Two-level page tables split VPN into directory and table offsets.' }) },
      studentAToken
    );
    assert.equal(subEdit.status, 200);

    // Teacher 2 cannot grade Teacher 1's submission
    assert.equal(
      (await req(`/api/teacher/submissions/${submissionId}/grade`, { method: 'PATCH', body: JSON.stringify({ score: 50, feedback: 'x' }) }, teacher2Token)).status,
      403
    );

    // Teacher 1 grades submission
    const gradeRes = await req(
      `/api/teacher/submissions/${submissionId}/grade`,
      { method: 'PATCH', body: JSON.stringify({ score: 92, feedback: 'Accurate explanation of VPN split.' }) },
      teacher1Token
    );
    assert.equal(gradeRes.status, 200);

    const studentAsgAfter = await req('/api/assignments', {}, studentAToken);
    const gradedRow = studentAsgAfter.data.assignments.find((a: any) => a.id === assignmentId);
    assert.equal(gradedRow.score, 92);
    assert.equal(gradedRow.teacher_feedback, 'Accurate explanation of VPN split.');

    const lockedRes = await req(
      `/api/assignments/${assignmentId}/submit`,
      { method: 'POST', body: JSON.stringify({ submissionText: 'Trying to alter after grade' }) },
      studentAToken
    );
    assert.equal(lockedRes.status, 409, 'graded submission must be locked against edits');

    console.log('6. Testing Community Per-User Likes, Comments & Admin Moderation...');
    const postRes = await req(
      '/api/community/posts',
      {
        method: 'POST',
        body: JSON.stringify({
          subject: 'Database Systems',
          title: `Audit Discussion ${ts}`,
          body: 'Comparing B+ Tree fill factor impacts on range queries.',
          resourceLink: 'https://example.edu/btree',
        }),
      },
      studentAToken
    );
    assert.equal(postRes.status, 201);
    const postId = postRes.data.id as number;

    const cmtRes = await req(`/api/community/posts/${postId}/comments`, { method: 'POST', body: JSON.stringify({ body: 'Helpful summary!' }) }, studentBToken);
    assert.equal(cmtRes.status, 201);

    const likeOn = await req(`/api/community/posts/${postId}/like`, { method: 'POST' }, studentBToken);
    assert.equal(likeOn.status, 200);
    assert.equal(Boolean(likeOn.data.post.liked_by_me), true);
    assert.equal(likeOn.data.post.likes_count, 1);

    const feedB = await req('/api/community/posts', {}, studentBToken);
    const seenPostB = feedB.data.posts.find((p: any) => p.id === postId);
    assert.equal(Boolean(seenPostB.liked_by_me), true);

    const likeOff = await req(`/api/community/posts/${postId}/like`, { method: 'POST' }, studentBToken);
    assert.equal(likeOff.status, 200);
    assert.equal(Boolean(likeOff.data.post.liked_by_me), false);
    assert.equal(likeOff.data.post.likes_count, 0);

    const reportRes = await req(`/api/community/posts/${postId}/report`, { method: 'POST', body: JSON.stringify({ reason: 'Audit test report' }) }, studentBToken);
    assert.equal(reportRes.status, 200);

    const modList = await req('/api/admin/moderation', {}, adminToken);
    assert.equal(modList.status, 200);
    const targetReport = modList.data.reports.find((r: any) => r.post_title === `Audit Discussion ${ts}`);
    assert.ok(targetReport, 'admin moderation list must include reported post');
    const reportId = targetReport.id as number;

    const modRes = await req(`/api/admin/moderation/${reportId}`, { method: 'PATCH', body: JSON.stringify({ action: 'remove_post' }) }, adminToken);
    assert.equal(modRes.status, 200);

    console.log('7. Testing Live Gemini AI Endpoints (RAG Ask, Notes, Quiz + Grading + Analytics, Flashcards, Planner)...');
    if (!health.data.geminiConfigured) {
      throw new Error('GEMINI_API_KEY is not configured in live server');
    }

    const askRes = await req(
      '/api/assistant/ask',
      {
        method: 'POST',
        body: JSON.stringify({
          question: 'How does a B+ Tree optimize range scans?',
          subject: 'Database Systems',
          mode: 'simple',
          documentId: txtDocId,
        }),
      },
      studentAToken
    );
    assert.equal(askRes.status, 200, `assistant ask failed: ${JSON.stringify(askRes.data)}`);
    assert.ok(Array.isArray(askRes.data.messages) && askRes.data.messages.length >= 2);
    const lastMsg = askRes.data.messages[askRes.data.messages.length - 1];
    assert.equal(lastMsg.role, 'assistant');
    assert.ok(lastMsg.content && lastMsg.content.length > 20);
    const parsedCitations = JSON.parse(lastMsg.citations_json || '[]');
    assert.ok(Array.isArray(parsedCitations) && parsedCitations.length > 0 && parsedCitations[0].pageNumber >= 1);
    const convId = askRes.data.conversationId as number;
    assert.ok([403, 404].includes((await req(`/api/assistant/conversations/${convId}/messages`, {}, studentBToken)).status), 'IDOR check on AI conversation');

    const noteRes = await req(
      '/api/notes/generate',
      { method: 'POST', body: JSON.stringify({ documentId: txtDocId, summaryMode: 'short' }) },
      studentAToken
    );
    assert.equal(noteRes.status, 201, `notes generate failed: ${JSON.stringify(noteRes.data)}`);
    assert.ok(noteRes.data.note.content_markdown.length > 20);
    const noteId = noteRes.data.note.id as number;
    assert.ok([403, 404].includes((await req(`/api/notes/${noteId}`, { method: 'DELETE' }, studentBToken)).status), 'IDOR check on note');

    const genQuizRes = await req(
      '/api/quizzes/generate',
      {
        method: 'POST',
        body: JSON.stringify({
          documentId: txtDocId,
          subject: 'Database Systems',
          chapter: 'B+ Trees',
          difficulty: 'Easy',
          questionCount: 2,
          questionTypes: ['mcq'],
          timeLimitMins: 5,
        }),
      },
      studentAToken
    );
    assert.equal(genQuizRes.status, 201, `quiz generate failed: ${JSON.stringify(genQuizRes.data)}`);
    const genQuizId = genQuizRes.data.quiz.id as number;
    const genQuestions = genQuizRes.data.questions as Array<{ id: number; correct_answer: string }>;
    assert.ok(genQuestions.length >= 1);

    const subQuiz = await req(
      `/api/quizzes/${genQuizId}/submit`,
      {
        method: 'POST',
        body: JSON.stringify({
          answers: Object.fromEntries(genQuestions.map((q) => [String(q.id), q.correct_answer])),
          durationSeconds: 18,
        }),
      },
      studentAToken
    );
    assert.equal(subQuiz.status, 200);
    assert.equal(subQuiz.data.scorePct, 100);
    assert.ok([403, 404].includes((await req(`/api/quizzes/attempts/${subQuiz.data.attemptId}`, {}, studentBToken)).status), 'IDOR on quiz attempt');

    const analyticsRes = await req('/api/analytics', {}, studentAToken);
    assert.equal(analyticsRes.status, 200);
    assert.equal(analyticsRes.data.report.totalAttempts, 1);

    const fcRes = await req(
      '/api/flashcards/generate',
      { method: 'POST', body: JSON.stringify({ documentId: txtDocId, count: 2 }) },
      studentAToken
    );
    assert.equal(fcRes.status, 201, `flashcards generate failed: ${JSON.stringify(fcRes.data)}`);
    assert.ok(fcRes.data.flashcards.length >= 1);
    const cardId = fcRes.data.flashcards[0].id as number;
    assert.equal((await req(`/api/flashcards/${cardId}/review`, { method: 'POST', body: JSON.stringify({ quality: 4 }) }, studentAToken)).status, 200);
    assert.ok([403, 404].includes((await req(`/api/flashcards/${cardId}/favorite`, { method: 'PATCH' }, studentBToken)).status), 'IDOR on flashcard');

    const planRes = await req(
      '/api/planner/ai-generate',
      { method: 'POST', body: JSON.stringify({ subject: 'Database Systems', examDate: '2026-12-29', dailyTargetMins: 60 }) },
      studentAToken
    );
    assert.equal(planRes.status, 201, `planner ai-generate failed: ${JSON.stringify(planRes.data)}`);

    const taskRes = await req(
      '/api/planner/tasks',
      { method: 'POST', body: JSON.stringify({ subject: 'Database Systems', title: 'Review B+ Tree Splits', scheduledDate: '2026-12-21', durationMins: 40, priority: 'High' }) },
      studentAToken
    );
    assert.equal(taskRes.status, 201);
    const taskId = taskRes.data.task.id as number;
    assert.ok([403, 404].includes((await req(`/api/planner/tasks/${taskId}`, { method: 'PATCH', body: JSON.stringify({ isCompleted: true }) }, studentBToken)).status), 'IDOR on task');

    const dashA = await req('/api/student/dashboard', {}, studentAToken);
    assert.equal(dashA.status, 200);
    assert.ok(dashA.data.metrics.completedQuizzes >= 1);

    const tOver = await req('/api/teacher/overview', {}, teacher1Token);
    assert.equal(tOver.status, 200);
    assert.ok(tOver.data.courses.some((c: any) => c.id === courseId));

    const adminMon = await req('/api/admin/monitoring', {}, adminToken);
    assert.equal(adminMon.status, 200);
    assert.ok(adminMon.data.summary.total_calls >= 5);

    console.log('ALL AUDIT ASSERTIONS PASSED!');
  } finally {
    console.log('8. Cleaning up temporary test rows & uploaded test files...');
    await new Promise((r) => setTimeout(r, 300));
    try {
      const db = new DatabaseSync(DB_PATH);
      db.exec('PRAGMA busy_timeout = 5000;');
      db.exec('PRAGMA foreign_keys = ON;');

      if (createdUserIds.length > 0) {
        const placeholders = createdUserIds.map(() => '?').join(',');
        // Find all stored files belonging to test users or courses before cascading deletes
        const docsToClean = db
          .prepare(`SELECT storage_path FROM documents WHERE user_id IN (${placeholders})`)
          .all(...createdUserIds) as Array<{ storage_path: string }>;
        for (const d of docsToClean) {
          if (d.storage_path) uploadedFilesToVerifyClean.push(d.storage_path);
        }
        // Delete test courses first so CASCADE clears course assignments/quizzes cleanly
        if (createdCourseIds.length > 0) {
          const cPh = createdCourseIds.map(() => '?').join(',');
          db.prepare(`DELETE FROM courses WHERE id IN (${cPh})`).run(...createdCourseIds);
        }
        db.prepare(`DELETE FROM ai_telemetry WHERE user_id IN (${placeholders})`).run(...createdUserIds);
        db.prepare(`DELETE FROM audit_logs WHERE user_id IN (${placeholders})`).run(...createdUserIds);
        db.prepare(`DELETE FROM notifications WHERE user_id IN (${placeholders})`).run(...createdUserIds);
        db.prepare(`DELETE FROM users WHERE id IN (${placeholders})`).run(...createdUserIds);
      }

      db.prepare(`DELETE FROM users WHERE email LIKE 'audit_%'`).run();
      db.prepare(`DELETE FROM contact_messages WHERE email LIKE 'audit_contact_%'`).run();
      db.prepare(`DELETE FROM audit_logs WHERE metadata_json LIKE '%audit_%' OR action = 'admin_update_settings'`).run();
      db.prepare(`UPDATE platform_settings SET value = '15' WHERE key = 'max_upload_mb'`).run();
      db.prepare(`UPDATE platform_settings SET value = '60' WHERE key = 'rate_limit_rpm'`).run();
      db.close();

      for (const fname of new Set(uploadedFilesToVerifyClean)) {
        const fp = path.isAbsolute(fname) ? fname : path.join(UPLOADS_DIR, path.basename(fname));
        if (fs.existsSync(fp)) fs.unlinkSync(fp);
      }
      console.log('Cleanup complete.');
    } catch (cleanupErr) {
      console.error('Cleanup error:', cleanupErr);
    }
  }
}

main().catch((err) => {
  console.error('AUDIT SUITE FAILED:', err);
  process.exit(1);
});
