import { createServer } from 'node:http';
import fs from 'node:fs';
import { createApp } from './app';
import { cleanupExpiredSessions } from './auth/sessions';
import { loadConfig } from './config';
import { openDatabase } from './db/database';
import { LibraryService } from './library/service';
import { createStorageAdapter } from './storage/factory';

async function main(): Promise<void> {
  const config = loadConfig();
  fs.mkdirSync(config.dataDir, { recursive: true });

  const db = openDatabase(config.dbFile);
  const storage = createStorageAdapter(config);
  const service = new LibraryService(db, storage, config);
  const app = createApp({ config, db, service });

  // Periodic cleanup of expired admin sessions (unref'd so it never keeps the process alive).
  cleanupExpiredSessions(db);
  const cleanupTimer = setInterval(() => {
    try {
      cleanupExpiredSessions(db);
    } catch (err) {
      console.error('[server] session cleanup failed:', (err as Error).message);
    }
  }, 30 * 60 * 1000);
  cleanupTimer.unref();

  const server = createServer(app);
  server.listen(config.port, config.host, () => {
    console.log(`[server] Bhaktivedanta VedaBase Tamil API listening on http://${config.host}:${config.port}`);
    console.log(`[server] storage driver: ${config.storageDriver}; data dir: ${config.dataDir}`);
    const hasDist = fs.existsSync(`${config.distDir}/index.html`);
    if (hasDist) {
      console.log(`[server] serving built web app from ${config.distDir}`);
    } else {
      console.log('[server] dist/index.html not found — run `npm run build` to serve the web app from this server.');
    }
  });

  const shutdown = (signal: string): void => {
    console.log(`[server] ${signal} received, shutting down…`);
    clearInterval(cleanupTimer);
    server.close(() => {
      try {
        db.close();
      } catch {
        // ignore close errors
      }
      process.exit(0);
    });
    // Safety net if connections keep the server open.
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[server] failed to start:', (err as Error).message);
  process.exit(1);
});
