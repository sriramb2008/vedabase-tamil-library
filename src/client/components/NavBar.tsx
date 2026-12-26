import { NavLink } from 'react-router-dom';

const NAV_ITEMS: Array<{ to: string; label: string }> = [
  { to: '/library', label: 'Library' },
  { to: '/search', label: 'Search' },
  { to: '/support', label: 'Support Us' },
  { to: '/tools', label: 'Tools' },
  { to: '/contact', label: 'Contact' },
];

/** Gold navigation bar with the five primary links (Library, Search, Support Us, Tools, Contact). */
export function NavBar() {
  return (
    <nav className="site-nav" aria-label="முதன்மை வழிசெலுத்தல்">
      <ul className="site-nav__list">
        {NAV_ITEMS.map((item) => (
          <li key={item.to} className="site-nav__item">
            <NavLink
              to={item.to}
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
