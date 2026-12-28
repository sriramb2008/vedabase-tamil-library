import { useEffect, useRef, useState } from 'react';

interface BookCoverProps {
  bookId: string;
  title: string;
  coverUrl?: string | null;
  /** Lightweight WebP thumbnail for cards/grid; full coverUrl is used for hero. */
  thumbUrl?: string | null;
  size?: 'grid' | 'thumb' | 'hero';
  eager?: boolean;
}

/**
 * Shows the book's original EPUB cover (lightweight thumbnail for cards, full resolution for hero).
 * Falls back to the full cover once if the thumbnail fails, then to the original emblem.
 */
export function BookCover({ bookId, title, coverUrl, thumbUrl, size = 'grid', eager = false }: BookCoverProps) {
  const [failed, setFailed] = useState(false);
  const [useFull, setUseFull] = useState(false);
  const retriedRef = useRef(false);

  useEffect(() => {
    setFailed(false);
    setUseFull(false);
    retriedRef.current = false;
  }, [bookId, coverUrl, thumbUrl]);

  const preferred = size === 'hero' ? coverUrl : (thumbUrl ?? coverUrl);
  const src = useFull ? coverUrl : preferred;
  const showImage = Boolean(src) && !failed;

  const handleError = () => {
    // If a thumbnail failed, try the full original cover once.
    if (!useFull && coverUrl && coverUrl !== preferred && !retriedRef.current) {
      retriedRef.current = true;
      setUseFull(true);
      return;
    }
    setFailed(true);
  };

  return (
    <div className={`book-cover book-cover--${size}${showImage ? ' has-image' : ''}`}>
      {showImage ? (
        <img
          className="book-cover__img"
          src={src ?? undefined}
          alt={`${title} — நூல் அட்டை`}
          width={350}
          height={557}
          loading={eager ? 'eager' : 'lazy'}
          fetchPriority={eager ? 'high' : undefined}
          decoding="async"
          onError={handleError}
        />
      ) : (
        <div className="book-cover__fallback" role="img" aria-label={`${title} — நூல் அட்டை`}>
          <span className="book-cover__emblem" aria-hidden="true">
            <svg viewBox="0 0 96 96" width="54" height="54">
              <circle cx="48" cy="48" r="45" fill="#F0C18C" stroke="#B83222" strokeWidth="4" />
              <circle cx="48" cy="48" r="37" fill="#F6D9AA" stroke="#E5BD8B" strokeWidth="1.5" />
              <g fill="#DDA45F" stroke="#B83222" strokeWidth="1.5">
                <ellipse cx="48" cy="41" rx="7" ry="15" />
                <ellipse cx="48" cy="41" rx="7" ry="15" transform="rotate(-34 48 66)" />
                <ellipse cx="48" cy="41" rx="7" ry="15" transform="rotate(34 48 66)" />
                <ellipse cx="48" cy="41" rx="6.5" ry="14" transform="rotate(-64 48 66)" />
                <ellipse cx="48" cy="41" rx="6.5" ry="14" transform="rotate(64 48 66)" />
              </g>
              <ellipse cx="48" cy="40" rx="4" ry="9" fill="#B83222" />
              <path d="M48 68 C41 60 32 59 24 62 L24 73 C32 71 41 72 48 78 Z" fill="#F6D9AA" stroke="#5A420B" strokeWidth="2.4" strokeLinejoin="round" />
              <path d="M48 68 C55 60 64 59 72 62 L72 73 C64 71 55 72 48 78 Z" fill="#F6D9AA" stroke="#5A420B" strokeWidth="2.4" strokeLinejoin="round" />
              <path d="M48 68 L48 78" stroke="#5A420B" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
          </span>
          <span className="book-cover__emblem-ring" aria-hidden="true" />
          <span className="book-cover__fallback-title">{title}</span>
        </div>
      )}
    </div>
  );
}
