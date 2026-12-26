import { Link } from 'react-router-dom';
import type { BookManifest, CollectionManifest } from '../../shared/types';
import { BookCover } from './BookCover';

interface BookGridProps {
  books: BookManifest[];
  collections?: CollectionManifest[];
  eagerCount?: number;
  /** When false, hide collection author/meta line (used for Home page only). */
  showCollectionDetails?: boolean;
  /** When false, hide author line on all cards (used for Home page only). */
  showAuthors?: boolean;
}

/** Responsive grid of books/collections using original EPUB covers. No colourful cards. */
export function BookGrid({ books, collections = [], eagerCount = 0, showCollectionDetails = true, showAuthors = true }: BookGridProps) {
  const entries: Array<
    | { kind: 'collection'; key: string; href: string; coverBookId: string; title: string; author: string | null; coverUrl: string | null; meta: string }
    | { kind: 'book'; key: string; href: string; coverBookId: string; title: string; author: string | null; coverUrl: string | null; meta: string | null }
  > = [
    ...collections.map((c) => ({
      kind: 'collection' as const,
      key: `collection:${c.collectionId}`,
      href: `/books/${c.collectionId}`,
      coverBookId: c.volumes[0]?.bookId ?? c.collectionId,
      title: c.title,
      author: c.author,
      coverUrl: c.coverUrl,
      meta: `${c.volumeCount} தொகுதிகள்`,
    })),
    ...books.map((book) => ({
      kind: 'book' as const,
      key: book.bookId,
      href: `/books/${book.bookId}`,
      coverBookId: book.bookId,
      title: book.title,
      author: book.author,
      coverUrl: book.coverUrl,
      meta: null,
    })),
  ];

  return (
    <ul className="book-grid" role="list">
      {entries.map((entry, index) => (
        <li key={entry.key} className="book-grid__item">
          <Link to={entry.href} className="book-tile">
            <BookCover bookId={entry.coverBookId} title={entry.title} coverUrl={entry.coverUrl} eager={index < eagerCount} />
            <span className="book-tile__title">{entry.title}</span>
            {showAuthors && entry.author && (entry.kind !== 'collection' || showCollectionDetails) ? <span className="book-tile__author">{entry.author}</span> : null}
            {entry.meta && (entry.kind !== 'collection' || showCollectionDetails) ? <span className="book-tile__author">{entry.meta}</span> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
