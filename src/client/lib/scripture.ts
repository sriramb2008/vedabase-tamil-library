/**
 * Reader-side presentation helpers for server-sanitised scripture HTML.
 * Only class names and harmless internal-link anchors are added; no text, heading,
 * verse number or metadata is changed, and nothing is invented.
 */

// Standalone source labels for individual verses/texts (same set the server's navigation
// derivation recognises). Only a paragraph whose entire text is such a label is decorated.
const VERSE_REF_RE =
  /^(பதம்|பதங்கள்|ஸ்லோகம்|ஸ்லோகங்கள்|சுலோகம்|சுலோகங்கள்|Text|Texts|Verse|Verses)\s+[0-9\u0BE6-\u0BEF]+(?:\s*[-–—,]\s*[0-9\u0BE6-\u0BEF]+)?$/;

// Section labels that appear verbatim as standalone paragraphs in some source books.
const LABEL_RE = /^(மொழிபெயர்ப்பு|பொருளுரை|Synonyms?|Translation|Purport)\s*[:：]?$/i;

export function decorateScriptureHtml(html: string): string {
  if (typeof DOMParser === 'undefined') return html;
  const parsed = new DOMParser().parseFromString(
    `<!doctype html><html><body><div id="vb-scripture-root">${html}</div></body></html>`,
    'text/html',
  );
  const root = parsed.getElementById('vb-scripture-root');
  if (!root) return html;

  // Internal links: the sanitiser keeps data-section-id/data-fragment; restore an in-page href
  // so links are focusable and the click handler can route between reader units.
  root.querySelectorAll('a[data-section-id]').forEach((a) => {
    const sectionId = a.getAttribute('data-section-id');
    if (!sectionId) return;
    a.classList.add('vb-internal-link');
    if (!a.getAttribute('href')) {
      const fragment = a.getAttribute('data-fragment');
      a.setAttribute('href', `#section-${sectionId}${fragment ? `-${encodeURIComponent(fragment)}` : ''}`);
    }
  });
  root.querySelectorAll('a[href^="http"]').forEach((a) => a.classList.add('vb-external-link'));

  // Transliteration blocks (as marked in the source XHTML).
  root.querySelectorAll('div.text-center.line-spacening, div.text-center.line-spacing').forEach((div) =>
    div.classList.add('vb-translit'),
  );

  // Walk paragraphs in document order so nested wrapper divs (kept when a large source file
  // is sliced into reading units) are handled exactly like top-level paragraphs.
  const blocks = Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6, p'));
  let inPurport = false;
  let inTranslation = false;
  for (const el of blocks) {
    const tag = el.tagName;
    if (tag !== 'P') {
      inPurport = false;
      inTranslation = false;
      continue;
    }
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;

    if (VERSE_REF_RE.test(text) && text.length <= 32 && !el.querySelector('sub, sup')) {
      el.classList.add('vb-verse-ref');
      inPurport = false;
      inTranslation = false;
      continue;
    }

    if (LABEL_RE.test(text)) {
      const isPurport = /^(பொருளுரை|Purport)/i.test(text);
      const isTranslation = /^(மொழிபெயர்ப்பு|Translation)/i.test(text);
      el.classList.add('vb-label', isPurport ? 'vb-label--purport' : 'vb-label--translation');
      inPurport = isPurport;
      inTranslation = isTranslation;
      continue;
    }

    if (/^(பொருளுரை|Purport)\s*[:：]/i.test(text)) {
      el.classList.add('vb-purport', 'vb-purport--first');
      inPurport = true;
      inTranslation = false;
      continue;
    }

    if (/^(மொழிபெயர்ப்பு|Translation)\s*[:：]/i.test(text)) {
      el.classList.add('vb-label--translation', 'vb-translation');
      inPurport = false;
      inTranslation = true;
      continue;
    }

    if (inPurport) el.classList.add('vb-purport');
    else if (inTranslation) el.classList.add('vb-translation');
  }

  // Blocks centred only through an inline style keep their source alignment.
  root.querySelectorAll('div[style], p[style]').forEach((el) => {
    const style = el.getAttribute('style') ?? '';
    if (/text-align\s*:\s*center/i.test(style) && !el.querySelector('img') && (el.textContent ?? '').trim()) {
      el.classList.add('vb-center');
    }
  });

  return root.innerHTML;
}

/** Extract readable plain text for a meta description in the preview. */
export function stripTags(html: string): string {
  if (typeof DOMParser === 'undefined') return html.replace(/<[^>]*>/g, ' ');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return doc.body.textContent ?? '';
}

/** Tiny helper used by local search to build a snippet around a match. */
export function buildLocalSnippet(text: string, query: string, radius = 80): string {
  const clean = text.replace(/[\s\u00A0]+/g, ' ').trim();
  if (!clean) return '';
  const lowerText = clean.toLocaleLowerCase('ta');
  const lowerQuery = query.toLocaleLowerCase('ta');
  const idx = lowerQuery ? lowerText.indexOf(lowerQuery) : -1;
  if (idx < 0) return clean.length > radius * 2 ? `${clean.slice(0, radius * 2).trim()}…` : clean;
  const start = Math.max(0, idx - radius);
  const end = Math.min(clean.length, idx + query.length + radius);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end).trim()}${end < clean.length ? '…' : ''}`;
}
