/**
 * Shared data contracts used by the server, the web client and the tests.
 * Nothing in this file may depend on Node.js or browser globals.
 */

export type BookStatus = 'draft' | 'published' | 'unpublished' | 'deleted';

export interface TocNode {
  /** Stable id inside the book's table of contents (derived from source order). */
  id: string;
  label: string;
  /** Section (spine document) this entry points at, when resolvable. */
  sectionId?: string;
  /** Element id inside the target section, when the source TOC provides one. */
  fragment?: string;
  /** Reading unit this entry opens (a whole section, a fragment, or a single verse/text). */
  unitId?: string;
  children: TocNode[];
}

/**
 * A single reading page: a contiguous slice of sanitised source HTML (possibly spanning
 * several source files) that starts at a TOC target, heading anchor or standalone verse/text marker.
 */
export interface ReadingUnit {
  /** Stable id within the book version; equals the source section id when a whole section forms the unit. */
  id: string;
  /** Zero-based order in the reading sequence. */
  index: number;
  /** Source section in which this unit begins. */
  sectionId: string;
  /** Every source section whose content appears in this unit (in reading order). */
  sectionIds: string[];
  /** Original EPUB archive path of the section in which this unit begins. */
  sourceHref: string;
  /** Exact verse/text label from the source (e.g. "பதம் 1") when the unit starts at a marker. */
  label?: string;
  /** Sanitised HTML slice(s), safe to inject into the reader. */
  html: string;
  /** Plain-text length of the unit. */
  charCount: number;
}

export interface Section {
  /** Stable id for the section within a book version (derived from the EPUB spine item id). */
  id: string;
  /** Zero-based order in the reading sequence. */
  index: number;
  /** Original path inside the EPUB archive (never a local filesystem path). */
  sourceHref: string;
  /** First heading found in the source document, if any. Never synthesised. */
  title?: string;
  headings: string[];
  /** Sanitised HTML, safe to inject into the reader. */
  html: string;
  /** Plain text extracted from the sanitised HTML (for search, snippets and character counts). */
  text: string;
  charCount: number;
  imageCount: number;
}

export interface EffectiveMetadata {
  title: string;
  subtitle: string | null;
  author: string | null;
  translator: string | null;
  publisher: string | null;
  language: string;
  description: string | null;
}

export interface Contributor {
  name: string;
  role: string | null;
}

export interface SourceMetadata {
  title: string | null;
  creators: string[];
  contributors: Contributor[];
  publisher: string | null;
  languages: string[];
  description: string | null;
  identifiers: string[];
  date: string | null;
  source: string | null;
  rights: string | null;
  epubVersion: string | null;
  packageId: string | null;
}

export interface ParseWarning {
  code: string;
  message: string;
  sectionId?: string;
  detail?: string;
}

export interface BookStats {
  sectionCount: number;
  tocEntries: number;
  charCount: number;
  wordCount: number;
  imageCount: number;
  warningCount: number;
}

/** Offline content bundle downloaded by the client. It never contains filesystem paths. */
export interface ContentBundle {
  schemaVersion: 1;
  bookId: string;
  version: number;
  generatedAt: string;
  metadata: EffectiveMetadata;
  toc: TocNode[];
  sections: Section[];
  /** Reading pages in order (derived from the source TOC and verse markers). */
  units: ReadingUnit[];
}

/** Public table of contents for a published book (labels and section targets only). */
export interface BookToc {
  bookId: string;
  version: number;
  checksum: string;
  toc: TocNode[];
}

export interface TocSummary {
  totalEntries: number;
  topLevel: string[];
}

/** Public manifest entry. Only published books are ever included. */
export interface BookManifest {
  bookId: string;
  slug: string;
  title: string;
  subtitle: string | null;
  author: string | null;
  translator: string | null;
  publisher: string | null;
  category: string;
  categoryLabel: string;
  description: string | null;
  language: string;
  coverUrl: string | null;
  /** Lightweight WebP thumbnail for cards (static export only). */
  thumbUrl?: string | null;
  downloadUrl: string;
  /** Size in bytes of the offline content bundle. */
  fileSize: number;
  /** SHA-256 of the original EPUB (for provenance). */
  epubSha256: string;
  /** SHA-256 of the exact content bundle served by downloadUrl; verified by clients. */
  checksum: string;
  version: number;
  status: 'published';
  tocSummary: TocSummary;
  stats: BookStats;
  sourceMetadata: SourceMetadata;
  publishedAt: string | null;
  updatedAt: string;
  /** When set, this book is a volume inside a collection and should not appear as a top-level library card. */
  collectionId?: string;
  /** 1-based display order inside its collection. */
  collectionOrder?: number;
  /** Short label shown on the collection page (falls back to title). */
  volumeLabel?: string;
}

/** A parent collection that groups several real book volumes (e.g. all Śrīmad-Bhāgavatam cantos). */
export interface CollectionManifest {
  collectionId: string;
  title: string;
  subtitle: string | null;
  author: string | null;
  category: string;
  categoryLabel: string;
  coverUrl: string | null;
  /** Lightweight WebP thumbnail for cards (static export only). */
  thumbUrl?: string | null;
  description: string | null;
  volumeCount: number;
  /** Ordered child volumes; each is a real published book with its own content bundle. */
  volumes: BookManifest[];
}

export interface CategoryInfo {
  key: string;
  label: string;
  count: number;
}

export interface Catalogue {
  schemaVersion: 1;
  libraryVersion: number;
  generatedAt: string;
  categories: CategoryInfo[];
  books: BookManifest[];
  /** Parent collections whose volumes are hidden from top-level book cards. */
  collections: CollectionManifest[];
}

export interface SearchResult {
  bookId: string;
  bookTitle: string;
  sectionId: string;
  sectionTitle: string | null;
  snippet: string;
  version: number;
  checksum: string;
}

export interface SearchResponse {
  query: string;
  results: SearchResult[];
  total: number;
  truncated: boolean;
}

/* ----------------------------- Admin DTOs ----------------------------- */

export interface BookVersionAdmin {
  versionId: string;
  version: number;
  originalFilename: string;
  sourceFolder: string | null;
  epubSha256: string;
  epubSize: number;
  bundleSha256: string | null;
  bundleSize: number | null;
  hasCover: boolean;
  coverSource: string | null;
  title: string;
  subtitle: string | null;
  author: string | null;
  translator: string | null;
  publisher: string | null;
  language: string;
  description: string | null;
  sourceMetadata: SourceMetadata;
  tocSummary: TocSummary;
  warnings: ParseWarning[];
  stats: BookStats;
  createdAt: string;
  importedBy: string;
  isCurrent: boolean;
}

export interface AdminBook {
  bookId: string;
  slug: string;
  category: string;
  categoryLabel: string;
  status: BookStatus;
  sourceFolder: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  deletedAt: string | null;
  currentVersion: BookVersionAdmin | null;
  versions: BookVersionAdmin[];
}

export interface AdminBookListResponse {
  books: AdminBook[];
  libraryVersion: number;
  generatedAt: string;
  counts: Record<string, number>;
}

export interface AuditEvent {
  id: number;
  at: string;
  actor: string;
  action: string;
  bookId: string | null;
  detail: unknown;
}

export interface AdminUser {
  username: string;
  role: string;
}

export interface AdminSessionResponse {
  user: AdminUser;
  csrfToken: string;
  expiresAt: string;
}

export interface AdminPreviewResponse {
  book: AdminBook;
  bundle: ContentBundle;
}

/* ----------------------------- Client-side models ----------------------------- */

export type ThemeMode = 'light' | 'dark';
export type FontChoice = 'serif' | 'sans';

export type ReadingSection = 'sloka' | 'synonyms' | 'translation' | 'purport';
export type ReadingMode = 'default' | 'advanced';

export interface AppSettings {
  theme: ThemeMode;
  fontSize: number;
  lineHeight: number;
  fontFamily: FontChoice;
  dailyGoalMinutes: number;
  timeZone: string;
  reminderEnabled: boolean;
  /** 24-hour local time in the configured time zone, "HH:MM". */
  reminderTime: string;
  firstRunPolicy: 'ask' | 'all' | 'none';
  autoUpdate: boolean;
  wifiOnlyAuto: boolean;
  firstRunPromptDone: boolean;
  /** Visible scripture sections in the reader; defaults to all available sections. */
  readingSections: ReadingSection[];
  /** Default: one reading unit at a time. Advanced: full chapter continuously. */
  readingMode: ReadingMode;
  /** True when the reader explicitly chose a mode (so old implicit defaults can upgrade safely). */
  readingModeExplicit?: boolean;
}

export interface LocalBookMeta {
  bookId: string;
  version: number;
  checksum: string;
  title: string;
  category: string;
  sizeBytes: number;
  hasCover: boolean;
  downloadedAt: string;
}

export interface StoredBundle {
  bookId: string;
  version: number;
  checksum: string;
  bundle: ContentBundle;
}

export interface ReadingPosition {
  bookId: string;
  /** Source section the saved reading unit starts in (or, for legacy records, the section last read). */
  sectionId: string;
  /** Reading unit last shown (derived navigation); absent for legacy records. */
  unitId?: string;
  /** Exact TOC/verse label last shown, when the source provides one. */
  unitLabel?: string;
  fragment?: string;
  /** 0..1 scroll progress within the reading unit. */
  scrollRatio: number;
  updatedAt: string;
}

export interface Bookmark {
  id: string; // stable: bookId|unitId|fragment
  bookId: string;
  bookTitle: string;
  sectionId?: string;
  chapterTitle?: string;
  sectionTitle?: string;
  unitId?: string;
  unitLabel?: string;
  fragment?: string;
  href: string;
  excerpt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReadingSession {
  id: string;
  bookId: string;
  startedAt: string;
  endedAt: string;
  activeMs: number;
  dayKey: string;
}

export interface DailyAggregate {
  dayKey: string;
  activeMs: number;
  sessions: number;
  goalMet: boolean;
  goalMinutes: number;
  updatedAt: string;
}

export interface ReminderState {
  lastFiredDayKey?: string;
  lastFiredAt?: string;
}

export interface CatalogueCache {
  catalogue: Catalogue;
  fetchedAt: string;
}

export interface SyncMeta {
  lastSyncAt?: string;
  lastSyncError?: string;
  libraryVersion?: number;
}
