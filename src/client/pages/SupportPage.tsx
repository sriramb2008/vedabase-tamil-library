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

      <section className="prose-section">
        <h2 className="section-title section-title--small">நீங்கள் எப்படி ஆதரிக்கலாம்</h2>
        <ul className="prose-list">
          <li>
            <strong>மூல ஆசிரியர் பாரம்பரியத்தை ஆதரிக்க:</strong> இந்த நூல்களின் மூல உரைகள், மொழிபெயர்ப்புகள் மற்றும் வெளியீடுகளுக்கு
            அதிகாரப்பூர்வ ஆதாரம்{' '}
            <a href="https://vedabase.io/en/" target="_blank" rel="noopener noreferrer" className="text-link">
              vedabase.io
            </a>{' '}
            (Bhaktivedanta VedaBase). அங்குள்ள ஆதாரங்களையும் வெளியீடுகளையும் நேரடியாகப் பார்வையிடுவதே சிறந்த ஆதரவு.
          </li>
          <li>
            <strong>உங்கள் குடும்பத்தாருடனும் நண்பர்களுடனும் பங்கிடுங்கள்:</strong> இந்தச் செயலியை உங்கள் சொந்தச் சாதனங்களில்
            நிறுவி, தினமும் சில நிமிடங்கள் வாசிக்கப் பழகுங்கள்; தினசரி வாசிப்பு இலக்கத்தை (இயல்பு 10 நிமிடங்கள்) அமைத்துக் கொள்ளுங்கள்.
          </li>
          <li>
            <strong>உங்கள் சாதனத்திலேயே ஆஃப்லைனாக வைத்திருங்கள்:</strong> நூல்களைப் பதிவிறக்கி இணையம் இல்லாத இடங்களிலும் வாசியுங்கள்.
          </li>
        </ul>
      </section>

      <section className="prose-section">
        <h2 className="section-title section-title--small">நன்கொடை பற்றி ஒரு நேர்மையான குறிப்பு</h2>
        <p>
          இந்தச் செயலியில் <strong>எந்த நன்கொடை இணைப்புகளும், கட்டணங்களும், வங்கிக் கணக்குகளும் இல்லை</strong>. இது ஒரு தனிப்பட்ட
          பயன்பாட்டுக்காக உருவாக்கப்பட்ட உள்ளூர் செயலி. எதிர்காலத்தில் ஏதேனும் அதிகாரப்பூர்வ ஆதரவு வழி சேர்க்கப்பட்டால், அது
          உரிமையாளரின் ஒப்புதலுடன் மட்டுமே சேர்க்கப்படும்.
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
