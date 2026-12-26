import { NavLink } from 'react-router-dom';

const NAV_ITEMS: Array<{ to: string; label: string }> = [
  { to: '/', label: 'Home' },
  { to: '/library', label: 'Library' },
  { to: '/search', label: 'Search' },
  { to: '/support', label: 'Support Us' },
  { to: '/bookmarks', label: 'Bookmarks' },
  { to: '/contact', label: 'Contact' },
];

/** Gold navigation bar with the primary site links. */
export function NavBar() {
  return (
    <nav className="site-nav" aria-label="முதன்மை வழிசெலுத்தல்">
      <ul className="site-nav__list">
        {NAV_ITEMS.map((item) => (
          <li key={item.to} className="site-nav__item">
            <NavLink
              to={item.to}
              end={item.to === '/'}
              lang="en"
              className={({ isActive }) => `site-nav__link${isActive ? ' is-active' : ''}`}
            >
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
