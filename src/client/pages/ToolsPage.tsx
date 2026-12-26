import { Link } from 'react-router-dom';

const TOOLS = [
  {
    to: '/search',
    title: 'தேடல்',
    desc: 'வெளியிடப்பட்ட நூல்களின் அத்தியாயங்கள், பொருளுரைகள், வாக்கியங்களில் தேடுங்கள். இணையம் இல்லாதபோது பதிவிறக்கிய நூல்களில் மட்டும் தேடல் இயங்கும்.',
    cta: 'தேடலைத் திற',
  },
  {
    to: '/downloads',
    title: 'பதிவிறக்கங்கள்',
    desc: 'ஆஃப்லைன் வாசிப்புக்கான நூல்களைத் தேர்ந்தெடுத்துப் பதிவிறக்குங்கள், புதிய பதிப்புகளைச் சரிபார்க்கவும், நீக்கவும். ஒவ்வொரு பதிவிறக்கமும் checksum மூலம் சரிபார்க்கப்படும்.',
    cta: 'பதிவிறக்கங்களைத் திற',
  },
  {
    to: '/stats',
    title: 'வாசிப்பு நிலை',
    desc: 'இன்றைய வாசிப்பு நேரம், தினசரி இலக்கு முன்னேற்றம், தொடர் (streak), கடந்த 14 நாட்களின் வரைபடம் மற்றும் சமீபத்திய வாசிப்பு அமர்வுகள் — அனைத்தும் உங்கள் சாதனத்திலேயே கணக்கிடப்படுகின்றன.',
    cta: 'வாசிப்பு நிலையைத் திற',
  },
  {
    to: '/settings',
    title: 'அமைப்புகள்',
    desc: 'தோற்றம் (கிரீம் / இருண்ட), எழுத்துரு மற்றும் அளவு, வரி இடைவெளி, தினசரி இலக்கு, நேர மண்டலம், நினைவூட்டல் மற்றும் ஆஃப்லைன் பதிவிறக்கக் கொள்கை.',
    cta: 'அமைப்புகளைத் திற',
  },
  {
    to: '/library',
    title: 'நூலகம்',
    desc: 'பகவத் கீதை, ஸ்ரீமத் பாகவதம், சிறிய நூல்கள் — வெளியிடப்பட்ட அனைத்து நூல்களும் பிரிவு வாரியாக, மூல அட்டைகளுடன்.',
    cta: 'நூலகத்தைத் திற',
  },
  {
    to: '/admin',
    title: 'நிர்வாகம் (உரிமையாளர் மட்டும்)',
    desc: 'EPUB-களை வரைவாக இறக்குமதி செய்து, முன்னோட்டம் பார்த்து, வெளியிடவும்; தணிக்கைப் பதிவு. கடவுச்சொல் பாதுகாப்புடன் தனிப்பட்ட உரிமையாளருக்கு மட்டும்.',
    cta: 'நிர்வாகத்தைத் திற',
  },
];

/** Tools page linking to the app's real built-in tools; no fabricated utilities. */
export function ToolsPage() {
  return (
    <div className="container page tools-page">
      <header className="page-head">
        <h1 className="page-title">கருவிகள்</h1>
        <p className="page-sub">இந்த நூலகத்தில் உள்ள உண்மையான வாசிப்பு மற்றும் ஆஃப்லைன் கருவிகள்.</p>
      </header>
      <ul className="tool-list" role="list">
        {TOOLS.map((tool) => (
          <li key={tool.to + tool.title} className="tool-row">
            <h2 className="tool-row__title">
              <Link to={tool.to} className="toc-link toc-link--top">
                {tool.title}
              </Link>
            </h2>
            <p className="tool-row__desc">{tool.desc}</p>
            <Link to={tool.to} className="text-link tool-row__cta">
              {tool.cta} →
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
