import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from '../src/server/config.js';
import { openDatabase } from '../src/server/db/database.js';
import { LibraryService } from '../src/server/library/service.js';
import { createStorageAdapter } from '../src/server/storage/factory.js';

async function main() {
  const config = loadConfig();
  const db = openDatabase(config.dbFile);
  const storage = createStorageAdapter(config);
  const lib = new LibraryService(db, storage, config);

  const out = path.resolve('public/static-api');
  await mkdir(path.join(out, 'books'), { recursive: true });

  const catalogue = lib.getCatalogue();
  // Rewrite cover URLs to static paths so the exported site works without /api.
  const staticCatalogue = {
    ...catalogue,
    collections: catalogue.collections.map((c) => ({
      ...c,
      coverUrl: c.coverUrl ? `/static-api/books/${encodeURIComponent(c.volumes[0]?.bookId ?? c.collectionId)}/cover` : null,
    })),
    books: catalogue.books.map((b) => ({
      ...b,
      coverUrl: b.coverUrl ? `/static-api/books/${encodeURIComponent(b.bookId)}/cover` : null,
    })),
  };
  await writeFile(path.join(out, 'catalogue.json'), JSON.stringify(staticCatalogue), 'utf8');
  console.log(`catalogue: ${catalogue.books.length} books, ${catalogue.collections.length} collections`);

  for (const book of catalogue.books) {
    const dir = path.join(out, 'books', book.bookId);
    await mkdir(dir, { recursive: true });
    const content = lib.getContent(book.bookId);
    if (!content) { console.warn(`skip ${book.bookId}: no content`); continue; }
    await writeFile(path.join(dir, 'content.json'), content.json, 'utf8');
    const toc = lib.getToc(book.bookId);
    if (toc) await writeFile(path.join(dir, 'toc.json'), JSON.stringify(toc), 'utf8');
    const cover = await lib.getCover(book.bookId);
    if (cover) {
      const ext = cover.mime === 'image/png' ? 'png' : cover.mime === 'image/webp' ? 'webp' : 'jpg';
      await writeFile(path.join(dir, `cover.${ext}`), cover.data);
      await writeFile(path.join(dir, 'cover'), cover.data);
    }
    console.log(`exported ${book.bookId}`);
  }

  db.close();
  console.log('static export complete -> public/static-api');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

