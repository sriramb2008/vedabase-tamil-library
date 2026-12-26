import { useEffect, type MouseEvent } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SiteLayout } from './components/SiteLayout';
import { AdminPage } from './pages/AdminPage';
import { AdminPreviewPage } from './pages/AdminPreviewPage';
import { BookPage } from './pages/BookPage';
import { CategoryPage } from './pages/CategoryPage';
import { ContactPage } from './pages/ContactPage';
import { DownloadsPage } from './pages/DownloadsPage';
import { HomePage } from './pages/HomePage';
import { LibraryPage } from './pages/LibraryPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ReaderPage } from './pages/ReaderPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { StatsPage } from './pages/StatsPage';
import { SupportPage } from './pages/SupportPage';
import { BookmarksPage } from './pages/BookmarksPage';
import { LibraryProvider } from './state/LibraryContext';
import { ReadingDataProvider } from './state/ReadingDataContext';
import { ReminderRunner } from './state/ReminderRunner';
import { SettingsProvider } from './state/SettingsContext';
import { ToastProvider } from './state/ToastContext';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [pathname]);
  return null;
}

/** Keyboard-accessible skip link: moves focus straight to the page's <main id="main-content">. */
function SkipLink() {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    event.preventDefault();
    const main = document.getElementById('main-content');
    if (!main) return;
    main.focus({ preventScroll: true });
    main.scrollIntoView({ block: 'start' });
  };
  return (
    <a href="#main-content" className="skip-link" onClick={handleClick}>
      முதல் உள்ளடக்கத்திற்குச் செல்ல
    </a>
  );
}

function AppRoutes() {
  return (
    <>
      <ScrollToTop />
      <SkipLink />
      <ReminderRunner />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/read/:bookId" element={<ReaderPage />} />
        <Route element={<SiteLayout />}>
          <Route path="library" element={<LibraryPage />} />
          <Route path="category/:key" element={<CategoryPage />} />
          <Route path="books/:bookId" element={<BookPage />} />
          <Route path="search" element={<SearchPage />} />
          <Route path="downloads" element={<DownloadsPage />} />
          <Route path="stats" element={<StatsPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="admin" element={<AdminPage />} />
          <Route path="admin/preview/:bookId" element={<AdminPreviewPage />} />
          <Route path="bookmarks" element={<BookmarksPage />} />
          <Route path="tools" element={<BookmarksPage />} />
          <Route path="support" element={<SupportPage />} />
          <Route path="contact" element={<ContactPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </>
  );
}

/**
 * Application root. Providers are ordered so that settings (theme/typography) load first, then
 * toasts, the offline library (IndexedDB catalogue + checksum-verified book downloads) and the
 * on-device reading data (daily aggregates + sessions). The ReminderRunner runs while the app is
 * open and dedupes across tabs.
 */
export default function App() {
  return (
    <BrowserRouter>
      <SettingsProvider>
        <ToastProvider>
          <LibraryProvider>
            <ReadingDataProvider>
              <AppRoutes />
            </ReadingDataProvider>
          </LibraryProvider>
        </ToastProvider>
      </SettingsProvider>
    </BrowserRouter>
  );
}
