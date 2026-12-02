import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db, getNumericPlatformSetting } from './db.ts';

const SECRET_KEY = process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
  ? process.env.SESSION_SECRET.trim()
  : crypto.randomBytes(32).toString('hex');

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  role: 'student' | 'teacher' | 'admin';
  isDemo: boolean;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

interface TokenPayload {
  uid: number;
  email: string;
  role: 'student' | 'teacher' | 'admin';
  tv?: number;
  exp: number;
}

export function signAuthToken(payload: Omit<TokenPayload, 'exp'>): string {
  const fullPayload: TokenPayload = {
    ...payload,
    tv: payload.tv ?? 1,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET_KEY).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function revokeAuthToken(token: string, userId: number | null, expMs: number): void {
  const tokenHash = hashToken(token);
  const expiresAt = new Date(expMs).toISOString();
  db.prepare(
    'INSERT OR REPLACE INTO revoked_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)'
  ).run(tokenHash, userId, expiresAt);
  db.prepare("DELETE FROM revoked_tokens WHERE expires_at < datetime('now')").run();
}

export function verifyAuthToken(token: string): TokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', SECRET_KEY).update(encoded).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!decoded.exp || decoded.exp < Date.now()) return null;

    const revoked = db
      .prepare('SELECT 1 as found FROM revoked_tokens WHERE token_hash = ?')
      .get(hashToken(token));
    if (revoked) return null;

    return decoded;
  } catch {
    return null;
  }
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired, revoked, or invalid. Please sign in again.' });
    return;
  }

  const row = db
    .prepare('SELECT id, email, full_name, role, is_demo, is_active, token_version FROM users WHERE id = ?')
    .get(payload.uid) as {
      id: number;
      email: string;
      full_name: string;
      role: 'student' | 'teacher' | 'admin';
      is_demo: number;
      is_active: number;
      token_version: number;
    } | undefined;

  if (!row || !row.is_active) {
    res.status(403).json({ error: 'Account is inactive or unavailable.' });
    return;
  }
  if ((payload.tv ?? 1) !== row.token_version) {
    res.status(401).json({ error: 'Session expired due to security update. Please sign in again.' });
    return;
  }

  req.user = {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    isDemo: Boolean(row.is_demo),
  };
  next();
}

export function requireRole(...allowedRoles: Array<'student' | 'teacher' | 'admin'>) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this action.' });
      return;
    }
    next();
  };
}

export function logAudit(
  userId: number | null,
  action: string,
  resourceType: string,
  resourceId: string = '',
  metadata: Record<string, unknown> = {}
): void {
  try {
    db.prepare(
      'INSERT INTO audit_logs (user_id, action, resource_type, resource_id, metadata_json) VALUES (?, ?, ?, ?, ?)'
    ).run(userId, action, resourceType, resourceId, JSON.stringify(metadata));
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}

// Sliding-window rate limiter per IP obeying Admin platform_settings
const requestBuckets = new Map<string, number[]>();

export function apiRateLimiter(defaultMaxPerMinute = 120) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip || 'local';
    const now = Date.now();
    const windowStart = now - 60_000;
    const maxPerMinute = getNumericPlatformSetting('rate_limit_rpm', defaultMaxPerMinute, 20, 1000);

    if (requestBuckets.size > 5000) {
      for (const [k, ts] of requestBuckets.entries()) {
        if (!ts.some((t) => t > windowStart)) requestBuckets.delete(k);
      }
    }

    const timestamps = (requestBuckets.get(key) || []).filter((t) => t > windowStart);
    if (timestamps.length >= maxPerMinute) {
      res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.' });
      return;
    }
    timestamps.push(now);
    requestBuckets.set(key, timestamps);
    next();
  };
}
