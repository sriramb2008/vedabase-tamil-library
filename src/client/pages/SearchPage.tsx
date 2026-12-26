import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { buildSnippet } from '../../shared/format';
import type { SearchResult } from '../../shared/types';
import { SearchForm } from '../components/SearchForm';
import { EmptyState, LoadingState, Notice } from '../components/States';
import { searchApi } from '../lib/api';
import { searchLocal } from '../lib/offlineSearch';
import { formatSbVolumeTitle } from '../lib/catalogue';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Highlight query matches in a real snippet (rendered as text nodes, never HTML). */
function Highlight({ text, query }: { text: string; query: string }): ReactNode {
  const q = query.trim();
  if (!q) return text;
  const parts = text.split(new RegExp(`(${escapeRegExp(q)})`, 'gi'));
  const lowerQ = q.toLocaleLowerCase('ta');
  return parts.map((part, index) =>
    part.toLocaleLowerCase('ta') === lowerQ ? (
      <mark key={index} className="search-mark">
        {part}
      </mark>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}

const SUGGESTIONS = ['கிருஷ்ணா', 'பக்தி', 'ஆன்மா', 'முக்தி', 'தர்மம்'];

type SearchSource = 'network' | 'local';

/**
 * Search page. Uses the server-side index over published books when online; when that request
 * fails (offline / unreachable) it honestly falls back to searching only downloaded books.
 */
export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawQuery = searchParams.get('q') ?? '';
  const query = rawQuery.replace(/\s+/g, ' ').trim();

  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [total, setTotal] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [source, setSource] = useState<SearchSource | null>(null);
  const [booksSearched, setBooksSearched] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!query) {
      setStatus('idle');
      setResults([]);
      setTotal(0);
      setTruncated(false);
      setSource(null);
      setError(null);
      return undefined;
    }
    let cancelled = false;
    const controller = new AbortController();
    setStatus('loading');
    setError(null);
    void (async () => {
      try {
        const response = await searchApi(query, controller.signal);
        if (cancelled) return;
        setResults(response.results);
        setTotal(response.total);
        setTruncated(response.truncated);
        setSource('network');
        setStatus('done');
      } catch (err) {
        if ((err as Error).name === 'AbortError' || cancelled) return;
        // Server search unavailable: fall back to downloaded books only.
        try {
          const local = await searchLocal(query);
          if (cancelled) return;
          setResults(local.results);
          setTotal(local.total);
          setTruncated(local.truncated);
          setBooksSearched(local.booksSearched);
          setSource('local');
          setStatus('done');
        } catch {
          if (cancelled) return;
          setError((err as Error).message || 'தேடல் தோல்வியடைந்தது.');
          setStatus('error');
        }
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [query, attempt]);

  const suggestionLinks = useMemo(
    () =>
      SUGGESTIONS.map((term) => (
        <button
          key={term}
          type="button"
          className="chip"
          onClick={() => setSearchParams({ q: term })}
        >
          {term}
        </button>
      )),
    [setSearchParams],
  );

  return (
    <div className="container page search-page">
      <header className="page-head">
        <h1 className="page-title">தேடல்</h1>
        <p className="page-sub">பகவத் கீதை, ஸ்ரீமத் பாகவதம், சிறிய நூல்கள் — அத்தியாயங்கள், பொருளுரைகள், வாக்கியங்களில் தேடுங்கள்.</p>
      </header>

      <SearchForm initialQuery={query} variant="page" autoFocus={!query} />

      {status === 'idle' ? (
        <div className="search-idle">
          <p className="muted">
            ஒரு சொல்லையோ வாக்கியத்தின் ஒரு பகுதியையோ உள்ளிட்டுத் தேடுங்கள். எடுத்துக்காட்டு:
          </p>
          <div className="chip-row" role="group" aria-label="தேடல் பரிந்துரைகள்">
            {suggestionLinks}
          </div>
          <p className="muted search-idle__note">
            இணையம் இல்லாதபோது நீங்கள் பதிவிறக்கிய நூல்களில் மட்டும் தேடல் இயங்கும்.
          </p>
        </div>
      ) : null}

      {status === 'loading' ? <LoadingState label="தேடுகிறது…" /> : null}

      {status === 'error' ? (
        <Notice tone="error">
          {error}{' '}
          <button type="button" className="btn btn--quiet btn--inline" onClick={() => setAttempt((n) => n + 1)}>
            மீண்டும் முயலவும்
          </button>
        </Notice>
      ) : null}

      {status === 'done' ? (
        <>
          {source === 'local' ? (
            <Notice tone="info">
              இணையத் தேடல் இப்போது கிடைக்கவில்லை — உங்கள் சாதனத்தில் பதிவிறக்கிய {booksSearched} நூல்களில் மட்டும் தேடப்பட்டது.
            </Notice>
          ) : null}

          <div className="search-summary" role="status" aria-live="polite">
            <p>
              <strong>“{query}”</strong> — {total} முடிவுகள்
              {truncated ? ` (முதல் ${results.length} மட்டும் காட்டப்படுகின்றன; தேடலை இன்னும் குறிப்பிட்டதாக மாற்றவும்)` : ''}
              {source === 'local' ? ' · உள்ளூர் தேடல்' : ''}
            </p>
          </div>

          {results.length === 0 ? (
            <EmptyState title="முடிவுகள் எதுவும் கிடைக்கவில்லை.">
              <p>வேறு சொற்கள் அல்லது சிறிய சொற்றொடரை முயற்சிக்கவும்; எழுத்துப்பிழைகளைச் சரிபார்க்கவும்.</p>
            </EmptyState>
          ) : (
            <ol className="search-results" role="list">
              {results.map((result, index) => {
                const target = `/read/${encodeURIComponent(result.bookId)}?section=${encodeURIComponent(result.sectionId)}`;
                return (
                  <li key={`${result.bookId}-${result.sectionId}-${index}`} className="search-result">
                    <p className="search-result__book">
                      <Link to={`/books/${encodeURIComponent(result.bookId)}`}>{formatSbVolumeTitle(result.bookTitle, result.bookId)}</Link>
                    </p>
                    <h2 className="search-result__title">
                      <Link to={target} className="toc-link toc-link--top">
                        {result.sectionTitle ?? 'பகுதி'}
                      </Link>
                    </h2>
                    <p className="search-result__snippet">
                      <Highlight text={result.snippet || buildSnippet('', query)} query={query} />
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
        </>
      ) : null}
    </div>
  );
}
