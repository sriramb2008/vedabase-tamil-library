import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/server/config';
import { renderInventoryMarkdown, scanSourceDir } from '../src/server/library/scanner';
import { formatBytes } from '../src/shared/format';

async function main(): Promise<void> {
  const config = loadConfig();
  const sourceDir = config.bookSourceDir;
  if (!fs.existsSync(sourceDir)) {
    throw new Error(`Source book directory not found: ${sourceDir} (set BOOK_SOURCE_DIR in .env)`);
  }
  const sourceLabel = path.relative(config.projectRoot, sourceDir).replace(/\\/g, '/') || '.';
  console.log(`[scan] reading source collection: ${sourceLabel}`);
  console.log(`[scan] staging valid EPUBs under ${config.stagingDir} (private, gitignored)`);

  const result = await scanSourceDir({
    sourceDir,
    stagingDir: config.stagingDir,
    copy: true,
    maxEpubBytes: config.maxEpubBytes,
    sourceLabel,
  });

  fs.mkdirSync(config.stagingDir, { recursive: true });
  fs.writeFileSync(path.join(config.stagingDir, 'inventory.json'), JSON.stringify(result, null, 2), 'utf8');
  const docsDir = path.join(config.projectRoot, 'docs');
  fs.mkdirSync(docsDir, { recursive: true });
  fs.writeFileSync(path.join(docsDir, 'EPUB_INVENTORY.md'), renderInventoryMarkdown(result), 'utf8');

  const s = result.summary;
  console.log(
    `[scan] folders: ${s.folders.map((f) => `${f.sourceFolder}=${f.accepted}/${f.epubFiles}`).join(', ') || 'none'}`,
  );
  console.log(`[scan] EPUB files: ${s.epubFiles}; accepted: ${s.acceptedCount} (${formatBytes(s.acceptedBytes)})`);
  console.log(`[scan] duplicates: ${s.duplicateCount}; invalid: ${s.invalidCount}; ignored non-EPUB/hidden: ${s.ignoredCount}`);
  for (const b of result.books) {
    console.log(
      `[scan] ${b.bookId.padEnd(6)} ${b.category.padEnd(18)} ${formatBytes(b.sizeBytes).padStart(8)}  sections=${String(b.sections).padStart(4)}  toc=${String(b.tocEntries).padStart(3)}  warn=${b.warnings}  ${b.title ?? b.originalFilename}`,
    );
  }
  for (const d of result.duplicates) {
    console.log(`[scan] duplicate skipped: ${d.originalRelativePath} -> ${d.duplicateOfBookId ?? d.duplicateOfRelativePath ?? '?'}`);
  }
  for (const d of result.invalid) {
    console.log(`[scan] INVALID skipped: ${d.originalRelativePath} (${d.reason}): ${d.detail ?? ''}`);
  }
  for (const d of result.ignored) {
    console.log(`[scan] ignored: ${d.originalRelativePath || d.originalFolder} (${d.reason})`);
  }
  console.log('[scan] wrote docs/EPUB_INVENTORY.md and staging/inventory.json (valid EPUB copies staged privately; nothing published)');
}

main().catch((err) => {
  console.error('[scan] failed:', (err as Error).message);
  process.exit(1);
});
