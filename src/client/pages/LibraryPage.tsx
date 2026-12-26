import { Link } from 'react-router-dom';
import { BookGrid } from '../components/BookGrid';
import { FirstRunPrompt } from '../components/FirstRunPrompt';
import { EmptyState, LoadingState, Notice } from '../components/States';
import { SyncStatusBanner } from '../components/SyncStatusBanner';
import { groupCatalogue } from '../lib/catalogue';
import { useLibrary } from '../state/LibraryContext';

/** Library: plain cream page, large serif category titles and cover grids grouped by category. */
export function LibraryPage() {
  const { catalogue, catalogueLoading, catalogueError, offline, refreshCatalogue } = useLibrary();
  const groups = catalogue ? groupCatalogue(catalogue) : [];
  const bookCount = catalogue?.books.length ?? 0;

  return (
    <div className="container page library-page">
      <header className="page-head">
        <h1 className="page-title">நூலகம்</h1>
        <p className="page-sub">
          {bookCount > 0 ? `${bookCount} நூல்கள் · ${groups.length} பிரிவுகள்` : 'அனைத்து நூல்களும் ஒரே இடத்தில்'}
        </p>
      </header>

      <SyncStatusBanner />
      <FirstRunPrompt />

      {offline && bookCount > 0 ? (
        <Notice tone="info">
          இணைய இணைப்பு இல்லை — சேமிக்கப்பட்ட நூல் பட்டியல் காட்டப்படுகிறது.{' '}
          <Link to="/downloads">பதிவிறக்கங்களைப் பார்க்க</Link>
        </Notice>
      ) : null}

      {!catalogue && catalogueLoading ? (
        <LoadingState label="நூல் பட்டியல் ஏற்றப்படுகிறது…" />
      ) : !catalogue && catalogueError ? (
        <Notice tone="error">
          {catalogueError}{' '}
          <button type="button" className="btn btn--quiet btn--inline" onClick={() => void refreshCatalogue()}>
            மீண்டும் முயலவும்
          </button>
        </Notice>
      ) : groups.length === 0 ? (
        <EmptyState title="நூலகம் இன்னும் காலியாக உள்ளது.">
          <p>வெளியிடப்பட்ட நூல்கள் எதுவும் இன்னும் இல்லை.</p>
        </EmptyState>
      ) : (
        <div className="library-groups">
          {groups.map((group) => {
            // Library-only: show Srimad Bhagavatam as individual volumes (not one collection card).
            const expandedBooks = [...group.books];
            const visibleCollections = [];
            for (const collection of group.collections) {
              if (collection.collectionId === 'srimad-bhagavatam') {
                expandedBooks.push(...collection.volumes);
              } else {
                visibleCollections.push(collection);
              }
            }
            const count = expandedBooks.length + visibleCollections.length;
            return (
              <section key={group.key} className="library-group" aria-labelledby={`cat-${group.key}`}>
                <div className="library-group__head">
                  <h2 id={`cat-${group.key}`} className="section-title">
                    <Link to={`/category/${group.key}`} className="section-title__link">
                      {group.label}
                    </Link>
                  </h2>
                  <span className="library-group__count">{count} நூல்கள்</span>
                </div>
                <BookGrid books={expandedBooks} collections={visibleCollections} showAuthors={false} />
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
