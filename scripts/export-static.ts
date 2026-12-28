import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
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
  // Prefer cover files with real image extensions so static hosts serve image/* content types.
  // Extensionless /cover files are still written for backwards compatibility.
  const covers = new Map<string, { ext: string; data: Buffer }>();
  for (const book of catalogue.books) {
    const cover = await lib.getCover(book.bookId);
    if (!cover) continue;
    const ext = cover.mime === 'image/png' ? 'png' : cover.mime === 'image/webp' ? 'webp' : 'jpg';
    covers.set(book.bookId, { ext, data: cover.data });
  }
  const staticCoverUrl = (bookId: string): string | null => {
    const ext = covers.get(bookId)?.ext ?? 'jpg';
    return `/static-api/books/${encodeURIComponent(bookId)}/cover.${ext}`;
  };
  const staticThumbUrl = (bookId: string): string | null =>
    covers.has(bookId) ? `/static-api/books/${encodeURIComponent(bookId)}/cover-thumb-v1.webp` : null;
  const staticCatalogue = {
    ...catalogue,
    collections: catalogue.collections.map((c) => ({
      ...c,
      coverUrl: c.coverUrl ? staticCoverUrl(c.volumes[0]?.bookId ?? c.collectionId) : null,
      thumbUrl: c.coverUrl ? staticThumbUrl(c.volumes[0]?.bookId ?? c.collectionId) : null,
      volumes: c.volumes.map((v) => ({
        ...v,
        coverUrl: v.coverUrl ? staticCoverUrl(v.bookId) : null,
        thumbUrl: v.coverUrl ? staticThumbUrl(v.bookId) : null,
      })),
    })),
    books: catalogue.books.map((b) => ({
      ...b,
      coverUrl: b.coverUrl ? staticCoverUrl(b.bookId) : null,
      thumbUrl: b.coverUrl ? staticThumbUrl(b.bookId) : null,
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
    const cover = covers.get(book.bookId);
    if (cover) {
      await writeFile(path.join(dir, `cover.${cover.ext}`), cover.data);
      await writeFile(path.join(dir, 'cover'), cover.data);
      await sharp(cover.data)
        .resize({ width: 240, withoutEnlargement: true })
        .webp({ quality: 72, effort: 4 })
        .toFile(path.join(dir, 'cover-thumb-v1.webp'));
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

