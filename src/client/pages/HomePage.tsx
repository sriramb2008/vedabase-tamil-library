import { BookGrid } from '../components/BookGrid';
import { FirstRunPrompt } from '../components/FirstRunPrompt';
import { Footer } from '../components/Footer';
import { Header } from '../components/Header';
import { NavBar } from '../components/NavBar';
import { SearchForm } from '../components/SearchForm';
import { EmptyState, LoadingState, Notice } from '../components/States';
import { SyncStatusBanner } from '../components/SyncStatusBanner';
import { Logo } from '../components/Logo';
import { useLibrary } from '../state/LibraryContext';

/**
 * Home page in the Bhaktivedanta VedaBase visual theme:
 * gold header → cream hero (heading, description, search, circular emblem) → gold nav bar →
 * content-cream section with the responsive grid of available books (original covers).
 */
export function HomePage() {
  const { catalogue, catalogueLoading, catalogueError, offline, refreshCatalogue } = useLibrary();
  const collections = catalogue?.collections ?? [];
  const books = (catalogue?.books ?? []).filter((b) => !b.collectionId);
  const topLevelCount = collections.length + books.length;

  return (
    <div className="home">
      <Header />
      <main id="main-content" tabIndex={-1}>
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
            </div>
            <div className="hero__emblem">
              <Logo className="hero__logo" size={300} alt="Bhaktivedanta VedaBase Tamil சின்னம்" />
            </div>
          </div>
        </section>

        <NavBar />

        <section className="home-library" aria-labelledby="home-library-title">
          <div className="container">
            <header className="section-head">
              <h2 id="home-library-title" className="section-title">
                நூல்கள்
              </h2>
              <p className="section-lead">
                {books.length > 0
                  ? `வெளியிடப்பட்ட ${topLevelCount} நூல்கள் — அட்டைகளைத் தேர்ந்தெடுத்து வாசிக்கத் தொடங்குங்கள்.`
                  : 'வாசிக்கத் தயாராக இருக்கும் நூல்கள் இங்கே காண்பிக்கப்படும்.'}
              </p>
            </header>

            <SyncStatusBanner />
            <FirstRunPrompt />

            {offline && topLevelCount > 0 ? (
              <Notice tone="info">
                இணைய இணைப்பு இல்லை — சேமிக்கப்பட்ட நூல் பட்டியல் காட்டப்படுகிறது. பதிவிறக்கிய நூல்களை ஆஃப்லைனில் வாசிக்கலாம்.
              </Notice>
            ) : null}

            {topLevelCount === 0 && catalogueLoading ? (
              <LoadingState label="நூல் பட்டியல் ஏற்றப்படுகிறது…" />
            ) : topLevelCount === 0 && catalogueError ? (
              <Notice tone="error">
                {catalogueError}{' '}
                <button type="button" className="btn btn--quiet btn--inline" onClick={() => void refreshCatalogue()}>
                  மீண்டும் முயலவும்
                </button>
              </Notice>
            ) : topLevelCount === 0 ? (
              <EmptyState title="இன்னும் எந்த நூலும் வெளியிடப்படவில்லை.">
                <p>
                  நிர்வாகி நூல்களை இறக்குமதி செய்து வெளியிட்ட பிறகு அவை இங்கே தோன்றும்.{' '}
                  <a href="/admin">நிர்வாகப் பகுதி</a>
                </p>
              </EmptyState>
            ) : (
              <BookGrid books={books} collections={collections} eagerCount={8} showCollectionDetails={false} showAuthors={false} />
            )}
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
