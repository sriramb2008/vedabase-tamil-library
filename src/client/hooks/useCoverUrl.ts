import { useCallback, useEffect, useRef, useState } from 'react';
import { getDb } from '../lib/db';
import { fetchCoverBlob, loadCoverBlob } from '../lib/covers';

interface CoverState {
  url: string | null;
  loading: boolean;
  retry: () => void;
}

/**
 * Resolve a book cover to an object URL, using the on-device cache first and fetching/caching
 * only when the network is available. Object URLs are revoked when the cover changes/unmounts.
 */
export function useCoverUrl(bookId: string, coverUrl: string | null | undefined): CoverState {
  const [state, setState] = useState<CoverState>({ url: null, loading: Boolean(coverUrl), retry: () => {} });
  const generation = useRef(0);
  const [nonce, setNonce] = useState(0);

  const retry = useCallback(() => {
    // Clear bad cached cover then refetch once.
    void (async () => {
      try {
        const db = await getDb();
        await db.delete('covers', bookId);
      } catch {
        // ignore
      }
      setNonce((n) => n + 1);
    })();
  }, [bookId]);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    const gen = generation.current + 1;
    generation.current = gen;
    setState((s) => ({ ...s, url: null, loading: Boolean(coverUrl) }));
    void (async () => {
      let blob: Blob | null = null;
      try {
        // On retry nonce, bypass cache and fetch fresh.
        if (nonce > 0) {
          blob = await fetchCoverBlob(coverUrl ?? '');
          if (blob) {
            try {
              const db = await getDb();
              await db.put('covers', blob, bookId);
            } catch { /* ignore */ }
          }
        } else {
          blob = await loadCoverBlob(bookId, coverUrl ?? null);
        }
      } catch {
        blob = null;
      }
      if (cancelled || generation.current !== gen) return;
      if (blob) {
        objectUrl = URL.createObjectURL(blob);
        setState({ url: objectUrl, loading: false, retry });
      } else {
        setState({ url: null, loading: false, retry });
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [bookId, coverUrl, nonce, retry]);

  return state;
}
