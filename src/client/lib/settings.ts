import {
  DEFAULT_DAILY_GOAL_MINUTES,
  DEFAULT_REMINDER_TIME,
  DEFAULT_SETTINGS,
  DEFAULT_TIMEZONE,
  SETTINGS_LIMITS,
  TIMEZONE_OPTIONS,
} from '../../shared/constants';
import { roundToStep } from '../../shared/format';
import { READING_SECTIONS } from '../../shared/constants';
import type { AppSettings, FontChoice, ReadingSection, ThemeMode } from '../../shared/types';
import { getDb } from './db';

export function normalizeReminderTime(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_REMINDER_TIME;
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return DEFAULT_REMINDER_TIME;
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** Merge persisted/partial settings with defaults and clamp values to allowed ranges. */
export function mergeSettings(raw: Partial<AppSettings> | null | undefined): AppSettings {
  const src = raw ?? {};
  const theme: ThemeMode = src.theme === 'dark' ? 'dark' : 'light';
  const fontFamily: FontChoice = src.fontFamily === 'sans' ? 'sans' : 'serif';
  const fontSize =
    typeof src.fontSize === 'number' && Number.isFinite(src.fontSize)
      ? roundToStep(src.fontSize, SETTINGS_LIMITS.fontSize.step, SETTINGS_LIMITS.fontSize.min, SETTINGS_LIMITS.fontSize.max)
      : DEFAULT_SETTINGS.fontSize;
  const lineHeight =
    typeof src.lineHeight === 'number' && Number.isFinite(src.lineHeight)
      ? roundToStep(src.lineHeight, SETTINGS_LIMITS.lineHeight.step, SETTINGS_LIMITS.lineHeight.min, SETTINGS_LIMITS.lineHeight.max)
      : DEFAULT_SETTINGS.lineHeight;
  const dailyGoalMinutes =
    typeof src.dailyGoalMinutes === 'number' && Number.isFinite(src.dailyGoalMinutes)
      ? roundToStep(
          src.dailyGoalMinutes,
          SETTINGS_LIMITS.dailyGoalMinutes.step,
          SETTINGS_LIMITS.dailyGoalMinutes.min,
          SETTINGS_LIMITS.dailyGoalMinutes.max,
        )
      : DEFAULT_DAILY_GOAL_MINUTES;
  const timeZone =
    typeof src.timeZone === 'string' && TIMEZONE_OPTIONS.includes(src.timeZone) ? src.timeZone : DEFAULT_TIMEZONE;
  const firstRunPolicy: AppSettings['firstRunPolicy'] =
    src.firstRunPolicy === 'all' || src.firstRunPolicy === 'none' || src.firstRunPolicy === 'ask'
      ? src.firstRunPolicy
      : 'ask';
  const readingSections: ReadingSection[] =
    Array.isArray(src.readingSections) && src.readingSections.length > 0
      ? READING_SECTIONS.filter((k) => (src.readingSections as unknown[]).includes(k))
      : [...READING_SECTIONS];
  // Default is Normal (Default View). Preserve explicit user choices.
  // The previous release auto-defaulted to Advanced View; users who never explicitly chose it
  // (readingModeExplicit not true) should return to the new Default View.
  const requestedMode: AppSettings['readingMode'] = src.readingMode === 'advanced' ? 'advanced' : 'default';
  const readingModeExplicit: boolean = src.readingModeExplicit === true;
  const readingMode: AppSettings['readingMode'] =
    requestedMode === 'advanced' && !readingModeExplicit ? 'default' : requestedMode;
  return {
    readingSections,
    readingMode,
    readingModeExplicit,
    theme,
    fontSize,
    lineHeight,
    fontFamily,
    dailyGoalMinutes,
    timeZone,
    reminderEnabled: src.reminderEnabled === true,
    reminderTime: normalizeReminderTime(src.reminderTime ?? DEFAULT_REMINDER_TIME),
    firstRunPolicy,
    autoUpdate: src.autoUpdate !== false,
    wifiOnlyAuto: src.wifiOnlyAuto !== false,
    firstRunPromptDone: src.firstRunPromptDone === true,
  };
}

export async function loadSettings(): Promise<AppSettings> {
  try {
    const db = await getDb();
    const stored = await db.get('settings', 'app');
    return mergeSettings(stored);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function persistSettings(settings: AppSettings): Promise<void> {
  applyTheme(settings.theme);
  try {
    const db = await getDb();
    await db.put('settings', settings, 'app');
  } catch {
    // Settings remain applied in memory even if IndexedDB is unavailable (private mode etc.).
  }
}

/** Apply the saved theme to <html> and keep a tiny localStorage mirror for flash-free boot. */
export function applyTheme(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const effective: ThemeMode = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', effective);
  try {
    localStorage.setItem('vb_theme', effective);
  } catch {
    // ignore storage failures
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', effective === 'dark' ? '#241A0A' : '#F0C18C');
}

/** True when the browser reports a metered/cellular connection or Data Saver (best effort). */
export function isMeteredConnection(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & {
    connection?: { type?: string; saveData?: boolean; effectiveType?: string };
  };
  const conn = nav.connection;
  if (!conn) return false;
  if (conn.saveData === true) return true;
  if (typeof conn.type === 'string') return conn.type === 'cellular' || conn.type === 'none';
  return false;
}
