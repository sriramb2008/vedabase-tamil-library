import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { SearchIcon } from './Icons';

interface SearchFormProps {
  initialQuery?: string;
  variant?: 'hero' | 'page';
  autoFocus?: boolean;
  onSearch?: (query: string) => void;
}

/** Search input with the theme's teal search button (#087F75). */
export function SearchForm({ initialQuery = '', variant = 'page', autoFocus = false, onSearch }: SearchFormProps) {
  const [query, setQuery] = useState(initialQuery);
  const navigate = useNavigate();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const q = query.replace(/\s+/g, ' ').trim();
    if (!q) {
      inputRef.current?.focus();
      return;
    }
    if (onSearch) onSearch(q);
    else navigate(`/search?q=${encodeURIComponent(q)}`);
  };

  return (
    <form className={`search-form search-form--${variant}`} role="search" onSubmit={handleSubmit}>
      <label className="sr-only" htmlFor={inputId}>
        நூல்களில் தேடுங்கள்
      </label>
      <input
        ref={inputRef}
        id={inputId}
        className="search-form__input"
        type="search"
        name="q"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="நூல்கள், அத்தியாயங்கள், பொருளுரைகளில் தேடுங்கள்…"
        autoComplete="off"
        autoFocus={autoFocus}
        enterKeyHint="search"
        spellCheck={false}
      />
      <button type="submit" className="search-form__button">
        <SearchIcon width={20} height={20} />
        <span>தேடு</span>
      </button>
    </form>
  );
}
