import { Link, useParams } from 'react-router-dom';
import { BookCover } from '../components/BookCover';
import { EmptyState, LoadingState, Notice } from '../components/States';
import { formatBytes } from '../../shared/format';
import { formatNumber, truncateText } from '../lib/catalogue';
import { formatSbVolumeTitle } from '../lib/catalogue';
import { useLibrary } from '../state/LibraryContext';

/** Category page: large serif title and a clean vertical list of books (no colourful cards). */
export function CategoryPage() {
  const { key = '' } = useParams();
  const { catalogue, catalogueLoading, catalogueError, offline, refreshCatalogue, getLocal } = useLibrary();

  if (!catalogue) {
    return (
      <div className="container page">
        {catalogueLoading ? (
          <LoadingState label="பிரிவு ஏற்றப்படுகிறது…" />
        ) : (
          <Notice tone="error">
            {catalogueError ?? 'நூல் பட்டியல் கிடைக்கவில்லை.'}{' '}
            <button type="button" className="btn btn--quiet btn--inline" onClick={() => void refreshCatalogue()}>
              மீண்டும் முயலவும்
            </button>
          </Notice>
        )}
      </div>
    );
  }

  const category = catalogue.categories.find((c) => c.key === key);
  const collections = (catalogue.collections ?? []).filter((c) => c.category === key);
  const books = catalogue.books.filter((b) => b.category === key && !b.collectionId);
  const label = category?.label ?? collections[0]?.categoryLabel ?? books[0]?.categoryLabel ?? '';
  const total = collections.length + books.length;

  if (total === 0) {
    return (
      <div className="container page">
        <nav className="breadcrumb" aria-label="வழிகாட்டி">
          <Link to="/library">← நூலகம்</Link>
        </nav>
        <EmptyState title="இந்தப் பிரிவில் நூல்கள் எதுவும் இல்லை.">
          <p>தேர்ந்தெடுத்த பிரிவு காணப்படவில்லை அல்லது அதில் இன்னும் நூல்கள் வெளியிடப்படவில்லை.</p>
          <p>
            <Link to="/library" className="text-link">
              நூலகத்திற்குச் செல்ல
            </Link>
          </p>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="container page category-page">
      <nav className="breadcrumb" aria-label="வழிகாட்டி">
        <Link to="/library">← நூலகம்</Link>
      </nav>
      <header className="page-head">
        <h1 className="page-title">{label}</h1>
        <p className="page-sub">{total} நூல்கள்</p>
      </header>

      {offline ? <Notice tone="info">இணைய இணைப்பு இல்லை — சேமிக்கப்பட்ட நூல் பட்டியல் காட்டப்படுகிறது.</Notice> : null}

      <ul className="book-list" role="list">
        {collections.map((collection) => (
          <li key={`c-${collection.collectionId}`} className="book-list__item">
            <Link to={`/books/${collection.collectionId}`} className="book-list__cover" aria-hidden="true" tabIndex={-1}>
              <BookCover bookId={collection.volumes[0]?.bookId ?? collection.collectionId} title={collection.title} coverUrl={collection.coverUrl} size="thumb" />
            </Link>
            <div className="book-list__body">
              <h2 className="book-list__title">
                <Link to={`/books/${collection.collectionId}`} className="toc-link toc-link--top">
                  {collection.title}
                </Link>
              </h2>
              {collection.author ? <p className="book-list__author">{collection.author}</p> : null}
              {collection.subtitle ? <p className="book-list__subtitle">{collection.subtitle}</p> : null}
              {collection.description ? <p className="book-list__desc">{truncateText(collection.description, 260)}</p> : null}
              <p className="book-list__meta">{collection.volumeCount} தொகுதிகள் · அனைத்து காண்டங்களும் ஒரே இடத்தில்</p>
            </div>
          </li>
        ))}
        {books.map((book) => {
          const local = getLocal(book.bookId);
          return (
            <li key={book.bookId} className="book-list__item">
              <Link to={`/books/${book.bookId}`} className="book-list__cover" aria-hidden="true" tabIndex={-1}>
                <BookCover bookId={book.bookId} title={formatSbVolumeTitle(book.title, book.bookId)} coverUrl={book.coverUrl} size="thumb" />
              </Link>
              <div className="book-list__body">
                <h2 className="book-list__title">
                  <Link to={`/books/${book.bookId}`} className="toc-link toc-link--top">
                    {formatSbVolumeTitle(book.title, book.bookId)}
                  </Link>
                </h2>
                {book.author ? <p className="book-list__author">{book.author}</p> : null}
                {book.subtitle ? <p className="book-list__subtitle">{book.subtitle}</p> : null}
                {book.description ? <p className="book-list__desc">{truncateText(book.description, 260)}</p> : null}
                <p className="book-list__meta">
                  {book.stats.sectionCount} பகுதிகள் · {formatNumber(book.stats.charCount)} எழுத்துகள் · ஆஃப்லைன் {formatBytes(book.fileSize)}
                  {local ? ` · ✓ பதிவிறக்கப்பட்டது (v${local.version})` : ''}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
