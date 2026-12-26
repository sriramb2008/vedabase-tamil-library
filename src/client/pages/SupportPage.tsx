import { Link } from 'react-router-dom';

/**
 * Support page. This is a private, non-commercial reading app built from the user's own EPUB
 * collection; no donations, payment details or external contacts are invented here.
 */
export function SupportPage() {
  return (
    <div className="container page prose-page support-page">
      <header className="page-head">
        <h1 className="page-title">ஆதரவு (Support Us)</h1>
        <p className="page-sub">இந்த வாசிப்பு அனுபவத்தைத் தொடர்ந்து சிறப்பாகப் பயன்படுத்துவதற்கான வழிகள்.</p>
      </header>

      <section className="prose-section">
        <h2 className="section-title section-title--small">இந்தச் செயலி பற்றி</h2>
        <p>
          “Bhaktivedanta VedaBase — தமிழ்” என்பது ஸ்ரீல ஏ. சி. பக்திவேதாந்த சுவாமி பிரபுபாதரின் தமிழ் நூல்களை (பகவத் கீதை, ஸ்ரீமத்
          பாகவதம், சிறிய நூல்கள்) வாசிக்க உருவாக்கப்பட்ட ஒரு <strong>தனிப்பட்ட, வணிகம்சாராத, ஆஃப்லைன்-முதன்மை</strong> வாசிப்புச்
          செயலி. இது எந்த விளம்பரத்தையும், கண்காணிப்பையும், பயனர் கணக்குகளையும் கொண்டிருக்கவில்லை; உங்கள் வாசிப்பு நேரமும்
          முன்னேற்றமும் உங்கள் சாதனத்திலேயே இருக்கும்.
        </p>
      </section>

      <p className="prose-back">
        <Link to="/library" className="text-link">
          ← நூலகத்திற்குச் செல்ல
        </Link>
      </p>
    </div>
  );
}
