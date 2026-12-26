import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { AppConfig } from '../config';
import { CATEGORY_ID_PREFIX, CATEGORY_KEYS, CATEGORY_LABELS, categoryLabel } from '../../shared/constants';
import { buildSnippet, collapseWhitespace } from '../../shared/format';
import type {
  AdminBook,
  AdminBookListResponse,
  AdminPreviewResponse,
  AuditEvent,
  BookManifest,
  BookStats,
  BookStatus,
  BookVersionAdmin,
  Catalogue,
  CategoryInfo,
  CollectionManifest,
  ContentBundle,
  EffectiveMetadata,
  ParseWarning,
  SearchResponse,
  SearchResult,
  SourceMetadata,
  TocNode,
  TocSummary,
} from '../../shared/types';
import { withTransaction, type Db } from '../db/database';
import { EpubInvalidError, parseEpub, summarizeToc } from '../epub/parse';
import type { StorageAdapter } from '../storage';
import { isEpubFilename } from '../util/filename';

export class LibraryError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'LibraryError';
  }
}

export type ImportOutcome =
  | {
      status: 'imported' | 'unchanged';
      bookId: string;
      version: number;
      title: string;
      warnings: ParseWarning[];
      stats: BookStats;
    }
  | { status: 'duplicate'; existingBookId: string; message: string }
  | { status: 'rejected'; code: string; message: string };

export interface ImportInput {
  buffer: Buffer;
  originalFilename: string;
  category: string;
  sourceFolder?: string | null;
  /** Explicit stable id. For new books it is used as-is; for existing books a new version is created. */
  bookId?: string;
  actor: string;
}

export interface MetadataPatch {
  title?: string;
  subtitle?: string | null;
  author?: string | null;
  translator?: string | null;
  publisher?: string | null;
  description?: string | null;
  language?: string;
  category?: string;
}

interface VersionRow {
  id: string;
  book_id: string;
  version: number;
  original_filename: string;
  source_folder: string | null;
  storage_key: string;
  epub_sha256: string;
  epub_size: number;
  bundle_key: string | null;
  bundle_sha256: string | null;
  bundle_size: number | null;
  bundle_json?: string | null;
  cover_key: string | null;
  cover_mime: string | null;
  cover_tag: string | null;
  cover_source: string | null;
  title: string;
  subtitle: string | null;
  author: string | null;
  translator: string | null;
  publisher: string | null;
  language: string;
  description: string | null;
  source_meta_json: string;
  toc_json: string;
  toc_summary_json: string;
  warnings_json: string;
  stats_json: string;
  created_at: string;
  imported_by: string;
}

interface BookRow {
  id: string;
  slug: string;
  category: string;
  status: BookStatus;
  current_version_id: string | null;
  source_folder: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  deleted_at: string | null;
}

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

function leadingNumber(filename: string): number {
  const m = /^(\d+)/.exec(filename.trim());
  return m ? Number(m[1]) : 0;
}

function cleanOptionalText(value: unknown, maxLength: number, fieldLabel: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new LibraryError(400, 'invalid_field', `${fieldLabel} ஒரு சரமாக இருக்க வேண்டும்.`);
  const trimmed = value.trim();
  if (trimmed.length > maxLength) throw new LibraryError(400, 'invalid_field', `${fieldLabel} மிக நீளமாக உள்ளது (அதிகபட்சம் ${maxLength} எழுத்துகள்).`);
  return trimmed.length ? trimmed : null;
}

export class LibraryService {
  constructor(
    private readonly db: Db,
    private readonly storage: StorageAdapter,
    private readonly config: AppConfig,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /* ============================== audit ============================== */

  /** Append an audit event. Admin routes call this for login/logout/rejected uploads too. */
  audit(actor: string, action: string, bookId: string | null, detail?: unknown): void {
    this.db
      .prepare('INSERT INTO audit_log (at, actor, action, book_id, detail_json) VALUES (?, ?, ?, ?, ?)')
      .run(this.now().toISOString(), actor, action, bookId, detail === undefined ? null : JSON.stringify(detail));
  }

  listAudit(limit = 100): AuditEvent[] {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const rows = this.db
      .prepare('SELECT id, at, actor, action, book_id, detail_json FROM audit_log ORDER BY id DESC LIMIT ?')
      .all(safeLimit) as Array<{ id: number; at: string; actor: string; action: string; book_id: string | null; detail_json: string | null }>;
    return rows.map((r) => ({
      id: Number(r.id),
      at: r.at,
      actor: r.actor,
      action: r.action,
      bookId: r.book_id,
      detail: r.detail_json ? parseJson<unknown>(r.detail_json, null) : null,
    }));
  }

  /* ============================== library state ============================== */

  getLibraryState(): { libraryVersion: number; updatedAt: string } {
    const row = this.db.prepare('SELECT library_version, updated_at FROM library_state WHERE id = 1').get() as {
      library_version: number;
      updated_at: string;
    };
    return { libraryVersion: Number(row.library_version), updatedAt: row.updated_at };
  }

  private bumpLibraryVersion(): void {
    this.db
      .prepare('UPDATE library_state SET library_version = library_version + 1, updated_at = ? WHERE id = 1')
      .run(this.now().toISOString());
  }

  /* ============================== import ============================== */

  private validateUploadBasics(input: Pick<ImportInput, 'buffer' | 'originalFilename' | 'category'>): ImportOutcome | null {
    const filename = input.originalFilename.trim();
    if (!isEpubFilename(filename)) {
      return { status: 'rejected', code: 'invalid_extension', message: 'EPUB கோப்புகள் மட்டுமே ஏற்கப்படும் (.epub).' };
    }
    if (!CATEGORY_KEYS.includes(input.category)) {
      return { status: 'rejected', code: 'invalid_category', message: 'தவறான பிரிவு.' };
    }
    if (!input.buffer || input.buffer.length === 0) {
      return { status: 'rejected', code: 'empty_file', message: 'கோப்பு காலியாக உள்ளது.' };
    }
    if (input.buffer.length > this.config.maxEpubBytes) {
      return { status: 'rejected', code: 'file_too_large', message: 'EPUB கோப்பு அளவு வரம்பை மீறுகிறது.' };
    }
    return null;
  }

  private generateBookId(category: string, originalFilename: string, slugOverride?: string): string {
    if (slugOverride !== undefined) {
      const slug = slugOverride.trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9-]{1,48}$/.test(slug)) {
        throw new LibraryError(400, 'invalid_book_id', 'bookId எழுத்துகள் (a-z, 0-9, -) மட்டுமே கொண்டிருக்க வேண்டும்.');
      }
      if (this.db.prepare('SELECT 1 FROM books WHERE id = ?').get(slug)) {
        throw new LibraryError(409, 'book_exists', `bookId "${slug}" ஏற்கனவே உள்ளது.`);
      }
      return slug;
    }
    const prefix = CATEGORY_ID_PREFIX[category] ?? 'bk';
    const num = leadingNumber(originalFilename);
    if (num > 0) {
      const candidate = `${prefix}-${num}`;
      if (!this.db.prepare('SELECT 1 FROM books WHERE id = ?').get(candidate)) return candidate;
    }
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const candidate = `${prefix}-${randomBytes(3).toString('hex')}`;
      if (!this.db.prepare('SELECT 1 FROM books WHERE id = ?').get(candidate)) return candidate;
    }
    throw new LibraryError(500, 'id_generation_failed', 'புதிய bookId உருவாக்க முடியவில்லை.');
  }

  private effectiveTitle(parsedTitle: string, originalFilename: string): string {
    const t = parsedTitle.trim();
    if (t) return t;
    return originalFilename.replace(/\.epub$/i, '').trim() || 'பெயரிடப்படாத நூல்';
  }

  /** Create a new draft book, or add a new version if `input.bookId` already exists. */
  async importEpub(input: ImportInput): Promise<ImportOutcome> {
    const basics = this.validateUploadBasics(input);
    if (basics) return basics;

    const filename = input.originalFilename.trim();
    const epubSha256 = sha256Hex(input.buffer);
    const epubSize = input.buffer.length;

    // Explicit bookId that already exists -> versioned replacement (used by the seed importer).
    if (input.bookId !== undefined) {
      const existing = this.db.prepare('SELECT * FROM books WHERE id = ?').get(input.bookId) as BookRow | undefined;
      if (existing) {
        return this.addVersionToExisting(existing, input, epubSha256, epubSize);
      }
    }

    // Duplicate content in another book is rejected to avoid redundant copies.
    const duplicate = this.db
      .prepare(
        `SELECT bv.book_id AS bookId, bv.version AS version FROM book_versions bv
         JOIN books b ON b.id = bv.book_id
         WHERE bv.epub_sha256 = ? AND b.status != 'deleted' LIMIT 1`,
      )
      .get(epubSha256) as { bookId: string; version: number } | undefined;
    if (duplicate) {
      return {
        status: 'duplicate',
        existingBookId: duplicate.bookId,
        message: `இதே உள்ளடக்கம் ஏற்கனவே "${duplicate.bookId}" (பதிப்பு ${duplicate.version}) என சேமிக்கப்பட்டுள்ளது.`,
      };
    }

    let parsed;
    try {
      parsed = await parseEpub(input.buffer);
    } catch (err) {
      if (err instanceof EpubInvalidError) {
        return { status: 'rejected', code: 'invalid_epub', message: `செல்லுபடியாகாத EPUB: ${err.errors.join(' ')}` };
      }
      throw err;
    }

    const bookId = this.generateBookId(input.category, filename, input.bookId);
    const nowIso = this.now().toISOString();
    const now = this.now();
    const version = 1;
    const title = this.effectiveTitle(parsed.effective.title, filename);
    const effective: EffectiveMetadata = { ...parsed.effective, title };

    return this.persistVersion({
      isNewBook: true,
      bookId,
      versionRow: null,
      parsed,
      effective,
      version,
      originalFilename: filename,
      sourceFolder: input.sourceFolder ?? null,
      category: input.category,
      epubSha256,
      epubSize,
      buffer: input.buffer,
      actor: input.actor,
      nowIso,
      now,
    });
  }

  /** Add a new version to an existing book, preserving the stable bookId. */
  async replaceBookVersion(
    bookId: string,
    input: { buffer: Buffer; originalFilename: string; actor: string },
  ): Promise<ImportOutcome> {
    const book = this.db.prepare('SELECT * FROM books WHERE id = ?').get(bookId) as BookRow | undefined;
    if (!book) return { status: 'rejected', code: 'not_found', message: 'நூல் காணப்படவில்லை.' };
    if (book.status === 'deleted') {
      return { status: 'rejected', code: 'book_deleted', message: 'பட்டியலிலிருந்து நீக்கப்பட்ட நூலை மாற்ற முடியாது; புதிய நூலாகச் சேர்க்கவும்.' };
    }
    const basics = this.validateUploadBasics({ buffer: input.buffer, originalFilename: input.originalFilename, category: book.category });
    if (basics) return basics;
    const epubSha256 = sha256Hex(input.buffer);
    return this.addVersionToExisting(book, { ...input, category: book.category, bookId }, epubSha256, input.buffer.length);
  }

  private async addVersionToExisting(
    book: BookRow,
    input: ImportInput,
    epubSha256: string,
    epubSize: number,
  ): Promise<ImportOutcome> {
    if (book.status === 'deleted') {
      return { status: 'rejected', code: 'book_deleted', message: 'பட்டியலிலிருந்து நீக்கப்பட்ட நூலை மாற்ற முடியாது.' };
    }
    const current = this.db.prepare('SELECT * FROM book_versions WHERE id = ?').get(book.current_version_id ?? '') as VersionRow | undefined;

    // Same content as the current version: idempotent no-op.
    if (current && current.epub_sha256 === epubSha256) {
      return {
        status: 'unchanged',
        bookId: book.id,
        version: current.version,
        title: current.title,
        warnings: parseJson<ParseWarning[]>(current.warnings_json, []),
        stats: parseJson<BookStats>(current.stats_json, {
          sectionCount: 0, tocEntries: 0, charCount: 0, wordCount: 0, imageCount: 0, warningCount: 0,
        }),
      };
    }
    // Same content already stored in a different book.
    const duplicateElsewhere = this.db
      .prepare('SELECT book_id AS bookId FROM book_versions WHERE epub_sha256 = ? AND book_id != ? LIMIT 1')
      .get(epubSha256, book.id) as { bookId: string } | undefined;
    if (duplicateElsewhere) {
      return {
        status: 'duplicate',
        existingBookId: duplicateElsewhere.bookId,
        message: `இதே உள்ளடக்கம் ஏற்கனவே "${duplicateElsewhere.bookId}" நூலில் உள்ளது.`,
      };
    }

    let parsed;
    try {
      parsed = await parseEpub(input.buffer);
    } catch (err) {
      if (err instanceof EpubInvalidError) {
        return { status: 'rejected', code: 'invalid_epub', message: `செல்லுபடியாகாத EPUB: ${err.errors.join(' ')}` };
      }
      throw err;
    }
    const maxRow = this.db.prepare('SELECT MAX(version) AS maxVersion FROM book_versions WHERE book_id = ?').get(book.id) as {
      maxVersion: number | null;
    };
    const newVersion = Number(maxRow.maxVersion ?? 0) + 1;
    const filename = input.originalFilename.trim();
    const title = this.effectiveTitle(parsed.effective.title, filename);
    const effective: EffectiveMetadata = { ...parsed.effective, title };
    const now = this.now();
    const nowIso = now.toISOString();

    const outcome = await this.persistVersion({
      isNewBook: false,
      bookId: book.id,
      versionRow: book,
      parsed,
      effective,
      version: newVersion,
      originalFilename: filename,
      sourceFolder: input.sourceFolder ?? book.source_folder ?? null,
      category: book.category,
      epubSha256,
      epubSize,
      buffer: input.buffer,
      actor: input.actor,
      nowIso,
      now,
    });

    if (outcome.status === 'imported' && book.status === 'published') {
      // The catalogue changed (book left public view until the new version is reviewed and published).
      this.bumpLibraryVersion();
    }
    return outcome;
  }

  private async persistVersion(args: {
    isNewBook: boolean;
    bookId: string;
    versionRow: BookRow | null;
    parsed: Awaited<ReturnType<typeof parseEpub>>;
    effective: EffectiveMetadata;
    version: number;
    originalFilename: string;
    sourceFolder: string | null;
    category: string;
    epubSha256: string;
    epubSize: number;
    buffer: Buffer;
    actor: string;
    nowIso: string;
    now: Date;
  }): Promise<ImportOutcome> {
    const { parsed, effective, bookId, version, nowIso } = args;
    const versionId = randomUUID();
    const bundle: ContentBundle = {
      schemaVersion: 1,
      bookId,
      version,
      generatedAt: args.nowIso,
      metadata: effective,
      toc: parsed.toc,
      sections: parsed.sections,
      units: parsed.units,
    };
    const bundleJson = JSON.stringify(bundle);
    const bundleBuf = Buffer.from(bundleJson, 'utf8');
    const bundleSha256 = sha256Hex(bundleBuf);
    const bundleSize = bundleBuf.length;
    const tocSummary: TocSummary = summarizeToc(parsed.toc);

    const epubKey = `books/${bookId}/v${version}/source.epub`;
    const bundleKey = `books/${bookId}/v${version}/bundle.json`;
    let coverKey: string | null = null;
    let coverTag: string | null = null;
    if (parsed.cover) {
      const ext = parsed.cover.mime === 'image/png' ? 'png' : parsed.cover.mime === 'image/webp' ? 'webp' : parsed.cover.mime === 'image/gif' ? 'gif' : 'jpg';
      coverKey = `books/${bookId}/v${version}/cover.${ext}`;
      coverTag = sha256Hex(parsed.cover.data).slice(0, 12);
    }

    const putKeys: string[] = [];
    try {
      await this.storage.put(epubKey, args.buffer, 'application/epub+zip');
      putKeys.push(epubKey);
      await this.storage.put(bundleKey, bundleBuf, 'application/json');
      putKeys.push(bundleKey);
      if (coverKey && parsed.cover) {
        await this.storage.put(coverKey, parsed.cover.data, parsed.cover.mime);
        putKeys.push(coverKey);
      }
    } catch (err) {
      for (const key of putKeys) {
        await this.storage.delete(key).catch(() => undefined);
      }
      throw err;
    }

    try {
      withTransaction(this.db, () => {
        const isNewBook = args.isNewBook || !args.versionRow;
        if (isNewBook) {
          const sortOrder = leadingNumber(args.originalFilename) || this.nextSortOrder();
          this.db
            .prepare(
              `INSERT INTO books (id, slug, category, status, current_version_id, source_folder, sort_order, created_at, updated_at)
               VALUES (?, ?, ?, 'draft', NULL, ?, ?, ?, ?)`,
            )
            .run(bookId, bookId, args.category, args.sourceFolder, sortOrder, args.nowIso, args.nowIso);
        }

        this.db
          .prepare(
            `INSERT INTO book_versions (
               id, book_id, version, original_filename, source_folder, storage_key, epub_sha256, epub_size,
               bundle_key, bundle_sha256, bundle_size, bundle_json, cover_key, cover_mime, cover_tag, cover_source,
               title, subtitle, author, translator, publisher, language, description,
               source_meta_json, toc_json, toc_summary_json, warnings_json, stats_json, created_at, imported_by
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            versionId,
            bookId,
            version,
            args.originalFilename,
            args.sourceFolder,
            epubKey,
            args.epubSha256,
            args.epubSize,
            bundleKey,
            bundleSha256,
            bundleSize,
            bundleJson,
            coverKey,
            parsed.cover?.mime ?? null,
            coverTag,
            parsed.cover ? 'source' : null,
            effective.title,
            effective.subtitle,
            effective.author,
            effective.translator,
            effective.publisher,
            effective.language,
            effective.description,
            JSON.stringify(parsed.metadata),
            JSON.stringify(parsed.toc),
            JSON.stringify(tocSummary),
            JSON.stringify(parsed.warnings),
            JSON.stringify(parsed.stats),
            args.nowIso,
            args.actor,
          );

        const insertText = this.db.prepare(
          'INSERT INTO section_texts (version_id, book_id, section_id, section_title, text) VALUES (?, ?, ?, ?, ?)',
        );
        for (const section of parsed.sections) {
          insertText.run(versionId, bookId, section.id, section.title ?? null, section.text);
        }

        if (isNewBook) {
          this.db
            .prepare('UPDATE books SET current_version_id = ?, updated_at = ? WHERE id = ?')
            .run(versionId, args.nowIso, bookId);
        } else {
          // A replaced version needs review before it can be published again.
          this.db
            .prepare(
              `UPDATE books SET current_version_id = ?, status = 'draft', published_at = NULL, updated_at = ?, deleted_at = NULL
               WHERE id = ?`,
            )
            .run(versionId, args.nowIso, bookId);
        }

        this.audit(args.actor, isNewBook ? 'book.import' : 'book.replace', bookId, {
          version,
          originalFilename: args.originalFilename,
          epubSha256: args.epubSha256,
          epubSize: args.epubSize,
          warnings: parsed.warnings.length,
          sections: parsed.stats.sectionCount,
        });
      });
    } catch (err) {
      for (const key of putKeys) {
        await this.storage.delete(key).catch(() => undefined);
      }
      throw err;
    }

    return {
      status: 'imported',
      bookId,
      version,
      title: effective.title,
      warnings: parsed.warnings,
      stats: parsed.stats,
    };
  }

  private nextSortOrder(): number {
    const row = this.db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS maxOrder FROM books').get() as { maxOrder: number };
    return Number(row.maxOrder) + 1;
  }

  /* ============================== catalogue ============================== */

  private versionToManifest(book: BookRow, version: VersionRow): BookManifest {
    const stats = parseJson<BookStats>(version.stats_json, {
      sectionCount: 0, tocEntries: 0, charCount: 0, wordCount: 0, imageCount: 0, warningCount: 0,
    });
    return {
      bookId: book.id,
      slug: book.slug,
      title: version.title,
      subtitle: version.subtitle,
      author: version.author,
      translator: version.translator,
      publisher: version.publisher,
      category: book.category,
      categoryLabel: categoryLabel(book.category),
      description: version.description,
      language: version.language,
      coverUrl: version.cover_key ? `/api/books/${encodeURIComponent(book.id)}/cover?t=${encodeURIComponent(version.cover_tag ?? String(version.version))}` : null,
      downloadUrl: `/api/books/${encodeURIComponent(book.id)}/content`,
      fileSize: Number(version.bundle_size ?? 0),
      epubSha256: version.epub_sha256,
      checksum: version.bundle_sha256 ?? '',
      version: Number(version.version),
      status: 'published',
      tocSummary: parseJson<TocSummary>(version.toc_summary_json, { totalEntries: 0, topLevel: [] }),
      stats,
      sourceMetadata: parseJson<SourceMetadata>(version.source_meta_json, {
        title: null, creators: [], contributors: [], publisher: null, languages: [], description: null,
        identifiers: [], date: null, source: null, rights: null, epubVersion: null, packageId: null,
      }),
      publishedAt: book.published_at,
      updatedAt: book.updated_at,
    };
  }

  /**
   * Build parent collections for categories that represent a single multi-volume work.
   * Volumes remain real books (their own content/download/search/progress) but are grouped
   * under one top-level collection card. Data-driven by actual category + published books.
   */
  private buildCollections(books: BookManifest[]): CollectionManifest[] {
    const COLLECTION_CATEGORIES = new Set(['srimad-bhagavatam']);
    const byCategory = new Map<string, BookManifest[]>();
    for (const book of books) {
      if (!COLLECTION_CATEGORIES.has(book.category)) continue;
      const list = byCategory.get(book.category) ?? [];
      list.push(book);
      byCategory.set(book.category, list);
    }

    const collections: CollectionManifest[] = [];
    for (const [category, volumes] of byCategory) {
      if (volumes.length === 0) continue;
      // Preserve the existing published order (sort_order ASC from the DB query).
      const ordered = volumes.slice().sort((a, b) => (a.collectionOrder ?? 0) - (b.collectionOrder ?? 0));
      const first = ordered[0];
      const collectionId = category; // stable, URL-safe, matches the real category key
      ordered.forEach((v, i) => {
        v.collectionId = collectionId;
        v.collectionOrder = i + 1;
        v.volumeLabel = v.title;
      });
      collections.push({
        collectionId,
        title: 'ஸ்ரீமத் பாகவதம்',
        subtitle: null,
        author: first.author,
        category,
        categoryLabel: first.categoryLabel || categoryLabel(category),
        coverUrl: first.coverUrl, // main entry uses the first (blue cover) canto's cover
        description: first.description,
        volumeCount: ordered.length,
        volumes: ordered,
      });
    }
    return collections;
  }

  /** Public catalogue: published books only. Never includes draft/unpublished/deleted books. */
  getCatalogue(): Catalogue {
    const state = this.getLibraryState();
    const bookRows = this.db
      .prepare(
        `SELECT * FROM books
         WHERE status = 'published'
         ORDER BY sort_order ASC, created_at ASC`,
      )
      .all() as unknown as BookRow[];

    const books: BookManifest[] = [];
    const versionStmt = this.db.prepare('SELECT * FROM book_versions WHERE id = ?');
    for (const book of bookRows) {
      const version = versionStmt.get(book.current_version_id ?? '') as VersionRow | undefined;
      if (!version) continue;
      books.push(this.versionToManifest(book, version));
    }

    const collections = this.buildCollections(books);
    const collectedIds = new Set(books.filter((b) => b.collectionId).map((b) => b.bookId));

    // Category counts reflect top-level library entries (a collection counts as 1).
    const counts = new Map<string, number>();
    for (const c of collections) counts.set(c.category, (counts.get(c.category) ?? 0) + 1);
    for (const book of books) {
      if (collectedIds.has(book.bookId)) continue;
      counts.set(book.category, (counts.get(book.category) ?? 0) + 1);
    }

    const categories: CategoryInfo[] = [];
    for (const key of Object.keys(CATEGORY_LABELS)) {
      const count = counts.get(key) ?? 0;
      if (count > 0) categories.push({ key, label: CATEGORY_LABELS[key], count });
    }
    for (const [key, count] of counts) {
      if (!(key in CATEGORY_LABELS)) categories.push({ key, label: categoryLabel(key), count });
    }

    return {
      schemaVersion: 1,
      libraryVersion: state.libraryVersion,
      generatedAt: state.updatedAt,
      categories,
      books,
      collections,
    };
  }

  getContent(bookId: string, opts?: { allowUnpublished?: boolean }): { json: string; checksum: string; version: number; title: string } | null {
    const row = this.db
      .prepare(
        `SELECT b.status AS status, v.bundle_json AS bundle_json, v.bundle_sha256 AS bundle_sha256, v.version AS version, v.title AS title
         FROM books b JOIN book_versions v ON v.id = b.current_version_id WHERE b.id = ?`,
      )
      .get(bookId) as { status: BookStatus; bundle_json: string | null; bundle_sha256: string | null; version: number; title: string } | undefined;
    if (!row || !row.bundle_json || !row.bundle_sha256) return null;
    if (!opts?.allowUnpublished && row.status !== 'published') return null;
    return { json: row.bundle_json, checksum: row.bundle_sha256, version: Number(row.version), title: row.title };
  }

  /**
   * Lightweight public table of contents (labels + section targets) for a published book, read
   * from the stored bundle. Never exposes unpublished drafts.
   */
  getToc(bookId: string): { bookId: string; version: number; checksum: string; toc: TocNode[] } | null {
    const content = this.getContent(bookId);
    if (!content) return null;
    try {
      const parsed = JSON.parse(content.json) as { toc?: TocNode[] };
      return {
        bookId,
        version: content.version,
        checksum: content.checksum,
        toc: Array.isArray(parsed.toc) ? parsed.toc : [],
      };
    } catch {
      return null;
    }
  }

  async getCover(bookId: string, opts?: { allowUnpublished?: boolean }): Promise<{ data: Buffer; mime: string; tag: string } | null> {
    const row = this.db
      .prepare(
        `SELECT b.status AS status, v.cover_key AS cover_key, v.cover_mime AS cover_mime, v.cover_tag AS cover_tag
         FROM books b JOIN book_versions v ON v.id = b.current_version_id WHERE b.id = ?`,
      )
      .get(bookId) as { status: BookStatus; cover_key: string | null; cover_mime: string | null; cover_tag: string | null } | undefined;
    if (!row || !row.cover_key) return null;
    if (!opts?.allowUnpublished && row.status !== 'published') return null;
    const data = await this.storage.get(row.cover_key);
    if (!data) return null;
    return { data, mime: row.cover_mime ?? 'image/jpeg', tag: row.cover_tag ?? '0' };
  }

  /* ============================== admin reads ============================== */

  private toVersionAdmin(row: VersionRow, currentVersionId: string | null): BookVersionAdmin {
    return {
      versionId: row.id,
      version: Number(row.version),
      originalFilename: row.original_filename,
      sourceFolder: row.source_folder,
      epubSha256: row.epub_sha256,
      epubSize: Number(row.epub_size),
      bundleSha256: row.bundle_sha256,
      bundleSize: row.bundle_size === null ? null : Number(row.bundle_size),
      hasCover: Boolean(row.cover_key),
      coverSource: row.cover_source,
      title: row.title,
      subtitle: row.subtitle,
      author: row.author,
      translator: row.translator,
      publisher: row.publisher,
      language: row.language,
      description: row.description,
      sourceMetadata: parseJson<SourceMetadata>(row.source_meta_json, {
        title: null, creators: [], contributors: [], publisher: null, languages: [], description: null,
        identifiers: [], date: null, source: null, rights: null, epubVersion: null, packageId: null,
      }),
      tocSummary: parseJson<TocSummary>(row.toc_summary_json, { totalEntries: 0, topLevel: [] }),
      warnings: parseJson<ParseWarning[]>(row.warnings_json, []),
      stats: parseJson<BookStats>(row.stats_json, {
        sectionCount: 0, tocEntries: 0, charCount: 0, wordCount: 0, imageCount: 0, warningCount: 0,
      }),
      createdAt: row.created_at,
      importedBy: row.imported_by,
      isCurrent: row.id === currentVersionId,
    };
  }

  getAdminBook(bookId: string): AdminBook | null {
    const book = this.db.prepare('SELECT * FROM books WHERE id = ?').get(bookId) as BookRow | undefined;
    if (!book) return null;
    const versionRows = this.db
      .prepare('SELECT * FROM book_versions WHERE book_id = ? ORDER BY version DESC')
      .all(bookId) as unknown as VersionRow[];
    const versions = versionRows.map((v) => this.toVersionAdmin(v, book.current_version_id));
    return {
      bookId: book.id,
      slug: book.slug,
      category: book.category,
      categoryLabel: categoryLabel(book.category),
      status: book.status,
      sourceFolder: book.source_folder,
      sortOrder: Number(book.sort_order),
      createdAt: book.created_at,
      updatedAt: book.updated_at,
      publishedAt: book.published_at,
      deletedAt: book.deleted_at,
      currentVersion: versions.find((v) => v.isCurrent) ?? versions[0] ?? null,
      versions,
    };
  }

  listAdminBooks(): AdminBookListResponse {
    const rows = this.db.prepare('SELECT id FROM books ORDER BY sort_order ASC, created_at ASC').all() as Array<{ id: string }>;
    const books: AdminBook[] = [];
    const counts: Record<string, number> = { draft: 0, published: 0, unpublished: 0, deleted: 0 };
    for (const row of rows) {
      const book = this.getAdminBook(row.id);
      if (!book) continue;
      books.push(book);
      counts[book.status] = (counts[book.status] ?? 0) + 1;
    }
    const state = this.getLibraryState();
    return { books, libraryVersion: state.libraryVersion, generatedAt: state.updatedAt, counts };
  }

  getPreview(bookId: string): AdminPreviewResponse | null {
    const book = this.getAdminBook(bookId);
    if (!book) return null;
    const content = this.getContent(bookId, { allowUnpublished: true });
    if (!content) return null;
    const bundle = parseJson<ContentBundle | null>(content.json, null);
    if (!bundle) return null;
    return { book, bundle };
  }

  /* ============================== admin mutations ============================== */

  updateMetadata(bookId: string, patch: MetadataPatch, actor: string): AdminBook {
    const book = this.db.prepare('SELECT * FROM books WHERE id = ?').get(bookId) as BookRow | undefined;
    if (!book) throw new LibraryError(404, 'not_found', 'நூல் காணப்படவில்லை.');
    if (book.status === 'deleted') throw new LibraryError(409, 'book_deleted', 'நீக்கப்பட்ட நூலைத் திருத்த முடியாது.');
    const version = this.db.prepare('SELECT * FROM book_versions WHERE id = ?').get(book.current_version_id ?? '') as VersionRow | undefined;
    if (!version) throw new LibraryError(409, 'no_version', 'நூலுக்கு பதிப்பு எதுவும் இல்லை.');

    const next = {
      title: version.title,
      subtitle: version.subtitle,
      author: version.author,
      translator: version.translator,
      publisher: version.publisher,
      description: version.description,
      language: version.language,
    };
    if (patch.title !== undefined) {
      const title = cleanOptionalText(patch.title, 300, 'தலைப்பு');
      if (!title) throw new LibraryError(400, 'invalid_field', 'தலைப்பு காலியாக இருக்கக் கூடாது.');
      next.title = title;
    }
    if (patch.subtitle !== undefined) next.subtitle = cleanOptionalText(patch.subtitle, 300, 'துணைத் தலைப்பு');
    if (patch.author !== undefined) next.author = cleanOptionalText(patch.author, 300, 'ஆசிரியர்');
    if (patch.translator !== undefined) next.translator = cleanOptionalText(patch.translator, 300, 'மொழிபெயர்ப்பாளர்');
    if (patch.publisher !== undefined) next.publisher = cleanOptionalText(patch.publisher, 200, 'வெளியீட்டாளர்');
    if (patch.description !== undefined) next.description = cleanOptionalText(patch.description, 6000, 'விளக்கம்');
    if (patch.language !== undefined) {
      const language = (patch.language ?? '').trim().toLowerCase();
      if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(language)) throw new LibraryError(400, 'invalid_field', 'மொழிக் குறியீடு தவறானது (எ.கா. ta).');
      next.language = language;
    }
    let nextCategory = book.category;
    if (patch.category !== undefined) {
      if (!CATEGORY_KEYS.includes(patch.category)) throw new LibraryError(400, 'invalid_field', 'தவறான பிரிவு.');
      nextCategory = patch.category;
    }

    const nowIso = this.now().toISOString();
    const changed: Record<string, { from: unknown; to: unknown }> = {};
    const fields: Array<keyof typeof next> = ['title', 'subtitle', 'author', 'translator', 'publisher', 'description', 'language'];
    for (const f of fields) {
      if (next[f] !== version[f]) changed[f] = { from: version[f], to: next[f] };
    }
    if (nextCategory !== book.category) changed.category = { from: book.category, to: nextCategory };
    if (Object.keys(changed).length === 0) return this.getAdminBook(bookId) as AdminBook;

    withTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE book_versions SET title = ?, subtitle = ?, author = ?, translator = ?, publisher = ?, language = ?, description = ?
           WHERE id = ?`,
        )
        .run(next.title, next.subtitle, next.author, next.translator, next.publisher, next.language, next.description, version.id);
      this.db.prepare('UPDATE books SET category = ?, updated_at = ? WHERE id = ?').run(nextCategory, nowIso, bookId);
      if (book.status === 'published') this.bumpLibraryVersion();
      this.audit(actor, 'metadata.update', bookId, { changes: changed });
    });
    return this.getAdminBook(bookId) as AdminBook;
  }

  publish(bookId: string, actor: string): AdminBook {
    const book = this.db.prepare('SELECT * FROM books WHERE id = ?').get(bookId) as BookRow | undefined;
    if (!book) throw new LibraryError(404, 'not_found', 'நூல் காணப்படவில்லை.');
    if (book.status === 'deleted') throw new LibraryError(409, 'book_deleted', 'நீக்கப்பட்ட நூலை வெளியிட முடியாது.');
    const version = this.db.prepare('SELECT * FROM book_versions WHERE id = ?').get(book.current_version_id ?? '') as VersionRow | undefined;
    if (!version || !version.bundle_json || !version.bundle_sha256) {
      throw new LibraryError(409, 'no_content', 'வெளியிடக்கூடிய உள்ளடக்கம் இல்லை.');
    }
    if (book.status === 'published') return this.getAdminBook(bookId) as AdminBook;
    const nowIso = this.now().toISOString();
    withTransaction(this.db, () => {
      this.db
        .prepare("UPDATE books SET status = 'published', published_at = ?, updated_at = ? WHERE id = ?")
        .run(nowIso, nowIso, bookId);
      this.bumpLibraryVersion();
      this.audit(actor, 'book.publish', bookId, { version: version.version, title: version.title });
    });
    return this.getAdminBook(bookId) as AdminBook;
  }

  unpublish(bookId: string, actor: string): AdminBook {
    const book = this.db.prepare('SELECT * FROM books WHERE id = ?').get(bookId) as BookRow | undefined;
    if (!book) throw new LibraryError(404, 'not_found', 'நூல் காணப்படவில்லை.');
    if (book.status !== 'published') throw new LibraryError(409, 'not_published', 'இந்த நூல் தற்போது வெளியிடப்பட்ட நிலையில் இல்லை.');
    const nowIso = this.now().toISOString();
    withTransaction(this.db, () => {
      this.db.prepare("UPDATE books SET status = 'unpublished', updated_at = ? WHERE id = ?").run(nowIso, bookId);
      this.bumpLibraryVersion();
      this.audit(actor, 'book.unpublish', bookId, { version: book.current_version_id });
    });
    return this.getAdminBook(bookId) as AdminBook;
  }

  /**
   * Remove a book from the catalogue. This is a soft delete: the catalogue entry is hidden and
   * unpublished, while every master EPUB, bundle and cover stays in private storage.
   */
  deleteFromCatalogue(bookId: string, actor: string): AdminBook {
    const book = this.db.prepare('SELECT * FROM books WHERE id = ?').get(bookId) as BookRow | undefined;
    if (!book) throw new LibraryError(404, 'not_found', 'நூல் காணப்படவில்லை.');
    if (book.status === 'deleted') return this.getAdminBook(bookId) as AdminBook;
    const wasPublished = book.status === 'published';
    const nowIso = this.now().toISOString();
    const versions = this.db.prepare('SELECT COUNT(*) AS c FROM book_versions WHERE book_id = ?').get(bookId) as { c: number };
    withTransaction(this.db, () => {
      this.db.prepare("UPDATE books SET status = 'deleted', deleted_at = ?, updated_at = ? WHERE id = ?").run(nowIso, nowIso, bookId);
      if (wasPublished) this.bumpLibraryVersion();
      this.audit(actor, 'book.delete', bookId, { masterRetained: true, versions: Number(versions.c), wasPublished });
    });
    return this.getAdminBook(bookId) as AdminBook;
  }

  async setCover(bookId: string, data: Buffer, mime: string, actor: string): Promise<AdminBook> {
    const book = this.db.prepare('SELECT * FROM books WHERE id = ?').get(bookId) as BookRow | undefined;
    if (!book) throw new LibraryError(404, 'not_found', 'நூல் காணப்படவில்லை.');
    if (book.status === 'deleted') throw new LibraryError(409, 'book_deleted', 'நீக்கப்பட்ட நூலின் அட்டையை மாற்ற முடியாது.');
    if (!data.length) throw new LibraryError(400, 'empty_file', 'அட்டைக் கோப்பு காலியாக உள்ளது.');
    if (data.length > this.config.maxCoverBytes) throw new LibraryError(400, 'file_too_large', 'அட்டைப் படம் அளவு வரம்பை மீறுகிறது.');
    const version = this.db.prepare('SELECT * FROM book_versions WHERE id = ?').get(book.current_version_id ?? '') as VersionRow | undefined;
    if (!version) throw new LibraryError(409, 'no_version', 'நூலுக்கு பதிப்பு எதுவும் இல்லை.');

    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const newKey = `books/${bookId}/v${version.version}/cover-admin-${sha256Hex(data).slice(0, 8)}.${ext}`;
    await this.storage.put(newKey, data, mime);
    const tag = sha256Hex(data).slice(0, 12);
    const nowIso = this.now().toISOString();
    const oldKey = version.cover_key;
    withTransaction(this.db, () => {
      this.db
        .prepare('UPDATE book_versions SET cover_key = ?, cover_mime = ?, cover_tag = ?, cover_source = ? WHERE id = ?')
        .run(newKey, mime, tag, 'admin', version.id);
      this.db.prepare('UPDATE books SET updated_at = ? WHERE id = ?').run(nowIso, bookId);
      if (book.status === 'published') this.bumpLibraryVersion();
      this.audit(actor, 'cover.update', bookId, { version: version.version, mime, bytes: data.length });
    });
    if (oldKey && oldKey !== newKey && oldKey.startsWith(`books/${bookId}/`)) {
      await this.storage.delete(oldKey).catch(() => undefined);
    }
    return this.getAdminBook(bookId) as AdminBook;
  }

  /* ============================== search ============================== */

  private static escapeLike(term: string): string {
    return term.replace(/[\\%_]/g, (m) => `\\${m}`);
  }

  searchPublished(query: string, limit = 60): SearchResponse {
    const clean = collapseWhitespace(query);
    const terms = clean.split(' ').filter(Boolean).slice(0, 5);
    const max = Math.max(1, Math.min(100, limit));
    if (terms.length === 0) return { query: clean, results: [], total: 0, truncated: false };

    const results: SearchResult[] = [];
    const seen = new Set<string>();

    // 1) Title / author / publisher matches come first and point at the first readable section.
    const titleClauses = terms.map(() => `(v.title LIKE ? ESCAPE '\\' OR v.author LIKE ? ESCAPE '\\' OR v.publisher LIKE ? ESCAPE '\\')`).join(' AND ');
    const titleParams: string[] = [];
    for (const t of terms) {
      const like = `%${LibraryService.escapeLike(t)}%`;
      titleParams.push(like, like, like);
    }
    const titleRows = this.db
      .prepare(
        `SELECT b.id AS bookId, v.id AS versionId, v.title AS bookTitle, v.version AS version, v.bundle_sha256 AS checksum
         FROM books b JOIN book_versions v ON v.id = b.current_version_id
         WHERE b.status = 'published' AND ${titleClauses}
         ORDER BY b.sort_order ASC LIMIT 30`,
      )
      .all(...titleParams) as Array<{ bookId: string; versionId: string; bookTitle: string; version: number; checksum: string }>;
    const firstSectionStmt = this.db.prepare(
      "SELECT section_id AS sectionId, section_title AS sectionTitle, text FROM section_texts WHERE version_id = ? AND length(text) > 20 ORDER BY rowid ASC LIMIT 1",
    );
    for (const row of titleRows) {
      const first = firstSectionStmt.get(row.versionId) as { sectionId: string; sectionTitle: string | null; text: string } | undefined;
      if (!first) continue;
      const key = `${row.bookId}|${first.sectionId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({
        bookId: row.bookId,
        bookTitle: row.bookTitle,
        sectionId: first.sectionId,
        sectionTitle: first.sectionTitle,
        snippet: buildSnippet(first.text, clean),
        version: Number(row.version),
        checksum: row.checksum,
      });
    }

    // 2) Full-text matches across all sections of published books.
    const textClauses = terms.map(() => `st.text LIKE ? ESCAPE '\\'`).join(' AND ');
    const textParams = terms.map((t) => `%${LibraryService.escapeLike(t)}%`);
    const TEXT_SCAN_LIMIT = 500;
    const textRows = this.db
      .prepare(
        `SELECT st.book_id AS bookId, st.section_id AS sectionId, st.section_title AS sectionTitle, st.text AS text,
                v.title AS bookTitle, v.version AS version, v.bundle_sha256 AS checksum
         FROM section_texts st
         JOIN book_versions v ON v.id = st.version_id
         JOIN books b ON b.id = st.book_id AND b.current_version_id = st.version_id
         WHERE b.status = 'published' AND ${textClauses}
         ORDER BY b.sort_order ASC, v.title ASC, st.rowid ASC
         LIMIT ${TEXT_SCAN_LIMIT + 1}`,
      )
      .all(...textParams) as Array<{
      bookId: string;
      sectionId: string;
      sectionTitle: string | null;
      text: string;
      bookTitle: string;
      version: number;
      checksum: string;
    }>;
    const truncatedText = textRows.length > TEXT_SCAN_LIMIT;
    let total = 0;
    for (const row of textRows.slice(0, TEXT_SCAN_LIMIT)) {
      total += 1;
      if (results.length >= max) continue;
      const key = `${row.bookId}|${row.sectionId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({
        bookId: row.bookId,
        bookTitle: row.bookTitle,
        sectionId: row.sectionId,
        sectionTitle: row.sectionTitle,
        snippet: buildSnippet(row.text, clean),
        version: Number(row.version),
        checksum: row.checksum,
      });
    }
    return { query: clean, results, total: Math.max(total, results.length), truncated: truncatedText || total > results.length };
  }
}

export function isBookStatus(value: string): value is BookStatus {
  return value === 'draft' || value === 'published' || value === 'unpublished' || value === 'deleted';
}
