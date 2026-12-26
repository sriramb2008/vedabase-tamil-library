import { useState } from 'react';
import { useCoverUrl } from '../hooks/useCoverUrl';

interface BookCoverProps {
  bookId: string;
  title: string;
  coverUrl?: string | null;
  size?: 'grid' | 'thumb' | 'hero';
  eager?: boolean;
}

/**
 * Shows the book's original EPUB cover (cached on-device) inside a consistent frame, with an
 * original flat-colour emblem fallback when no cover exists or the device is offline uncached.
 */
export function BookCover({ bookId, title, coverUrl, size = 'grid', eager = false }: BookCoverProps) {
  const { url, loading } = useCoverUrl(bookId, coverUrl);
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(url) && !failed;

  return (
    <div className={`book-cover book-cover--${size}${showImage ? ' has-image' : ''}`}>
      {showImage ? (
        <img
          className="book-cover__img"
          src={url ?? undefined}
          alt={`${title} — நூல் அட்டை`}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : loading ? (
        <div className="book-cover__skeleton" aria-hidden="true" />
      ) : (
        <div className="book-cover__fallback" role="img" aria-label={`${title} — அட்டைப் படம் இல்லை; சின்னம் காட்டப்படுகிறது`}>
          <span className="book-cover__rule" aria-hidden="true" />
          <img src="/logo.svg" alt="" className="book-cover__emblem" width={52} height={52} />
          <span className="book-cover__fallback-title">{title}</span>
          <span className="book-cover__fallback-mark" lang="en">
            VedaBase · Tamil
          </span>
          <span className="book-cover__rule" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
