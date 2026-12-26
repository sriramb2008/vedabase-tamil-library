import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from '../src/server/config';
import { openDatabase } from '../src/server/db/database';
import { LibraryService, type ImportOutcome } from '../src/server/library/service';
import type { ScanResult } from '../src/server/library/scanner';
import { createStorageAdapter } from '../src/server/storage/factory';

function sha256Hex(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Import the EPUBs staged by `npm run scan` as DRAFT books (never published).
 * Re-running is idempotent: identical content already stored is reported as "unchanged".
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const inventoryPath = path.join(config.stagingDir, 'inventory.json');
  if (!fs.existsSync(inventoryPath)) {
    throw new Error('staging/inventory.json not found. Run `npm run scan` first.');
  }
  const inventory = JSON.parse(fs.readFileSync(inventoryPath, 'utf8')) as ScanResult;
  if (!inventory || inventory.schemaVersion !== 1 || !Array.isArray(inventory.books)) {
    throw new Error('staging/inventory.json is not a valid scan inventory. Re-run `npm run scan`.');
  }
  if (inventory.books.length === 0) {
    console.log('[import] inventory has no accepted EPUBs; nothing to import.');
    return;
  }

  const db = openDatabase(config.dbFile);
  const storage = createStorageAdapter(config);
  const service = new LibraryService(db, storage, config);
  const stagingRoot = path.resolve(config.stagingDir);
  const rootWithSep = stagingRoot.endsWith(path.sep) ? stagingRoot : stagingRoot + path.sep;

  const counts: Record<string, number> = { imported: 0, unchanged: 0, duplicate: 0, rejected: 0 };

  try {
    for (const entry of inventory.books) {
      const rel = entry.stagingPath;
      if (!rel || rel.includes('..') || path.isAbsolute(rel)) {
        console.log(`[import] ${entry.bookId}: rejected (invalid staging path)`);
        counts.rejected += 1;
        continue;
      }
      const abs = path.resolve(stagingRoot, ...rel.split('/'));
      if (!abs.startsWith(rootWithSep)) {
        console.log(`[import] ${entry.bookId}: rejected (staging path escapes staging dir)`);
        counts.rejected += 1;
        continue;
      }
      let buffer: Buffer;
      try {
        buffer = await readFile(abs);
      } catch {
        console.log(`[import] ${entry.bookId}: rejected (staged file missing — re-run npm run scan)`);
        counts.rejected += 1;
        continue;
      }
      if (buffer.length !== entry.sizeBytes || sha256Hex(buffer) !== entry.sha256) {
        console.log(`[import] ${entry.bookId}: rejected (checksum/size mismatch with inventory — re-run npm run scan)`);
        counts.rejected += 1;
        continue;
      }

      let outcome: ImportOutcome;
      try {
        outcome = await service.importEpub({
          buffer,
          originalFilename: entry.originalFilename,
          category: entry.category,
          sourceFolder: entry.sourceFolder,
          bookId: entry.bookId,
          actor: 'system:import-staging',
        });
      } catch (err) {
        console.log(`[import] ${entry.bookId}: ERROR ${(err as Error).message}`);
        counts.rejected += 1;
        continue;
      }
      counts[outcome.status] = (counts[outcome.status] ?? 0) + 1;
      if (outcome.status === 'imported') {
        console.log(
          `[import] ${outcome.bookId}: imported as draft v${outcome.version} (${outcome.stats.sectionCount} sections, ${outcome.warnings.length} warning(s)) — ${outcome.title}`,
        );
      } else if (outcome.status === 'unchanged') {
        console.log(`[import] ${entry.bookId}: unchanged (v${outcome.version} already stored)`);
      } else if (outcome.status === 'duplicate') {
        console.log(`[import] ${entry.bookId}: DUPLICATE — ${outcome.message}`);
      } else if (outcome.status === 'rejected') {
        console.log(`[import] ${entry.bookId}: REJECTED (${outcome.code}) — ${outcome.message}`);
      }
    }
  } finally {
    db.close();
  }

  console.log(
    `[import] done: imported=${counts.imported}, unchanged=${counts.unchanged}, duplicate=${counts.duplicate}, rejected=${counts.rejected}. Books remain drafts until an administrator previews and publishes them.`,
  );
  if (counts.rejected > 0 || counts.duplicate > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('[import] failed:', (err as Error).message);
  process.exit(1);
});
