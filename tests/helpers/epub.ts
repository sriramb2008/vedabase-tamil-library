import AdmZip from 'adm-zip';
import { createHash } from 'node:crypto';

/**
 * Test helper: build a small but structurally valid EPUB 3 (with NCX fallback) in memory.
 * Used so parser / navigation / upload tests never depend on the developer's private files.
 */

export interface SyntheticTocEntry {
  label: string;
  href: string;
  children?: SyntheticTocEntry[];
}

export interface SyntheticChapter {
  /** Manifest item id, e.g. "chap1" (also becomes the section id). */
  id: string;
  /** File name relative to OEBPS/, e.g. "chap1.xhtml". */
  href: string;
  /** XHTML fragment placed inside <body>. */
  body: string;
}

export interface SyntheticBookOptions {
  title?: string;
  author?: string | null;
  language?: string;
  identifier?: string;
  chapters: SyntheticChapter[];
  /** Defaults to a flat TOC using each chapter's href and its first heading text. */
  toc?: SyntheticTocEntry[];
  /** Extra manifest entries (e.g. a cover image) keyed by href. */
  extraFiles?: Record<string, Buffer | string>;
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderNavList(entries: SyntheticTocEntry[]): string {
  return `<ol>${entries
    .map(
      (e) =>
        `<li><a href="${xmlEscape(e.href)}">${xmlEscape(e.label)}</a>${e.children && e.children.length ? renderNavList(e.children) : ''}</li>`,
    )
    .join('')}</ol>`;
}

function renderNcxPoints(entries: SyntheticTocEntry[], counter: { n: number }): string {
  return entries
    .map((e) => {
      counter.n += 1;
      const order = counter.n;
      return `<navPoint id="np-${order}" playOrder="${order}"><navLabel><text>${xmlEscape(e.label)}</text></navLabel><content src="${xmlEscape(e.href)}"/>${e.children && e.children.length ? renderNcxPoints(e.children, counter) : ''}</navPoint>`;
    })
    .join('');
}

function chapterXhtml(title: string, lang: string, body: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">
<head><meta charset="utf-8"/><title>${xmlEscape(title)}</title></head>
<body>${body}</body>
</html>`;
}

export function buildSyntheticEpub(options: SyntheticBookOptions): Buffer {
  const title = options.title ?? 'சோதனை நூல்';
  const lang = options.language ?? 'ta';
  const identifier = options.identifier ?? `urn:uuid:${createHash('sha1').update(`${title}:${identifierSeed(options)}`).digest('hex')}`;
  const author = options.author === undefined ? 'வியாசர்' : options.author;
  const toc: SyntheticTocEntry[] =
    options.toc ??
    options.chapters.map((c) => {
      const m = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(c.body);
      const label = m ? m[1].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() : c.id;
      return { label, href: c.href };
    });

  const zip = new AdmZip();
  zip.addFile('mimetype', Buffer.from('application/epub+zip', 'utf8'));
  const mimetypeEntry = zip.getEntry('mimetype');
  if (mimetypeEntry) mimetypeEntry.header.method = 0;

  zip.addFile(
    'META-INF/container.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`,
      'utf8',
    ),
  );

  const manifestItems = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
    ...options.chapters.map((c) => `<item id="${xmlEscape(c.id)}" href="${xmlEscape(c.href)}" media-type="application/xhtml+xml"/>`),
  ];
  const spineItems = options.chapters.map((c) => `<itemref idref="${xmlEscape(c.id)}"/>`).join('');
  const extra = Object.entries(options.extraFiles ?? {});
  for (const [href] of extra) {
    const mediaType = /\.(png)$/i.test(href)
      ? 'image/png'
      : /\.(jpe?g)$/i.test(href)
        ? 'image/jpeg'
        : 'application/octet-stream';
    const id = href.replace(/[^A-Za-z0-9_.-]/g, '_');
    manifestItems.push(`<item id="${id}" href="${xmlEscape(href)}" media-type="${mediaType}"/>`);
  }

  zip.addFile(
    'OEBPS/content.opf',
    Buffer.from(
      `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${xmlEscape(identifier)}</dc:identifier>
    <dc:title>${xmlEscape(title)}</dc:title>
    ${author ? `<dc:creator>${xmlEscape(author)}</dc:creator>` : ''}
    <dc:language>${xmlEscape(lang)}</dc:language>
    <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>${manifestItems.join('')}</manifest>
  <spine toc="ncx">${spineItems}</spine>
</package>`,
      'utf8',
    ),
  );

  zip.addFile(
    'OEBPS/nav.xhtml',
    Buffer.from(
      chapterXhtml(
        'Contents',
        lang,
        `<nav epub:type="toc" id="toc"><h1>Contents</h1>${renderNavList(toc)}</nav>`,
      ),
      'utf8',
    ),
  );
  zip.addFile(
    'OEBPS/toc.ncx',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${lang}">
  <head><meta name="dtb:uid" content="${xmlEscape(identifier)}"/><meta name="dtb:depth" content="3"/></head>
  <docTitle><text>${xmlEscape(title)}</text></docTitle>
  <navMap>${renderNcxPoints(toc, { n: 0 })}</navMap>
</ncx>`,
      'utf8',
    ),
  );

  for (const chapter of options.chapters) {
    zip.addFile(`OEBPS/${chapter.href}`, Buffer.from(chapterXhtml(chapter.id, lang, chapter.body), 'utf8'));
  }
  for (const [href, data] of extra) {
    zip.addFile(`OEBPS/${href}`, Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8'));
  }

  return zip.toBuffer();
}

function identifierSeed(options: SyntheticBookOptions): string {
  return `${options.chapters.map((c) => c.href).join(',')}:${options.toc ? JSON.stringify(options.toc) : ''}`;
}

/** A tiny valid 1x1 PNG used for cover tests. */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
