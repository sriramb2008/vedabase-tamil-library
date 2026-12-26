import { Link } from 'react-router-dom';
import { Logo } from './Logo';

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__brand">
          <Logo className="brand__logo brand__logo--footer" size={44} loading="lazy" />
          <div>
            <p className="site-footer__title" lang="en">
              Bhaktivedanta VedaBase <span lang="ta">தமிழ்</span>
            </p>
            <p className="site-footer__note">
              ஆஃப்லைன் வாசிப்பு · தனியுரிமை முதன்மை · உங்கள் வாசிப்பு நேரமும் முன்னேற்றமும் உங்கள் சாதனத்திலேயே சேமிக்கப்படுகின்றன.
            </p>
          </div>
        </div>
        <ul className="site-footer__links" aria-label="கூடுதல் இணைப்புகள்">
          <li>
            <Link to="/library">நூலகம்</Link>
          </li>
          <li>
            <Link to="/downloads">பதிவிறக்கங்கள்</Link>
          </li>
          <li>
            <Link to="/stats">வாசிப்பு நிலை</Link>
          </li>
          <li>
            <Link to="/settings">அமைப்புகள்</Link>
          </li>
          <li>
            <Link to="/admin">நிர்வாகம்</Link>
          </li>
        </ul>
        <p className="site-footer__credit">
          ஸ்ரீல ஏ. சி. பக்திவேதாந்த சுவாமி பிரபுபாதரின் நூல்களைத் தமிழில் வாசிக்க உருவாக்கப்பட்ட தனிப்பட்ட, வணிகம்சாராத வாசிப்பு நூலகம்.
        </p>
      </div>
    </footer>
  );
}
