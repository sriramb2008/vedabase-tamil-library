import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

interface Migration {
  version: number;
  name: string;
  sql: string;
}

/**
 * Versioned schema migrations. Append new migrations; never edit an applied one.
 */
const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial-schema',
    sql: `
      CREATE TABLE admin_users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'admin',
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_login_at TEXT
      );

      CREATE TABLE admin_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        csrf_token TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        user_agent TEXT,
        ip TEXT
      );
      CREATE INDEX idx_admin_sessions_user ON admin_sessions(user_id);
      CREATE INDEX idx_admin_sessions_expires ON admin_sessions(expires_at);

      CREATE TABLE books (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','unpublished','deleted')),
        current_version_id TEXT,
        source_folder TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        published_at TEXT,
        deleted_at TEXT
      );
      CREATE INDEX idx_books_status ON books(status);

      CREATE TABLE book_versions (
        id TEXT PRIMARY KEY,
        book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        original_filename TEXT NOT NULL,
        source_folder TEXT,
        storage_key TEXT NOT NULL,
        epub_sha256 TEXT NOT NULL,
        epub_size INTEGER NOT NULL,
        bundle_key TEXT,
        bundle_sha256 TEXT,
        bundle_size INTEGER,
        bundle_json TEXT,
        cover_key TEXT,
        cover_mime TEXT,
        cover_tag TEXT,
        cover_source TEXT,
        title TEXT NOT NULL,
        subtitle TEXT,
        author TEXT,
        translator TEXT,
        publisher TEXT,
        language TEXT NOT NULL DEFAULT 'ta',
        description TEXT,
        source_meta_json TEXT NOT NULL,
        toc_json TEXT NOT NULL,
        toc_summary_json TEXT NOT NULL,
        warnings_json TEXT NOT NULL,
        stats_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        imported_by TEXT NOT NULL,
        UNIQUE (book_id, version)
      );
      CREATE INDEX idx_book_versions_book ON book_versions(book_id);

      CREATE TABLE section_texts (
        version_id TEXT NOT NULL REFERENCES book_versions(id) ON DELETE CASCADE,
        book_id TEXT NOT NULL,
        section_id TEXT NOT NULL,
        section_title TEXT,
        text TEXT NOT NULL,
        PRIMARY KEY (version_id, section_id)
      );
      CREATE INDEX idx_section_texts_book ON section_texts(book_id);

      CREATE TABLE audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        book_id TEXT,
        detail_json TEXT
      );
      CREATE INDEX idx_audit_at ON audit_log(at);

      CREATE TABLE library_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        library_version INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO library_state (id, library_version, updated_at)
        VALUES (1, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
    `,
  },
];

export function openDatabase(dbFile: string): Db {
  if (dbFile !== ':memory:') {
    fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  }
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbFile !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');
  runMigrations(db);
  return db;
}

export function runMigrations(db: Db): void {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
  );`);
  const applied = new Set(
    db.prepare('SELECT version FROM schema_migrations').all().map((r) => Number((r as { version: number }).version)),
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        migration.version,
        migration.name,
        new Date().toISOString(),
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
}

/** Run `fn` inside a transaction; rolls back if it throws. */
export function withTransaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback failures
    }
    throw err;
  }
}
