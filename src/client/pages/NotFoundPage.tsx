import { Link } from 'react-router-dom';
import { SearchForm } from '../components/SearchForm';

export function NotFoundPage() {
  return (
    <div className="container page not-found-page">
      <header className="page-head">
        <p className="eyebrow">404</p>
        <h1 className="page-title">இந்தப் பக்கம் காணப்படவில்லை</h1>
        <p className="page-sub">
          நீங்கள் தேடிய பக்கம் இல்லை அல்லது இடம் மாறியிருக்கலாம். நூலகத்திலிருந்து தொடரலாம் அல்லது நூல்களில் தேடலாம்.
        </p>
      </header>

      <SearchForm variant="page" />

      <p className="not-found-page__links">
        <Link to="/" className="btn btn--primary">
          முதற்பக்கம்
        </Link>
        <Link to="/library" className="btn btn--ghost">
          நூலகம்
        </Link>
      </p>
    </div>
  );
}
