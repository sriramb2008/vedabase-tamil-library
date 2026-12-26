import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Bookmark } from '../../shared/types';
import { listBookmarks, removeBookmark } from '../lib/bookmarks';
import { EmptyState, LoadingState, Notice } from '../components/States';

export function BookmarksPage() {
  const [items, setItems] = useState<Bookmark[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const load = async () => {
    setItems(await listBookmarks());
  };

  useEffect(() => { void load(); }, []);

  const onRemove = async (id: string) => {
    setBusyId(id);
    try {
      await removeBookmark(id);
      await load();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="container page">
      <header className="page-head">
        <h1 className="page-title">புக்மார்க் பட்டியல்</h1>
        <p className="page-sub">நீங்கள் சேமித்த வாசிப்பு இடங்கள் இந்த சாதனத்தில் பாதுகாப்பாக இருக்கும்.</p>
      </header>

      <section className="card" aria-labelledby="sync-title" style={{ marginBottom: '1.25rem' }}>
        <h2 id="sync-title" className="section-title" style={{ fontSize: '1.2rem', marginBottom: '0.5rem' }}>Google கணக்கு ஒத்திசைவு</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          உள்நுழைவு அமையாததால், புக்மார்க்குகள் தற்போது இந்த சாதனத்தில் மட்டும் சேமிக்கப்படுகின்றன. Google sign-in + cloud sync இயக்க, வெளிப்புற அமைப்பு (Google OAuth + persistent cloud database) தேவையாகும்.
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setSyncMessage('Google ஒத்திசைவு இன்னும் அமைக்கப்படவில்லை. அமைத்த பிறகு இந்த பொத்தான் உள்நுழைவைத் தொடங்கும்.')}
          >
            Continue with Google
          </button>
          <span className="status-pill status-pill--muted">Signed out</span>
        </div>
        {syncMessage ? <Notice tone="info">{syncMessage}</Notice> : null}
      </section>

      {!items ? <LoadingState label="புக்மார்க்குகள் ஏற்றப்படுகின்றன…" /> : items.length === 0 ? (
        <EmptyState title="புக்மார்க்குகள் இல்லை.">
          <p>வாசிப்புப் பக்கத்தில் ஒரு பகுதியைத் திறந்து “புக்மார்க்” பொத்தானை அழுத்துங்கள்.</p>
        </EmptyState>
      ) : (
        <ul className="book-list" role="list">
          {items.map((b) => (
            <li key={b.id} className="book-list__item">
              <div className="book-list__body">
                <h2 className="book-list__title" style={{ marginBottom: '0.25rem' }}>
                  <Link to={b.href} className="toc-link toc-link--top">{b.bookTitle}</Link>
                </h2>
                <p className="book-list__meta">
                  {[b.chapterTitle, b.unitLabel].filter(Boolean).join(' · ') || 'சேமிக்கப்பட்ட இடம்'}
                </p>
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
                  <Link to={b.href} className="btn btn--primary btn--sm">திற</Link>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => void onRemove(b.id)} disabled={busyId === b.id}>
                    {busyId === b.id ? 'நீக்குகிறது…' : 'நீக்கு'}
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
