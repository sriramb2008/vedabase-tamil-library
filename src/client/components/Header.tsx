import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { GearIcon, UserIcon } from './Icons';
import { Logo } from './Logo';

/**
 * Site header: brand logo/title on the left; settings, language selector and account menu on the right.
 */
export function Header() {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link to="/" className="brand" aria-label="Bhaktivedanta VedaBase Tamil — முகப்புப் பக்கம்">
          <Logo className="brand__logo" size={48} />
          <span className="brand__text">
            <span className="brand__title" lang="en">Bhaktivedanta VedaBase</span>
            <span className="brand__sub">தமிழ் · Tamil</span>
          </span>
        </Link>

        <div className="site-header__actions">
          <Link to="/settings" className="icon-link" aria-label="அமைப்புகள்" title="அமைப்புகள்">
            <GearIcon />
          </Link>
          <label className="lang-select">
            <span className="sr-only">மொழி</span>
            <select className="lang-select__control" aria-label="மொழி தேர்வு" title="மொழி: தமிழ்" value="ta" onChange={() => undefined}>
              <option value="ta">தமிழ்</option>
            </select>
          </label>
          <div className="account-menu" ref={ref}>
            <button
              type="button"
              className="icon-link account-menu__trigger"
              aria-label="கணக்கு"
              aria-haspopup="menu"
              aria-expanded={open}
              title="கணக்கு"
              onClick={() => { setOpen((v) => !v); setMessage(null); }}
            >
              <UserIcon />
            </button>
            {open ? (
              <div className="account-menu__panel" role="menu" aria-label="கணக்கு மெனு">
                <p className="account-menu__name">கணக்கு</p>
                <p className="account-menu__status">Signed out · Google ஒத்திசைவு அமைக்கப்படவில்லை</p>
                <button
                  type="button"
                  className="btn btn--primary account-menu__google"
                  onClick={() => setMessage('Google sign-in/cloud sync இன்னும் அமைக்கப்படவில்லை. Google OAuth + Supabase/Firebase அமைத்த பிறகு இது செயல்படும்.')}
                >
                  Continue with Google
                </button>
                <Link to="/bookmarks" className="account-menu__link" role="menuitem" onClick={() => setOpen(false)}>My Bookmarks</Link>
                <Link to="/admin" className="account-menu__link" role="menuitem" onClick={() => setOpen(false)}>Admin</Link>
                {message ? <p className="account-menu__message">{message}</p> : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
