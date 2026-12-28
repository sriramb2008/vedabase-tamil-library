import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { SETTINGS_LIMITS } from '../../shared/constants';
import type { AppSettings, ReadingSection } from '../../shared/types';
import { clamp } from '../../shared/format';
import type { Bookmark, ReadingPosition, StoredBundle } from '../../shared/types';
import { Header } from '../components/Header';
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  ListIcon,
} from '../components/Icons';
import { ScriptureView } from '../components/ScriptureView';
import { TocList } from '../components/TocList';
import { useReadingTracker } from '../hooks/useReadingTracker';
import { getDb } from '../lib/db';
import { resolveReaderTarget, tocPathForUnit, unitHref, unitLabel } from '../lib/navigation';
import { bookmarkId, getBookmark, putBookmark, removeBookmark } from '../lib/bookmarks';
import { fetchContentBundle } from '../lib/api';
import { decorateScriptureHtml, detectScriptureSections, READING_SECTION_LABELS } from '../lib/scripture';
import { buildChapters, findChapterForUnit } from '../lib/chapters';
import { createScrollKeyGuard } from '../lib/scrollGuard';
import { useLibrary } from '../state/LibraryContext';
import { useSettings } from '../state/SettingsContext';

type BundleState =
  | { status: 'loading' }
  | { status: 'ready'; stored: StoredBundle }
  | { status: 'missing' };

/**
 * Scripture reader: warm cream page, sticky reading toolbar, centred scripture reference and
 * breadcrumbs derived from the book's own TOC hierarchy, and the source reading unit rendered
 * unchanged inside a comfortable reading column.
 *
 * Every individual text/verse is its own reading unit (derived from the EPUB's TOC targets,
 * heading anchors and standalone verse labels); previous/next and TOC links navigate units.
 * Legacy URLs (`?section=&f=`) and saved positions from earlier versions still resolve.
 *
 * Reading time is tracked only while this page is enabled (bundle loaded), visible, focused and
 * interacted with; the tracker pauses on hidden/blur/idle and yields to other tabs via a lock.
 */
export function ReaderPage() {
  const { bookId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { settings, updateSettings } = useSettings();
  const {
    catalogue,
    getLocal,
    downloadBook,
    isDownloading,
    downloadErrors,
  } = useLibrary();

  const [bundleState, setBundleState] = useState<BundleState>({ status: 'loading' });
  const [savedPosition, setSavedPosition] = useState<ReadingPosition | null>(null);
  const [tocOpen, setTocOpen] = useState(false);
  const tocLabel = typeof document !== 'undefined' && document.documentElement.lang.toLowerCase().startsWith('en')
    ? 'Table of Contents'
    : 'உள்ளடக்கம்';
  const [actionError, setActionError] = useState<string | null>(null);
  const [bookmarked, setBookmarked] = useState(false);

  const articleRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const activeUnitRef = useRef<string | null>(null);
  const restoringRef = useRef(false);
  const lastUnitIdRef = useRef<string | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const scrollGuardRef = useRef(createScrollKeyGuard());
  const sectionAnchorRef = useRef<{ id: string; offset: number } | null>(null);
  const savedPositionRef = useRef(savedPosition);
  savedPositionRef.current = savedPosition;

  const manifest = catalogue?.books.find((b) => b.bookId === bookId);
  const local = getLocal(bookId);
  const downloading = isDownloading(bookId);
  const downloadError = downloadErrors[bookId];

  const bundle = bundleState.status === 'ready' ? bundleState.stored.bundle : null;
  const units = bundle?.units ?? [];

  /* ------------------------- resolve URL / saved target ------------------------- */

  const requestedUnitParam = searchParams.get('unit');
  const requestedSection = searchParams.get('section');
  const requestedFragmentParam = searchParams.get('f');

  const requestedTarget = bundle
    ? resolveReaderTarget(bundle, {
        unitId: requestedUnitParam,
        sectionId: requestedSection,
        fragment: requestedFragmentParam,
      })
    : null;
  const savedTarget =
    bundle && savedPosition
      ? resolveReaderTarget(bundle, {
          unitId: savedPosition.unitId,
          sectionId: savedPosition.sectionId,
          fragment: savedPosition.fragment,
        })
      : null;

  const activeUnitId = requestedTarget?.unitId ?? savedTarget?.unitId ?? units[0]?.id ?? null;
  const activeUnit = activeUnitId ? units.find((u) => u.id === activeUnitId) ?? null : null;
  const activeIndex = activeUnit ? units.findIndex((u) => u.id === activeUnit.id) : -1;
  const usingSavedPosition = Boolean(
    !requestedTarget && savedTarget && activeUnit && savedTarget.unitId === activeUnit.id,
  );
  const usingSavedPositionRef = useRef(usingSavedPosition);
  usingSavedPositionRef.current = usingSavedPosition;
  const activeFragment = requestedTarget?.unitId === activeUnit?.id ? requestedTarget?.fragment : undefined;
  activeUnitRef.current = activeUnit?.id ?? null;

  const tocPath = bundle && activeUnit ? tocPathForUnit(bundle.toc, activeUnit.id) : [];
  const activeLabel = unitLabel(activeUnit, tocPath);
  const currentBookmarkId = bookmarkId(bookId, activeUnit?.id, activeFragment ?? undefined);

  const isEnLocale = typeof document !== 'undefined' && document.documentElement.lang.toLowerCase().startsWith('en');
  const readingSections = settings.readingSections;
  const readingMode = settings.readingMode;
  const activeSections = readingMode === 'advanced' ? readingSections : undefined;
  const chapters = useMemo(() => (bundle ? buildChapters(bundle.toc, bundle.units) : []), [bundle]);
  const unitById = useMemo(
    () => (bundle ? new Map(bundle.units.map((u) => [u.id, u])) : new Map<string, NonNullable<typeof bundle>['units'][number]>()),
    [bundle],
  );
  const chapterIndex = findChapterForUnit(chapters, activeUnit?.id);
  const activeChapter = chapterIndex >= 0 ? chapters[chapterIndex] : null;
  const [bookSections, setBookSections] = useState<ReadingSection[]>([]);
  const [advancedControlsOpen, setAdvancedControlsOpen] = useState<boolean>(
    () => typeof window === 'undefined' || window.innerWidth > 660,
  );
  const activeDecoratedHtml = bundle && activeUnit ? decorateScriptureHtml(activeUnit.html) : '';

  useEffect(() => {
    if (!bundle) {
      setBookSections([]);
      return;
    }
    // Detect available sections from the first units of the book so controls appear immediately.
    const found = new Set<ReadingSection>();
    const limit = Math.min(bundle.units.length, 40);
    for (let i = 0; i < limit && found.size < 4; i++) {
      for (const k of detectScriptureSections(decorateScriptureHtml(bundle.units[i].html))) found.add(k);
    }
    setBookSections(Array.from(found));
  }, [bundle]);

  useEffect(() => {
    if (!activeDecoratedHtml) return;
    const found = detectScriptureSections(activeDecoratedHtml);
    if (found.length === 0) return;
    setBookSections((prev) => (found.every((k) => prev.includes(k)) ? prev : Array.from(new Set([...prev, ...found]))));
  }, [activeDecoratedHtml]);

  const setReadingSections = (next: ReadingSection[]): void => {
    // Keep the reader anchored to the verse currently at the top when page height changes.
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('.reader-advanced-verse'));
    const toolbarHeight = toolbarRef.current?.offsetHeight ?? 0;
    const anchor = nodes
      .map((el) => ({ id: el.id, offset: el.getBoundingClientRect().top - toolbarHeight - 12 }))
      .find((v) => v.offset >= -40);
    if (anchor) sectionAnchorRef.current = anchor;
    void updateSettings({ readingSections: next });
  };
  useLayoutEffect(() => {
    const anchor = sectionAnchorRef.current;
    if (!anchor) return;
    sectionAnchorRef.current = null;
    const el = document.getElementById(anchor.id);
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - anchor.offset;
    window.scrollTo({ top: Math.max(0, top), left: 0, behavior: 'auto' });
  }, [readingSections]);
  const handleModeButton = (mode: AppSettings['readingMode']): void => {
    if (mode === 'advanced' && readingMode === 'advanced') {
      setAdvancedControlsOpen((v) => !v);
      return;
    }
    if (mode === 'advanced') setAdvancedControlsOpen(true);
    void updateSettings({ readingMode: mode, readingModeExplicit: true });
  };
  const goToChapter = (unitId: string): void => {
    saveCurrentPosition();
    const next = new URLSearchParams();
    next.set('unit', unitId);
    setSearchParams(next);
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  };
  useEffect(() => {
    if (readingMode !== 'advanced' || !activeUnit?.id || !activeChapter) return;
    const key = `adv:${activeUnit.id}:${activeFragment ?? ''}`;
    if (!scrollGuardRef.current.shouldScroll(key)) return;
    const raf = window.requestAnimationFrame(() => {
      document.getElementById(`verse-${activeUnit.id}`)?.scrollIntoView({ block: 'start', behavior: 'auto' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [readingMode, activeUnit?.id, activeFragment, activeChapter]);
  const toggleReadingSection = (key: ReadingSection): void => {
    const active = readingSections.includes(key);
    const next = active ? readingSections.filter((k) => k !== key) : [...readingSections, key];
    // Never leave the reader empty: restoring all available sections acts as Show All.
    setReadingSections(next.length > 0 ? next : [...bookSections]);
  };


  const tracker = useReadingTracker(bookId, bundleState.status === 'ready' && Boolean(activeUnit));

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!activeUnit) { if (!cancelled) setBookmarked(false); return; }
      try {
        const b = await getBookmark(bookmarkId(bookId, activeUnit.id, activeFragment ?? undefined));
        if (!cancelled) setBookmarked(Boolean(b));
      } catch { if (!cancelled) setBookmarked(false); }
    })();
    return () => { cancelled = true; };
  }, [bookId, activeUnit?.id, activeFragment]);

  const toggleBookmark = async () => {
    if (!activeUnit || !bundle) return;
    const id = bookmarkId(bookId, activeUnit.id, activeFragment ?? undefined);
    const existing = await getBookmark(id);
    if (existing) {
      await removeBookmark(id);
      setBookmarked(false);
      return;
    }
    const entry: Bookmark = {
      id,
      bookId,
      bookTitle: bundle.metadata.title,
      chapterTitle: tocPath.length > 0 ? tocPath.map((n) => n.label).join(' › ') : undefined,
      unitId: activeUnit.id,
      unitLabel: activeLabel ?? undefined,
      fragment: activeFragment ?? undefined,
      href: unitHref(bookId, activeUnit.id, activeFragment ?? undefined),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await putBookmark(entry);
    setBookmarked(true);
  };

  /* ------------------------- load local bundle + position ------------------------- */

  useEffect(() => {
    let cancelled = false;
    scrollGuardRef.current.reset();
    lastUnitIdRef.current = null;
    restoringRef.current = false;
    activeUnitRef.current = null;
    setBundleState({ status: 'loading' });
    setSavedPosition(null);
    setActionError(null);
    setTocOpen(false);
    void (async () => {
      try {
        const db = await getDb();
        const [stored, position] = await Promise.all([
          db.get('bundles', bookId).catch(() => undefined),
          db.get('positions', bookId).catch(() => undefined),
        ]);
        if (cancelled) return;
        setSavedPosition(position ?? null);
        if (stored) {
          setBundleState({ status: 'ready', stored });
          return;
        }
        // Online-first: read directly from hosted/static content when not downloaded.
        try {
          const bundle = await fetchContentBundle(bookId);
          if (cancelled) return;
          const online: StoredBundle = {
            bookId,
            version: Number((bundle as any).version ?? 1),
            checksum: '',
            bundle,
          };
          setBundleState({ status: 'ready', stored: online });
          return;
        } catch (err) {
          if (cancelled) return;
          setActionError((err as Error).message || 'ஆன்லைனில் உள்ளடக்கத்தை ஏற்ற முடியவில்லை.');
          setBundleState({ status: 'missing' });
          return;
        }
      } catch {
        if (!cancelled) setBundleState({ status: 'missing' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bookId]);

  /* ------------------------------ progress saving ------------------------------ */

  const saveCurrentPosition = useCallback(() => {
    const unitId = activeUnitRef.current;
    const article = articleRef.current;
    if (!unitId || !article || !bundle) return;
    const unit = bundle.units.find((u) => u.id === unitId);
    if (!unit) return;
    const rect = article.getBoundingClientRect();
    const top = rect.top + window.scrollY;
    const height = Math.max(1, article.offsetHeight);
    const ratio = clamp((window.scrollY + window.innerHeight * 0.35 - top) / height, 0, 1);
    const label = unitLabel(unit, tocPathForUnit(bundle.toc, unitId));
    const position: ReadingPosition = {
      bookId,
      sectionId: unit.sectionId,
      unitId,
      ...(label ? { unitLabel: label } : {}),
      scrollRatio: Number(ratio.toFixed(4)),
      updatedAt: new Date().toISOString(),
    };
    void getDb()
      .then((db) => db.put('positions', position, bookId))
      .catch(() => undefined);
  }, [bookId, bundle]);

  useEffect(() => {
    if (bundleState.status !== 'ready') return undefined;
    const onScroll = (): void => {
      if (restoringRef.current) return;
      if (scrollTimerRef.current !== null) return;
      scrollTimerRef.current = window.setTimeout(() => {
        scrollTimerRef.current = null;
        saveCurrentPosition();
      }, 700);
    };
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') saveCurrentPosition();
    };
    const onPageHide = (): void => saveCurrentPosition();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
      saveCurrentPosition();
    };
  }, [bundleState.status, saveCurrentPosition]);

  /* --------------------- scroll to top / restore / fragment --------------------- */

  useEffect(() => {
    const unitId = activeUnit?.id;
    if (!unitId) return undefined;
    const key = `unit:${unitId}:${activeFragment ?? ''}`;
    if (!scrollGuardRef.current.shouldScroll(key)) return undefined;
    const previous = lastUnitIdRef.current;
    lastUnitIdRef.current = unitId;
    restoringRef.current = true;

    const raf = window.requestAnimationFrame(() => {
      const article = articleRef.current;
      const toolbarHeight = toolbarRef.current?.offsetHeight ?? 0;
      const scrollToArticleTop = (): void => {
        if (!article) return;
        const top = article.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: Math.max(0, top - toolbarHeight - 16), left: 0, behavior: 'auto' });
      };

      let placed = false;
      if (activeFragment) {
        const el = document.getElementById(activeFragment);
        if (el && article && article.contains(el)) {
          const y = el.getBoundingClientRect().top + window.scrollY - toolbarHeight - 20;
          window.scrollTo({ top: Math.max(0, y), left: 0, behavior: 'auto' });
          placed = true;
        }
      }
      if (!placed) {
        scrollToArticleTop();
        const isFirstPlacement = previous === null;
        const pos = savedPositionRef.current;
        if (isFirstPlacement && !activeFragment && usingSavedPositionRef.current && pos && article) {
          const extra = Math.max(0, article.offsetHeight - window.innerHeight * 0.6) * clamp(pos.scrollRatio, 0, 1);
          window.scrollTo({ top: window.scrollY + extra, left: 0, behavior: 'auto' });
        }
      }
      window.setTimeout(() => {
        restoringRef.current = false;
      }, 220);
    });

    return () => {
      window.cancelAnimationFrame(raf);
    };
  }, [activeUnit?.id, activeFragment]);

  /* --------------------------------- TOC drawer --------------------------------- */

  useEffect(() => {
    if (!tocOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerCloseRef.current?.focus();
    const focusRaf = window.requestAnimationFrame(() => {
      const active = document.querySelector<HTMLElement>('.reader-drawer .toc-link--active');
      active?.scrollIntoView({ block: 'center' });
    });
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setTocOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      window.cancelAnimationFrame(focusRaf);
    };
  }, [tocOpen]);

  /* --------------------------------- navigation --------------------------------- */

  const goToUnit = (unitId: string, fragment?: string): void => {
    if (!bundle) return;
    if (unitId !== activeUnitRef.current) saveCurrentPosition();
    const next = new URLSearchParams();
    next.set('unit', unitId);
    if (fragment) next.set('f', fragment);
    lastUnitIdRef.current = null;
    setSearchParams(next);
  };

  const handleTocNavigate = (): void => {
    saveCurrentPosition();
    setTocOpen(false);
  };

  const handleArticleClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    const target = event.target as Element | null;
    const anchor = target && typeof target.closest === 'function' ? target.closest('a[data-section-id]') : null;
    if (!anchor || !bundle) return;
    event.preventDefault();
    const sectionId = anchor.getAttribute('data-section-id');
    if (!sectionId) return;
    const fragment = anchor.getAttribute('data-fragment') ?? undefined;
    const resolved = resolveReaderTarget(bundle, { sectionId, fragment });
    if (!resolved) return;
    goToUnit(resolved.unitId, resolved.fragment);
  };

  const handleDownloadAndOpen = async (): Promise<void> => {
    if (!manifest || downloading) return;
    setActionError(null);
    try {
      await downloadBook(manifest);
      const db = await getDb();
      const stored = await db.get('bundles', bookId);
      if (stored) {
        setSavedPosition(null);
        setBundleState({ status: 'ready', stored });
      } else {
        setActionError('பதிவிறக்கம் முடிந்த பிறகும் நூல் கிடைக்கவில்லை. மீண்டும் முயலவும்.');
      }
    } catch (err) {
      setActionError((err as Error).message || 'பதிவிறக்கம் தோல்வியடைந்தது.');
    }
  };

  const changeFontSize = (delta: number): void => {
    const next = clamp(settings.fontSize + delta, SETTINGS_LIMITS.fontSize.min, SETTINGS_LIMITS.fontSize.max);
    if (next !== settings.fontSize) void updateSettings({ fontSize: next });
  };

  /* ------------------------------- empty states ------------------------------- */

  if (!bundle || !activeUnit) {
    const title = manifest?.title ?? local?.title ?? '';
    const errorText = actionError ?? downloadError ?? null;
    return (
      <div className="reader-page reader-page--empty">
        <Header />
        <main id="main-content" className="reader-empty" tabIndex={-1}>
          <div className="reader-empty__inner">
            <Link to={`/books/${encodeURIComponent(bookId)}`} className="breadcrumb">
              ← நூல் பக்கம்
            </Link>
            {bundleState.status === 'loading' ? (
              <div className="state-block" role="status" aria-live="polite" aria-busy="true">
                <p className="state-block__title">நூல் திறக்கப்படுகிறது…</p>
              </div>
            ) : manifest ? (
              <>
                <h1 className="reader-empty__title">{title}</h1>
                <p className="reader-empty__text">
                  ஆஃப்லைன் வாசிப்புக்காக இந்த நூல் முதலில் உங்கள் சாதனத்தில் பதிவிறக்கி, சரிபார்க்கப்பட வேண்டும். பதிவிறக்கம்
                  முடிந்ததும் நீங்கள் விரும்பிய பகுதி இங்கே திறக்கும்.
                </p>
                {errorText ? (
                  <p className="notice notice--error" role="alert">
                    {errorText}
                  </p>
                ) : null}
                <div className="reader-empty__actions">
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => void handleDownloadAndOpen()}
                    disabled={downloading}
                  >
                    {downloading ? 'பதிவிறக்கி சரிபார்க்கிறது…' : 'பதிவிறக்கி வாசி'}
                  </button>
                  <Link to="/downloads" className="btn btn--ghost">
                    பதிவிறக்கங்கள்
                  </Link>
                </div>

              </>
            ) : (
              <>
                <h1 className="reader-empty__title">நூல் கிடைக்கவில்லை</h1>
                <p className="reader-empty__text">
                  இந்த நூல் உங்கள் சாதனத்தில் பதிவிறக்கப்படவில்லை, அல்லது தற்போது வெளியிடப்பட்ட பட்டியலில் இல்லை.
                </p>
                <div className="reader-empty__actions">
                  <button type="button" className="btn btn--primary" onClick={() => navigate('/library')}>
                    நூலகத்திற்குச் செல்ல
                  </button>
                  <Link to={`/books/${encodeURIComponent(bookId)}`} className="btn btn--ghost">
                    நூல் விவரங்கள்
                  </Link>
                </div>
              </>
            )}
          </div>
        </main>
      </div>
    );
  }

  /* --------------------------------- reader UI --------------------------------- */

  const hasPrev = activeIndex > 0;
  const hasNext = activeIndex >= 0 && activeIndex < units.length - 1;
  const prevUnit = hasPrev ? units[activeIndex - 1] : null;
  const nextUnit = hasNext ? units[activeIndex + 1] : null;

  return (
    <div className="reader-page">
      <Header />
      <main id="main-content" className="reader-main" tabIndex={-1}>
        <div className="reader-toolbar" ref={toolbarRef}>
          <div className="reader-toolbar__inner">
            <div className="reader-toolbar__group">
              <Link to={`/books/${encodeURIComponent(bookId)}`} className="reader-tool reader-tool--back" aria-label="நூல் பக்கம் திரும்பு">
                <ArrowLeftIcon width={20} height={20} />
                <span className="reader-tool__label">நூல் பக்கம்</span>
              </Link>
            </div>
            <p className="reader-toolbar__title" title={bundle.metadata.title}>
              {bundle.metadata.title}
            </p>
            <div className="reader-toolbar__group reader-toolbar__group--right">
              <button
                type="button"
                className={bookmarked ? 'reader-tool reader-tool--icon is-active' : 'reader-tool reader-tool--icon'}
                aria-label={bookmarked ? 'புக்மார்க் நீக்கு' : 'புக்மார்க் சேர்'}
                title={bookmarked ? 'புக்மார்க் நீக்கு' : 'புக்மார்க் சேர்'}
                aria-pressed={bookmarked}
                onClick={() => void toggleBookmark()}
              >
                <span aria-hidden="true" style={{ fontSize: '1.1rem', lineHeight: 1 }}>{bookmarked ? '★' : '☆'}</span>
              </button>
              <button
                type="button"
                className="reader-tool reader-tool--icon"
                aria-label="எழுத்துரு அளவைக் குறை"
                title="எழுத்துரு அளவைக் குறை"
                onClick={() => changeFontSize(-1)}
                disabled={settings.fontSize <= SETTINGS_LIMITS.fontSize.min}
              >
                <span aria-hidden="true" className="reader-font-glyph reader-font-glyph--small">
                  அ
                </span>
              </button>
              <button
                type="button"
                className="reader-tool reader-tool--icon"
                aria-label="எழுத்துரு அளவைக் கூட்டு"
                title="எழுத்துரு அளவைக் கூட்டு"
                onClick={() => changeFontSize(1)}
                disabled={settings.fontSize >= SETTINGS_LIMITS.fontSize.max}
              >
                <span aria-hidden="true" className="reader-font-glyph reader-font-glyph--large">
                  அ
                </span>
              </button>
              <button
                type="button"
                className={`reader-tool reader-tool--toc${tocOpen ? ' is-open' : ''}`}
                aria-label={tocLabel}
                title={tocLabel}
                aria-haspopup="dialog"
                aria-expanded={tocOpen}
                onClick={() => setTocOpen(true)}
              >
                <ListIcon width={20} height={20} />
                <span className="reader-tool__label">{tocLabel}</span>
              </button>
            </div>
          </div>
          
          {bundle ? (
            <div className="reader-view-bar" role="group" aria-label={isEnLocale ? 'Reading display options' : 'வாசிப்புக் காட்சி விருப்பங்கள்'}>
              <div className="reader-view-bar__modes">
                <button
                  type="button"
                  className={`reader-mode-btn${readingMode === 'default' ? ' is-active' : ''}`}
                  aria-pressed={readingMode === 'default'}
                  onClick={() => handleModeButton('default')}
                >
                  {isEnLocale ? 'Default View' : 'இயல்பான வாசிப்பு'}
                </button>
                <button
                  type="button"
                  className={`reader-mode-btn${readingMode === 'advanced' ? ' is-active' : ''}`}
                  aria-pressed={readingMode === 'advanced'}
                  onClick={() => handleModeButton('advanced')}
                >
                  {isEnLocale ? 'Advanced View' : 'மேம்பட்ட வாசிப்பு'}
                </button>
                {readingMode === 'advanced' ? (
                  <button
                    type="button"
                    className={`reader-view-collapse${advancedControlsOpen ? ' is-open' : ''}`}
                    aria-label={advancedControlsOpen
                      ? (isEnLocale ? 'Collapse reading options' : 'வாசிப்பு விருப்பங்களை மூடு')
                      : (isEnLocale ? 'Expand reading options' : 'வாசிப்பு விருப்பங்களைத் திற')}
                    aria-expanded={advancedControlsOpen}
                    aria-controls="reader-advanced-controls"
                    title={advancedControlsOpen
                      ? (isEnLocale ? 'Collapse reading options' : 'வாசிப்பு விருப்பங்களை மூடு')
                      : (isEnLocale ? 'Expand reading options' : 'வாசிப்பு விருப்பங்களைத் திற')}
                    onClick={() => setAdvancedControlsOpen((v) => !v)}
                  >
                    <ChevronRightIcon width={20} height={20} />
                  </button>
                ) : null}
              </div>
              <div
                id="reader-advanced-controls"
                className={`reader-advanced-controls${readingMode === 'advanced' && advancedControlsOpen ? ' is-open' : ''}`}
              >
                <div className="reader-advanced-controls__inner">
                  {readingMode === 'advanced' && bookSections.length > 0 ? (
                    <div className="reader-view-bar__chips">
                      {bookSections.map((key) => {
                        const active = readingSections.includes(key);
                        return (
                          <button
                            key={key}
                            type="button"
                            className={`reader-view-chip${active ? ' is-active' : ''}`}
                            aria-pressed={active}
                            onClick={() => toggleReadingSection(key)}
                          >
                            <span className="reader-view-chip__dot" aria-hidden="true" />
                            {READING_SECTION_LABELS[key][isEnLocale ? 'en' : 'ta']}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        className="reader-view-chip reader-view-chip--all"
                        onClick={() => setReadingSections([...bookSections])}
                      >
                        {isEnLocale ? 'Show All' : 'அனைத்தும்'}
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>

        <div className="reader-sheet">
          <header className="reader-ref">
            {bundle.metadata.author ? <p className="reader-ref__eyebrow">{bundle.metadata.author}</p> : null}
            <h1 className="reader-ref__book">{bundle.metadata.title}</h1>
            <nav className="reader-crumbs" aria-label="வழிகாட்டி">
              <Link to={`/books/${encodeURIComponent(bookId)}`} className="reader-crumbs__link">
                நூல் பக்கம்
              </Link>
              {tocPath.map((crumb, index) => {
                const isLast = index === tocPath.length - 1;
                const isActiveUnit = crumb.unitId === activeUnit.id;
                return (
                  <span key={crumb.id} className="reader-crumbs__item">
                    <span className="reader-crumbs__sep" aria-hidden="true">
                      ›
                    </span>
                    {isActiveUnit || !crumb.unitId ? (
                      <span
                        className={`reader-crumbs__current${isLast ? ' reader-crumbs__current--active' : ''}`}
                        aria-current={isLast ? 'page' : undefined}
                      >
                        {crumb.label}
                      </span>
                    ) : (
                      <Link
                        to={unitHref(bookId, crumb.unitId)}
                        className="reader-crumbs__link"
                        onClick={() => saveCurrentPosition()}
                      >
                        {crumb.label}
                      </Link>
                    )}
                  </span>
                );
              })}
            </nav>
            <p className="reader-ref__position">
              பிரிவு {activeIndex + 1} / {units.length}
              {activeUnit.label ? ` · ${activeUnit.label}` : ''}
            </p>
          </header>

          <article
            className="reader-article"
            ref={articleRef}
            aria-label={`${bundle.metadata.title} — ${activeLabel ?? 'உரை'}`}
            onClick={handleArticleClick}
          >
            {readingMode === 'advanced' && activeChapter ? (
              <div className="reader-advanced-chapter" data-chapter={activeChapter.id}>
                {activeChapter.unitIds.map((uid) => {
                  const unit = unitById.get(uid);
                  if (!unit) return null;
                  return (
                    <section
                      key={uid}
                      id={`verse-${uid}`}
                      className={`reader-advanced-verse${uid === activeUnit.id ? ' is-target' : ''}`}
                    >
                      <ScriptureView html={unit.html} sections={activeSections} />
                    </section>
                  );
                })}
              </div>
            ) : (
              <ScriptureView key={activeUnit.id} html={activeUnit.html} sections={activeSections} />
            )}
          </article>

          <nav className="reader-pager" aria-label="பிரிவு வழிசெலுத்துதல்">
            {readingMode === 'advanced' && activeChapter ? (
              <>
                <button
                  type="button"
                  className="reader-pager__btn"
                  onClick={() => chapterIndex > 0 && goToChapter(chapters[chapterIndex - 1].unitIds[0])}
                  disabled={chapterIndex <= 0}
                  title={chapterIndex > 0 ? chapters[chapterIndex - 1].label : undefined}
                >
                  <ChevronLeftIcon width={20} height={20} />
                  <span>{isEnLocale ? 'Previous Chapter' : 'முந்தைய அத்தியாயம்'}</span>
                </button>
                <button type="button" className="reader-pager__btn reader-pager__btn--center" onClick={() => setTocOpen(true)}>
                  <ListIcon width={20} height={20} />
                  <span>உள்ளடக்கம்</span>
                </button>
                <button
                  type="button"
                  className="reader-pager__btn"
                  onClick={() => chapterIndex < chapters.length - 1 && goToChapter(chapters[chapterIndex + 1].unitIds[0])}
                  disabled={chapterIndex >= chapters.length - 1}
                  title={chapterIndex < chapters.length - 1 ? chapters[chapterIndex + 1].label : undefined}
                >
                  <span>{isEnLocale ? 'Next Chapter' : 'அடுத்த அத்தியாயம்'}</span>
                  <ChevronRightIcon width={20} height={20} />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="reader-pager__btn"
                  onClick={() => prevUnit && goToUnit(prevUnit.id)}
                  disabled={!prevUnit}
                  title={prevUnit ? unitLabel(prevUnit, tocPathForUnit(bundle.toc, prevUnit.id)) ?? undefined : undefined}
                >
                  <ChevronLeftIcon width={20} height={20} />
                  <span>முந்தைய பிரிவு</span>
                </button>
                <button type="button" className="reader-pager__btn reader-pager__btn--center" onClick={() => setTocOpen(true)}>
                  <ListIcon width={20} height={20} />
                  <span>உள்ளடக்கம்</span>
                </button>
                <button
                  type="button"
                  className="reader-pager__btn"
                  onClick={() => nextUnit && goToUnit(nextUnit.id)}
                  disabled={!nextUnit}
                  title={nextUnit ? unitLabel(nextUnit, tocPathForUnit(bundle.toc, nextUnit.id)) ?? undefined : undefined}
                >
                  <span>அடுத்த பிரிவு</span>
                  <ChevronRightIcon width={20} height={20} />
                </button>
              </>
            )}
          </nav>
        </div>
      </main>

      <div
        className={`reader-drawer${tocOpen ? ' is-open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-hidden={!tocOpen}
        aria-labelledby="reader-drawer-title"
        inert={!tocOpen}
      >
          <div className="reader-drawer__overlay" onClick={() => setTocOpen(false)} aria-hidden="true" />
          <aside className="reader-drawer__panel">
            <div className="reader-drawer__head">
              <div>
                <p className="reader-drawer__eyebrow">உள்ளடக்கம்</p>
                <h2 id="reader-drawer-title" className="reader-drawer__title">
                  {bundle.metadata.title}
                </h2>
              </div>
              <button
                type="button"
                ref={drawerCloseRef}
                className="icon-btn"
                aria-label="உள்ளடக்கத்தை மூடு"
                onClick={() => setTocOpen(false)}
              >
                <CloseIcon />
              </button>
            </div>
            <div className="reader-drawer__body">
              <TocList
                toc={bundle.toc}
                bookId={bookId}
                onNavigate={handleTocNavigate}
                ariaLabel="நூல் உள்ளடக்கம்"
                activeUnitId={activeUnit.id}
              />
            </div>
          </aside>
      </div>
    </div>
  );
}
