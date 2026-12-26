import { Link } from 'react-router-dom';
import { BookGrid } from '../components/BookGrid';
import { FirstRunPrompt } from '../components/FirstRunPrompt';
import { Footer } from '../components/Footer';
import { Header } from '../components/Header';
import { NavBar } from '../components/NavBar';
import { SearchForm } from '../components/SearchForm';
import { EmptyState, LoadingState, Notice } from '../components/States';
import { SyncStatusBanner } from '../components/SyncStatusBanner';
import { Logo } from '../components/Logo';
import { groupCatalogue } from '../lib/catalogue';
import { useScrollReveal } from '../hooks/useScrollReveal';
import { useLibrary } from '../state/LibraryContext';

/**
 * Home page in the Bhaktivedanta VedaBase visual theme:
 * gold header → cream hero (heading, description, search, circular emblem) → gold nav bar →
 * content-cream section with a featured selection of books (original covers).
 */
export function HomePage() {
  const { catalogue, catalogueLoading, catalogueError, offline, refreshCatalogue } = useLibrary();
  const groups = catalogue ? groupCatalogue(catalogue) : [];
  // Flatten in the same sequence as Library: each group in catalogue order, collections then books.
  const libraryOrder: Array<{ kind: 'book'; book: (typeof groups)[number]['books'][number] } | { kind: 'collection'; collection: (typeof groups)[number]['collections'][number] }> = [];
  for (const g of groups) {
    for (const collection of g.collections) libraryOrder.push({ kind: 'collection', collection });
    for (const book of g.books) libraryOrder.push({ kind: 'book', book });
  }

  const bg = libraryOrder.find((e) => e.kind === 'book' && (e.book.bookId === 'bg-2' || e.book.category === 'bhagavad-gita'));
  const sb = libraryOrder.find((e) => e.kind === 'collection' && e.collection.collectionId === 'srimad-bhagavatam');
  const krishna = libraryOrder.find((e) => e.kind === 'book' && e.book.bookId === 'sm-7');
  const pickedKeys = new Set<string>();
  const keyOf = (e: (typeof libraryOrder)[number]) => (e.kind === 'book' ? `book:${e.book.bookId}` : `collection:${e.collection.collectionId}`);

  const featured: typeof libraryOrder = [];
  for (const pick of [bg, sb, krishna]) {
    if (!pick) continue;
    const k = keyOf(pick);
    if (pickedKeys.has(k)) continue;
    pickedKeys.add(k);
    featured.push(pick);
  }
  for (const entry of libraryOrder) {
    if (featured.length >= 6) break;
    const k = keyOf(entry);
    if (pickedKeys.has(k)) continue;
    pickedKeys.add(k);
    featured.push(entry);
  }
  const topLevelCount = featured.length;
  const totalCatalogueCount = libraryOrder.length;
  useScrollReveal(topLevelCount);

  const scrollToBooks = () => {
    document.getElementById('home-library-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="home">
      <Header />
      <main id="main-content" tabIndex={-1} className="page-transition">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero__inner">
            <div className="hero__copy">
              <p className="hero__kicker">தமிழ் ஆன்மிக நூலகம்</p>
              <h1 id="hero-title" className="hero__title" lang="en">
                The topmost source of spiritual knowledge.
              </h1>
              <p className="hero__desc">
                ஸ்ரீல ஏ. சி. பக்திவேதாந்த சுவாமி பிரபுபாதரின் ஆன்மிக போதனைகளும், அவரால் மொழிபெயர்க்கப்பட்டு
                விளக்கப்பட்ட பகவத் கீதை, ஸ்ரீமத் பாகவதம் மற்றும் பிற நூல்களும் தமிழில் — உங்கள் சொந்த
                சாதனத்திலேயே, இணையம் இல்லாமலும் வாசிக்க.
              </p>
              <div className="hero__search">
                <SearchForm variant="hero" />
              </div>
              <button type="button" className="hero-scroll" onClick={scrollToBooks} aria-label="நூல்கள் பகுதிக்கு செல்ல">
                <span className="hero-scroll__label">நூல்களை காண</span>
                <span className="hero-scroll__arrow" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="22" height="22" focusable="false"><path d="M12 5v12m0 0 5-5m-5 5-5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
                </span>
              </button>
            </div>
            <div className="hero__emblem">
              <Logo className="hero__logo" size={300} alt="Bhaktivedanta VedaBase Tamil சின்னம்" />
            </div>
          </div>
        </section>

        <NavBar />

        <section className="home-library" aria-labelledby="home-library-title">
          <div className="container">
            <header className="section-head reveal-on-scroll">
              <h2 id="home-library-title" className="section-title">
                நூல்கள்
              </h2>
              <p className="section-lead">
                {totalCatalogueCount > 0
                  ? `முக்கிய நூல்கள் — முழு நூலகத்தையும் காண கீழே உள்ள பொத்தானை அழுத்துங்கள்.`
                  : 'வாசிக்கத் தயாராக இருக்கும் நூல்கள் இங்கே காண்பிக்கப்படும்.'}
              </p>
            </header>

            <SyncStatusBanner />
            <FirstRunPrompt />

            {offline && totalCatalogueCount > 0 ? (
              <Notice tone="info">
                இணைய இணைப்பு இல்லை — சேமிக்கப்பட்ட நூல் பட்டியல் காட்டப்படுகிறது. பதிவிறக்கிய நூல்களை ஆஃப்லைனில் வாசிக்கலாம்.
              </Notice>
            ) : null}

            {totalCatalogueCount === 0 && catalogueLoading ? (
              <LoadingState label="நூல் பட்டியல் ஏற்றப்படுகிறது…" />
            ) : totalCatalogueCount === 0 && catalogueError ? (
              <Notice tone="error">
                {catalogueError}{' '}
                <button type="button" className="btn btn--quiet btn--inline" onClick={() => void refreshCatalogue()}>
                  மீண்டும் முயலவும்
                </button>
              </Notice>
            ) : totalCatalogueCount === 0 ? (
              <EmptyState title="இன்னும் எந்த நூலும் வெளியிடப்படவில்லை.">
                <p>
                  நிர்வாகி நூல்களை இறக்குமதி செய்து வெளியிட்ட பிறகு அவை இங்கே தோன்றும்.{' '}
                  <a href="/admin">நிர்வாகப் பகுதி</a>
                </p>
              </EmptyState>
            ) : (
              <>
                <div className="reveal-on-scroll">
                  <BookGrid items={featured} eagerCount={6} showCollectionDetails={false} showAuthors={false} showTitles={false} />
                </div>
                <div className="home-library__cta reveal-on-scroll">
                  <Link to="/library" className="btn btn--primary home-view-all">
                    <span>அனைத்து நூல்களையும் காண்க</span>
                    <span className="home-view-all__arrow" aria-hidden="true">→</span>
                  </Link>
                </div>
              </>
            )}
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
