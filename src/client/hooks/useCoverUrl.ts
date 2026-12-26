import { useEffect, useRef, useState } from 'react';
import { loadCoverBlob } from '../lib/covers';

interface CoverState {
  url: string | null;
  loading: boolean;
}

/**
 * Resolve a book cover to an object URL, using the on-device cache first and fetching/caching
 * only when the network is available. Object URLs are revoked when the cover changes/unmounts.
 */
export function useCoverUrl(bookId: string, coverUrl: string | null | undefined): CoverState {
  const [state, setState] = useState<CoverState>({ url: null, loading: Boolean(coverUrl) });
  const generation = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    const gen = generation.current + 1;
    generation.current = gen;
    setState({ url: null, loading: Boolean(coverUrl) });
    void (async () => {
      let blob: Blob | null = null;
      try {
        blob = await loadCoverBlob(bookId, coverUrl ?? null);
      } catch {
        blob = null;
      }
      if (cancelled || generation.current !== gen) return;
      if (blob) {
        objectUrl = URL.createObjectURL(blob);
        setState({ url: objectUrl, loading: false });
      } else {
        setState({ url: null, loading: false });
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [bookId, coverUrl]);

  return state;
}
