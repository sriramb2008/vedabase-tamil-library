import { getDb } from './db';

const MAX_COVER_BYTES = 6 * 1024 * 1024;

function sniffImageType(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  return null;
}

/** Fetch a cover image as a Blob (same-origin). Returns null for missing/invalid covers. */
export async function fetchCoverBlob(url: string, signal?: AbortSignal): Promise<Blob | null> {
  try {
    const res = await fetch(url, { credentials: 'same-origin', signal });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') ?? '').toLowerCase();
    // Static hosts may serve extensionless cover files as application/octet-stream.
    const looksLikeImage =
      type.startsWith('image/') ||
      type === 'application/octet-stream' ||
      type === 'binary/octet-stream' ||
      type === '';
    if (!looksLikeImage) return null;
    const blob = await res.blob();
    if (blob.size === 0 || blob.size > MAX_COVER_BYTES) return null;
    if (blob.type.startsWith('image/')) return blob;
    if (type.startsWith('image/')) return new Blob([blob], { type });
    // Sniff bytes for extensionless/unknown content-type (common on static hosts).
    try {
      const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
      const sniffed = sniffImageType(head);
      if (sniffed) return new Blob([blob], { type: sniffed });
    } catch {
      // fall through
    }
    // As a last resort, keep bytes; some browsers can still decode common image formats.
    return blob;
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
