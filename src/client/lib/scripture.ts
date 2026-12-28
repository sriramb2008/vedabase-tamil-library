import type { ReadingSection } from '../../shared/types';

export const READING_SECTION_LABELS: Record<ReadingSection, { ta: string; en: string }> = {
  sloka: { ta: 'ஸ்லோகம்', en: 'Verse Text' },
  synonyms: { ta: 'சொற்பொருள்', en: 'Synonyms' },
  translation: { ta: 'மொழிபெயர்ப்பு', en: 'Translation' },
  purport: { ta: 'பொருளுரை', en: 'Purport' },
};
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
  let afterSynonyms = false;
  const looksLikeSynonyms = (t: string) => {
    const dashes = (t.match(/[—–]/g) || []).length;
    const semis = (t.match(/[;；]/g) || []).length;
    return dashes >= 3 && semis >= 2;
  };
  for (const el of blocks) {
    const tag = el.tagName;
    if (tag !== 'P') {
      inPurport = false;
      inTranslation = false;
      afterSynonyms = false;
      continue;
    }
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;

    if (VERSE_REF_RE.test(text) && text.length <= 32 && !el.querySelector('sub, sup')) {
      el.classList.add('vb-verse-ref');
      inPurport = false;
      inTranslation = false;
      afterSynonyms = false;
      continue;
    }

    if (LABEL_RE.test(text)) {
      const isPurport = /^(பொருளுரை|Purport)/i.test(text);
      const isTranslation = /^(மொழிபெயர்ப்பு|Translation)/i.test(text);
      const isSynonyms = /^(பொருள்சொல்|Synonyms?)/i.test(text);
      if (isPurport) {
        const h = parsed.createElement('h3');
        h.className = el.className;
        h.classList.add('vb-label', 'vb-label--purport', 'vb-purport-heading');
        h.textContent = text;
        el.replaceWith(h);
        inPurport = true;
        inTranslation = false;
        afterSynonyms = false;
        continue;
      }
      el.classList.add('vb-label', isSynonyms ? 'vb-label--synonyms' : 'vb-label--translation');
      inPurport = false;
      inTranslation = isTranslation;
      afterSynonyms = isSynonyms;
      continue;
    }

    if (/^(பொருளுரை|Purport)\s*[:：]/i.test(text)) {
      const rawMatch = (el.innerHTML || '').match(/^(\s*)((?:பொருளுரை|Purport)\s*[:：])\s*/i);
      if (rawMatch) {
        const label = rawMatch[2].trim();
        const rest = (el.innerHTML || '').slice(rawMatch[0].length).trim();
        const h = parsed.createElement('h3');
        h.className = el.className;
        h.classList.add('vb-label', 'vb-label--purport', 'vb-purport-heading');
        h.textContent = label;
        if (rest) {
          el.innerHTML = rest;
          el.classList.add('vb-purport', 'vb-purport--first');
          el.parentNode?.insertBefore(h, el);
        } else {
          el.replaceWith(h);
        }
      } else {
        el.classList.add('vb-purport', 'vb-purport--first');
      }
      inPurport = true;
      inTranslation = false;
      afterSynonyms = false;
      continue;
    }

    if (/^(மொழிபெயர்ப்பு|Translation)\s*[:：]/i.test(text)) {
      el.classList.add('vb-label--translation', 'vb-translation');
      inPurport = false;
      inTranslation = true;
      afterSynonyms = false;
      continue;
    }

    if (inPurport) { el.classList.add('vb-purport'); continue; }
    if (inTranslation) { el.classList.add('vb-translation'); continue; }

    // Bhagavad-gita style: word-by-word meanings paragraph followed by a translation paragraph
    // (no explicit "மொழிபெயர்ப்பு" label). Detect synonyms block, then mark next paragraph as translation.
    if (looksLikeSynonyms(text)) {
      el.classList.add('vb-synonyms');
      inPurport = false;
      inTranslation = false;
      afterSynonyms = true;
      continue;
    }

    if (afterSynonyms && !el.closest('.vb-translit')) {
      // Insert the same translation heading used by Śrīmad-Bhāgavatam.
      const h = parsed.createElement('p');
      h.className = 'vb-label vb-label--translation';
      h.textContent = 'மொழிபெயர்ப்பு';
      el.parentNode?.insertBefore(h, el);
      el.classList.add('vb-translation');
      inPurport = false;
      inTranslation = true;
      afterSynonyms = false;
      continue;
    }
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


const SECTION_SELECTORS: Record<ReadingSection, string> = {
  sloka: '.vb-translit, div.text-center.line-spacening, div.text-center.line-spacing',
  synonyms: '.vb-synonyms, .vb-label--synonyms',
  translation: '.vb-translation, .vb-label--translation',
  purport: '.vb-purport, .vb-purport--first, .vb-purport-heading, .vb-label--purport',
};

/** Sections actually present in decorated scripture HTML (never guessed from wording). */
export function detectScriptureSections(decoratedHtml: string): ReadingSection[] {
  if (typeof DOMParser === 'undefined') return [];
  const doc = new DOMParser().parseFromString(`<!doctype html><html><body>${decoratedHtml}</body></html>`, 'text/html');
  const found: ReadingSection[] = [];
  for (const key of ['sloka', 'synonyms', 'translation', 'purport'] as ReadingSection[]) {
    if (doc.body.querySelector(SECTION_SELECTORS[key])) found.push(key);
  }
  return found;
}

/**
 * Hide unselected scripture sections from decorated HTML without altering any text.
 * Structural headings, verse references and unclassified prose are always preserved.
 */
export function filterScriptureSections(decoratedHtml: string, sections: ReadingSection[]): string {
  if (typeof DOMParser === 'undefined') return decoratedHtml;
  const active = new Set(sections);
  const hidden = (['sloka', 'synonyms', 'translation', 'purport'] as ReadingSection[]).filter((k) => !active.has(k));
  if (hidden.length === 0) return decoratedHtml;

  const doc = new DOMParser().parseFromString(
    `<!doctype html><html><body><div id="vb-filter-root">${decoratedHtml}</div></body></html>`,
    'text/html',
  );
  const root = doc.getElementById('vb-filter-root');
  if (!root) return decoratedHtml;

  const selector = hidden.map((k) => SECTION_SELECTORS[k]).join(', ');
  root.querySelectorAll(selector).forEach((el) => el.remove());

  // Prune wrapper divs left empty after filtering to avoid blank gaps.
  Array.from(root.querySelectorAll('div')).reverse().forEach((el) => {
    if (el === root) return;
    if (!el.textContent?.trim() && !el.querySelector('img, a, svg, hr, table')) el.remove();
  });

  return root.innerHTML;
}
