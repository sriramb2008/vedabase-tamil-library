import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';

const NAV_ITEMS: Array<{ to: string; label: string }> = [
  { to: '/', label: 'Home' },
  { to: '/library', label: 'Library' },
  { to: '/search', label: 'Search' },
  { to: '/support', label: 'Support Us' },
  { to: '/bookmarks', label: 'Bookmarks' },
  { to: '/contact', label: 'Contact' },
];

/** Gold navigation bar. Desktop: horizontal links. Mobile: hamburger menu. */
export function NavBar() {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => { setOpen(false); }, [location.pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <nav className={`site-nav${open ? ' is-open' : ''}`} aria-label="முதன்மை வழிசெலுத்தல்">
      <div className="site-nav__mobile-bar">
        <span className="site-nav__mobile-title">Menu</span>
        <button
          type="button"
          className="site-nav__toggle"
          aria-label={open ? 'மெனுவை மூடு' : 'மெனுவை திற'}
          aria-expanded={open}
          aria-controls="site-nav-list"
          onClick={() => setOpen((v) => !v)}
        >
          <span className="site-nav__toggle-icon" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </button>
      </div>
      <ul id="site-nav-list" className="site-nav__list">
        {NAV_ITEMS.map((item) => (
          <li key={item.to} className="site-nav__item">
            <NavLink
              to={item.to}
              end={item.to === '/'}
              lang="en"
              className={({ isActive }) => `site-nav__link${isActive ? ' is-active' : ''}`}
              onClick={() => setOpen(false)}
            >
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
