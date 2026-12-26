import { DEFAULT_TIMEZONE } from './constants';
import type { DailyAggregate, ReadingSession } from './types';

export interface GoalDay {
  goalMet: boolean;
}

/** Calendar day key (YYYY-MM-DD) for `date` in the given IANA time zone. */
export function dayKeyInTimeZone(date: Date, timeZone: string = DEFAULT_TIMEZONE): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    // Invalid/unsupported time zone: fall back to UTC rather than crashing the reader.
    return date.toISOString().slice(0, 10);
  }
}

/** Local wall-clock minutes since midnight (0..1439) for `date` in the given time zone. */
export function minutesOfDayInTimeZone(date: Date, timeZone: string = DEFAULT_TIMEZONE): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    return hour * 60 + minute;
  } catch {
    return date.getUTCHours() * 60 + date.getUTCMinutes();
  }
}

/** Parse "YYYY-MM-DD" into a UTC-noon timestamp (noon avoids DST edge cases for date-only math). */
function keyToUtcNoon(dayKey: string): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

export function addDays(dayKey: string, delta: number): string {
  const t = keyToUtcNoon(dayKey) + delta * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (b - a), using calendar dates only. */
export function diffDays(a: string, b: string): number {
  return Math.round((keyToUtcNoon(b) - keyToUtcNoon(a)) / 86_400_000);
}

/** ISO weekday of a calendar date, Monday=0 .. Sunday=6. */
export function weekdayOfKey(dayKey: string): number {
  const jsDay = new Date(keyToUtcNoon(dayKey)).getUTCDay(); // 0=Sun..6=Sat
  return (jsDay + 6) % 7;
}

/** Day key of the Monday that starts the week containing `dayKey`. */
export function startOfWeekKey(dayKey: string): string {
  return addDays(dayKey, -weekdayOfKey(dayKey));
}

export interface StreakResult {
  current: number;
  longest: number;
  completedDays: number;
}

/**
 * A streak counts consecutive days on which the daily goal was completed.
 * Today counts when completed; when today is not yet complete, yesterday's run is still "current"
 * (the day is not over yet and the streak has not been broken).
 */
export function computeStreaks(
  daily: Record<string, Pick<DailyAggregate, 'goalMet'>>,
  todayKey: string,
): StreakResult {
  const metDays = Object.keys(daily)
    .filter((k) => daily[k]?.goalMet)
    .sort();
  const metSet = new Set(metDays);

  let current = 0;
  let cursor = metSet.has(todayKey) ? todayKey : addDays(todayKey, -1);
  while (metSet.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }

  let longest = 0;
  let run = 0;
  let prev: string | null = null;
  for (const k of metDays) {
    if (prev !== null && diffDays(prev, k) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    longest = Math.max(longest, run);
    prev = k;
  }

  return { current, longest, completedDays: metDays.length };
}

export interface PeriodTotals {
  todayMs: number;
  yesterdayMs: number;
  weekMs: number;
  monthMs: number;
  totalMs: number;
  todaySessions: number;
  totalSessions: number;
  booksRead: number;
}

/** Sum reading time over today, yesterday, current calendar week (Mon–Sun) and current month. */
export function computePeriodTotals(
  daily: Record<string, DailyAggregate>,
  sessions: ReadingSession[],
  todayKey: string,
): PeriodTotals {
  const yesterdayKey = addDays(todayKey, -1);
  const weekStart = startOfWeekKey(todayKey);
  const monthPrefix = todayKey.slice(0, 7);

  let todayMs = 0;
  let yesterdayMs = 0;
  let weekMs = 0;
  let monthMs = 0;
  let totalMs = 0;
  let todaySessions = 0;
  let totalSessions = 0;

  for (const key of Object.keys(daily)) {
    const d = daily[key];
    if (!d) continue;
    totalMs += d.activeMs;
    totalSessions += d.sessions;
    if (key === todayKey) {
      todayMs += d.activeMs;
      todaySessions += d.sessions;
    }
    if (key === yesterdayKey) yesterdayMs += d.activeMs;
    if (key >= weekStart && key <= todayKey) weekMs += d.activeMs;
    if (key.startsWith(monthPrefix)) monthMs += d.activeMs;
  }

  const booksRead = new Set(sessions.filter((s) => s.activeMs > 0).map((s) => s.bookId)).size;

  return {
    todayMs,
    yesterdayMs,
    weekMs,
    monthMs,
    totalMs,
    todaySessions,
    totalSessions,
    booksRead,
  };
}

export interface DaySeriesPoint {
  dayKey: string;
  activeMs: number;
  goalMet: boolean;
}

/** Last `days` calendar days ending today, oldest first. */
export function buildDaySeries(
  daily: Record<string, DailyAggregate>,
  todayKey: string,
  days: number,
): DaySeriesPoint[] {
  const out: DaySeriesPoint[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const key = addDays(todayKey, -i);
    const d = daily[key];
    out.push({ dayKey: key, activeMs: d?.activeMs ?? 0, goalMet: Boolean(d?.goalMet) });
  }
  return out;
}

/**
 * Apply newly tracked active milliseconds for a calendar day.
 * Once the daily goal is reached, `goalMet` is latched to true so later goal edits or removals
 * never take an already-earned day away. Returns a new object (does not mutate the input).
 */
export function applyActiveTime(
  prev: DailyAggregate | undefined,
  dayKey: string,
  deltaMs: number,
  goalMinutes: number,
  nowIso: string,
  newSessions: number = 0,
): DailyAggregate {
  const safeDelta = Math.max(0, Math.round(deltaMs));
  const base: DailyAggregate = prev ?? {
    dayKey,
    activeMs: 0,
    sessions: 0,
    goalMet: false,
    goalMinutes,
    updatedAt: nowIso,
  };
  const activeMs = base.activeMs + safeDelta;
  const goalMet = base.goalMet || activeMs >= goalMinutes * 60_000;
  return {
    dayKey,
    activeMs,
    sessions: base.sessions + Math.max(0, newSessions),
    goalMet,
    goalMinutes,
    updatedAt: nowIso,
  };
}

/** Format milliseconds as "X நிமி" or "X மணி Y நிமி" for display (rounded down to whole minutes). */
export function formatReadingTime(ms: number): string {
  const totalMinutes = Math.floor(Math.max(0, ms) / 60_000);
  if (totalMinutes < 60) return `${totalMinutes} நிமி`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours} மணி ${minutes} நிமி` : `${hours} மணி`;
}

/** Today's progress toward the goal, clamped to 0..1. */
export function goalProgress(activeMs: number, goalMinutes: number): number {
  if (goalMinutes <= 0) return 0;
  return Math.max(0, Math.min(1, activeMs / (goalMinutes * 60_000)));
}
