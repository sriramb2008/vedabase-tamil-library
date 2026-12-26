import { Outlet, useLocation } from 'react-router-dom';
import { useScrollReveal } from '../hooks/useScrollReveal';
import { Footer } from './Footer';
import { Header } from './Header';
import { NavBar } from './NavBar';

/** Standard content-page shell: header, gold navigation bar, page content, footer. */
export function SiteLayout() {
  const location = useLocation();
  useScrollReveal();
  return (
    <div className="site">
      <Header />
      <NavBar />
      <main id="main-content" className="site-main" tabIndex={-1}>
        <div key={location.pathname} className="page-transition">
          <Outlet />
        </div>
      </main>
      <Footer />
    </div>
  );
}
