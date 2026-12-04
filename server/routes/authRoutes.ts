import { Router } from 'express';
import crypto from 'node:crypto';
import { db, hashPassword, verifyPassword } from '../db.ts';
import {
  requireAuth,
  signAuthToken,
  verifyAuthToken,
  revokeAuthToken,
  setAuthCookie,
  clearAuthCookie,
  logAudit,
  type AuthRequest,
} from '../auth.ts';

export const authRouter = Router();

authRouter.post('/auth/register', (req, res) => {
  try {
    const { fullName, email, password, role, institution } = req.body as {
      fullName?: string;
      email?: string;
      password?: string;
      role?: string;
      institution?: string;
    };

    if (!fullName || fullName.trim().length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!password || password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const safeRole = role === 'teacher' ? 'teacher' : 'student';
    const normalizedEmail = email.trim().toLowerCase();

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passHash = hashPassword(password);
    const userRes = db
      .prepare('INSERT INTO users (email, password_hash, full_name, role, is_demo) VALUES (?, ?, ?, ?, 0)')
      .run(normalizedEmail, passHash, fullName.trim(), safeRole);

    const userId = Number(userRes.lastInsertRowid);
    db.prepare('INSERT INTO profiles (user_id, institution) VALUES (?, ?)').run(
      userId,
      institution?.trim() || 'University / College'
    );
    db.prepare(
      'INSERT INTO subscriptions (user_id, plan_tier, status, doc_limit, ai_daily_limit) VALUES (?, ?, ?, ?, ?)'
    ).run(userId, 'free', 'active', 10, 30);

    db.prepare('INSERT INTO notifications (user_id, title, body, category) VALUES (?, ?, ?, ?)').run(
      userId,
      'Welcome to StudyPilot AI',
      'Upload your first lecture PDF or DOCX to begin asking cited RAG questions and generating study notes.',
      'general'
    );

    const token = signAuthToken({ uid: userId, email: normalizedEmail, role: safeRole, tv: 1 });
    setAuthCookie(req, res, token);
    logAudit(userId, 'USER_REGISTERED', 'user', String(userId), { role: safeRole });

    res.status(201).json({
      token,
      user: {
        id: userId,
        email: normalizedEmail,
        fullName: fullName.trim(),
        role: safeRole,
        isDemo: false,
      },
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

authRouter.post('/auth/login', (req, res) => {
  try {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = db
      .prepare('SELECT id, email, password_hash, full_name, role, is_demo, is_active, token_version FROM users WHERE email = ?')
      .get(normalizedEmail) as
      | {
          id: number;
          email: string;
          password_hash: string;
          full_name: string;
          role: 'student' | 'teacher' | 'admin';
          is_demo: number;
          is_active: number;
          token_version: number;
        }
      | undefined;

    if (!user || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (!user.is_active) {
      res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
      return;
    }

    const token = signAuthToken({ uid: user.id, email: user.email, role: user.role, tv: user.token_version });
    setAuthCookie(req, res, token);
    logAudit(user.id, 'USER_LOGIN', 'user', String(user.id));

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        isDemo: Boolean(user.is_demo),
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Sign in failed. Please try again.' });
  }
});

authRouter.post('/auth/logout', requireAuth, (req: AuthRequest, res) => {
  const token = req.authToken;
  if (token) {
    const payload = verifyAuthToken(token);
    if (payload) {
      revokeAuthToken(token, req.user?.id ?? null, payload.exp);
    }
  }
  clearAuthCookie(req, res);
  if (req.user) {
    logAudit(req.user.id, 'USER_LOGOUT', 'user', String(req.user.id));
  }
  res.json({ ok: true, revoked: true });
});

authRouter.post('/auth/forgot-password', async (req, res) => {
  const { email } = req.body as { email?: string };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  const resendKey = process.env.RESEND_API_KEY?.trim() || '';
  if (!resendKey) {
    res.json({
      message:
        'Password reset email delivery is not configured on this server (RESEND_API_KEY secret missing). Signed-in users can update their password directly in Profile & Settings.',
      emailServiceConfigured: false,
    });
    return;
  }

  const user = db.prepare('SELECT id, email, full_name FROM users WHERE email = ?').get(email.trim().toLowerCase()) as
    | { id: number; email: string; full_name: string }
    | undefined;

  if (user) {
    const rawToken = crypto.randomBytes(4).toString('hex').toUpperCase();
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    db.prepare('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)').run(
      user.id,
      tokenHash,
      expiresAt
    );

    const fromAddress = process.env.RESEND_FROM_EMAIL?.trim() || 'StudyPilot AI <onboarding@resend.dev>';
    const mailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [user.email],
        subject: 'StudyPilot AI — Password Reset Verification Code',
        text: `Hello ${user.full_name},\n\nYour password reset verification code is: ${rawToken}\n\nThis code expires in 15 minutes. If you did not request this, you can safely ignore this email.`,
      }),
    }).catch(() => null);

    if (!mailRes || !mailRes.ok) {
      res.status(502).json({
        error: 'Email service failed to deliver the reset verification email. Please verify RESEND_API_KEY and sender domain.',
        emailServiceConfigured: true,
      });
      return;
    }

    logAudit(user.id, 'PASSWORD_RESET_REQUESTED', 'user', String(user.id));
  }

  res.json({
    message: 'If an account matches that email, a verification code has been sent.',
    emailServiceConfigured: true,
  });
});

authRouter.post('/auth/reset-password', (req, res) => {
  const { email, resetCode, newPassword } = req.body as {
    email?: string;
    resetCode?: string;
    newPassword?: string;
  };
  if (!email || !resetCode || !newPassword || newPassword.length < 8) {
    res.status(400).json({ error: 'Valid email, reset code, and new password (8+ characters) are required.' });
    return;
  }

  const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email.trim().toLowerCase()) as
    | { id: number }
    | undefined;
  if (!user) {
    res.status(400).json({ error: 'Invalid email or reset code.' });
    return;
  }

  const tokenHash = crypto.createHash('sha256').update(resetCode.trim().toUpperCase()).digest('hex');
  const resetRow = db
    .prepare(
      'SELECT id, expires_at, used FROM password_resets WHERE user_id = ? AND token_hash = ? ORDER BY id DESC LIMIT 1'
    )
    .get(user.id, tokenHash) as { id: number; expires_at: string; used: number } | undefined;

  if (!resetRow || resetRow.used || new Date(resetRow.expires_at).getTime() < Date.now()) {
    res.status(400).json({ error: 'Reset code is invalid or expired.' });
    return;
  }

  const newHash = hashPassword(newPassword);
  db.prepare(
    "UPDATE users SET password_hash = ?, token_version = token_version + 1, updated_at = datetime('now') WHERE id = ?"
  ).run(newHash, user.id);
  db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(resetRow.id);
  logAudit(user.id, 'PASSWORD_RESET_COMPLETED', 'user', String(user.id));

  res.json({ message: 'Password updated successfully. You may now sign in.' });
});

authRouter.get('/auth/me', requireAuth, (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(uid);
  const subscription = db.prepare('SELECT * FROM subscriptions WHERE user_id = ?').get(uid);
  const unreadNotifs = db
    .prepare('SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(uid) as { count: number };

  res.json({
    token: req.authToken,
    user: req.user,
    profile,
    subscription,
    unreadNotifications: unreadNotifs.count,
  });
});

authRouter.put('/profile', requireAuth, (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const {
    fullName,
    institution,
    academicLevel,
    dailyStudyTargetMins,
    preferredLanguage,
    timezone,
    currency,
    bio,
    currentPassword,
    newPassword,
  } = req.body as {
    fullName?: string;
    institution?: string;
    academicLevel?: string;
    dailyStudyTargetMins?: number;
    preferredLanguage?: string;
    timezone?: string;
    currency?: string;
    bio?: string;
    currentPassword?: string;
    newPassword?: string;
  };

  let safeTargetMins: number | null = null;
  if (dailyStudyTargetMins !== undefined && dailyStudyTargetMins !== null) {
    const parsedTarget = Number(dailyStudyTargetMins);
    if (!Number.isFinite(parsedTarget) || parsedTarget < 15 || parsedTarget > 720) {
      res.status(400).json({ error: 'Daily study target must be between 15 and 720 minutes.' });
      return;
    }
    safeTargetMins = Math.round(parsedTarget);
  }

  let rotatedToken: string | undefined;
  if (newPassword) {
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }
    const existingCreds = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(uid) as
      | { password_hash: string }
      | undefined;
    if (!currentPassword || !existingCreds || !verifyPassword(currentPassword, existingCreds.password_hash)) {
      res.status(400).json({ error: 'Current password is required and must match to set a new password.' });
      return;
    }
    db.prepare(
      "UPDATE users SET password_hash = ?, token_version = token_version + 1, updated_at = datetime('now') WHERE id = ?"
    ).run(hashPassword(newPassword), uid);
    const tvRow = db.prepare('SELECT email, role, token_version FROM users WHERE id = ?').get(uid) as {
      email: string;
      role: 'student' | 'teacher' | 'admin';
      token_version: number;
    };
    rotatedToken = signAuthToken({ uid, email: tvRow.email, role: tvRow.role, tv: tvRow.token_version });
    setAuthCookie(req, res, rotatedToken);
  }

  if (fullName !== undefined) {
    if (fullName.trim().length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    db.prepare("UPDATE users SET full_name = ?, updated_at = datetime('now') WHERE id = ?").run(fullName.trim(), uid);
  }

  const safeCurrency =
    currency && ['USD', 'EUR', 'GBP', 'PKR'].includes(currency.trim().toUpperCase())
      ? currency.trim().toUpperCase()
      : null;

  db.prepare(`
    UPDATE profiles
    SET institution = COALESCE(?, institution),
        academic_level = COALESCE(?, academic_level),
        daily_study_target_mins = COALESCE(?, daily_study_target_mins),
        preferred_language = COALESCE(?, preferred_language),
        timezone = COALESCE(?, timezone),
        currency = COALESCE(?, currency),
        bio = COALESCE(?, bio),
        updated_at = datetime('now')
    WHERE user_id = ?
  `).run(
    institution !== undefined ? institution.trim() : null,
    academicLevel !== undefined ? academicLevel.trim() : null,
    safeTargetMins,
    preferredLanguage !== undefined ? preferredLanguage.trim() : null,
    timezone !== undefined && timezone.trim() ? timezone.trim().slice(0, 64) : null,
    safeCurrency,
    bio !== undefined ? bio.trim() : null,
    uid
  );

  logAudit(uid, 'PROFILE_UPDATED', 'profile', String(uid));
  const updatedUser = db.prepare('SELECT id, email, full_name, role, is_demo FROM users WHERE id = ?').get(uid) as {
    id: number;
    email: string;
    full_name: string;
    role: 'student' | 'teacher' | 'admin';
    is_demo: number;
  };
  const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(uid);
  res.json({
    token: rotatedToken,
    user: {
      id: updatedUser.id,
      email: updatedUser.email,
      fullName: updatedUser.full_name,
      role: updatedUser.role,
      isDemo: Boolean(updatedUser.is_demo),
    },
    profile,
  });
});

authRouter.get('/privacy/export', requireAuth, (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(uid);
  const documents = db
    .prepare('SELECT id, title, original_filename, file_type, subject, page_count, created_at FROM documents WHERE user_id = ?')
    .all(uid);
  const notes = db.prepare('SELECT id, subject, title, summary_mode, content_markdown, created_at FROM notes WHERE user_id = ?').all(uid);
  const quizAttempts = db
    .prepare('SELECT id, quiz_id, score_pct, correct_count, total_questions, duration_seconds, completed_at FROM quiz_attempts WHERE user_id = ?')
    .all(uid);
  const flashcards = db.prepare('SELECT id, subject, question, answer, created_at FROM flashcards WHERE user_id = ?').all(uid);
  const studyPlans = db.prepare('SELECT id, subject, exam_date, daily_target_mins, created_at FROM study_plans WHERE user_id = ?').all(uid);
  const conversations = db.prepare('SELECT id, title, subject, created_at FROM conversations WHERE user_id = ?').all(uid);

  logAudit(uid, 'PRIVACY_DATA_EXPORTED', 'user', String(uid));
  res.json({
    exportedAt: new Date().toISOString(),
    account: req.user,
    profile,
    documents,
    notes,
    quizAttempts,
    flashcards,
    studyPlans,
    conversations,
  });
});

authRouter.delete('/privacy/account', requireAuth, async (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const { password } = (req.body || {}) as { password?: string };

  const userRow = db
    .prepare('SELECT id, role, is_demo, password_hash FROM users WHERE id = ?')
    .get(uid) as { id: number; role: string; is_demo: number; password_hash: string } | undefined;

  if (!userRow) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  if (userRow.is_demo) {
    res.status(403).json({ error: 'Shared demo accounts cannot be permanently deleted.' });
    return;
  }
  if (!password || !verifyPassword(password, userRow.password_hash)) {
    res.status(400).json({ error: 'Please enter your current password to confirm account deletion.' });
    return;
  }
  if (userRow.role === 'admin') {
    const activeAdmins = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin' AND is_active = 1").get() as { c: number }
    ).c;
    if (activeAdmins <= 1) {
      res.status(400).json({ error: 'Cannot delete the last active administrator account.' });
      return;
    }
  }

  const { deleteStoredFile } = await import('../services/fileStorage.ts');
  const docs = db.prepare('SELECT storage_path FROM documents WHERE user_id = ?').all(uid) as Array<{ storage_path: string }>;
  for (const d of docs) {
    if (d.storage_path) deleteStoredFile(d.storage_path);
  }

  let expMs: number | null = null;
  if (req.authToken) {
    const payload = verifyAuthToken(req.authToken);
    if (payload) expMs = payload.exp;
  }
  clearAuthCookie(req, res);
  db.prepare('DELETE FROM users WHERE id = ?').run(uid);
  if (req.authToken && expMs) {
    revokeAuthToken(req.authToken, null, expMs);
  }
  res.json({ ok: true, deleted: true });
});

authRouter.post('/contact', (req, res) => {
  const { name, email, subject, message } = req.body as {
    name?: string;
    email?: string;
    subject?: string;
    message?: string;
  };
  if (!name || name.trim().length < 2) {
    res.status(400).json({ error: 'Please enter your name.' });
    return;
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!message || message.trim().length < 10) {
    res.status(400).json({ error: 'Message must be at least 10 characters.' });
    return;
  }

  db.prepare('INSERT INTO contact_messages (name, email, subject, message) VALUES (?, ?, ?, ?)').run(
    name.trim(),
    email.trim().toLowerCase(),
    subject?.trim() || 'General Inquiry',
    message.trim()
  );
  res.status(201).json({ message: 'Thank you. Your inquiry has been received by the StudyPilot AI team.' });
});
