import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  CATEGORY_ID_PREFIX,
  CATEGORY_LABELS,
  SOURCE_FOLDER_CATEGORY,
  categoryLabel,
} from '../../shared/constants';
import { formatBytes } from '../../shared/format';
import { EpubInvalidError, parseEpub, summarizeToc } from '../epub/parse';

export interface ScanBookEntry {
  bookId: string;
  category: string;
  categoryLabel: string;
  /** Normalised source folder key, e.g. "bg-book". */
  sourceFolder: string;
  /** Original folder name as found on disk (display only, never a path). */
  originalFolder: string;
  originalFilename: string;
  /** Path relative to the source root, for the inventory doc. */
  originalRelativePath: string;
  /** Path relative to the staging dir where the valid EPUB copy is written. */
  stagingPath: string;
  sha256: string;
  sizeBytes: number;
  title: string | null;
  author: string | null;
  publisher: string | null;
  languages: string[];
  sections: number;
  tocEntries: number;
  topLevelToc: string[];
  warnings: number;
  warningCodes: string[];
  warningMessages: string[];
}

export interface ScanSkippedEntry {
  originalFolder: string;
  originalFilename: string;
  originalRelativePath: string;
  sizeBytes: number | null;
  reason: string;
  detail?: string;
  duplicateOfBookId?: string;
  duplicateOfRelativePath?: string;
  errors?: string[];
}

export interface ScanFolderSummary {
  originalFolder: string;
  sourceFolder: string;
  category: string;
  epubFiles: number;
  accepted: number;
  duplicates: number;
  invalid: number;
  ignored: number;
  acceptedBytes: number;
}

export interface ScanSummary {
  folders: ScanFolderSummary[];
  epubFiles: number;
  acceptedCount: number;
  acceptedBytes: number;
  duplicateCount: number;
  invalidCount: number;
  ignoredCount: number;
  totalKnownBytes: number;
}

export interface ScanResult {
  schemaVersion: 1;
  generatedAt: string;
  /** Relative label for the source collection (never an absolute local path). */
  sourceLabel: string;
  summary: ScanSummary;
  books: ScanBookEntry[];
  duplicates: ScanSkippedEntry[];
  invalid: ScanSkippedEntry[];
  ignored: ScanSkippedEntry[];
}

export interface ScanOptions {
  sourceDir: string;
  stagingDir?: string;
  /** Copy valid EPUB files into staging when true (defaults to true when stagingDir is given). */
  copy?: boolean;
  maxEpubBytes?: number;
  sourceLabel?: string;
  now?: Date;
}

export function normalizeFolderKey(folder: string): string {
  return folder
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Resolve a source folder name to { folderKey, category }. Unknown folders go to category "other". */
export function resolveSourceFolder(folder: string): { sourceFolder: string; category: string } {
  const key = normalizeFolderKey(folder);
  const known = SOURCE_FOLDER_CATEGORY[key];
  if (known) return { sourceFolder: key, category: known };
  // Common aliases in case the collection is re-organised later.
  const aliases: Record<string, string> = {
    bg: 'bhagavad-gita',
    'bhagavad-gita': 'bhagavad-gita',
    'bhagavad-gita-book': 'bhagavad-gita',
    sb: 'srimad-bhagavatam',
    'srimad-bhagavatam': 'srimad-bhagavatam',
    'srimad-bhagavatam-book': 'srimad-bhagavatam',
    'small-book': 'small-books',
    smallbooks: 'small-books',
    'small-books': 'small-books',
  };
  if (aliases[key]) return { sourceFolder: key, category: aliases[key] };
  return { sourceFolder: 'other', category: 'other' };
}

export function leadingNumberAndNameSort(a: string, b: string): number {
  const na = /^(\d+)/.exec(a.trim());
  const nb = /^(\d+)/.exec(b.trim());
  const va = na ? Number(na[1]) : Number.POSITIVE_INFINITY;
  const vb = nb ? Number(nb[1]) : Number.POSITIVE_INFINITY;
  if (va !== vb) return va - vb;
  return a < b ? -1 : a > b ? 1 : 0;
}

function sha256Hex(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function sanitizeSlugPart(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function isIgnoredFilename(name: string): string | null {
  if (name.startsWith('.')) return 'hidden_file';
  const lower = name.toLowerCase();
  if (lower === 'thumbs.db' || lower === 'desktop.ini') return 'system_file';
  return null;
}

/**
 * Read-only scan of the local EPUB collection. Valid EPUBs are parsed (nothing is published),
 * checksummed, assigned stable book IDs and optionally copied to a private staging directory.
 * The source collection is never modified or deleted.
 */
export async function scanSourceDir(options: ScanOptions): Promise<ScanResult> {
  const sourceDir = path.resolve(options.sourceDir);
  const stagingDir = options.stagingDir ? path.resolve(options.stagingDir) : null;
  const copy = options.copy ?? Boolean(stagingDir);
  const maxEpubBytes = options.maxEpubBytes ?? 60 * 1024 * 1024;
  const sourceLabel =
    options.sourceLabel ?? options.sourceDir.replace(/\\/g, '/').replace(/\/+$/, '') ?? '.';
  const now = options.now ?? new Date();

  if (copy && stagingDir) {
    // staging/books is a generated cache of valid seeds; refresh it so stale copies never linger.
    await rm(path.join(stagingDir, 'books'), { recursive: true, force: true });
  }

  const rootEntries = await readdir(sourceDir, { withFileTypes: true });
  interface FolderInput {
    originalFolder: string;
    sourceFolder: string;
    category: string;
    dirAbs: string | null;
    files: string[];
  }
  const folders: FolderInput[] = [];
  const rootFiles: string[] = [];

  for (const entry of rootEntries) {
    if (entry.isDirectory()) {
      const resolved = resolveSourceFolder(entry.name);
      folders.push({
        originalFolder: entry.name,
        sourceFolder: resolved.sourceFolder,
        category: resolved.category,
        dirAbs: path.join(sourceDir, entry.name),
        files: [],
      });
    } else if (entry.isFile()) {
      rootFiles.push(entry.name);
    }
  }
  folders.sort((a, b) => (a.originalFolder < b.originalFolder ? -1 : a.originalFolder > b.originalFolder ? 1 : 0));
  if (rootFiles.length > 0) {
    folders.push({
      originalFolder: '(root)',
      sourceFolder: 'other',
      category: 'other',
      dirAbs: null,
      files: rootFiles.sort(leadingNumberAndNameSort),
    });
  }

  const summaryFolders = new Map<string, ScanFolderSummary>();
  for (const folder of folders) {
    summaryFolders.set(folder.originalFolder, {
      originalFolder: folder.originalFolder,
      sourceFolder: folder.sourceFolder,
      category: folder.category,
      epubFiles: 0,
      accepted: 0,
      duplicates: 0,
      invalid: 0,
      ignored: 0,
      acceptedBytes: 0,
    });
  }

  const books: ScanBookEntry[] = [];
  const duplicates: ScanSkippedEntry[] = [];
  const invalid: ScanSkippedEntry[] = [];
  const ignored: ScanSkippedEntry[] = [];
  const usedIds = new Set<string>();
  const seenHashes = new Map<string, { bookId: string | null; relativePath: string }>();

  for (const folder of folders) {
    const folderSummary = summaryFolders.get(folder.originalFolder)!;
    let fileNames: string[];
    try {
      if (folder.dirAbs) {
        const entries = await readdir(folder.dirAbs, { withFileTypes: true });
        fileNames = entries.filter((e) => e.isFile()).map((e) => e.name);
      } else {
        fileNames = folder.files;
      }
    } catch (err) {
      ignored.push({
        originalFolder: folder.originalFolder,
        originalFilename: '',
        originalRelativePath: folder.originalFolder,
        sizeBytes: null,
        reason: 'unreadable_folder',
        detail: (err as Error).message,
      });
      folderSummary.ignored += 1;
      continue;
    }
    fileNames.sort(leadingNumberAndNameSort);

    for (const filename of fileNames) {
      const absPath = folder.dirAbs ? path.join(folder.dirAbs, filename) : path.join(sourceDir, filename);
      const relativePath = folder.dirAbs ? `${folder.originalFolder}/${filename}` : filename;
      const skippedBase = {
        originalFolder: folder.originalFolder,
        originalFilename: filename,
        originalRelativePath: relativePath,
      };

      let fileSize: number;
      try {
        const st = await stat(absPath);
        fileSize = st.size;
      } catch (err) {
        invalid.push({ ...skippedBase, sizeBytes: null, reason: 'stat_failed', detail: (err as Error).message });
        folderSummary.invalid += 1;
        continue;
      }

      const ignoredReason = isIgnoredFilename(filename);
      if (ignoredReason) {
        ignored.push({ ...skippedBase, sizeBytes: fileSize, reason: ignoredReason });
        folderSummary.ignored += 1;
        continue;
      }

      const lower = filename.toLowerCase();
      if (!lower.endsWith('.epub')) {
        const isPdf = lower.endsWith('.pdf');
        ignored.push({
          ...skippedBase,
          sizeBytes: fileSize,
          reason: isPdf ? 'pdf_not_accepted' : 'non_epub',
          detail: isPdf ? 'PDF files are not accepted; only EPUB files are imported.' : 'Only .epub files are imported.',
        });
        folderSummary.ignored += 1;
        continue;
      }

      folderSummary.epubFiles += 1;
      let buffer: Buffer;
      try {
        buffer = await readFile(absPath);
      } catch (err) {
        invalid.push({ ...skippedBase, sizeBytes: fileSize, reason: 'unreadable_file', detail: (err as Error).message });
        folderSummary.invalid += 1;
        continue;
      }
      const sha = sha256Hex(buffer);

      if (buffer.length > maxEpubBytes) {
        invalid.push({
          ...skippedBase,
          sizeBytes: fileSize,
          reason: 'file_too_large',
          detail: `EPUB is ${formatBytes(buffer.length)}; per-file limit is ${formatBytes(maxEpubBytes)}.`,
        });
        folderSummary.invalid += 1;
        seenHashes.set(sha, { bookId: null, relativePath });
        continue;
      }

      const existing = seenHashes.get(sha);
      if (existing) {
        duplicates.push({
          ...skippedBase,
          sizeBytes: fileSize,
          reason: 'duplicate_content',
          detail: existing.bookId
            ? `Same content as "${existing.bookId}" (${existing.relativePath}).`
            : `Same content as an earlier invalid/unimported file (${existing.relativePath}).`,
          ...(existing.bookId ? { duplicateOfBookId: existing.bookId } : {}),
          duplicateOfRelativePath: existing.relativePath,
        });
        folderSummary.duplicates += 1;
        continue;
      }

      let parsed;
      try {
        parsed = await parseEpub(buffer);
      } catch (err) {
        seenHashes.set(sha, { bookId: null, relativePath });
        if (err instanceof EpubInvalidError) {
          invalid.push({
            ...skippedBase,
            sizeBytes: fileSize,
            reason: 'invalid_epub',
            detail: err.errors.join(' '),
            errors: err.errors,
          });
        } else {
          invalid.push({
            ...skippedBase,
            sizeBytes: fileSize,
            reason: 'parse_error',
            detail: (err as Error).message,
          });
        }
        folderSummary.invalid += 1;
        continue;
      }

      const prefix = CATEGORY_ID_PREFIX[folder.category] ?? 'bk';
      const numMatch = /^(\d+)/.exec(filename.trim());
      const baseId = numMatch
        ? `${prefix}-${Number(numMatch[1])}`
        : `${prefix}-${sanitizeSlugPart(filename.replace(/\.epub$/i, '').slice(0, 12)) || sha.slice(0, 8)}`;
      let bookId = baseId;
      let suffix = 2;
      while (usedIds.has(bookId) || !/^[a-z0-9][a-z0-9-]{1,48}$/.test(bookId)) {
        bookId = `${baseId.replace(/-+$/g, '').slice(0, 44)}-${suffix}`;
        suffix += 1;
      }
      usedIds.add(bookId);
      seenHashes.set(sha, { bookId, relativePath });

      const stagingPath = `books/${folder.sourceFolder}/${bookId}__${sha.slice(0, 12)}.epub`;
      if (copy && stagingDir) {
        const target = path.resolve(stagingDir, ...stagingPath.split('/'));
        const rootWithSep = stagingDir.endsWith(path.sep) ? stagingDir : stagingDir + path.sep;
        if (!target.startsWith(rootWithSep)) {
          throw new Error(`Refusing to copy outside staging directory: ${stagingPath}`);
        }
        await mkdir(path.dirname(target), { recursive: true });
        await copyFile(absPath, target);
      }

      const tocSummary = summarizeToc(parsed.toc, 8);
      const warningCodes = Array.from(new Set(parsed.warnings.map((w) => w.code)));
      const warningMessages = parsed.warnings.slice(0, 6).map((w) => `${w.code}: ${w.message}`);
      const entry: ScanBookEntry = {
        bookId,
        category: folder.category,
        categoryLabel: categoryLabel(folder.category),
        sourceFolder: folder.sourceFolder,
        originalFolder: folder.originalFolder,
        originalFilename: filename,
        originalRelativePath: relativePath,
        stagingPath,
        sha256: sha,
        sizeBytes: buffer.length,
        title: parsed.effective.title || null,
        author: parsed.effective.author,
        publisher: parsed.effective.publisher,
        languages: parsed.metadata.languages,
        sections: parsed.stats.sectionCount,
        tocEntries: tocSummary.totalEntries,
        topLevelToc: tocSummary.topLevel,
        warnings: parsed.warnings.length,
        warningCodes,
        warningMessages,
      };
      books.push(entry);
      folderSummary.accepted += 1;
      folderSummary.acceptedBytes += buffer.length;
    }
  }

  // Stable catalogue ordering: known categories in canonical order, then unknown categories.
  const categoryOrder = Object.keys(CATEGORY_LABELS);
  books.sort((a, b) => {
    const ca = categoryOrder.indexOf(a.category);
    const cb = categoryOrder.indexOf(b.category);
    if (ca !== cb) return (ca < 0 ? 99 : ca) - (cb < 0 ? 99 : cb);
    const page = leadingNumberAndNameSort(a.originalFilename, b.originalFilename);
    if (page !== 0) return page;
    return a.bookId < b.bookId ? -1 : a.bookId > b.bookId ? 1 : 0;
  });

  const folderSummaries = Array.from(summaryFolders.values());
  const epubFiles = folderSummaries.reduce((s, f) => s + f.epubFiles, 0);
  const acceptedBytes = books.reduce((s, b) => s + b.sizeBytes, 0);
  const totalKnownBytes =
    acceptedBytes +
    duplicates.reduce((s, e) => s + (e.sizeBytes ?? 0), 0) +
    invalid.reduce((s, e) => s + (e.sizeBytes ?? 0), 0) +
    ignored.reduce((s, e) => s + (e.sizeBytes ?? 0), 0);

  return {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    sourceLabel,
    summary: {
      folders: folderSummaries,
      epubFiles,
      acceptedCount: books.length,
      acceptedBytes,
      duplicateCount: duplicates.length,
      invalidCount: invalid.length,
      ignoredCount: ignored.length,
      totalKnownBytes,
    },
    books,
    duplicates,
    invalid,
    ignored,
  };
}

function mdEscape(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/** Render docs/EPUB_INVENTORY.md. Contains no absolute local paths and no book text. */
export function renderInventoryMarkdown(result: ScanResult): string {
  const s = result.summary;
  const lines: string[] = [];
  lines.push('# EPUB Inventory');
  lines.push('');
  lines.push('> Generated by `npm run scan` (`scripts/scan-books.ts`). Do not edit by hand.');
  lines.push(`> Generated at: ${result.generatedAt}`);
  lines.push(`> Source label: \`${result.sourceLabel}\` (read-only; the source collection is never modified)`);
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push(`- EPUB files scanned: **${s.epubFiles}**`);
  lines.push(`- Valid EPUBs accepted for staging: **${s.acceptedCount}** (${formatBytes(s.acceptedBytes)})`);
  lines.push(`- Duplicate-content EPUBs skipped: **${s.duplicateCount}**`);
  lines.push(`- Invalid/rejected EPUBs: **${s.invalidCount}**`);
  lines.push(`- Ignored non-EPUB / hidden files: **${s.ignoredCount}**`);
  lines.push(
    `- PDFs accepted: **0** — only EPUB files are ever imported. Any PDFs/non-EPUB files found are listed under "Ignored files".`,
  );
  lines.push('');
  lines.push('Scanning only stages valid EPUBs privately for import; it does **not** publish books. Imported books start as `draft`.');
  lines.push('');
  lines.push('### Source folders');
  lines.push('');
  lines.push('| Source folder | Category | Source key | EPUB files | Accepted | Duplicates | Invalid | Ignored | Accepted size |');
  lines.push('| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const f of s.folders) {
    lines.push(
      `| ${mdEscape(f.originalFolder)} | ${mdEscape(categoryLabel(f.category))} (\`${f.category}\`) | \`${f.sourceFolder}\` | ${f.epubFiles} | ${f.accepted} | ${f.duplicates} | ${f.invalid} | ${f.ignored} | ${formatBytes(f.acceptedBytes)} |`,
    );
  }
  lines.push('');
  lines.push('## Accepted EPUBs');
  lines.push('');
  if (result.books.length === 0) {
    lines.push('_No valid EPUB files were found._');
  } else {
    lines.push('| # | Book ID | Category | Source folder | Original filename | Title (source metadata) | Author (source metadata) | Size | Sections | TOC entries | Warnings | SHA-256 |');
    lines.push('| ---: | --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |');
    result.books.forEach((b, i) => {
      lines.push(
        `| ${i + 1} | \`${b.bookId}\` | ${mdEscape(b.categoryLabel)} | ${mdEscape(b.originalFolder)} | ${mdEscape(b.originalFilename)} | ${mdEscape(b.title ?? '—')} | ${mdEscape(b.author ?? '— (not set in source)')} | ${formatBytes(b.sizeBytes)} | ${b.sections} | ${b.tocEntries} | ${b.warnings} | \`${b.sha256}\` |`,
      );
    });
    lines.push('');
    lines.push('### Books with parser warnings');
    lines.push('');
    const warned = result.books.filter((b) => b.warnings > 0);
    if (warned.length === 0) {
      lines.push('_None._');
    } else {
      for (const b of warned) {
        lines.push(`- \`${b.bookId}\` — ${mdEscape(b.title ?? b.originalFilename)} (${b.warnings} warning(s), codes: ${b.warningCodes.join(', ')})`);
        for (const msg of b.warningMessages) lines.push(`  - ${mdEscape(msg)}`);
      }
    }
  }
  lines.push('');
  lines.push('## Duplicate-content EPUBs (skipped)');
  lines.push('');
  if (result.duplicates.length === 0) {
    lines.push('_None._');
  } else {
    lines.push('| Source folder | Original filename | Size | Duplicate of | Detail |');
    lines.push('| --- | --- | ---: | --- | --- |');
    for (const d of result.duplicates) {
      lines.push(
        `| ${mdEscape(d.originalFolder)} | ${mdEscape(d.originalFilename)} | ${d.sizeBytes === null ? '—' : formatBytes(d.sizeBytes)} | ${mdEscape(d.duplicateOfBookId ?? d.duplicateOfRelativePath ?? '—')} | ${mdEscape(d.detail ?? '')} |`,
      );
    }
  }
  lines.push('');
  lines.push('## Invalid / rejected EPUBs (not staged)');
  lines.push('');
  if (result.invalid.length === 0) {
    lines.push('_None._');
  } else {
    lines.push('| Source folder | Original filename | Size | Reason | Detail |');
    lines.push('| --- | --- | ---: | --- | --- |');
    for (const d of result.invalid) {
      lines.push(
        `| ${mdEscape(d.originalFolder)} | ${mdEscape(d.originalFilename)} | ${d.sizeBytes === null ? '—' : formatBytes(d.sizeBytes)} | ${mdEscape(d.reason)} | ${mdEscape(d.detail ?? '')} |`,
      );
    }
  }
  lines.push('');
  lines.push('## Ignored files (not EPUB)');
  lines.push('');
  if (result.ignored.length === 0) {
    lines.push('_None._');
  } else {
    lines.push('| Folder | File | Size | Reason | Detail |');
    lines.push('| --- | --- | ---: | --- | --- |');
    for (const d of result.ignored) {
      lines.push(
        `| ${mdEscape(d.originalFolder)} | ${mdEscape(d.originalFilename)} | ${d.sizeBytes === null ? '—' : formatBytes(d.sizeBytes)} | ${mdEscape(d.reason)} | ${mdEscape(d.detail ?? '')} |`,
      );
    }
  }
  lines.push('');
  lines.push('## Storage & privacy notes');
  lines.push('');
  lines.push('- Source EPUBs stay in the original read-only collection; the scan and import never modify or delete them.');
  lines.push('- Valid EPUB copies are written only under `staging/books/` (gitignored, private to this computer).');
  lines.push('- Downloaded/imported masters live under `storage/` (local private storage adapter) and metadata lives in `data/vedabase.sqlite`; both are gitignored.');
  lines.push('- No EPUB files, book text or database files are committed to Git by this project.');
  lines.push('- Book IDs are stable: category prefix (`bg`, `sb`, `sm`, `bk`) + leading number from the source filename (collision suffix added only if needed).');
  lines.push('- Metadata above is copied from each EPUB as-is. Placeholder authors such as `[Author name here]` are reported as warnings and are not displayed as real authors; an administrator can supply corrected metadata in the admin panel (audited).');
  lines.push('- Language, title, creator, publisher and other missing fields are never invented; missing values stay absent and are flagged.');
  lines.push('');
  return lines.join('\n');
}
