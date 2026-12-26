import { DEFAULT_REMINDER_TIME, DEFAULT_TIMEZONE } from './constants';
import { dayKeyInTimeZone, minutesOfDayInTimeZone } from './readingStats';
import type { ReminderState } from './types';

/** Parse "HH:MM" (24h) into minutes since midnight. Returns fallback for malformed input. */
export function parseReminderTime(time: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return parseReminderTime(DEFAULT_REMINDER_TIME);
  const h = Math.min(23, Math.max(0, Number(match[1])));
  const m = Math.min(59, Math.max(0, Number(match[2])));
  return h * 60 + m;
}

export interface ReminderDecisionInput {
  now: Date;
  enabled: boolean;
  reminderTime: string;
  timeZone?: string;
  goalMinutes: number;
  todayActiveMs: number;
  reminderState: ReminderState;
}

export interface ReminderDecision {
  fire: boolean;
  /** Calendar day key in the user's time zone for deduplication. */
  dayKey: string;
  /** Which of the two approved Tamil messages to use (alternates by day). */
  variant: 'primary' | 'alternate';
  reason?: 'disabled' | 'already-fired-today' | 'before-time' | 'goal-completed' | 'fire';
}

/**
 * Decide whether the daily reminder should be shown right now.
 * - Never fires more than once per local calendar day.
 * - Never fires before the configured local time.
 * - Never fires once the daily reading goal has been completed.
 */
export function decideReminder(input: ReminderDecisionInput): ReminderDecision {
  const tz = input.timeZone ?? DEFAULT_TIMEZONE;
  const dayKey = dayKeyInTimeZone(input.now, tz);
  // Strict ">" means a reminder at 17:30 fires only once the clock has reached 17:30.
  const currentMinutes = minutesOfDayInTimeZone(input.now, tz);
  const variant: 'primary' | 'alternate' = Number(dayKey.slice(-2)) % 2 === 0 ? 'alternate' : 'primary';

  const result = (fire: boolean, reason: ReminderDecision['reason']): ReminderDecision => ({
    fire,
    dayKey,
    variant,
    reason,
  });

  if (!input.enabled) return result(false, 'disabled');
  if (input.reminderState.lastFiredDayKey === dayKey) return result(false, 'already-fired-today');
  if (currentMinutes < parseReminderTime(input.reminderTime)) return result(false, 'before-time');
  if (input.goalMinutes > 0 && input.todayActiveMs >= input.goalMinutes * 60_000) {
    return result(false, 'goal-completed');
  }
  return result(true, 'fire');
}
