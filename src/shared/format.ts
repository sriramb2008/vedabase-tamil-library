/** Small pure formatting helpers shared by client and server. */

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDateTime(iso: string | null | undefined, locale = 'ta-IN'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return iso;
  }
}

export function formatDateOnly(iso: string | null | undefined, locale = 'ta-IN'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' }).format(d);
  } catch {
    return iso;
  }
}

/** Short relative description of an ISO timestamp such as "இன்று" / "நேற்று" / a date. */
export function formatRelativeDay(iso: string | null | undefined, todayKey: string): string {
  if (!iso) return '—';
  const key = iso.slice(0, 10);
  if (key === todayKey) return 'இன்று';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('ta-IN', { month: 'short', day: 'numeric' }).format(d);
  } catch {
    return key;
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function roundToStep(value: number, step: number, min: number, max: number): number {
  const stepped = Math.round(value / step) * step;
  const decimals = (String(step).split('.')[1] ?? '').length;
  return Number(clamp(stepped, min, max).toFixed(decimals));
}

/** Collapse whitespace (including newlines and NBSP) to single spaces and trim. */
export function collapseWhitespace(text: string): string {
  return text.replace(/[\s\u00A0]+/g, ' ').trim();
}

export function safeJsonParse<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

/** Build a short text excerpt around the first occurrence of `query` (or the start). */
export function buildSnippet(text: string, query: string, radius = 70): string {
  const clean = collapseWhitespace(text);
  const q = collapseWhitespace(query);
  if (!clean) return '';
  const lowerText = clean.toLocaleLowerCase('ta');
  const lowerQuery = q.toLocaleLowerCase('ta');
  const idx = lowerQuery ? lowerText.indexOf(lowerQuery) : -1;
  if (idx < 0) return clean.length > radius * 2 ? `${clean.slice(0, radius * 2).trim()}…` : clean;
  const start = Math.max(0, idx - radius);
  const end = Math.min(clean.length, idx + q.length + radius);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end).trim()}${end < clean.length ? '…' : ''}`;
}
