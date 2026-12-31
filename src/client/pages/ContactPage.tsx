import { Link } from 'react-router-dom';

/**
 * Contact page. Shows the project contact link provided by the site owner.
 */
export function ContactPage() {
  return (
    <div className="container page prose-page contact-page">
      <header className="page-head">
        <h1 className="page-title">தொடர்பு (Contact)</h1>
        <p className="page-sub">இந்தச் செயலி பற்றிய தொடர்புத் தகவல்.</p>
      </header>

      <section className="prose-section">
        <h2 className="section-title section-title--small">இணையதளம்</h2>
        <p>
          தொடர்புக்கு:{' '}
          <a href="https://tamilbbt.vercel.app/" className="text-link" target="_blank" rel="noreferrer">
            https://tamilbbt.vercel.app/
          </a>
        </p>
      </section>

      <p className="prose-back">
        <Link to="/support" className="text-link">
          ஆதரவு பக்கம் →
        </Link>
      </p>
    </div>
  );
}
