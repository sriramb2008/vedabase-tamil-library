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
import { applyActiveTime } from '../../shared/readingStats';
import type { DailyAggregate, ReadingSession } from '../../shared/types';
import { getDb } from '../lib/db';
import { useSettings } from './SettingsContext';

export interface RecordActiveInput {
  bookId: string;
  dayKey: string;
  deltaMs: number;
  sessionId: string;
  startedAt: string;
  endedAt: string;
  isNewSession: boolean;
}

interface ReadingDataContextValue {
  daily: Record<string, DailyAggregate>;
  sessions: ReadingSession[];
  loaded: boolean;
  /** Persist measured active reading time (never called with invented time). */
  recordActive: (input: RecordActiveInput) => Promise<void>;
  reload: () => Promise<void>;
}

const ReadingDataContext = createContext<ReadingDataContextValue | null>(null);

function sortSessions(sessions: ReadingSession[]): ReadingSession[] {
  return [...sessions].sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));
}

export function ReadingDataProvider({ children }: { children: ReactNode }) {
  const { settingsRef } = useSettings();
  const [daily, setDaily] = useState<Record<string, DailyAggregate>>({});
  const [sessions, setSessions] = useState<ReadingSession[]>([]);
  const [loaded, setLoaded] = useState(false);
  const writeChain = useRef<Promise<void>>(Promise.resolve());

  const loadAll = useCallback(async () => {
    try {
      const db = await getDb();
      const allDaily = (await db.getAll('daily')) as DailyAggregate[];
      const allSessions = (await db.getAll('sessions')) as ReadingSession[];
      const map: Record<string, DailyAggregate> = {};
      for (const d of allDaily) map[d.dayKey] = d;
      setDaily(map);
      setSessions(sortSessions(allSessions));
    } catch {
      // If IndexedDB is unavailable the UI still works; stats stay empty until storage is possible.
    }
  }, []);

  const reload = useCallback(async () => {
    await loadAll();
    setLoaded(true);
  }, [loadAll]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const recordActive = useCallback(async (input: RecordActiveInput) => {
    const run = async (): Promise<void> => {
      const delta = Math.max(0, Math.round(input.deltaMs));
      if (delta <= 0) return;
      const db = await getDb();
      const nowIso = new Date().toISOString();
      const prevDaily = await db.get('daily', input.dayKey);
      const nextDaily = applyActiveTime(
        prevDaily,
        input.dayKey,
        delta,
        settingsRef.current.dailyGoalMinutes,
        nowIso,
        input.isNewSession ? 1 : 0,
      );
      const prevSession = await db.get('sessions', input.sessionId);
      const nextSession: ReadingSession = prevSession
        ? { ...prevSession, activeMs: prevSession.activeMs + delta, endedAt: input.endedAt }
        : {
            id: input.sessionId,
            bookId: input.bookId,
            startedAt: input.startedAt,
            endedAt: input.endedAt,
            activeMs: delta,
            dayKey: input.dayKey,
          };
      await db.put('daily', nextDaily, input.dayKey);
      await db.put('sessions', nextSession, input.sessionId);
      setDaily((prev) => ({ ...prev, [input.dayKey]: nextDaily }));
      setSessions((prev) => sortSessions([...prev.filter((s) => s.id !== nextSession.id), nextSession]));
    };
    const next = writeChain.current.catch(() => undefined).then(run);
    writeChain.current = next.catch(() => undefined);
    return next;
  }, [settingsRef]);

  const value = useMemo<ReadingDataContextValue>(
    () => ({ daily, sessions, loaded, recordActive, reload }),
    [daily, sessions, loaded, recordActive, reload],
  );

  return <ReadingDataContext.Provider value={value}>{children}</ReadingDataContext.Provider>;
}

export function useReadingData(): ReadingDataContextValue {
  const ctx = useContext(ReadingDataContext);
  if (!ctx) throw new Error('useReadingData must be used inside ReadingDataProvider');
  return ctx;
}
