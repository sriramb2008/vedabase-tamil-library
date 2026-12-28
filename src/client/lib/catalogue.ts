import type { BookManifest, Catalogue, CollectionManifest } from '../../shared/types';

export interface CategoryGroup {
  key: string;
  label: string;
  books: BookManifest[];
  collections: CollectionManifest[];
}

/** Group top-level library entries (collections + standalone books) by category in catalogue order. */
export const KRISHNA_BOOK_ID = 'sm-7';
export const KRISHNA_CATEGORY_KEY = 'krishna-book';
export const KRISHNA_CATEGORY_LABEL = 'கிருஷ்ணா';

export function groupCatalogue(catalogue: Catalogue): CategoryGroup[] {
  const groups: CategoryGroup[] = catalogue.categories.map((cat) => ({
    key: cat.key,
    label: cat.label,
    books: [],
    collections: [],
  }));
  const byKey = new Map(groups.map((g) => [g.key, g]));
  const ensure = (key: string, label: string) => {
    let group = byKey.get(key);
    if (!group) {
      group = { key, label, books: [], collections: [] };
      groups.push(group);
      byKey.set(key, group);
    }
    return group;
  };
  const ensureBefore = (key: string, label: string, beforeKey: string) => {
    let group = byKey.get(key);
    if (group) return group;
    group = { key, label, books: [], collections: [] };
    const idx = groups.findIndex((g) => g.key === beforeKey);
    if (idx >= 0) groups.splice(idx, 0, group);
    else groups.push(group);
    byKey.set(key, group);
    return group;
  };

  for (const collection of catalogue.collections ?? []) {
    ensure(collection.category, collection.categoryLabel).collections.push(collection);
  }
  for (const book of catalogue.books) {
    if (book.collectionId) continue; // shown inside its collection, not as a top-level card
    if (book.bookId === KRISHNA_BOOK_ID) {
      ensureBefore(KRISHNA_CATEGORY_KEY, KRISHNA_CATEGORY_LABEL, 'small-books').books.push(book);
      continue;
    }
    ensure(book.category, book.categoryLabel).books.push(book);
  }
  return groups.filter((g) => g.books.length > 0 || g.collections.length > 0);
}

export function getCollection(catalogue: Catalogue | null | undefined, collectionId: string): CollectionManifest | null {
  if (!catalogue) return null;
  return (catalogue.collections ?? []).find((c) => c.collectionId === collectionId) ?? null;
}

export function getBookById(catalogue: Catalogue | null | undefined, bookId: string): BookManifest | null {
  if (!catalogue) return null;
  return catalogue.books.find((b) => b.bookId === bookId) ?? null;
}

export function truncateText(value: string | null | undefined, max: number): string {
  if (!value) return '';
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max).trimEnd()}…` : clean;
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  try {
    return new Intl.NumberFormat('en-IN').format(value);
  } catch {
    return String(value);
  }
}


const SB_VOLUME_NUMBERS: Record<string, string> = {
  'sb-1': '1',
  'sb-2': '2',
  'sb-3': '3.1',
  'sb-4': '3.2',
  'sb-5': '4.1',
  'sb-6': '4.2',
  'sb-7': '5',
  'sb-8': '6',
  'sb-9': '7',
  'sb-10': '8',
  'sb-11': '9',
  'sb-12': '10.1',
  'sb-13': '10.2',
  'sb-14': '10.3',
  'sb-15': '10.4',
  'sb-16': '11.1',
  'sb-17': '11.2',
  'sb-18': '12',
};

export function sbVolumeNumber(bookId: string): string | null {
  return SB_VOLUME_NUMBERS[bookId] ?? null;
}

/** Display title for a Śrīmad-Bhāgavatam volume with its canto/part number immediately after the book name. */
export function formatSbVolumeTitle(title: string, bookId: string): string {
  const n = SB_VOLUME_NUMBERS[bookId];
  if (!n) return title;
  // Strip any previously appended trailing number.
  const trailing = new RegExp(`\\s*[—–-]\\s*${n.replace(/\./g,'\\.')}\\s*$`);
  let base = title.replace(trailing, '').trim();
  const rest = base
    .replace(/^ஸ்ரீமத்\s+பாகவதம்\s*/i, '')
    .replace(/^[\s\-–—:]+/, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*-\s*பாகம்/g, ' - பாகம்')
    .trim();
  if (!rest) return `ஸ்ரீமத் பாகவதம் ${n}`;
  return `ஸ்ரீமத் பாகவதம் ${n} - ${rest}`;
}
