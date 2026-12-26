import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../config';
import type { Db } from '../db/database';
import { findSession, SESSION_COOKIE, type SessionRecord } from './sessions';

export interface AdminContext {
  sessionId: string;
  userId: string;
  username: string;
  role: string;
  csrfToken: string;
  expiresAt: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      admin?: AdminContext;
    }
  }
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Resolve the admin session from the HttpOnly cookie on every request. Role checks always happen
 * on the server; the frontend never decides whether a request is authorised.
 */
export function attachAdminSession(db: Db) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
    if (token) {
      const session: SessionRecord | null = findSession(db, token);
      if (session) {
        req.admin = {
          sessionId: session.id,
          userId: session.userId,
          username: session.username,
          role: session.role,
          csrfToken: session.csrfToken,
          expiresAt: session.expiresAt,
        };
      }
    }
    next();
  };
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.admin) {
    res.status(401).json({ error: { code: 'unauthorized', message: 'நிர்வாகி உள்நுழைவு தேவை.' } });
    return;
  }
  next();
}

/**
 * CSRF protection for state-changing admin requests: the client must echo the per-session CSRF
 * token in the X-CSRF-Token header. Combined with SameSite=Strict cookies this blocks cross-site
 * request forgery.
 */
export function requireCsrf(config: AppConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.admin) {
      res.status(401).json({ error: { code: 'unauthorized', message: 'நிர்வாகி உள்நுழைவு தேவை.' } });
      return;
    }
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    const header = req.get('x-csrf-token') ?? '';
    if (!header || !safeEqual(header, req.admin.csrfToken)) {
      res.status(403).json({ error: { code: 'csrf_failed', message: 'பாதுகாப்புச் சோதனை (CSRF) தோல்வியடைந்தது. மீண்டும் உள்நுழையவும்.' } });
      return;
    }
    if (config.publicOrigin) {
      const origin = req.get('origin');
      if (origin && origin !== config.publicOrigin) {
        res.status(403).json({ error: { code: 'bad_origin', message: 'அனுமதிக்கப்படாத மூலத்திலிருந்து கோரிக்கை.' } });
        return;
      }
    }
    next();
  };
}

export function setSessionCookie(res: Response, config: AppConfig, req: Request, token: string, maxAgeMs: number): void {
  const secure = config.cookieSecure === 'true' ? true : config.cookieSecure === 'false' ? false : req.secure;
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure,
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookie(res: Response, config: AppConfig, req: Request): void {
  const secure = config.cookieSecure === 'true' ? true : config.cookieSecure === 'false' ? false : req.secure;
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'strict', secure, path: '/' });
}
