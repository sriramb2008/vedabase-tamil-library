import { useEffect, useState } from 'react';

interface BookCoverProps {
  bookId: string;
  title: string;
  coverUrl?: string | null;
  size?: 'grid' | 'thumb' | 'hero';
  eager?: boolean;
}

/**
 * Shows the book's original EPUB cover. Uses the real cover URL directly for reliability
 * (static-hosted extensionless JPEGs are still decodable by the browser). Falls back to the
 * original emblem only when no cover exists or the image truly cannot be loaded.
 */
export function BookCover({ bookId, title, coverUrl, size = 'grid', eager = false }: BookCoverProps) {
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    setFailed(false);
    setRetry(0);
  }, [bookId, coverUrl]);

  const src = coverUrl ? (retry > 0 ? `${coverUrl}${coverUrl.includes('?') ? '&' : '?'}v=${retry}` : coverUrl) : null;
  const showImage = Boolean(src) && !failed;

  return (
    <div className={`book-cover book-cover--${size}${showImage ? ' has-image' : ''}`}>
      {showImage ? (
        <img
          className="book-cover__img"
          src={src ?? undefined}
          alt={`${title} — நூல் அட்டை`}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => {
            if (retry < 1 && coverUrl) setRetry((n) => n + 1);
            else setFailed(true);
          }}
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
