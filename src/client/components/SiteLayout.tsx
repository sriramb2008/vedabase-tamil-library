import { Outlet } from 'react-router-dom';
import { Footer } from './Footer';
import { Header } from './Header';
import { NavBar } from './NavBar';

/** Standard content-page shell: header, gold navigation bar, page content, footer. */
export function SiteLayout() {
  return (
    <div className="site">
      <Header />
      <NavBar />
      <main id="main-content" className="site-main" tabIndex={-1}>
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}
