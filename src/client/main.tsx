import { createRoot } from 'react-dom/client';

// Self-hosted fonts (bundled by Vite, cached by the service worker for offline reading).
// - Tiro Tamil: primary Tamil scripture/heading font (traditional devotional serif)
// - Noto Serif Tamil: Tamil fallback serif
// - Noto Sans Tamil: UI text and the optional sans reading face
// - EB Garamond: Latin serif for Sanskrit/transliteration/English; latin-ext adds IAST diacritics
import '@fontsource/tiro-tamil/tamil-400.css';
import '@fontsource/tiro-tamil/tamil-400-italic.css';
import '@fontsource/noto-serif-tamil/tamil-400.css';
import '@fontsource/noto-serif-tamil/tamil-600.css';
import '@fontsource/noto-serif-tamil/tamil-700.css';
import '@fontsource/noto-sans-tamil/tamil-400.css';
import '@fontsource/noto-sans-tamil/tamil-500.css';
import '@fontsource/noto-sans-tamil/tamil-600.css';
import '@fontsource/noto-sans-tamil/tamil-700.css';
import '@fontsource/eb-garamond/latin-400.css';
import '@fontsource/eb-garamond/latin-ext-400.css';
import '@fontsource/eb-garamond/latin-500.css';
import '@fontsource/eb-garamond/latin-ext-500.css';
import '@fontsource/eb-garamond/latin-600.css';
import '@fontsource/eb-garamond/latin-ext-600.css';
import '@fontsource/eb-garamond/latin-700.css';
import '@fontsource/eb-garamond/latin-ext-700.css';
import '@fontsource/eb-garamond/latin-400-italic.css';
import '@fontsource/eb-garamond/latin-ext-400-italic.css';
import '@fontsource/eb-garamond/latin-500-italic.css';
import '@fontsource/eb-garamond/latin-ext-500-italic.css';

// Theme styles, in cascade order.
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/pages.css';
import './styles/reader.css';
import './styles/admin.css';
import './styles/animations.css';

import App from './App';

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root was not found.');

createRoot(container).render(<App />);
