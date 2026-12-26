import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { BookManifest, Catalogue, LocalBookMeta, SyncMeta } from '../../shared/types';
import { fetchCatalogueApi, fetchContentBuffer } from '../lib/api';
import { fetchCoverBlob } from '../lib/covers';
import { getDb } from '../lib/db';
import { isMeteredConnection } from '../lib/settings';
import { planSync, verifyBundleForManifest } from '../lib/syncCore';
import { useSettings } from './SettingsContext';

export interface DownloadManyResult {
  succeeded: number;
  failed: number;
}

export interface SyncStatus {
  mode: 'manual' | 'auto';
  total: number;
  done: number;
  failed: number;
  currentBookId: string | null;
}

interface LibraryContextValue {
  catalogue: Catalogue | null;
  catalogueLoading: boolean;
  catalogueError: string | null;
  offline: boolean;
  localBooks: LocalBookMeta[];
  localLoaded: boolean;
  downloadingIds: Set<string>;
  downloadErrors: Record<string, string>;
  syncStatus: SyncStatus | null;
  lastSyncAt: string | null;
  refreshCatalogue: (opts?: { silent?: boolean }) => Promise<void>;
  downloadBook: (manifest: BookManifest) => Promise<void>;
  downloadMany: (manifests: BookManifest[], opts?: { mode?: 'manual' | 'auto' }) => Promise<DownloadManyResult>;
  removeDownload: (bookId: string) => Promise<void>;
  clearDownloadError: (bookId: string) => void;
  getLocal: (bookId: string) => LocalBookMeta | undefined;
  isDownloading: (bookId: string) => boolean;
  updateAvailable: (manifest: BookManifest) => boolean;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

function sortLocalBooks(list: LocalBookMeta[]): LocalBookMeta[] {
  return [...list].sort((a, b) => b.downloadedAt.localeCompare(a.downloadedAt));
}

function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return 'பதிவிறக்கம் தோல்வியடைந்தது. மீண்டும் முயலவும்.';
}

function notifyOtherTabs(): void {
  try {
    localStorage.setItem('vb_library_changed', `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  } catch {
    // Cross-tab notification is best-effort.
  }
}

export function LibraryProvider({ children }: { children: ReactNode }) {
  const { settingsRef, loaded: settingsLoaded } = useSettings();
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [catalogueLoading, setCatalogueLoading] = useState(true);
  const [catalogueError, setCatalogueError] = useState<string | null>(null);
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' ? navigator.onLine === false : false);
  const [localBooks, setLocalBooks] = useState<LocalBookMeta[]>([]);
  const [localLoaded, setLocalLoaded] = useState(false);
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(new Set());
  const [downloadErrors, setDownloadErrors] = useState<Record<string, string>>({});
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [bootLoaded, setBootLoaded] = useState(false);

  const catalogueRef = useRef<Catalogue | null>(null);
  const localRef = useRef<LocalBookMeta[]>([]);
  const syncMetaRef = useRef<SyncMeta>({});
  const inFlightRef = useRef(new Map<string, Promise<void>>());
  const autoRunningRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const applyLocalBooks = useCallback((next: LocalBookMeta[]) => {
    const sorted = sortLocalBooks(next);
    localRef.current = sorted;
    if (mountedRef.current) setLocalBooks(sorted);
  }, []);

  const reloadLocalFromDb = useCallback(async () => {
    try {
      const db = await getDb();
      const metas = (await db.getAll('localBooks')) as LocalBookMeta[];
      applyLocalBooks(metas);
    } catch {
      // Ignore storage read errors; existing state remains.
    }
  }, [applyLocalBooks]);

  /* ----------------------- single book download ----------------------- */

  const downloadBook = useCallback(
    (manifest: BookManifest): Promise<void> => {
      const existing = inFlightRef.current.get(manifest.bookId);
      if (existing) return existing;

      const task = (async () => {
        if (mountedRef.current) {
          setDownloadingIds((prev) => new Set(prev).add(manifest.bookId));
          setDownloadErrors((prev) => {
            if (!(manifest.bookId in prev)) return prev;
            const next = { ...prev };
            delete next[manifest.bookId];
            return next;
          });
        }
        try {
          const buffer = await fetchContentBuffer(manifest.bookId);
          // Verify the SHA-256 checksum from the catalogue before anything is stored.
          const bundle = await verifyBundleForManifest(buffer, manifest);
          const db = await getDb();
          const nowIso = new Date().toISOString();
          const meta: LocalBookMeta = {
            bookId: manifest.bookId,
            version: manifest.version,
            checksum: manifest.checksum,
            title: manifest.title,
            category: manifest.category,
            sizeBytes: buffer.byteLength,
            hasCover: Boolean(manifest.coverUrl),
            downloadedAt: nowIso,
          };
          // Positions, sessions and daily aggregates are deliberately left untouched.
          await db.put('bundles', { bookId: manifest.bookId, version: manifest.version, checksum: manifest.checksum, bundle }, manifest.bookId);
          await db.put('localBooks', meta, manifest.bookId);
          if (manifest.coverUrl) {
            try {
              const blob = await fetchCoverBlob(manifest.coverUrl);
              if (blob) await db.put('covers', blob, manifest.bookId);
              else await db.delete('covers', manifest.bookId);
            } catch {
              // Cover caching is best-effort; the fallback emblem is shown if it fails.
            }
          } else {
            try {
              await db.delete('covers', manifest.bookId);
            } catch {
              // ignore
            }
          }
          const others = localRef.current.filter((l) => l.bookId !== manifest.bookId);
          applyLocalBooks([...others, meta]);
          notifyOtherTabs();
        } catch (err) {
          const message = errorMessage(err);
          if (mountedRef.current) {
            setDownloadErrors((prev) => ({ ...prev, [manifest.bookId]: message }));
          }
          throw err;
        } finally {
          if (mountedRef.current) {
            setDownloadingIds((prev) => {
              if (!prev.has(manifest.bookId)) return prev;
              const next = new Set(prev);
              next.delete(manifest.bookId);
              return next;
            });
          }
        }
      })();

      inFlightRef.current.set(manifest.bookId, task);
      void task.finally(() => {
        if (inFlightRef.current.get(manifest.bookId) === task) inFlightRef.current.delete(manifest.bookId);
      });
      return task;
    },
    [applyLocalBooks],
  );

  const persistSyncMeta = useCallback(async (patch: Partial<SyncMeta>) => {
    const next: SyncMeta = { ...syncMetaRef.current, ...patch };
    syncMetaRef.current = next;
    if (mountedRef.current && next.lastSyncAt) setLastSyncAt(next.lastSyncAt);
    try {
      const db = await getDb();
      await db.put('meta', next, 'sync');
    } catch {
      // ignore
    }
  }, []);

  /* ----------------------- multiple book downloads ----------------------- */

  const downloadMany = useCallback(
    async (manifests: BookManifest[], opts?: { mode?: 'manual' | 'auto' }): Promise<DownloadManyResult> => {
      const mode = opts?.mode ?? 'manual';
      const list = Array.from(new Map(manifests.map((m) => [m.bookId, m])).values());
      if (list.length === 0) return { succeeded: 0, failed: 0 };
      let succeeded = 0;
      let failed = 0;
      if (mountedRef.current) {
        setSyncStatus({ mode, total: list.length, done: 0, failed: 0, currentBookId: list[0].bookId });
      }
      for (let i = 0; i < list.length; i += 1) {
        const manifest = list[i];
        if (mountedRef.current) {
          setSyncStatus({ mode, total: list.length, done: i, failed, currentBookId: manifest.bookId });
        }
        try {
          await downloadBook(manifest);
          succeeded += 1;
        } catch {
          failed += 1;
        }
        if (mountedRef.current) {
          setSyncStatus({
            mode,
            total: list.length,
            done: i + 1,
            failed,
            currentBookId: i + 1 < list.length ? list[i + 1].bookId : null,
          });
        }
      }
      if (succeeded > 0) await persistSyncMeta({ lastSyncAt: new Date().toISOString() });
      if (mountedRef.current) setSyncStatus(null);
      return { succeeded, failed };
    },
    [downloadBook, persistSyncMeta],
  );

  /* --------------------------- catalogue sync --------------------------- */

  const autoSyncIfNeeded = useCallback(
    async (cat: Catalogue) => {
      if (autoRunningRef.current) return;
      const s = settingsRef.current;
      const local = localRef.current;
      const localIds = new Set(local.map((l) => l.bookId));
      const plan = planSync(cat, local);
      const networkAllowed = !(s.wifiOnlyAuto && isMeteredConnection());
      const freshInstallAll = local.length === 0 && s.firstRunPolicy === 'all' && networkAllowed;
      // Auto-update only re-downloads books that are already local and whose version changed.
      const changedLocal = s.autoUpdate && networkAllowed ? plan.toDownload.filter((m) => localIds.has(m.bookId)) : [];
      const targets = freshInstallAll ? plan.toDownload : changedLocal;
      if (targets.length === 0) return;
      autoRunningRef.current = true;
      try {
        await downloadMany(targets, { mode: 'auto' });
      } finally {
        autoRunningRef.current = false;
      }
    },
    [downloadMany, settingsRef],
  );

  const refreshCatalogue = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (mountedRef.current && !opts?.silent) setCatalogueLoading(true);
      try {
        const cat = await fetchCatalogueApi();
        catalogueRef.current = cat;
        if (mountedRef.current) {
          setCatalogue(cat);
          setCatalogueError(null);
          setOffline(false);
        }
        try {
          const db = await getDb();
          await db.put('catalogue', { catalogue: cat, fetchedAt: new Date().toISOString() }, 'current');
        } catch {
          // Caching the catalogue is best-effort.
        }
        await persistSyncMeta({
          lastSyncAt: new Date().toISOString(),
          libraryVersion: cat.libraryVersion,
          lastSyncError: undefined,
        });
        void autoSyncIfNeeded(cat).catch(() => undefined);
      } catch (err) {
        if (mountedRef.current) {
          setOffline(true);
          if (!catalogueRef.current) {
            setCatalogueError(
              err && typeof err === 'object' && 'message' in err
                ? String((err as { message?: unknown }).message ?? '')
                : 'நூல் பட்டியலைப் பெற முடியவில்லை.',
            );
          }
        }
      } finally {
        if (mountedRef.current) setCatalogueLoading(false);
      }
    },
    [autoSyncIfNeeded, persistSyncMeta],
  );

  /* ------------------------------ boot ------------------------------ */

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const db = await getDb();
        const [metas, cached, syncMeta] = await Promise.all([
          db.getAll('localBooks') as Promise<LocalBookMeta[]>,
          db.get('catalogue', 'current'),
          db.get('meta', 'sync'),
        ]);
        if (cancelled) return;
        applyLocalBooks(metas);
        if (cached?.catalogue) {
          catalogueRef.current = cached.catalogue;
          setCatalogue(cached.catalogue);
        }
        if (syncMeta) {
          syncMetaRef.current = syncMeta;
          if (syncMeta.lastSyncAt) setLastSyncAt(syncMeta.lastSyncAt);
        }
      } catch {
        // IndexedDB unavailable: the app can still fetch the catalogue online (no offline persistence).
      } finally {
        if (!cancelled) {
          setLocalLoaded(true);
          setBootLoaded(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyLocalBooks]);

  useEffect(() => {
    if (!bootLoaded || !settingsLoaded) return;
    void refreshCatalogue();
  }, [bootLoaded, settingsLoaded, refreshCatalogue]);

  useEffect(() => {
    const onOnline = (): void => {
      void refreshCatalogue({ silent: true });
      void reloadLocalFromDb();
    };
    const onOffline = (): void => setOffline(true);
    const onStorage = (e: StorageEvent): void => {
      if (e.key === 'vb_library_changed') void reloadLocalFromDb();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('storage', onStorage);
    };
  }, [refreshCatalogue, reloadLocalFromDb]);

  /* ------------------------------ removal ------------------------------ */

  const removeDownload = useCallback(
    async (bookId: string) => {
      try {
        const db = await getDb();
        await db.delete('bundles', bookId);
        await db.delete('localBooks', bookId);
        await db.delete('covers', bookId);
      } catch {
        // Local state still updates below so the UI does not get stuck.
      }
      applyLocalBooks(localRef.current.filter((l) => l.bookId !== bookId));
      if (mountedRef.current) {
        setDownloadErrors((prev) => {
          if (!(bookId in prev)) return prev;
          const next = { ...prev };
          delete next[bookId];
          return next;
        });
      }
      notifyOtherTabs();
    },
    [applyLocalBooks],
  );

  const clearDownloadError = useCallback((bookId: string) => {
    setDownloadErrors((prev) => {
      if (!(bookId in prev)) return prev;
      const next = { ...prev };
      delete next[bookId];
      return next;
    });
  }, []);

  const localById = useMemo(() => new Map(localBooks.map((l) => [l.bookId, l])), [localBooks]);

  const getLocal = useCallback((bookId: string) => localById.get(bookId), [localById]);
  const isDownloading = useCallback((bookId: string) => downloadingIds.has(bookId), [downloadingIds]);
  const updateAvailable = useCallback(
    (manifest: BookManifest) => {
      const local = localById.get(manifest.bookId);
      if (!local) return false;
      return Number(local.version) !== Number(manifest.version) || local.checksum !== manifest.checksum;
    },
    [localById],
  );

  const value = useMemo<LibraryContextValue>(
    () => ({
      catalogue,
      catalogueLoading,
      catalogueError,
      offline,
      localBooks,
      localLoaded,
      downloadingIds,
      downloadErrors,
      syncStatus,
      lastSyncAt,
      refreshCatalogue,
      downloadBook,
      downloadMany,
      removeDownload,
      clearDownloadError,
      getLocal,
      isDownloading,
      updateAvailable,
    }),
    [
      catalogue,
      catalogueLoading,
      catalogueError,
      offline,
      localBooks,
      localLoaded,
      downloadingIds,
      downloadErrors,
      syncStatus,
      lastSyncAt,
      refreshCatalogue,
      downloadBook,
      downloadMany,
      removeDownload,
      clearDownloadError,
      getLocal,
      isDownloading,
      updateAvailable,
    ],
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryContextValue {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error('useLibrary must be used inside LibraryProvider');
  return ctx;
}
