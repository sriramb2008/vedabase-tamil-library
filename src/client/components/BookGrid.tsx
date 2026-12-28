import { Link } from 'react-router-dom';
import type { BookManifest, CollectionManifest } from '../../shared/types';
import { formatSbVolumeTitle } from '../lib/catalogue';
import { BookCover } from './BookCover';

interface BookGridProps {
  books?: BookManifest[];
  collections?: CollectionManifest[];
  items?: Array<{ kind: 'book'; book: BookManifest } | { kind: 'collection'; collection: CollectionManifest }>;
  eagerCount?: number;
  /** When false, hide collection author/meta line (used for Home page only). */
  showCollectionDetails?: boolean;
  /** When false, hide author line on all cards (used for Home page only). */
  showAuthors?: boolean;
  /** When false, hide book/collection titles under covers (used for Home page only). */
  showTitles?: boolean;
  /** Set false for featured/on-first-load grids that must never be opacity-hidden while animating. */
  revealOnScroll?: boolean;
  /** Center the grid as a tight group (used for homepage featured row). */
  centered?: boolean;
}

/** Responsive grid of books/collections using original EPUB covers. No colourful cards. */
export function BookGrid({ books = [], collections = [], items, eagerCount = 0, showCollectionDetails = true, showAuthors = true, showTitles = true, revealOnScroll = true, centered = false }: BookGridProps) {
  const ordered = items ?? [
    ...collections.map((collection) => ({ kind: 'collection' as const, collection })),
    ...books.map((book) => ({ kind: 'book' as const, book })),
  ];
  const entries = ordered.map((entry) => {
    if (entry.kind === 'collection') {
      const c = entry.collection;
      return {
        kind: 'collection' as const,
        key: `collection:${c.collectionId}`,
        href: `/books/${c.collectionId}`,
        coverBookId: c.volumes[0]?.bookId ?? c.collectionId,
        title: c.title,
        author: c.author,
        coverUrl: c.coverUrl,
        thumbUrl: c.thumbUrl,
        meta: `${c.volumeCount} தொகுதிகள்`,
      };
    }
    const book = entry.book;
    const title = formatSbVolumeTitle(book.title, book.bookId);
    return {
      kind: 'book' as const,
      key: book.bookId,
      href: `/books/${book.bookId}`,
      coverBookId: book.bookId,
      title,
      author: book.author,
      coverUrl: book.coverUrl,
      thumbUrl: book.thumbUrl,
      meta: null,
    };
  });

  return (
    <ul className={`book-grid${centered ? ' book-grid--centered' : ''}`} role="list">
      {entries.map((entry, index) => (
        <li key={entry.key} className={`book-grid__item${revealOnScroll ? ' reveal-on-scroll' : ''}`}>
          <Link to={entry.href} className="book-tile">
            <BookCover bookId={entry.coverBookId} title={entry.title} coverUrl={entry.coverUrl} thumbUrl={entry.thumbUrl} eager={index < eagerCount} />
            {showTitles ? <span className="book-tile__title">{entry.title}</span> : null}
            {showAuthors && entry.author && (entry.kind !== 'collection' || showCollectionDetails) ? <span className="book-tile__author">{entry.author}</span> : null}
            {entry.meta && (entry.kind !== 'collection' || showCollectionDetails) ? <span className="book-tile__author">{entry.meta}</span> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
