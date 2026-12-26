import { getDb } from './db';
import type { LocalBookMeta, SearchResult } from '../../shared/types';

export interface LocalSearchOutcome {
  results: SearchResult[];
  total: number;
  truncated: boolean;
  /** Number of downloaded books searched. */
  booksSearched: number;
}

/**
 * Offline fallback search over downloaded books only. Matching is a simple case-insensitive
 * substring match over titles, section headings and section text; snippets come from real text.
 */
export async function searchLocal(query: string, limit = 60): Promise<LocalSearchOutcome> {
  const q = query.replace(/\s+/g, ' ').trim();
  if (q.length === 0) return { results: [], total: 0, truncated: false, booksSearched: 0 };
  const needle = q.toLocaleLowerCase('ta');
  const db = await getDb();
  const metas = (await db.getAll('localBooks')) as LocalBookMeta[];
  const results: SearchResult[] = [];
  let truncated = false;

  for (const meta of metas) {
    const stored = await db.get('bundles', meta.bookId);
    if (!stored) continue;
    const { bundle, version, checksum } = stored;
    for (const section of bundle.sections) {
      if (results.length >= limit) {
        truncated = true;
        return { results, total: results.length + 1, truncated, booksSearched: metas.length };
      }
      const haystackTitle = section.title ?? section.headings[0] ?? '';
      const inTitle = haystackTitle.toLocaleLowerCase('ta').includes(needle);
      const inText = section.text.toLocaleLowerCase('ta').includes(needle);
      if (!inTitle && !inText) continue;
      const idx = section.text.toLocaleLowerCase('ta').indexOf(needle);
      const radius = 80;
      let snippet: string;
      if (idx >= 0) {
        const start = Math.max(0, idx - radius);
        const end = Math.min(section.text.length, idx + q.length + radius);
        snippet = `${start > 0 ? '…' : ''}${section.text.slice(start, end).trim()}${end < section.text.length ? '…' : ''}`;
      } else {
        snippet = section.text.length > radius * 2 ? `${section.text.slice(0, radius * 2).trim()}…` : section.text;
      }
      results.push({
        bookId: meta.bookId,
        bookTitle: bundle.metadata.title || meta.title,
        sectionId: section.id,
        sectionTitle: section.title ?? (section.headings.length > 0 ? section.headings.slice(0, 2).join(' — ') : null),
        snippet,
        version,
        checksum,
      });
    }
  }
  return { results, total: results.length, truncated, booksSearched: metas.length };
}
