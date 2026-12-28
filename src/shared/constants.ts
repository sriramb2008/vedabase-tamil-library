import type { AppSettings, ReadingSection } from './types';

export const CATEGORY_LABELS: Record<string, string> = {
  'bhagavad-gita': 'பகவத் கீதை',
  'srimad-bhagavatam': 'ஸ்ரீமத் பாகவதம்',
  'krishna-book': 'கிருஷ்ணா',
  'small-books': 'சிறிய நூல்கள்',
  other: 'மற்றவை',
};

export const CATEGORY_KEYS = Object.keys(CATEGORY_LABELS);

/** Source folder names found in the user's book collection, mapped to category keys. */
export const SOURCE_FOLDER_CATEGORY: Record<string, string> = {
  'bg-book': 'bhagavad-gita',
  'sb-book': 'srimad-bhagavatam',
  'small-books': 'small-books',
};

export const CATEGORY_ID_PREFIX: Record<string, string> = {
  'bhagavad-gita': 'bg',
  'srimad-bhagavatam': 'sb',
  'small-books': 'sm',
  other: 'bk',
};

export function categoryLabel(key: string): string {
  return CATEGORY_LABELS[key] ?? CATEGORY_LABELS.other;
}

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';
export const DEFAULT_REMINDER_TIME = '17:30';
export const DEFAULT_DAILY_GOAL_MINUTES = 10;

export const SETTINGS_LIMITS = {
  fontSize: { min: 15, max: 32, step: 1, default: 18 },
  lineHeight: { min: 1.4, max: 2.3, step: 0.05, default: 1.65 },
  dailyGoalMinutes: { min: 5, max: 180, step: 5, default: DEFAULT_DAILY_GOAL_MINUTES },
};

export const READING_SECTIONS: ReadingSection[] = ['sloka', 'synonyms', 'translation', 'purport'];

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  fontSize: 18,
  lineHeight: 1.65,
  fontFamily: 'serif',
  dailyGoalMinutes: DEFAULT_DAILY_GOAL_MINUTES,
  timeZone: DEFAULT_TIMEZONE,
  reminderEnabled: false,
  reminderTime: DEFAULT_REMINDER_TIME,
  firstRunPolicy: 'ask',
  autoUpdate: true,
  wifiOnlyAuto: true,
  firstRunPromptDone: false,
  readingSections: [...READING_SECTIONS],
  readingMode: 'default' as const,
  readingModeExplicit: false,
};

export const TIMEZONE_OPTIONS = [
  'Asia/Kolkata',
  'Asia/Colombo',
  'Asia/Dubai',
  'UTC',
  'Europe/London',
  'America/New_York',
  'Australia/Sydney',
];

export const REMINDER_MESSAGES = {
  title: 'இன்றைய வாசிப்பு நேரம்!',
  body: 'இன்று இன்னும் வாசிக்கவில்லை. சில நிமிடங்கள் ஆன்மீக நூல்களை வாசிக்க நேரம் ஒதுக்கலாமே?',
  altBody: 'உங்கள் தினசரி வாசிப்பு உங்களுக்காகக் காத்திருக்கிறது. இன்றைய வாசிப்பைத் தொடங்கலாமா?',
};

/** Service worker script imported by the generated Workbox service worker. */
export const SW_NOTIFICATION_SCRIPT = 'sw-notifications.js';
