import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Db } from '../db/database';

export const SESSION_COOKIE = 'vb_admin_session';

export interface SessionRecord {
  id: string;
  userId: string;
  username: string;
  role: string;
  csrfToken: string;
  expiresAt: string;
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createSession(
  db: Db,
  userId: string,
  meta: { ip?: string; userAgent?: string },
  ttlHours: number,
  now: Date = new Date(),
): { token: string; csrfToken: string; expiresAt: string; sessionId: string } {
  const token = randomBytes(32).toString('base64url');
  const csrfToken = randomBytes(32).toString('base64url');
  const sessionId = randomUUID();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttlHours * 3600_000).toISOString();
  db.prepare(
    `INSERT INTO admin_sessions (id, user_id, token_hash, csrf_token, created_at, expires_at, last_seen_at, user_agent, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    sessionId,
    userId,
    hashSessionToken(token),
    csrfToken,
    createdAt,
    expiresAt,
    createdAt,
    (meta.userAgent ?? '').slice(0, 300),
    (meta.ip ?? '').slice(0, 100),
  );
  return { token, csrfToken, expiresAt, sessionId };
}

export function findSession(db: Db, token: string, now: Date = new Date()): SessionRecord | null {
  if (!token || token.length > 200) return null;
  const row = db
    .prepare(
      `SELECT s.id AS id, s.user_id AS userId, s.csrf_token AS csrfToken, s.expires_at AS expiresAt,
              u.username AS username, u.role AS role
       FROM admin_sessions s JOIN admin_users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(hashSessionToken(token)) as SessionRecord | undefined;
  if (!row) return null;
  if (new Date(row.expiresAt).getTime() <= now.getTime()) {
    deleteSession(db, row.id);
    return null;
  }
  if (row.role !== 'admin') return null;
  db.prepare('UPDATE admin_sessions SET last_seen_at = ? WHERE id = ?').run(now.toISOString(), row.id);
  return row;
}

export function deleteSession(db: Db, sessionId: string): void {
  db.prepare('DELETE FROM admin_sessions WHERE id = ?').run(sessionId);
}

export function cleanupExpiredSessions(db: Db, now: Date = new Date()): void {
  db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(now.toISOString());
}
