import { useEffect, useRef } from 'react';
import { REMINDER_MESSAGES } from '../../shared/constants';
import { dayKeyInTimeZone } from '../../shared/readingStats';
import { decideReminder } from '../../shared/reminderLogic';
import type { ReminderState } from '../../shared/types';
import { getDb } from '../lib/db';
import { useReadingData } from './ReadingDataContext';
import { useSettings } from './SettingsContext';
import { useToast } from './ToastContext';

const MIRROR_DAY = 'vb_reminder_fired_day';
const MIRROR_AT = 'vb_reminder_fired_at';
const CHECK_INTERVAL_MS = 15_000;

interface LockManagerLike {
  request: <T>(name: string, callback: () => Promise<T>) => Promise<T>;
}

/**
 * Daily reading reminder, evaluated while the app is open.
 * - Fires at most once per calendar day (in the user's configured time zone).
 * - Only after the configured reminder time.
 * - Suppressed once the daily reading goal has been completed.
 * - Shows an in-app toast; also raises a system notification when the user has granted
 *   Notification permission. When the app is fully closed no reminder can be delivered
 *   (there is no push server) — Settings explains this honestly.
 */
export function ReminderRunner() {
  const { settingsRef } = useSettings();
  const { daily } = useReadingData();
  const { showToast } = useToast();
  const dailyRef = useRef(daily);
  const toastRef = useRef(showToast);
  const checkingRef = useRef(false);

  useEffect(() => {
    dailyRef.current = daily;
  }, [daily]);

  useEffect(() => {
    toastRef.current = showToast;
  }, [showToast]);

  useEffect(() => {
    const evaluate = async (): Promise<void> => {
      if (checkingRef.current) return;
      const settings = settingsRef.current;
      if (!settings.reminderEnabled) return;
      checkingRef.current = true;
      try {
        const run = async (): Promise<void> => {
          const now = new Date();
          const todayKey = dayKeyInTimeZone(now, settings.timeZone);
          let state: ReminderState = {};
          try {
            const db = await getDb();
            state = (await db.get('reminders', 'state')) ?? {};
          } catch {
            // If IndexedDB is unavailable the localStorage mirror still dedupes per tab.
          }
          let mirror: string | null = null;
          try {
            mirror = localStorage.getItem(MIRROR_DAY);
          } catch {
            mirror = null;
          }
          if (mirror && mirror !== state.lastFiredDayKey && (!state.lastFiredDayKey || mirror > state.lastFiredDayKey)) {
            state = { ...state, lastFiredDayKey: mirror };
            try {
              const db = await getDb();
              await db.put('reminders', state, 'state');
            } catch {
              // ignore
            }
          }
          if (state.lastFiredDayKey === todayKey) return;

          let todayActiveMs = dailyRef.current[todayKey]?.activeMs ?? 0;
          try {
            const db = await getDb();
            const stored = await db.get('daily', todayKey);
            if (stored && stored.activeMs > todayActiveMs) todayActiveMs = stored.activeMs;
          } catch {
            // use in-memory value
          }

          const decision = decideReminder({
            now,
            enabled: true,
            reminderTime: settings.reminderTime,
            timeZone: settings.timeZone,
            goalMinutes: settings.dailyGoalMinutes,
            todayActiveMs,
            reminderState: state,
          });
          if (!decision.fire) return;

          // Synchronous claim so two open tabs cannot both announce the same day's reminder.
          try {
            if (localStorage.getItem(MIRROR_DAY) === decision.dayKey) return;
            localStorage.setItem(MIRROR_DAY, decision.dayKey);
            localStorage.setItem(MIRROR_AT, now.toISOString());
          } catch {
            // Without localStorage, the IndexedDB write + lock still dedupe in normal browsers.
          }
          const nextState: ReminderState = { ...state, lastFiredDayKey: decision.dayKey, lastFiredAt: now.toISOString() };
          try {
            const db = await getDb();
            await db.put('reminders', nextState, 'state');
          } catch {
            // ignore
          }
          if (!settingsRef.current.reminderEnabled) return;
          const message = decision.variant === 'alternate' ? REMINDER_MESSAGES.altBody : REMINDER_MESSAGES.body;
          toastRef.current(`${REMINDER_MESSAGES.title} ${message}`, { tone: 'info', durationMs: 12000 });
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            try {
              const options: NotificationOptions = {
                body: message,
                icon: '/icons/icon-192.png',
                badge: '/icons/icon-192.png',
                tag: 'vb-daily-reminder',
                lang: 'ta',
                data: { url: '/library' },
              };
              const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
              if (reg) await reg.showNotification(REMINDER_MESSAGES.title, options);
              else new Notification(REMINDER_MESSAGES.title, options);
            } catch {
              // The in-app toast above was already shown; system notification is best-effort.
            }
          }
        };

        const locks = (navigator as Navigator & { locks?: LockManagerLike }).locks;
        if (locks && typeof locks.request === 'function') await locks.request('vb-reminder-check', run);
        else await run();
      } catch {
        // Reminder evaluation must never break reading.
      } finally {
        checkingRef.current = false;
      }
    };

    const tick = (): void => {
      void evaluate();
    };
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void evaluate();
    };

    void evaluate();
    const timer = window.setInterval(tick, CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [settingsRef]);

  return null;
}
