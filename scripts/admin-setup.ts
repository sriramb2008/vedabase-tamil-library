import { randomUUID } from 'node:crypto';
import { loadConfig } from '../src/server/config';
import { MIN_ADMIN_PASSWORD_LENGTH, hashPassword } from '../src/server/auth/password';
import { openDatabase } from '../src/server/db/database';

/**
 * Create (or update) the single owner/admin account from ADMIN_USERNAME and ADMIN_PASSWORD in .env.
 * The password is hashed with scrypt; it is never logged or stored in plain text.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const username = (process.env.ADMIN_USERNAME ?? '').trim();
  const password = process.env.ADMIN_PASSWORD ?? '';

  if (!/^[A-Za-z0-9_.-]{3,40}$/.test(username)) {
    throw new Error('ADMIN_USERNAME must be 3–40 characters using letters, digits, dot, dash or underscore (set it in .env).');
  }
  if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new Error(
      `ADMIN_PASSWORD is missing or shorter than ${MIN_ADMIN_PASSWORD_LENGTH} characters. Set a strong password in .env (it is never printed by this script).`,
    );
  }
  if (password.length > 300) {
    throw new Error('ADMIN_PASSWORD is too long (max 300 characters).');
  }

  const db = openDatabase(config.dbFile);
  try {
    const nowIso = new Date().toISOString();
    const passwordHash = await hashPassword(password);
    const existing = db.prepare('SELECT id, username FROM admin_users ORDER BY created_at ASC LIMIT 1').get() as
      | { id: string; username: string }
      | undefined;
    const id = existing?.id ?? randomUUID();
    if (existing) {
      // Single-owner policy: update the one admin account (username/password) and revoke its sessions.
      db.prepare(
        `UPDATE admin_users SET username = ?, password_hash = ?, role = 'admin', failed_attempts = 0, locked_until = NULL, updated_at = ?
         WHERE id = ?`,
      ).run(username, passwordHash, nowIso, id);
      db.prepare('DELETE FROM admin_sessions WHERE user_id = ?').run(id);
    } else {
      db.prepare(
        `INSERT INTO admin_users (id, username, password_hash, role, failed_attempts, locked_until, created_at, updated_at)
         VALUES (?, ?, ?, 'admin', 0, NULL, ?, ?)`,
      ).run(id, username, passwordHash, nowIso, nowIso);
    }
    db.prepare('INSERT INTO audit_log (at, actor, action, book_id, detail_json) VALUES (?, ?, ?, NULL, ?)').run(
      nowIso,
      'system:admin-setup',
      existing ? 'admin.update' : 'admin.create',
      JSON.stringify({ username, role: 'admin' }),
    );
    console.log(`[admin-setup] ${existing ? 'updated' : 'created'} the single owner account "${username}" (role: admin).`);
    console.log('[admin-setup] password was hashed with scrypt and not printed. Open /admin to sign in.');
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error('[admin-setup] failed:', (err as Error).message);
  process.exit(1);
});
