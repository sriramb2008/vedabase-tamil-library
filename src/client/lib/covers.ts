import { getDb } from './db';

const MAX_COVER_BYTES = 6 * 1024 * 1024;

/** Fetch a cover image as a Blob (same-origin). Returns null for missing/invalid covers. */
export async function fetchCoverBlob(url: string, signal?: AbortSignal): Promise<Blob | null> {
  try {
    const res = await fetch(url, { credentials: 'same-origin', signal });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') ?? '';
    if (!type.startsWith('image/')) return null;
    const blob = await res.blob();
    if (blob.size === 0 || blob.size > MAX_COVER_BYTES) return null;
    return blob.type.startsWith('image/') ? blob : new Blob([blob], { type });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return null;
  }
}

/**
 * Load a cover from the local IndexedDB cache, fetching and caching it when online.
 * When `allowNetwork` is false only the already-cached copy is returned (offline-first).
 */
export async function loadCoverBlob(
  bookId: string,
  coverUrl: string | null | undefined,
  allowNetwork = true,
): Promise<Blob | null> {
  let cached: Blob | undefined;
  try {
    const db = await getDb();
    cached = await db.get('covers', bookId);
  } catch {
    cached = undefined;
  }
  if (cached) return cached;
  if (!coverUrl || !allowNetwork) return null;
  const blob = await fetchCoverBlob(coverUrl);
  if (blob) {
    try {
      const db = await getDb();
      await db.put('covers', blob, bookId);
    } catch {
      // Caching covers is best-effort.
    }
  }
  return blob;
}
