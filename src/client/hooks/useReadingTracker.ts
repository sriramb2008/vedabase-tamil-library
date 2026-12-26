import { useEffect, useRef, useState } from 'react';
import { dayKeyInTimeZone } from '../../shared/readingStats';
import { ReadingTimer } from '../../shared/readingTimer';
import { useReadingData } from '../state/ReadingDataContext';
import { useSettings } from '../state/SettingsContext';

const IDLE_TIMEOUT_MS = 120_000;
const LOCK_KEY = 'vb_reader_active_tab';
const LOCK_TTL_MS = 6_000;
const FLUSH_INTERVAL_MS = 10_000;

interface LockInfo {
  id: string;
  expiresAt: number;
}

interface PendingEntry {
  bookId: string;
  dayKey: string;
  ms: number;
}

interface DaySession {
  id: string;
  startedAt: string;
  isNew: boolean;
}

function randomId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    // fall through
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function readLock(): LockInfo | null {
  try {
    const raw = localStorage.getItem(LOCK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LockInfo>;
    if (typeof parsed.id === 'string' && typeof parsed.expiresAt === 'number') return { id: parsed.id, expiresAt: parsed.expiresAt };
  } catch {
    // unreadable lock treated as absent
  }
  return null;
}

/** Try to become the single counting tab. Returns false while another live tab holds the lock. */
function tryAcquireLock(tabId: string, now: number): boolean {
  try {
    const lock = readLock();
    if (lock && lock.id !== tabId && lock.expiresAt >= now) return false;
    localStorage.setItem(LOCK_KEY, JSON.stringify({ id: tabId, expiresAt: now + LOCK_TTL_MS }));
    const verify = readLock();
    return !verify || verify.id === tabId;
  } catch {
    // Storage blocked: cross-tab coordination is impossible, still count in this tab.
    return true;
  }
}

/** Renew the lock if we still own it (or it expired); false if another tab took over. */
function renewLock(tabId: string, now: number): boolean {
  try {
    const lock = readLock();
    if (lock && lock.id !== tabId && lock.expiresAt >= now) return false;
    localStorage.setItem(LOCK_KEY, JSON.stringify({ id: tabId, expiresAt: now + LOCK_TTL_MS }));
    return true;
  } catch {
    return true;
  }
}

function releaseLock(tabId: string): void {
  try {
    const lock = readLock();
    if (!lock || lock.id === tabId) localStorage.removeItem(LOCK_KEY);
  } catch {
    // ignore
  }
}

export interface ReadingTrackerState {
  /** True while this tab is actively counting reading time. */
  isTracking: boolean;
  /** True when another tab is currently the active counting tab. */
  waitingForOtherTab: boolean;
}

/**
 * Counts reading time only while
 * - the reader page is enabled (a book is actually open on screen),
 * - the tab is visible and the window is focused,
 * - the user interacted within the last 2 minutes (idle timeout),
 * - and this tab owns the cross-tab reader lock (no double counting across tabs).
 *
 * Measured milliseconds are flushed to IndexedDB every ~10s and on pause/unmount.
 */
export function useReadingTracker(bookId: string, enabled: boolean): ReadingTrackerState {
  const { recordActive } = useReadingData();
  const { settingsRef } = useSettings();
  const recordRef = useRef(recordActive);
  const [isTracking, setIsTracking] = useState(false);
  const [waitingForOtherTab, setWaitingForOtherTab] = useState(false);
  const tabIdRef = useRef<string>('');
  if (!tabIdRef.current) tabIdRef.current = randomId();

  useEffect(() => {
    recordRef.current = recordActive;
  }, [recordActive]);

  useEffect(() => {
    if (!enabled) return undefined;

    const tabId = tabIdRef.current;
    const timer = new ReadingTimer(IDLE_TIMEOUT_MS);
    let disposed = false;
    let ownsLock = false;
    let tickTimer: number | null = null;
    let flushTimer: number | null = null;
    let flushing = false;
    let flushAgain = false;

    const pending = new Map<string, PendingEntry>();
    const daySessions = new Map<string, DaySession>();

    const setWait = (value: boolean): void => {
      if (!disposed) setWaitingForOtherTab((prev) => (prev === value ? prev : value));
    };
    const setTrack = (value: boolean): void => {
      if (!disposed) setIsTracking((prev) => (prev === value ? prev : value));
    };

    const credit = (delta: number, now: number): void => {
      if (delta <= 0) return;
      const dayKey = dayKeyInTimeZone(new Date(now), settingsRef.current.timeZone);
      const key = `${bookId}|${dayKey}`;
      const entry = pending.get(key) ?? { bookId, dayKey, ms: 0 };
      entry.ms += Math.round(delta);
      pending.set(key, entry);
      if (!daySessions.has(key)) {
        daySessions.set(key, { id: randomId(), startedAt: new Date(now).toISOString(), isNew: true });
      }
    };

    const flush = async (): Promise<void> => {
      if (flushing) {
        flushAgain = true;
        return;
      }
      if (pending.size === 0) return;
      flushing = true;
      try {
        do {
          flushAgain = false;
          for (const [key, entry] of Array.from(pending.entries())) {
            if (entry.ms <= 0) {
              pending.delete(key);
              continue;
            }
            const session = daySessions.get(key);
            if (!session) {
              pending.delete(key);
              continue;
            }
            const ms = entry.ms;
            try {
              await recordRef.current({
                bookId: entry.bookId,
                dayKey: entry.dayKey,
                deltaMs: ms,
                sessionId: session.id,
                startedAt: session.startedAt,
                endedAt: new Date().toISOString(),
                isNewSession: session.isNew,
              });
              session.isNew = false;
              const current = pending.get(key);
              if (current) {
                current.ms -= ms;
                if (current.ms <= 0) pending.delete(key);
              }
            } catch {
              // Keep the unflushed amount pending; it will be retried on the next flush.
              break;
            }
          }
        } while (flushAgain && pending.size > 0);
      } finally {
        flushing = false;
      }
    };

    const ensureFlushTimer = (): void => {
      if (flushTimer === null) {
        flushTimer = window.setInterval(() => {
          void flush();
        }, FLUSH_INTERVAL_MS);
      }
    };

    const stopTracking = (): void => {
      if (timer.active) {
        const now = Date.now();
        const delta = timer.pause(now);
        credit(delta, now);
      }
      if (ownsLock) {
        releaseLock(tabId);
        ownsLock = false;
      }
      setTrack(false);
      void flush();
    };

    const pause = (): void => {
      stopTracking();
      setWait(false);
    };

    const loseLock = (): void => {
      if (timer.active) {
        const now = Date.now();
        const delta = timer.pause(now);
        credit(delta, now);
      }
      // Do not remove the lock: another tab owns it now.
      ownsLock = false;
      setTrack(false);
      setWait(true);
      void flush();
    };

    /** User interaction or page becoming visible+focus: (re)start or extend counting. */
    const onActivity = (): void => {
      if (disposed) return;
      const now = Date.now();
      const visible = document.visibilityState === 'visible';
      if (!visible || !document.hasFocus()) {
        if (timer.active || ownsLock) pause();
        return;
      }
      if (!timer.active) {
        if (!tryAcquireLock(tabId, now)) {
          ownsLock = false;
          setWait(true);
          return;
        }
        ownsLock = true;
        setWait(false);
        timer.start(now);
        setTrack(true);
      } else {
        if (!renewLock(tabId, now)) {
          loseLock();
          return;
        }
        const delta = timer.activity(now);
        if (delta > 0) credit(delta, now);
      }
      ensureFlushTimer();
    };

    /** Once-per-second tick: only advances an already-active timer (never restarts an idle one). */
    const tick = (): void => {
      if (disposed || !timer.active) return;
      const now = Date.now();
      if (document.visibilityState !== 'visible' || !document.hasFocus()) {
        pause();
        return;
      }
      if (!renewLock(tabId, now)) {
        loseLock();
        return;
      }
      const delta = timer.tick(now);
      if (delta > 0) credit(delta, now);
      if (!timer.active) {
        // Idle timeout reached: stop counting until the next real interaction.
        if (ownsLock) {
          releaseLock(tabId);
          ownsLock = false;
        }
        setTrack(false);
        void flush();
      }
    };

    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') pause();
      else onActivity();
    };
    const onBlur = (): void => pause();
    const onFocus = (): void => onActivity();
    const onPageHide = (): void => pause();
    const onUserActivity = (): void => onActivity();

    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);
    window.addEventListener('pointerdown', onUserActivity, { passive: true, capture: true });
    window.addEventListener('keydown', onUserActivity, { capture: true });
    window.addEventListener('wheel', onUserActivity, { passive: true, capture: true });
    window.addEventListener('touchstart', onUserActivity, { passive: true, capture: true });
    window.addEventListener('scroll', onUserActivity, { passive: true, capture: true });
    tickTimer = window.setInterval(tick, 1000);

    // Opening/entering the reader with the tab visible and focused starts counting immediately.
    if (document.visibilityState === 'visible' && document.hasFocus()) onActivity();

    return () => {
      disposed = true;
      if (tickTimer !== null) window.clearInterval(tickTimer);
      if (flushTimer !== null) window.clearInterval(flushTimer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
      window.removeEventListener('pointerdown', onUserActivity, { capture: true });
      window.removeEventListener('keydown', onUserActivity, { capture: true });
      window.removeEventListener('wheel', onUserActivity, { capture: true });
      window.removeEventListener('touchstart', onUserActivity, { capture: true });
      window.removeEventListener('scroll', onUserActivity, { capture: true });
      // Credit the final partial second and flush synchronously-scheduled async writes.
      if (timer.active) {
        const now = Date.now();
        const delta = timer.pause(now);
        credit(delta, now);
      }
      timer.active = false;
      if (ownsLock) {
        releaseLock(tabId);
        ownsLock = false;
      }
      setIsTracking(false);
      setWaitingForOtherTab(false);
      void flush();
    };
  }, [bookId, enabled]);

  return { isTracking, waitingForOtherTab };
}
