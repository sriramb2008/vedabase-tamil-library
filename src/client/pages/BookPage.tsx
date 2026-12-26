import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { ReadingPosition, TocNode } from '../../shared/types';
import { formatBytes, formatDateTime } from '../../shared/format';
import { fetchTocApi } from '../lib/api';
import { formatNumber, getCollection, truncateText } from '../lib/catalogue';
import { getDb } from '../lib/db';
import { readerHref, unitHref } from '../lib/navigation';
import { formatSbVolumeTitle } from '../lib/catalogue';
import { useLibrary } from '../state/LibraryContext';
import { useToast } from '../state/ToastContext';
import { BookCover } from '../components/BookCover';
import { EmptyState, LoadingState, Notice } from '../components/States';
import { TocList } from '../components/TocList';

function findNode(nodes: TocNode[], predicate: (node: TocNode) => boolean): TocNode | undefined {
  for (const node of nodes) {
    if (predicate(node)) return node;
    const child = findNode(node.children, predicate);
    if (child) return child;
  }
  return undefined;
}

type BusyAction = 'read' | 'download' | 'remove' | 'pick' | null;

/**
 * Book page: cover, source metadata, reading/download actions and the source TOC as simple
 * deep-red text links. Full TOC comes from the local bundle or the lightweight TOC endpoint;
 * when neither is available offline (not downloaded) the manifest's top-level labels are used.
 */
export function BookPage() {
  const { bookId = '' } = useParams();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    catalogue,
    catalogueLoading,
    catalogueError,
    refreshCatalogue,
    getLocal,
    downloadBook,
    removeDownload,
    isDownloading,
    downloadErrors,
    updateAvailable,
  } = useLibrary();

  const collection = getCollection(catalogue, bookId);
  const manifest = catalogue?.books.find((b) => b.bookId === bookId);
  const local = getLocal(bookId);
  const downloading = isDownloading(bookId);
  const downloadError = downloadErrors[bookId];

  const [toc, setToc] = useState<TocNode[] | null>(null);
  const [tocLoading, setTocLoading] = useState(false);
  const [tocError, setTocError] = useState(false);
  const [position, setPosition] = useState<ReadingPosition | null>(null);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const manifestVersion = manifest?.version;

  // Last reading position (if any).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const db = await getDb();
        const saved = await db.get('positions', bookId);
        if (!cancelled) setPosition(saved ?? null);
      } catch {
        if (!cancelled) setPosition(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bookId]);

  // Table of contents: local bundle first (works offline), otherwise the public TOC endpoint.
  useEffect(() => {
    let cancelled = false;
    setToc(null);
    setTocError(false);
    setTocLoading(true);
    void (async () => {
      try {
        const db = await getDb();
        const stored = await db.get('bundles', bookId);
        if (cancelled) return;
        if (stored) {
          setToc(stored.bundle.toc);
          setTocLoading(false);
          return;
        }
      } catch {
        // fall through to network
      }
      if (!manifestVersion) {
        if (!cancelled) {
          setTocLoading(false);
          setTocError(true);
        }
        return;
      }
      try {
        const data = await fetchTocApi(bookId);
        if (!cancelled) {
          setToc(data.toc);
          setTocLoading(false);
        }
      } catch {
        if (!cancelled) {
          setTocError(true);
          setTocLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bookId, manifestVersion, local?.version]);

  const goToReader = async (): Promise<void> => {
    let target: ReadingPosition | undefined;
    try {
      const db = await getDb();
      target = await db.get('positions', bookId);
    } catch {
      target = undefined;
    }
    if (target?.unitId) {
      navigate(unitHref(bookId, target.unitId, target.fragment));
    } else if (target?.sectionId) {
      const params = new URLSearchParams();
      params.set('section', target.sectionId);
      if (target.fragment) params.set('f', target.fragment);
      navigate(`/read/${encodeURIComponent(bookId)}?${params.toString()}`);
    } else {
      navigate(`/read/${encodeURIComponent(bookId)}`);
    }
  };

  const handleRead = async (): Promise<void> => {
    if (!manifest || busyAction) return;
    setActionError(null);
    setBusyAction('read');
    try {
      if (!local) await downloadBook(manifest);
      await goToReader();
    } catch (err) {
      setActionError((err as Error).message || 'நூலைத் திறக்க முடியவில்லை.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownload = async (): Promise<void> => {
    if (!manifest || busyAction) return;
    setActionError(null);
    setBusyAction('download');
    try {
      await downloadBook(manifest);
      showToast('நூல் பதிவிறக்கப்பட்டு சரிபார்க்கப்பட்டது (checksum).', { tone: 'success' });
    } catch (err) {
      setActionError((err as Error).message || 'பதிவிறக்கம் தோல்வியடைந்தது.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemove = async (): Promise<void> => {
    if (busyAction) return;
    setBusyAction('remove');
    setActionError(null);
    try {
      await removeDownload(bookId);
      setConfirmRemove(false);
      showToast('ஆஃப்லைன் நகல் நீக்கப்பட்டது. வாசிப்பு நேரமும் முன்னேற்றமும் அப்படியே இருக்கும்.', { tone: 'info' });
    } catch (err) {
      setActionError((err as Error).message || 'நகலை நீக்க முடியவில்லை.');
    } finally {
      setBusyAction(null);
    }
  };

  /** Offline fallback TOC: download first, then jump to the matching top-level TOC entry. */
  const handlePickFallback = async (label: string): Promise<void> => {
    if (!manifest || busyAction) return;
    setActionError(null);
    setBusyAction('pick');
    try {
      if (!local) await downloadBook(manifest);
      let node: TocNode | undefined;
      try {
        const db = await getDb();
        const stored = await db.get('bundles', bookId);
        if (stored) node = findNode(stored.bundle.toc, (n) => n.label === label);
      } catch {
        node = undefined;
      }
      const target = node ? readerHref(bookId, node) : null;
      if (target) {
        navigate(target);
      } else {
        await goToReader();
      }
    } catch (err) {
      setActionError((err as Error).message || 'நூலைத் திறக்க முடியவில்லை.');
    } finally {
      setBusyAction(null);
    }
  };

  /* ------------------------- collection (parent book) ------------------------- */

  if (collection) {
    return (
      <div className="container page book-page">
        <nav className="breadcrumb" aria-label="வழிகாட்டி">
          <Link to="/library">நூலகம்</Link>
          <span aria-hidden="true"> / </span>
          <Link to={`/category/${collection.category}`}>{collection.categoryLabel}</Link>
        </nav>

        <article className="book-hero">
          <div className="book-hero__cover">
            <BookCover
              bookId={collection.volumes[0]?.bookId ?? collection.collectionId}
              title={collection.title}
              coverUrl={collection.coverUrl}
              size="hero"
              eager
            />
          </div>
          <div className="book-hero__info">
            <p className="eyebrow">
              <Link to={`/category/${collection.category}`}>{collection.categoryLabel}</Link>
            </p>
            <h1 className="page-title">{collection.title}</h1>
            {collection.subtitle ? <p className="book-subtitle">{collection.subtitle}</p> : null}
            {collection.author ? <p className="book-author">{collection.author}</p> : null}
            <dl className="book-facts">
              <div className="book-facts__row">
                <dt>தொகுதிகள்</dt>
                <dd>{formatNumber(collection.volumeCount)}</dd>
              </div>
              <div className="book-facts__row">
                <dt>மொழி</dt>
                <dd>தமிழ்</dd>
              </div>
            </dl>
            {collection.description ? (
              <p className="book-description">{truncateText(collection.description, 900)}</p>
            ) : null}
          </div>
        </article>

        <section className="book-toc" aria-labelledby="collection-volumes-title">
          <header className="section-head section-head--left">
            <h2 id="collection-volumes-title" className="section-title">
              காண்டங்கள்
            </h2>
            <p className="section-lead">காண்டத்தைத் தேர்ந்தெடுத்து அத்தியாயங்களையும் பதங்களையும் வாசிக்கவும்.</p>
          </header>
          <ul className="book-list" role="list">
            {collection.volumes.map((volume) => {
              const localVol = getLocal(volume.bookId);
              return (
                <li key={volume.bookId} className="book-list__item">
                  <Link to={`/books/${volume.bookId}`} className="book-list__cover" aria-hidden="true" tabIndex={-1}>
                    <BookCover bookId={volume.bookId} title={formatSbVolumeTitle(volume.volumeLabel ?? volume.title, volume.bookId)} coverUrl={volume.coverUrl} size="thumb" />
                  </Link>
                  <div className="book-list__body">
                    <h3 className="book-list__title">
                      <Link to={`/books/${volume.bookId}`} className="toc-link toc-link--top">
                        {formatSbVolumeTitle(volume.volumeLabel ?? volume.title, volume.bookId)}
                      </Link>
                    </h3>
                    {volume.subtitle ? <p className="book-list__subtitle">{volume.subtitle}</p> : null}
                    <p className="book-list__meta">
                      {formatNumber(volume.stats.sectionCount)} பகுதிகள் · {formatNumber(volume.stats.charCount)} எழுத்துகள் · ஆஃப்லைன் {formatBytes(volume.fileSize)}
                      {localVol ? ` · ✓ பதிவிறக்கப்பட்டது (v${localVol.version})` : ''}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    );
  }

  /* ------------------------- states without manifest ------------------------- */

  if (!manifest && local) {
    return (
      <div className="container page book-page">
        <nav className="breadcrumb" aria-label="வழிகாட்டி">
          <Link to="/library">← நூலகம்</Link>
        </nav>
        <header className="page-head">
          <h1 className="page-title">{local.title}</h1>
          <p className="page-sub">உங்கள் சாதனத்தில் சேமிக்கப்பட்ட ஆஃப்லைன் நகல் · பதிப்பு v{local.version}</p>
        </header>
        <Notice tone="warning">
          இந்த நூல் தற்போது வெளியிடப்பட்ட பொது பட்டியலில் இல்லை (வெளியிடப்படவில்லை அல்லது நீக்கப்பட்டிருக்கலாம்). உங்கள்
          சாதனத்தில் ஏற்கனவே பதிவிறக்கிய நகலை ஆஃப்லைனில் வாசிக்கலாம்.
        </Notice>
        {actionError ? <Notice tone="error">{actionError}</Notice> : null}
        <div className="book-actions">
          <button type="button" className="btn btn--primary" onClick={() => navigate(`/read/${encodeURIComponent(bookId)}`)}>
            சேமித்த நகலை வாசிக்க
          </button>
          {!confirmRemove ? (
            <button type="button" className="btn btn--ghost" onClick={() => setConfirmRemove(true)}>
              ஆஃப்லைனிலிருந்து நீக்கு
            </button>
          ) : (
            <span className="book-actions__confirm" role="group" aria-label="நீக்குதலை உறுதிப்படுத்து">
              <span>நிச்சயமா நீக்க வேண்டுமா?</span>
              <button type="button" className="btn btn--danger" onClick={() => void handleRemove()} disabled={busyAction !== null}>
                ஆம், நீக்கு
              </button>
              <button type="button" className="btn btn--quiet" onClick={() => setConfirmRemove(false)}>
                ரத்து
              </button>
            </span>
          )}
        </div>
      </div>
    );
  }

  if (!manifest) {
    if (catalogueLoading || !catalogue) {
      return (
        <div className="container page">
          {catalogueLoading ? (
            <LoadingState label="நூல் விவரங்கள் ஏற்றப்படுகின்றன…" />
          ) : (
            <Notice tone="error">
              {catalogueError ?? 'நூல் பட்டியலைப் பெற முடியவில்லை.'}{' '}
              <button type="button" className="btn btn--quiet btn--inline" onClick={() => void refreshCatalogue()}>
                மீண்டும் முயலவும்
              </button>
            </Notice>
          )}
        </div>
      );
    }
    return (
      <div className="container page">
        <nav className="breadcrumb" aria-label="வழிகாட்டி">
          <Link to="/library">← நூலகம்</Link>
        </nav>
        <EmptyState title="இந்த நூல் கிடைக்கவில்லை.">
          <p>நீங்கள் தேடிய நூல் வெளியிடப்படவில்லை அல்லது பட்டியலிலிருந்து நீக்கப்பட்டிருக்கலாம்.</p>
          <p>
            <Link to="/library" className="text-link">
              நூலகத்திற்குச் செல்ல
            </Link>
          </p>
        </EmptyState>
      </div>
    );
  }

  /* ------------------------------ book page ------------------------------ */

  const isOutdated = updateAvailable(manifest);
  const savedNode =
    position && toc
      ? findNode(
          toc,
          (n) =>
            Boolean(n.unitId) &&
            ((position.unitId !== undefined && n.unitId === position.unitId) ||
              (!position.unitId && n.sectionId === position.sectionId)),
        )
      : undefined;
  const savedLabel = position ? position.unitLabel ?? savedNode?.label ?? null : null;
  const errorText = actionError ?? downloadError ?? null;
  const busy = busyAction !== null || downloading;

  return (
    <div className="container page book-page">
      <nav className="breadcrumb" aria-label="வழிகாட்டி">
        <Link to="/library">நூலகம்</Link>
        <span aria-hidden="true"> / </span>
        {manifest.collectionId ? (
          <Link to={`/books/${manifest.collectionId}`}>
            {getCollection(catalogue, manifest.collectionId)?.title ?? manifest.categoryLabel}
          </Link>
        ) : (
          <Link to={`/category/${manifest.category}`}>{manifest.categoryLabel}</Link>
        )}
      </nav>

      <article className="book-hero">
        <div className="book-hero__cover">
          <BookCover bookId={manifest.bookId} title={formatSbVolumeTitle(manifest.title, manifest.bookId)} coverUrl={manifest.coverUrl} size="hero" eager />
        </div>
        <div className="book-hero__info">
          <p className="eyebrow">
            <Link to={`/category/${manifest.category}`}>{manifest.categoryLabel}</Link>
          </p>
          <h1 className="page-title">{formatSbVolumeTitle(manifest.title, manifest.bookId)}</h1>
          {manifest.subtitle ? <p className="book-subtitle">{manifest.subtitle}</p> : null}
          {manifest.author ? <p className="book-author">{manifest.author}</p> : null}
          <dl className="book-facts">
            {manifest.translator ? (
              <div className="book-facts__row">
                <dt>மொழிபெயர்ப்பு</dt>
                <dd>{manifest.translator}</dd>
              </div>
            ) : null}
            {manifest.publisher ? (
              <div className="book-facts__row">
                <dt>வெளியீடு</dt>
                <dd>{manifest.publisher}</dd>
              </div>
            ) : null}
            <div className="book-facts__row">
              <dt>மொழி</dt>
              <dd>{manifest.language === 'ta' ? 'தமிழ்' : manifest.language}</dd>
            </div>
            <div className="book-facts__row">
              <dt>பகுதிகள்</dt>
              <dd>{formatNumber(manifest.stats.sectionCount)}</dd>
            </div>
            <div className="book-facts__row">
              <dt>எழுத்துகள்</dt>
              <dd>{formatNumber(manifest.stats.charCount)}</dd>
            </div>
            <div className="book-facts__row">
              <dt>ஆஃப்லைன் அளவு</dt>
              <dd>{formatBytes(manifest.fileSize)}</dd>
            </div>
          </dl>

          {manifest.description ? (
            <p className="book-description">{truncateText(manifest.description, 900)}</p>
          ) : null}

          {errorText ? <Notice tone="error">{errorText}</Notice> : null}

          <div className="book-actions">
            <button type="button" className="btn btn--primary" onClick={() => void handleRead()} disabled={busy}>
              {downloading || busyAction === 'read'
                ? local
                  ? 'திறக்கிறது…'
                  : 'பதிவிறக்கி வாசிக்கிறது…'
                : local
                  ? position
                    ? 'வாசிப்பைத் தொடரவும்'
                    : 'வாசிக்கத் தொடங்கு'
                  : 'பதிவிறக்கி வாசிக்க'}
            </button>
            {local ? (
              <>
                <button type="button" className="btn btn--ghost" onClick={() => void handleDownload()} disabled={busy}>
                  {downloading || busyAction === 'download'
                    ? 'பதிவிறக்குகிறது…'
                    : isOutdated
                      ? `புதிய பதிப்பைப் பதிவிறக்கு (v${manifest.version})`
                      : 'மீண்டும் பதிவிறக்கு'}
                </button>
                {!confirmRemove ? (
                  <button type="button" className="btn btn--quiet" onClick={() => setConfirmRemove(true)} disabled={busy}>
                    ஆஃப்லைனிலிருந்து நீக்கு
                  </button>
                ) : (
                  <span className="book-actions__confirm" role="group" aria-label="நீக்குதலை உறுதிப்படுத்து">
                    <span>நிச்சயமா நீக்க வேண்டுமா?</span>
                    <button type="button" className="btn btn--danger" onClick={() => void handleRemove()} disabled={busyAction !== null}>
                      ஆம், நீக்கு
                    </button>
                    <button type="button" className="btn btn--quiet" onClick={() => setConfirmRemove(false)}>
                      ரத்து
                    </button>
                  </span>
                )}
              </>
            ) : (
              <Link to="/downloads" className="btn btn--ghost">
                பதிவிறக்கங்கள்
              </Link>
            )}
          </div>

          <p className="book-local-status" role="status">
            {local ? (
              <>
                ✓ ஆஃப்லைனில் சேமிக்கப்பட்டுள்ளது · பதிப்பு v{local.version} · {formatDateTime(local.downloadedAt)}
                {isOutdated ? ` · புதிய பதிப்பு v${manifest.version} கிடைக்கிறது` : ''}
              </>
            ) : downloading ? (
              'சரிபார்ப்புடன் பதிவிறக்குகிறது…'
            ) : (
              'ஆஃப்லைனில் வாசிக்க இந்த நூலை உங்கள் சாதனத்தில் பதிவிறக்கவும்.'
            )}
          </p>
          {savedLabel ? <p className="book-saved-position">கடைசியாக வாசித்த இடம்: {savedLabel}</p> : null}
        </div>
      </article>

      <section className="book-toc" aria-labelledby="book-toc-title">
        <header className="section-head section-head--left">
          <h2 id="book-toc-title" className="section-title">
            உள்ளடக்கம்
          </h2>
          <p className="section-lead">
            {manifest.tocSummary.totalEntries > 0
              ? `மூல EPUB-இன் உள்ளடக்க அட்டவணைப்படி ${formatNumber(manifest.tocSummary.totalEntries)} குறிப்புகள்.`
              : 'மூல EPUB-இன் உள்ளடக்க அட்டவணை.'}
          </p>
        </header>

        {tocLoading ? (
          <p className="muted" role="status">
            உள்ளடக்க அட்டவணை ஏற்றப்படுகிறது…
          </p>
        ) : toc && toc.length > 0 ? (
          <TocList toc={toc} bookId={manifest.bookId} />
        ) : (
          <>
            {tocError ? (
              <Notice tone="info">
                முழு உள்ளடக்க அட்டவணையை இப்போது பெற முடியவில்லை (இணைய இணைப்பு இல்லை). நூலைப் பதிவிறக்கிய பிறகு முழுப்
                பட்டியலும் இங்கே கிடைக்கும். இதோ முதன்மைப் பிரிவுகள்:
              </Notice>
            ) : null}
            {manifest.tocSummary.topLevel.length > 0 ? (
              <ol className="toc-list toc-list--fallback">
                {manifest.tocSummary.topLevel.map((label, index) => (
                  <li key={`${label}-${index}`} className="toc-item">
                    <button
                      type="button"
                      className="toc-link toc-link--top toc-button"
                      onClick={() => void handlePickFallback(label)}
                      disabled={busyAction !== null}
                    >
                      {label}
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">இந்த நூலுக்கு உள்ளடக்க அட்டவணை எதுவும் மூல கோப்பில் இல்லை.</p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
