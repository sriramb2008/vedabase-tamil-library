import { Link } from 'react-router-dom';

/**
 * Contact page. Shows the project contact email provided by the site owner.
 */
export function ContactPage() {
  return (
    <div className="container page prose-page contact-page">
      <header className="page-head">
        <h1 className="page-title">தொடர்பு (Contact)</h1>
        <p className="page-sub">இந்தச் செயலி பற்றிய தொடர்புத் தகவல்.</p>
      </header>

      <section className="prose-section">
        <h2 className="section-title section-title--small">மின்னஞ்சல்</h2>
        <p>
          தொடர்புக்கு:{' '}
          <a href="mailto:bsriram228@gmail.com" className="text-link">
            bsriram228@gmail.com
          </a>
        </p>
      </section>

      <section className="prose-section">
        <h2 className="section-title section-title--small">தனிப்பட்ட, உள்ளூர் செயலி</h2>
        <p>
          “Bhaktivedanta VedaBase — தமிழ்” என்பது ஒரு <strong>தனிப்பட்ட, தனியுரிமை-முதன்மை</strong> வாசிப்பு செயலி (PWA).
          உங்கள் வாசிப்பு நேரம், முன்னேற்றம், குறிப்புகள் மற்றும் அமைப்புகள் உங்கள் சாதனத்திலேயே சேமிக்கப்படுகின்றன.
        </p>
      </section>

      <section className="prose-section">
        <h2 className="section-title section-title--small">உதவி பெறுவது எப்படி</h2>
        <ul className="prose-list">
          <li>
            <strong>செயலியின் செயல்பாடுகள்:</strong> அமைப்புகள், பதிவிறக்கங்கள், வாசிப்பு நேரம், ஆஃப்லைன் ஒத்திசைவு ஆகியவற்றின்
            விளக்கங்களை{' '}
            <Link to="/settings" className="text-link">
              அமைப்புகள்
            </Link>{' '}
            மற்றும்{' '}
            <Link to="/bookmarks" className="text-link">
              புக்மார்க்குகள்
            </Link>{' '}
            பக்கங்களில் காணலாம்.
          </li>
          <li>
            <strong>நூல் உள்ளடக்கம்:</strong> ஒவ்வொரு நூலின் உரையும் அதன் மூல EPUB கோப்பிலிருந்து மாற்றமின்றி எடுக்கப்படுகிறது. உள்ளடக்கத்தில்
            ஏதேனும் பிழை இருப்பதாகத் தோன்றினால், மூல ஆதாரமான{' '}
            <a href="https://vedabase.io/en/" target="_blank" rel="noopener noreferrer" className="text-link">
              vedabase.io
            </a>{' '}
            பக்கத்துடன் ஒப்பிட்டுப் பார்க்கவும்.
          </li>
          <li>
            <strong>நிர்வாகம்:</strong> நூல்களை இறக்குமதி செய்வது, முன்னோட்டம் பார்ப்பது, வெளியிடுவது போன்றவை கடவுச்சொல் பாதுகாப்புள்ள{' '}
            <Link to="/admin" className="text-link">
              நிர்வாகப் பகுதி
            </Link>{' '}
            வழியாக மட்டுமே செய்யப்படும்.
          </li>
        </ul>
      </section>

      <p className="prose-back">
        <Link to="/support" className="text-link">
          ஆதரவு பக்கம் →
        </Link>
      </p>
    </div>
  );
}
