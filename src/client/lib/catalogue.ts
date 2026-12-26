import type { BookManifest, Catalogue, CollectionManifest } from '../../shared/types';

export interface CategoryGroup {
  key: string;
  label: string;
  books: BookManifest[];
  collections: CollectionManifest[];
}

/** Group top-level library entries (collections + standalone books) by category in catalogue order. */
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

  for (const collection of catalogue.collections ?? []) {
    ensure(collection.category, collection.categoryLabel).collections.push(collection);
  }
  for (const book of catalogue.books) {
    if (book.collectionId) continue; // shown inside its collection, not as a top-level card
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
