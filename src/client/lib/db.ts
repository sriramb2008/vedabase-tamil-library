import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AppSettings,
  Bookmark,
  CatalogueCache,
  DailyAggregate,
  LocalBookMeta,
  ReadingPosition,
  ReadingSession,
  ReminderState,
  StoredBundle,
  SyncMeta,
} from '../../shared/types';

/**
 * Local-first IndexedDB schema. Everything the reader accumulates (downloads, reading progress,
 * stats, settings, reminder state) stays on this device. No analytics or tracking is used.
 */
interface VedabaseDBSchema extends DBSchema {
  settings: { key: 'app'; value: AppSettings };
  catalogue: { key: 'current'; value: CatalogueCache };
  localBooks: { key: string; value: LocalBookMeta };
  bundles: { key: string; value: StoredBundle };
  covers: { key: string; value: Blob };
  positions: { key: string; value: ReadingPosition };
  sessions: { key: string; value: ReadingSession };
  daily: { key: string; value: DailyAggregate };
  reminders: { key: 'state'; value: ReminderState };
  meta: { key: 'sync'; value: SyncMeta };
  bookmarks: { key: string; value: Bookmark };
}

export type VedabaseDB = IDBPDatabase<VedabaseDBSchema>;

let dbPromise: Promise<VedabaseDB> | null = null;

export function getDb(): Promise<VedabaseDB> {
  if (!dbPromise) {
    dbPromise = openDB<VedabaseDBSchema>('vedabase-tamil', 2, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
        if (!db.objectStoreNames.contains('catalogue')) db.createObjectStore('catalogue');
        if (!db.objectStoreNames.contains('localBooks')) db.createObjectStore('localBooks');
        if (!db.objectStoreNames.contains('bundles')) db.createObjectStore('bundles');
        if (!db.objectStoreNames.contains('covers')) db.createObjectStore('covers');
        if (!db.objectStoreNames.contains('positions')) db.createObjectStore('positions');
        if (!db.objectStoreNames.contains('sessions')) db.createObjectStore('sessions');
        if (!db.objectStoreNames.contains('daily')) db.createObjectStore('daily');
        if (!db.objectStoreNames.contains('reminders')) db.createObjectStore('reminders');
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        if (!db.objectStoreNames.contains('bookmarks')) db.createObjectStore('bookmarks');
      },
    });
  }
  return dbPromise;
}
