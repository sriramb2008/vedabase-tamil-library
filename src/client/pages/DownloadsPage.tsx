import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatBytes, formatDateTime } from '../../shared/format';
import type { BookManifest } from '../../shared/types';
import { BookCover } from '../components/BookCover';
import { FirstRunPrompt } from '../components/FirstRunPrompt';
import { EmptyState, LoadingState, Notice } from '../components/States';
import { SyncStatusBanner } from '../components/SyncStatusBanner';
import { formatSbVolumeTitle } from '../lib/catalogue';
import { useLibrary } from '../state/LibraryContext';
import { useSettings } from '../state/SettingsContext';
import { useToast } from '../state/ToastContext';

/** Offline downloads manager: real status per published book, batch download and removal. */
export function DownloadsPage() {
  const {
    catalogue,
    catalogueLoading,
    catalogueError,
    refreshCatalogue,
    localBooks,
    downloadingIds,
    downloadErrors,
    syncStatus,
    lastSyncAt,
    downloadBook,
    downloadMany,
    removeDownload,
    updateAvailable,
    getLocal,
    offline,
  } = useLibrary();
  const { settings } = useSettings();
  const { showToast } = useToast();
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const books = catalogue?.books ?? [];
  const catalogueIds = new Set(books.map((b) => b.bookId));
  const staleLocals = localBooks.filter((l) => !catalogueIds.has(l.bookId));
  const localTotalBytes = localBooks.reduce((sum, l) => sum + (l.sizeBytes || 0), 0);
  const missingCount = books.filter((b) => !getLocal(b.bookId)).length;
  const outdatedCount = books.filter((b) => updateAvailable(b)).length;
  const targets = books.filter((b) => !getLocal(b.bookId) || updateAvailable(b));
  const batchBusy = syncStatus !== null;

  const handleDownloadOne = async (manifest: BookManifest) => {
    try {
      await downloadBook(manifest);
      showToast(`“${formatSbVolumeTitle(manifest.title, manifest.bookId)}” பதிவிறக்கப்பட்டது.`, { tone: 'success' });
    } catch {
      // Per-book error is surfaced from downloadErrors below.
    }
  };

  const handleDownloadAll = async () => {
    if (targets.length === 0 || batchBusy) return;
    const result = await downloadMany(targets, { mode: 'manual' });
    if (result.failed > 0) {
      showToast(`${result.succeeded} நூல்கள் பதிவிறக்கப்பட்டன; ${result.failed} தோல்வியடைந்தன.`, { tone: 'error' });
    } else {
      showToast(`${result.succeeded} நூல்கள் பதிவிறக்கப்பட்டன.`, { tone: 'success' });
    }
  };

  const handleRemove = async (bookId: string) => {
    await removeDownload(bookId);
    setConfirmId(null);
    showToast('ஆஃப்லைன் நகல் நீக்கப்பட்டது. வாசிப்பு நேரமும் முன்னேற்றமும் அப்படியே இருக்கும்.', { tone: 'info' });
  };

  return (
    <div className="container page downloads-page">
      <header className="page-head">
        <h1 className="page-title">பதிவிறக்கங்கள்</h1>
        <p className="page-sub">
          ஆஃப்லைன் வாசிப்புக்கான நூல்கள் இந்தச் சாதனத்திலேயே சேமிக்கப்படுகின்றன — பதிவிறக்கும்போது ஒவ்வொன்றும் SHA-256 checksum மூலம் சரிபார்க்கப்படும்.
        </p>
      </header>

      <SyncStatusBanner />
      <FirstRunPrompt />

      <Notice tone="info">
        தானியங்கு புதுப்பிப்பு: {settings.autoUpdate ? 'இயக்கத்தில்' : 'அணைக்கப்பட்டுள்ளது'}
        {settings.autoUpdate && settings.wifiOnlyAuto ? ' (Wi‑Fi / அளவிடப்படாத இணையத்தில் மட்டும்)' : ''} · ஆரம்பக்
        கொள்கை: {settings.firstRunPolicy === 'ask' ? 'கேட்கவும்' : settings.firstRunPolicy === 'all' ? 'அனைத்தையும் பதிவிறக்கு' : 'தானாக எதுவும் வேண்டாம்'} ·{' '}
        <Link to="/settings" className="text-link">
          அமைப்புகளை மாற்ற
        </Link>
      </Notice>

      <div className="downloads-summary">
        <p>
          சேமிக்கப்பட்ட நூல்கள்: <strong>{localBooks.length}</strong>
          {books.length > 0 ? ` / ${books.length}` : ''} · ஆக்கிரமித்துள்ள இடம்: <strong>{formatBytes(localTotalBytes)}</strong>
          {lastSyncAt ? ` · கடைசி ஒத்திசைவு: ${formatDateTime(lastSyncAt)}` : ''}
        </p>
        {books.length > 0 ? (
          <div className="downloads-summary__actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => void handleDownloadAll()}
              disabled={targets.length === 0 || batchBusy}
            >
              {batchBusy
                ? 'பதிவிறக்குகிறது…'
                : targets.length === 0
                  ? 'அனைத்தும் பதிவிறக்கப்பட்டுள்ளன'
                  : `புதிய/புதுப்பிப்பு நூல்களைப் பதிவிறக்கு (${targets.length})`}
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => void refreshCatalogue()}
              disabled={catalogueLoading}
            >
              {catalogueLoading ? 'சரிபார்க்கிறது…' : 'புதிய நூல்களுக்குச் சரிபார்'}
            </button>
          </div>
        ) : null}
        {missingCount > 0 || outdatedCount > 0 ? (
          <p className="downloads-summary__hint">
            {missingCount > 0 ? `${missingCount} நூல்கள் இன்னும் பதிவிறக்கப்படவில்லை.` : ''}
            {outdatedCount > 0 ? ` ${outdatedCount} நூல்களுக்குப் புதிய பதிப்பு உள்ளது.` : ''}
          </p>
        ) : null}
      </div>

      {offline ? <Notice tone="info">இணைய இணைப்பு இல்லை — பதிவிறக்கிய நூல்களை வாசிக்கலாம்; புதிய பதிவிறக்கம் இணையம் வந்ததும் செய்யலாம்.</Notice> : null}

      {!catalogue && catalogueLoading ? (
        <LoadingState label="நூல் பட்டியல் ஏற்றப்படுகிறது…" />
      ) : !catalogue && catalogueError ? (
        <Notice tone="error">
          {catalogueError}{' '}
          <button type="button" className="btn btn--quiet btn--inline" onClick={() => void refreshCatalogue()}>
            மீண்டும் முயலவும்
          </button>
        </Notice>
      ) : books.length === 0 ? (
        <EmptyState title="வெளியிடப்பட்ட நூல்கள் எதுவும் இன்னும் இல்லை." />
      ) : (
        <ul className="download-list" role="list">
          {books.map((book) => {
            const local = getLocal(book.bookId);
            const outdated = updateAvailable(book);
            const downloading = downloadingIds.has(book.bookId);
            const error = downloadErrors[book.bookId];
            return (
              <li key={book.bookId} className="download-row">
                <Link to={`/books/${book.bookId}`} className="download-row__cover" tabIndex={-1} aria-hidden="true">
                  <BookCover bookId={book.bookId} title={formatSbVolumeTitle(book.title, book.bookId)} coverUrl={book.coverUrl} thumbUrl={book.thumbUrl} size="thumb" />
                </Link>
                <div className="download-row__body">
                  <h2 className="download-row__title">
                    <Link to={`/books/${book.bookId}`} className="toc-link">
                      {formatSbVolumeTitle(book.title, book.bookId)}
                    </Link>
                  </h2>
                  <p className="download-row__meta">
                    {book.categoryLabel} · வெளியீட்டுப் பதிப்பு v{book.version} · {formatBytes(book.fileSize)} · {book.stats.sectionCount} பகுதிகள்
                  </p>
                  <p className="download-row__status">
                    {downloading
                      ? 'பதிவிறக்கி சரிபார்க்கிறது…'
                      : local
                        ? `✓ சேமிக்கப்பட்டுள்ளது (v${local.version}) · ${formatDateTime(local.downloadedAt)}${outdated ? ` · புதிய பதிப்பு v${book.version} கிடைக்கிறது` : ''}`
                        : 'இன்னும் பதிவிறக்கப்படவில்லை'}
                  </p>
                  {error ? (
                    <p className="download-row__error" role="alert">
                      {error}
                    </p>
                  ) : null}
                </div>
                <div className="download-row__actions">
                  {local ? (
                    <Link to={`/read/${encodeURIComponent(book.bookId)}`} className="btn btn--ghost btn--small">
                      வாசி
                    </Link>
                  ) : null}
                  {!local || outdated ? (
                    <button
                      type="button"
                      className={local ? 'btn btn--ghost btn--small' : 'btn btn--primary btn--small'}
                      onClick={() => void handleDownloadOne(book)}
                      disabled={downloading}
                    >
                      {downloading ? 'பதிவிறக்குகிறது…' : outdated ? 'புதுப்பி' : 'பதிவிறக்கு'}
                    </button>
                  ) : null}
                  {local ? (
                    confirmId === book.bookId ? (
                      <span className="download-row__confirm" role="group" aria-label="நீக்குதலை உறுதிப்படுத்து">
                        <span>நிச்சயமா நீக்க வேண்டுமா?</span>
                        <button type="button" className="btn btn--danger btn--small" onClick={() => void handleRemove(book.bookId)}>
                          ஆம், நீக்கு
                        </button>
                        <button type="button" className="btn btn--quiet btn--small" onClick={() => setConfirmId(null)}>
                          ரத்து
                        </button>
                      </span>
                    ) : (
                      <button type="button" className="btn btn--quiet btn--small" onClick={() => setConfirmId(book.bookId)}>
                        நீக்கு
                      </button>
                    )
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {staleLocals.length > 0 ? (
        <section className="stale-locals" aria-labelledby="stale-title">
          <h2 id="stale-title" className="section-title section-title--small">
            பட்டியலில் இல்லாத உள்ளூர் நகல்கள்
          </h2>
          <p className="section-lead">
            இவை இப்போது வெளியிடப்பட்ட பட்டியலில் இல்லை (வெளியிடப்படவில்லை அல்லது நீக்கப்பட்டிருக்கலாம்). உங்கள் சாதனத்தில் உள்ள
            நகல்கள் அப்படியே வைக்கப்பட்டுள்ளன; நீக்கும் வரை ஆஃப்லைனில் வாசிக்கலாம்.
          </p>
          <ul className="download-list" role="list">
            {staleLocals.map((local) => (
              <li key={local.bookId} className="download-row">
                <Link to={`/books/${local.bookId}`} className="download-row__cover" tabIndex={-1} aria-hidden="true">
                  <BookCover bookId={local.bookId} title={local.title} coverUrl={null} size="thumb" />
                </Link>
                <div className="download-row__body">
                  <h2 className="download-row__title">
                    <Link to={`/books/${local.bookId}`} className="toc-link">
                      {local.title}
                    </Link>
                  </h2>
                  <p className="download-row__meta">
                    உள்ளூர் நகல் v{local.version} · {formatBytes(local.sizeBytes)} · {formatDateTime(local.downloadedAt)}
                  </p>
                  <p className="download-row__status">இப்போது பொது பட்டியலில் இல்லை — ஆஃப்லைன் வாசிப்பு மட்டும் கிடைக்கும்.</p>
                </div>
                <div className="download-row__actions">
                  <Link to={`/read/${encodeURIComponent(local.bookId)}`} className="btn btn--ghost btn--small">
                    வாசி
                  </Link>
                  {confirmId === local.bookId ? (
                    <span className="download-row__confirm" role="group" aria-label="நீக்குதலை உறுதிப்படுத்து">
                      <span>நிச்சயமா?</span>
                      <button type="button" className="btn btn--danger btn--small" onClick={() => void handleRemove(local.bookId)}>
                        ஆம், நீக்கு
                      </button>
                      <button type="button" className="btn btn--quiet btn--small" onClick={() => setConfirmId(null)}>
                        ரத்து
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="btn btn--quiet btn--small" onClick={() => setConfirmId(local.bookId)}>
                      நீக்கு
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
