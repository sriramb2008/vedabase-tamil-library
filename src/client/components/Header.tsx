import { Link } from 'react-router-dom';
import { GearIcon, UserIcon } from './Icons';
import { Logo } from './Logo';

/**
 * Site header: brand logo/title on the left; settings, language selector and profile/admin
 * icon on the right. Uses the warm header gold (#F0C18C in the light theme).
 */
export function Header() {
  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link to="/" className="brand" aria-label="Bhaktivedanta VedaBase Tamil — முகப்புப் பக்கம்">
          <Logo className="brand__logo" size={48} />
          <span className="brand__text">
            <span className="brand__title" lang="en">
              Bhaktivedanta VedaBase
            </span>
            <span className="brand__sub">தமிழ் · Tamil</span>
          </span>
        </Link>

        <div className="site-header__actions">
          <Link to="/settings" className="icon-link" aria-label="அமைப்புகள்" title="அமைப்புகள்">
            <GearIcon />
          </Link>
          <label className="lang-select">
            <span className="sr-only">மொழி</span>
            <select
              className="lang-select__control"
              aria-label="மொழி தேர்வு"
              title="மொழி: தமிழ்"
              value="ta"
              onChange={() => undefined}
            >
              <option value="ta">தமிழ்</option>
            </select>
          </label>
          <Link to="/admin" className="icon-link" aria-label="உரிமையாளர் / நிர்வாகம்" title="உரிமையாளர் / நிர்வாகம்">
            <UserIcon />
          </Link>
        </div>
      </div>
    </header>
  );
}
