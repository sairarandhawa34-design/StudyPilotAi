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
  authToken?: string;
}

export const AUTH_COOKIE_NAME = 'studypilot_session';

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isSecureTransport(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || xfProto.split(',')[0].trim() === 'https';
}

export function setAuthCookie(req: Request, res: Response, token: string): void {
  const secure = isSecureTransport(req);
  const attrs = [
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${7 * 24 * 60 * 60}`,
  ];
  if (secure) {
    attrs.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

export function clearAuthCookie(req: Request, res: Response): void {
  const secure = isSecureTransport(req);
  const attrs = [
    `${AUTH_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (secure) {
    attrs.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.append('Set-Cookie', attrs.join('; '));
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

function isSameOriginMutation(req: Request): boolean {
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (origin && host) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token = '';
  let fromCookie = false;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[AUTH_COOKIE_NAME]) {
      token = cookies[AUTH_COOKIE_NAME];
      fromCookie = true;
    }
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  if (fromCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    if (!isSameOriginMutation(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }
  }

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

  if (!row) {
    res.status(401).json({ error: 'Account no longer exists. Please sign in again.' });
    return;
  }
  if (!row.is_active) {
    res.status(403).json({ error: 'Account is inactive or unavailable.' });
    return;
  }
  if ((payload.tv ?? 1) !== row.token_version) {
    res.status(401).json({ error: 'Session expired due to security update. Please sign in again.' });
    return;
  }

  req.authToken = token;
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
