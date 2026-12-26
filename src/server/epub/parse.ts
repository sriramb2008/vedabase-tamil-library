import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import * as cheerio from 'cheerio';
import { XMLParser } from 'fast-xml-parser';
import sanitizeHtml from 'sanitize-html';
import { initEpubFile } from '@lingo-reader/epub-parser';
import { collapseWhitespace } from '../../shared/format';
import type {
  BookStats,
  Contributor,
  EffectiveMetadata,
  ParseWarning,
  ReadingUnit,
  Section,
  SourceMetadata,
  TocNode,
} from '../../shared/types';
import { deriveNavigation } from './navigation';

export class EpubInvalidError extends Error {
  readonly errors: string[];
  constructor(errors: string[]) {
    super(errors.join(' '));
    this.name = 'EpubInvalidError';
    this.errors = errors;
  }
}

export interface ParsedCover {
  data: Buffer;
  mime: string;
  sourceHref: string;
}

export interface ParsedEpub {
  metadata: SourceMetadata;
  effective: EffectiveMetadata;
  cover: ParsedCover | null;
  toc: TocNode[];
  sections: Section[];
  units: ReadingUnit[];
  warnings: ParseWarning[];
  stats: BookStats;
}

const MAX_EPUB_ENTRY_BYTES = 30 * 1024 * 1024;
const MAX_INLINE_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_COVER_BYTES = 8 * 1024 * 1024;

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};

const HTML_MEDIA_TYPES = new Set(['application/xhtml+xml', 'text/html', 'application/xml', 'text/xml']);

/* ------------------------------ path helpers ------------------------------ */

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Normalise a path inside the EPUB archive. Returns '' when the path escapes the archive root. */
export function normalizeZipPath(input: string): string {
  const withoutFragment = input.split('#')[0].split('?')[0].replace(/\\/g, '/');
  const segments: string[] = [];
  for (const part of safeDecode(withoutFragment).split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (segments.length === 0) return '';
      segments.pop();
    } else {
      segments.push(part);
    }
  }
  return segments.join('/');
}

/** Resolve an href relative to the document that contains it (both are archive-internal paths). */
export function resolveZipPath(fromZipPath: string, href: string): string {
  const cleanHref = href.split('#')[0].split('?')[0];
  if (!cleanHref) return '';
  if (cleanHref.startsWith('/')) return normalizeZipPath(cleanHref);
  const dir = path.posix.dirname(fromZipPath);
  return normalizeZipPath(`${dir === '.' ? '' : dir}/${cleanHref}`);
}

/** Strip the "epub:" prefix used by @lingo-reader/epub-parser and normalise the archive path. */
function libHrefToZipPath(href: string): string {
  return normalizeZipPath(href.replace(/^epub:/i, ''));
}

function hrefFragment(href: string): string | undefined {
  const idx = href.indexOf('#');
  if (idx < 0) return undefined;
  const fragment = safeDecode(href.slice(idx + 1)).trim();
  return fragment || undefined;
}

function imageMimeForExtension(ext: string): string | null {
  return IMAGE_MIME_BY_EXT[ext.toLowerCase()] ?? null;
}

function extnameLower(p: string): string {
  const base = p.split('/').pop() ?? '';
  const idx = base.lastIndexOf('.');
  return idx >= 0 ? base.slice(idx + 1).toLowerCase() : '';
}

/* ------------------------------ OPF metadata ------------------------------ */

type XmlRecord = Record<string, unknown>;

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function xmlText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  if (value && typeof value === 'object') {
    const rec = value as XmlRecord;
    if ('#text' in rec) return String(rec['#text'] ?? '').trim();
  }
  return '';
}

function xmlAttr(value: unknown, name: string): string | null {
  if (value && typeof value === 'object') {
    const rec = value as XmlRecord;
    const v = rec[`@_${name}`];
    return v === undefined || v === null ? null : String(v);
  }
  return null;
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true,
});

function parseOpfMetadata(opfXml: string): {
  source: SourceMetadata;
  coverMetaValue: string | null;
  coverImagePropertyHref: string | null;
  packageVersion: string | null;
  navHrefs: string[];
} {
  const parsed = xmlParser.parse(opfXml) as XmlRecord;
  const pkg = (parsed.package as XmlRecord | undefined) ?? {};
  const metadata = (pkg.metadata as XmlRecord | undefined) ?? {};

  const titles = asArray(metadata.title).map(xmlText).filter(Boolean);
  const creatorsRaw = asArray(metadata.creator).map(xmlText).filter(Boolean);
  const contributors: Contributor[] = asArray(metadata.contributor)
    .map((c) => ({ name: xmlText(c), role: xmlAttr(c, 'role') }))
    .filter((c) => c.name.length > 0);
  const publishers = asArray(metadata.publisher).map(xmlText).filter(Boolean);
  const languages = asArray(metadata.language)
    .map((l) => xmlText(l).toLowerCase())
    .filter(Boolean);
  const descriptions = asArray(metadata.description).map(xmlText).filter(Boolean);
  const dates = asArray(metadata.date)
    .map((d) => xmlText(d) || (d && typeof d === 'object' ? String((d as XmlRecord)['@_event'] ?? '') : ''))
    .filter(Boolean);
  const datesAlt = dates.length ? dates : asArray(metadata.date).map(xmlText).filter(Boolean);
  const sources = asArray(metadata.source).map(xmlText).filter(Boolean);
  const rights = asArray(metadata.rights).map(xmlText).filter(Boolean);
  const identifiers = asArray(metadata.identifier)
    .map((i) => ({ value: xmlText(i), id: xmlAttr(i, 'id') }))
    .filter((i) => i.value.length > 0);
  const uniqueIdAttr = xmlAttr(pkg, 'unique-identifier');
  const packageIdentifier =
    identifiers.find((i) => uniqueIdAttr && i.id === uniqueIdAttr)?.value ?? identifiers[0]?.value ?? null;

  let coverMetaValue: string | null = null;
  let coverImagePropertyHref: string | null = null;
  for (const meta of asArray(metadata.meta)) {
    const name = xmlAttr(meta, 'name')?.toLowerCase();
    if (name === 'cover') {
      coverMetaValue = xmlAttr(meta, 'content');
    }
  }

  const manifest = (pkg.manifest as XmlRecord | undefined) ?? {};
  const navHrefs: string[] = [];
  for (const item of asArray(manifest.item)) {
    const props = (xmlAttr(item, 'properties') ?? '').split(/\s+/);
    if (props.includes('cover-image')) {
      coverImagePropertyHref = xmlAttr(item, 'href');
    }
    const mediaType = (xmlAttr(item, 'mediaType') ?? '').toLowerCase();
    if (props.includes('nav') || mediaType === 'application/x-dtbncx+xml') {
      const href = xmlAttr(item, 'href');
      if (href) navHrefs.push(href);
    }
  }

  return {
    source: {
      title: titles[0] ?? null,
      creators: creatorsRaw,
      contributors,
      publisher: publishers[0] ?? null,
      languages,
      description: descriptions[0] ?? null,
      identifiers: identifiers.map((i) => i.value),
      date: datesAlt[0] ?? null,
      source: sources[0] ?? null,
      rights: rights[0] ?? null,
      epubVersion: xmlAttr(pkg, 'version'),
      packageId: packageIdentifier,
    },
    coverMetaValue,
    coverImagePropertyHref,
    packageVersion: xmlAttr(pkg, 'version'),
    navHrefs,
  };
}

/** Recognise obvious placeholder authors in source metadata (e.g. "[Author name here]"). */
export function isPlaceholderCreator(name: string): boolean {
  const t = name.trim().toLowerCase();
  return /^\[.*\]$/.test(t) || t.includes('author name here') || t === 'unknown' || t === 'undefined' || t === 'n/a';
}

/* ------------------------------ entry helpers ------------------------------ */

interface ZipEntryInfo {
  name: string;
  size: number;
  read: () => Buffer;
}

function buildZipIndex(zip: AdmZip): { byExact: Map<string, ZipEntryInfo>; byLower: Map<string, ZipEntryInfo> } {
  const byExact = new Map<string, ZipEntryInfo>();
  const byLower = new Map<string, ZipEntryInfo>();
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const info: ZipEntryInfo = {
      name: entry.entryName,
      size: entry.header.size,
      read: () => entry.getData(),
    };
    byExact.set(entry.entryName, info);
    if (!byLower.has(entry.entryName.toLowerCase())) byLower.set(entry.entryName.toLowerCase(), info);
  }
  return { byExact, byLower };
}

/* ------------------------------ sanitiser ------------------------------ */

const ALLOWED_TAGS = [
  'p', 'div', 'span', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'em', 'strong', 'b', 'i', 'u', 's', 'sub', 'sup', 'blockquote',
  'ul', 'ol', 'li', 'img', 'a', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th',
  'hr', 'small', 'figure', 'figcaption', 'dl', 'dt', 'dd', 'code', 'pre',
];

const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ALLOWED_TAGS,
  allowedAttributes: {
    '*': ['class', 'id', 'lang', 'dir', 'style', 'title'],
    a: ['href', 'name', 'target', 'rel', 'data-section-id', 'data-fragment'],
    img: ['src', 'alt', 'width', 'height', 'loading', 'data-vb-drop'],
    td: ['colspan', 'rowspan'],
    th: ['colspan', 'rowspan'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['data'], a: ['http', 'https', 'mailto'] },
  allowProtocolRelative: false,
  allowedStyles: {
    '*': {
      'text-align': [/^(left|right|center|justify)$/],
      'font-weight': [/^(normal|bold|[1-6]00)$/],
      'font-style': [/^(normal|italic|oblique)$/],
      'text-decoration': [/^(none|underline|line-through)$/],
    },
  },
  nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'template'],
  parser: { decodeEntities: true },
};

function dataUriToSize(dataUri: string): number {
  const idx = dataUri.indexOf('base64,');
  if (idx < 0) return Number.POSITIVE_INFINITY;
  return Math.floor((dataUri.length - idx - 7) * 0.75);
}

/* ------------------------------ main parser ------------------------------ */

/**
 * Parse an EPUB buffer into verified metadata, a hierarchical table of contents, sanitised
 * reading sections and a cover image. Throws EpubInvalidError when the file is not a usable EPUB.
 * Text is preserved exactly as provided by the source; nothing is generated or paraphrased.
 */
export async function parseEpub(buffer: Buffer): Promise<ParsedEpub> {
  const structuralErrors: string[] = [];

  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    throw new EpubInvalidError(['கோப்பு காலியாக உள்ளது (empty file).']);
  }
  // ZIP local file header signature.
  if (!(buffer[0] === 0x50 && buffer[1] === 0x4b)) {
    throw new EpubInvalidError(['இது EPUB/ZIP கோப்பாக இல்லை (missing ZIP signature).']);
  }

  let zip: AdmZip;
  try {
    zip = new AdmZip(buffer);
  } catch (err) {
    throw new EpubInvalidError([`ZIP கோப்பைத் திறக்க முடியவில்லை: ${(err as Error).message}`]);
  }

  const index = buildZipIndex(zip);
  const findEntry = (zipPath: string): ZipEntryInfo | null =>
    index.byExact.get(zipPath) ?? index.byLower.get(zipPath.toLowerCase()) ?? null;

  const mimetypeEntry = findEntry('mimetype');
  const mimetype = mimetypeEntry ? mimetypeEntry.read().toString('utf8').trim() : '';
  if (!mimetypeEntry || mimetype !== 'application/epub+zip') {
    structuralErrors.push('mimetype என்ட்ரி "application/epub+zip" என இல்லை.');
  }

  const containerEntry = findEntry('META-INF/container.xml');
  if (!containerEntry) {
    structuralErrors.push('META-INF/container.xml காணப்படவில்லை.');
    throw new EpubInvalidError(structuralErrors);
  }
  let opfPath = '';
  try {
    const containerDoc = xmlParser.parse(containerEntry.read().toString('utf8')) as XmlRecord;
    const container = (containerDoc.container as XmlRecord | undefined) ?? {};
    const rootfiles = (container.rootfiles as XmlRecord | undefined) ?? {};
    const rootfile = asArray(rootfiles.rootfile)[0];
    opfPath = normalizeZipPath(xmlAttr(rootfile, 'full-path') ?? '');
  } catch (err) {
    structuralErrors.push(`container.xml பிழை: ${(err as Error).message}`);
    throw new EpubInvalidError(structuralErrors);
  }
  const opfEntry = opfPath ? findEntry(opfPath) : null;
  if (!opfEntry) {
    structuralErrors.push('OPF (package) கோப்பு காணப்படவில்லை அல்லது பிழையான பாதை.');
    throw new EpubInvalidError(structuralErrors);
  }
  const opfDir = path.posix.dirname(opfPath);
  const opfBaseDir = opfDir === '.' ? '' : opfDir;
  const opfXml = opfEntry.read().toString('utf8');

  const warnings: ParseWarning[] = [];
  const warn = (code: string, message: string, extra?: { sectionId?: string; detail?: string }): void => {
    if (warnings.length >= 400) return; // hard cap to keep the bundle small
    warnings.push({ code, message, ...extra });
  };

  let opf;
  try {
    opf = parseOpfMetadata(opfXml);
  } catch (err) {
    throw new EpubInvalidError([`OPF metadata-வைப் படிக்க முடியவில்லை: ${(err as Error).message}`]);
  }

  // The maintained EPUB library parses the package document, spine, guide and NCX navigation.
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'vb-epub-'));
  let epub;
  try {
    epub = await initEpubFile(new Uint8Array(buffer), tmpDir);
  } catch (err) {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    throw new EpubInvalidError([`EPUB கட்டமைப்பைப் படிக்க முடியவில்லை: ${(err as Error).message}`]);
  }

  try {
    const libMeta = epub.getMetadata();
    const libSpine = epub.getSpine();
    const libManifest = epub.getManifest();
    const libGuide = epub.getGuide();
    const libToc = epub.getToc();

    if (libSpine.length === 0) {
      throw new EpubInvalidError(['EPUB spine காலியாக உள்ளது — வாசிக்கக்கூடிய உள்ளடக்கம் இல்லை.']);
    }

    /* ---------- metadata ---------- */
    const source = opf.source;
    const rawTitle = source.title || (libMeta.title ? libMeta.title.trim() : null);
    const rawCreators = source.creators.length
      ? source.creators
      : asArray(libMeta.creator)
          .map((c) => (typeof c === 'string' ? c : (c as { contributor?: string })?.contributor ?? ''))
          .map((s) => s.trim())
          .filter(Boolean);
    const rawPublisher = source.publisher || (libMeta.publisher ? libMeta.publisher.trim() : null) || null;
    const rawLanguages = source.languages.length
      ? source.languages
      : (libMeta.language ? [libMeta.language.toLowerCase()] : []);
    const rawDescription = source.description || (libMeta.description ? libMeta.description.trim() : null) || null;

    const placeholderCreators = rawCreators.filter(isPlaceholderCreator);
    const cleanedCreators = rawCreators.filter((c) => !isPlaceholderCreator(c));
    if (placeholderCreators.length > 0) {
      warn(
        'META_PLACEHOLDER_AUTHOR',
        'மூல EPUB-இல் ஆசிரியர் பெயர் இடத்தில் மட்டும் placeholder உள்ளது; அது காட்டப்படவில்லை. நிர்வாகி சரியான தகவலைச் சேர்க்கலாம்.',
        { detail: placeholderCreators.join(', ') },
      );
    }
    const translators = source.contributors
      .filter((c) => c.role !== null && /^(trl|translator)$/i.test(c.role))
      .map((c) => c.name);

    const title = rawTitle || '';
    if (!title) {
      warn('META_TITLE_MISSING', 'மூல EPUB-இல் நூலின் தலைப்பு இல்லை.');
    }
    const languages = rawLanguages.length ? rawLanguages : ['ta'];
    if (!rawLanguages.length) {
      warn('META_LANGUAGE_MISSING', 'மூல EPUB-இல் மொழி குறிப்பிடப்படவில்லை; "ta" எனக் கருதப்படுகிறது.');
    }
    const language = languages.includes('ta') ? 'ta' : languages[0] || 'ta';

    const sourceMetadata: SourceMetadata = {
      title: rawTitle,
      creators: rawCreators,
      contributors: source.contributors,
      publisher: rawPublisher,
      languages,
      description: rawDescription,
      identifiers: source.identifiers,
      date: source.date,
      source: source.source,
      rights: source.rights,
      epubVersion: source.epubVersion ?? libMeta.format ?? null,
      packageId: source.packageId,
    };

    const effective: EffectiveMetadata = {
      title,
      subtitle: null,
      author: cleanedCreators.length ? cleanedCreators.join(', ') : null,
      translator: translators.length ? translators.join(', ') : null,
      publisher: rawPublisher,
      language,
      description: rawDescription,
    };

    /* ---------- cover ---------- */
    const manifestByZip = new Map<string, { id: string; mediaType: string; href: string }>();
    for (const item of Object.values(libManifest)) {
      const zipPath = normalizeZipPath(item.href.replace(/^epub:/i, ''));
      manifestByZip.set(zipPath.toLowerCase(), { id: item.id, mediaType: item.mediaType, href: item.href });
    }

    const coverCandidates: string[] = [];
    const coverMetaValue = opf.coverMetaValue ?? (libMeta.metas?.cover ? String(libMeta.metas.cover) : null);
    if (coverMetaValue) {
      const byId = libManifest[coverMetaValue];
      if (byId) {
        coverCandidates.push(normalizeZipPath(byId.href.replace(/^epub:/i, '')));
      } else {
        coverCandidates.push(resolveZipPath(opfPath, coverMetaValue));
      }
    }
    if (opf.coverImagePropertyHref) {
      coverCandidates.push(resolveZipPath(opfPath, opf.coverImagePropertyHref));
    }
    const guide = libGuide.map((g) => ({ ...g, zipPath: libHrefToZipPath(g.href) }));
    const coverDocPaths = new Set(guide.filter((g) => /^cover$/i.test(g.type)).map((g) => g.zipPath.toLowerCase()));
    for (const guideRef of guide.filter((g) => /^cover$/i.test(g.type))) {
      const entry = findEntry(guideRef.zipPath);
      if (!entry) continue;
      const html = entry.read().toString('utf8');
      const imgMatch = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(html);
      const svgImageMatch = /<image\b[^>]*\b(?:xlink:)?href\s*=\s*["']([^"']+)["']/i.exec(html);
      const src = imgMatch?.[1] ?? svgImageMatch?.[1];
      if (src) coverCandidates.push(resolveZipPath(guideRef.zipPath, src));
    }
    // Fallback: a manifest image whose id clearly says "cover".
    for (const [zipPathLower, item] of manifestByZip) {
      if (/^image\//.test(item.mediaType) && /cover/i.test(item.id) && !/cover\.x?html?$/.test(zipPathLower)) {
        coverCandidates.push(resolveZipPath(opfPath, item.href));
      }
    }

    let cover: ParsedCover | null = null;
    const triedCovers = new Set<string>();
    for (const candidate of coverCandidates) {
      if (!candidate || triedCovers.has(candidate.toLowerCase())) continue;
      triedCovers.add(candidate.toLowerCase());
      const entry = findEntry(candidate);
      if (!entry) continue;
      const mime = imageMimeForExtension(extnameLower(entry.name));
      if (!mime) continue;
      if (entry.size > MAX_COVER_BYTES) {
        warn('COVER_TOO_LARGE', 'அட்டைப் படம் மிகப் பெரியது (8 MB-க்கு மேல்); அட்டை புறக்கணிக்கப்பட்டது.');
        continue;
      }
      try {
        cover = { data: entry.read(), mime, sourceHref: entry.name };
        break;
      } catch {
        // try next candidate
      }
    }
    if (!cover && triedCovers.size === 0) {
      warn('COVER_NOT_FOUND', 'மூல EPUB-இல் அட்டைப் படம் கண்டறியப்படவில்லை.');
    }

    /* ---------- reading sections (two-pass: plan ids, then sanitise) ---------- */
    interface PlannedSection {
      id: string;
      zipPath: string;
      entry: ZipEntryInfo;
      spineIndex: number;
    }
    const planned: PlannedSection[] = [];
    const usedIds = new Set<string>();
    const sectionIdByZip = new Map<string, string>();
    let spineSkipped = 0;

    libSpine.forEach((item, i) => {
      const zipPath = libHrefToZipPath(item.href);
      const mediaType = (item.mediaType || manifestByZip.get(zipPath.toLowerCase())?.mediaType || '').toLowerCase();
      if (!HTML_MEDIA_TYPES.has(mediaType)) {
        spineSkipped += 1;
        warn('SPINE_NON_HTML_SKIPPED', `spine உருப்படி #${i + 1} HTML அல்ல (${mediaType || 'unknown'}); வாசிப்புப் பகுதிகளில் சேர்க்கப்படவில்லை.`);
        return;
      }
      if (coverDocPaths.has(zipPath.toLowerCase()) || /(^|\/)cover\.x?html?$/i.test(zipPath)) {
        warn('COVER_PAGE_SPECIAL', 'அட்டைப் பக்கம் தனியாக அட்டைப் படமாகக் காட்டப்படுகிறது (மீண்டும் படமாக அல்ல).');
        return;
      }
      const entry = findEntry(zipPath);
      if (!entry) {
        spineSkipped += 1;
        warn('SPINE_ITEM_MISSING', `spine உருப்படி #${i + 1} கோப்பு EPUB-இல் இல்லை: ${zipPath}`);
        return;
      }
      if (entry.size > MAX_EPUB_ENTRY_BYTES) {
        spineSkipped += 1;
        warn('SPINE_ITEM_TOO_LARGE', `spine உருப்படி #${i + 1} மிகப் பெரியது (30 MB-க்கு மேல்); புறக்கணிக்கப்பட்டது.`);
        return;
      }
      let baseId = (item.id || path.posix.basename(zipPath).replace(/\.[^.]+$/, '') || `sec-${i + 1}`).replace(/[^A-Za-z0-9_.-]/g, '_');
      if (!baseId) baseId = `sec-${i + 1}`;
      let id = baseId;
      let n = 2;
      while (usedIds.has(id)) {
        id = `${baseId}-${n}`;
        n += 1;
      }
      usedIds.add(id);
      sectionIdByZip.set(entry.name.toLowerCase(), id);
      planned.push({ id, zipPath: entry.name, entry, spineIndex: i });
    });

    const imageCache = new Map<string, string | null>();

    const loadImageAsDataUri = (thisZipPath: string, rawSrc: string): string | null => {
      const trimmed = rawSrc.trim();
      if (!trimmed) return null;
      if (/^data:/i.test(trimmed)) {
        if (/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed) && dataUriToSize(trimmed) <= MAX_INLINE_IMAGE_BYTES) {
          return trimmed.replace(/\s+/g, '');
        }
        return null;
      }
      if (/^(https?:)?\/\//i.test(trimmed)) {
        warn('EXTERNAL_IMAGE_BLOCKED', 'வெளிப்புறப் படம் (இணைய முகவரி) பாதுகாப்பிற்காக நீக்கப்பட்டது.', { detail: trimmed.slice(0, 100) });
        return null;
      }
      if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
        warn('UNSUPPORTED_IMAGE', 'ஆதரிக்கப்படாத பட முகவரி வகை நீக்கப்பட்டது.', { detail: trimmed.slice(0, 100) });
        return null;
      }
      const target = resolveZipPath(thisZipPath, trimmed);
      if (!target) return null;
      const cacheKey = target.toLowerCase();
      if (imageCache.has(cacheKey)) return imageCache.get(cacheKey) ?? null;
      const result = (() => {
        const entry = findEntry(target);
        if (!entry) {
          warn('MISSING_IMAGE', `படக் கோப்பு EPUB-இல் இல்லை: ${target}`, { detail: target });
          return null;
        }
        const mime = imageMimeForExtension(extnameLower(entry.name));
        if (!mime) {
          warn('UNSUPPORTED_IMAGE', `பட வகை ஆதரிக்கப்படவில்லை (SVG உட்பட): ${target}`, { detail: target });
          return null;
        }
        if (entry.size > MAX_INLINE_IMAGE_BYTES) {
          warn('IMAGE_TOO_LARGE', `படம் மிகப் பெரியது (5 MB-க்கு மேல்): ${target}`, { detail: target });
          return null;
        }
        try {
          return `data:${mime};base64,${entry.read().toString('base64')}`;
        } catch {
          warn('IMAGE_READ_FAILED', `படத்தைப் படிக்க முடியவில்லை: ${target}`, { detail: target });
          return null;
        }
      })();
      imageCache.set(cacheKey, result);
      return result;
    };

    const sections: Section[] = [];
    for (const plan of planned) {
      let rawHtml = '';
      try {
        rawHtml = plan.entry.read().toString('utf8').replace(/^\uFEFF/, '');
      } catch {
        warn('SECTION_READ_FAILED', `பகுதியைப் படிக்க முடியவில்லை: ${plan.zipPath}`, { sectionId: plan.id });
        continue;
      }

      let bodyHtml = rawHtml;
      try {
        const $doc = cheerio.load(rawHtml);
        const body = $doc('body').first();
        if (body.length > 0) {
          bodyHtml = body.html() ?? '';
        } else if (/<html[\s>]/i.test(rawHtml)) {
          warn('NO_BODY_ELEMENT', 'HTML ஆவணத்தில் <body> இல்லை.', { sectionId: plan.id });
        }
      } catch {
        warn('SECTION_PARSE_FAILED', 'HTML-ஐப் படிக்க முடியவில்லை; எழுத்து நேரடியாகச் சுத்திகரிக்கப்பட்டது.', { sectionId: plan.id });
      }

      if (/<script\b|<iframe\b|<object\b|<embed\b|\son[a-z]+\s*=|javascript:/i.test(bodyHtml)) {
        warn('UNSAFE_HTML_SANITISED', 'ஆபத்தான HTML/ஸ்கிரிப்ட் கூறுகள் பாதுகாப்பாக நீக்கப்பட்டன.', { sectionId: plan.id });
      }
      if (/<svg\b|<math\b/i.test(bodyHtml)) {
        warn('SVG_REMOVED', 'எளிய உரை அல்லாத SVG/கணிதக் கூறுகள் நீக்கப்பட்டன.', { sectionId: plan.id });
      }

      let imageCount = 0;

      const sanitizedSection = sanitizeHtml(bodyHtml, {
        ...SANITIZE_OPTIONS,
        transformTags: {
          img: (tagName, attribs) => {
            const src = (attribs.src ?? '').trim();
            if (!src) {
              warn('IMAGE_WITHOUT_SOURCE', 'படத்திற்கு மூல முகவரி இல்லை; நீக்கப்பட்டது.', { sectionId: plan.id });
              return { tagName, attribs: { ...attribs, 'data-vb-drop': '1' } };
            }
            const dataUri = loadImageAsDataUri(plan.zipPath, src);
            if (!dataUri) {
              return { tagName, attribs: { ...attribs, 'data-vb-drop': '1' } };
            }
            imageCount += 1;
            return { tagName, attribs: { ...attribs, src: dataUri, loading: 'lazy' } };
          },
          a: (tagName, attribs) => {
            const rawHref = (attribs.href ?? '').trim();
            if (!rawHref) {
              const { href: _href, ...rest } = attribs;
              return { tagName, attribs: rest };
            }
            if (rawHref.startsWith('#')) {
              return { tagName, attribs: { ...attribs } };
            }
            if (/^(https?:|mailto:)/i.test(rawHref)) {
              return { tagName, attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer nofollow' } };
            }
            if (/^[a-z][a-z0-9+.-]*:/i.test(rawHref) || rawHref.startsWith('//')) {
              warn('UNSAFE_LINK_REMOVED', 'பாதுகாப்பற்ற இணைப்பு நீக்கப்பட்டது.', { sectionId: plan.id, detail: rawHref.slice(0, 80) });
              const { href: _href, ...rest } = attribs;
              return { tagName, attribs: rest };
            }
            // Archive-internal link: rewrite to a reader navigation target when the document is readable.
            const fragment = hrefFragment(rawHref);
            const target = resolveZipPath(plan.zipPath, rawHref);
            const targetSectionId = target ? sectionIdByZip.get(target.toLowerCase()) : undefined;
            if (targetSectionId) {
              const { href: _href, ...rest } = attribs;
              return {
                tagName,
                attribs: {
                  ...rest,
                  href: `#section-${targetSectionId}`,
                  'data-section-id': targetSectionId,
                  ...(fragment ? { 'data-fragment': fragment } : {}),
                },
              };
            }
            warn('INTERNAL_LINK_BROKEN', 'உள்ளூர் இணைப்பின் இலக்கு வாசிப்புப் பகுதிகளில் இல்லை; இணைப்பு நீக்கப்பட்டது.', {
              sectionId: plan.id,
              detail: rawHref.slice(0, 120),
            });
            const { href: _href, ...rest } = attribs;
            return { tagName, attribs: rest };
          },
        },
        exclusiveFilter: (frame) => frame.tag === 'img' && frame.attribs['data-vb-drop'] === '1',
      });

      let text = '';
      let headings: string[] = [];
      try {
        const $clean = cheerio.load(sanitizedSection);
        text = collapseWhitespace($clean.root().text());
        const found: string[] = [];
        $clean('h1, h2, h3').each((_i, el) => {
          const t = collapseWhitespace($clean(el).text());
          if (t && !found.includes(t) && found.length < 4) found.push(t);
        });
        headings = found;
      } catch {
        text = collapseWhitespace(sanitizedSection.replace(/<[^>]*>/g, ' '));
      }

      sections.push({
        id: plan.id,
        index: sections.length,
        sourceHref: plan.zipPath,
        ...(headings[0] ? { title: headings[0] } : {}),
        headings,
        html: sanitizedSection,
        text,
        charCount: text.length,
        imageCount,
      });
    }

    if (spineSkipped > 0) {
      warn('SPINE_ITEMS_SKIPPED', `spine-இல் ${spineSkipped} உருப்படி(கள்) வாசிப்புப் பகுதிகளில் சேர்க்கப்படவில்லை; விவரங்கள் மேலே உள்ள எச்சரிக்கைகளில்.`);
    }
    if (sections.length === 0) {
      throw new EpubInvalidError(['EPUB-இல் வாசிக்கக்கூடிய உரைப் பகுதிகள் எதுவும் இல்லை.']);
    }

    /* ---------- table of contents (NCX / nav) ---------- */
    let tocCounter = 0;
    const convertToc = (nodes: typeof libToc): TocNode[] => {
      const out: TocNode[] = [];
      for (const node of nodes) {
        const label = collapseWhitespace(node.label ?? '');
        const href = node.href ?? '';
        const zipPath = libHrefToZipPath(href);
        const fragment = hrefFragment(href);
        const sectionId = zipPath ? sectionIdByZip.get(zipPath.toLowerCase()) : undefined;
        const children = convertToc(node.children ?? []);
        if (!label) {
          warn('TOC_EMPTY_LABEL', 'பொருளடக்கத்தில் தலைப்பு இல்லாத ஒரு உருப்படி தவிர்க்கப்பட்டது (அதன் துணைப் பகுதிகள் சேர்க்கப்பட்டுள்ளன).');
          out.push(...children);
          continue;
        }
        if (!sectionId && children.length === 0) {
          warn('TOC_TARGET_MISSING', `பொருளடக்கப் பகுதி இலக்கு காணப்படவில்லை: "${label}"`, { detail: zipPath.slice(0, 160) });
          continue;
        }
        if (!sectionId && children.length > 0) {
          warn('TOC_TARGET_MISSING', `பொருளடக்கக் குழு "${label}"-இன் நேரடி இலக்கு காணப்படவில்லை; துணைப் பகுதிகள் மட்டும் இணைக்கப்பட்டுள்ளன.`, { detail: zipPath.slice(0, 160) });
        }
        tocCounter += 1;
        out.push({
          id: `toc-${tocCounter}`,
          label,
          ...(sectionId ? { sectionId } : {}),
          ...(fragment && sectionId ? { fragment } : {}),
          children,
        });
      }
      return out;
    };

    let toc: TocNode[] = [];
    if (Array.isArray(libToc) && libToc.length > 0) {
      toc = convertToc(libToc);
    }
    if (toc.length === 0) {
      const fallback: TocNode[] = [];
      for (const section of sections) {
        if (!section.title) continue;
        fallback.push({ id: `toc-${fallback.length + 1}`, label: section.title, sectionId: section.id, children: [] });
      }
      toc = fallback;
      warn(
        'TOC_EMPTY',
        fallback.length
          ? 'மூல EPUB-இல் பொருளடக்கம் இல்லை; உரைத் தலைப்புகளிலிருந்து வாசிப்புப் பட்டியல் உருவாக்கப்பட்டது.'
          : 'மூல EPUB-இல் பொருளடக்கமோ உரைத் தலைப்புகளோ இல்லை.',
      );
    }

    /* ---------- reading units + complete per-book navigation ---------- */
    // Derived strictly from the source TOC, element anchors and standalone verse/text labels.
    // The original sections above remain intact for search, and all unit HTML is sliced from them.
    const navigation = deriveNavigation(sections, toc, warn, {
      excludeMarkerSectionIds: (() => {
        const navDocPaths = new Set<string>(opf.navHrefs.map((h) => resolveZipPath(opfPath, h).toLowerCase()));
        for (const g of libGuide) {
          if (/^toc$/i.test(g.type)) navDocPaths.add(libHrefToZipPath(g.href).toLowerCase());
        }
        const navDocRe = /(^|\/)(toc|nav|contents|ncx)([._-][^/]*)?\.x?html?$/i;
        return new Set(
          sections
            .filter((s) => navDocPaths.has(s.sourceHref.toLowerCase()) || navDocRe.test(s.sourceHref))
            .map((s) => s.id),
        );
      })(),
    });
    toc = navigation.toc;
    const units = navigation.units;

    const countToc = (nodes: TocNode[]): number =>
      nodes.reduce((sum, n) => sum + 1 + countToc(n.children), 0);

    const charCount = sections.reduce((sum, s) => sum + s.charCount, 0);
    const wordCount = sections.reduce((sum, s) => sum + (s.text ? s.text.split(/\s+/).filter(Boolean).length : 0), 0);
    const imageCount = sections.reduce((sum, s) => sum + s.imageCount, 0);

    const stats: BookStats = {
      sectionCount: sections.length,
      tocEntries: countToc(toc),
      charCount,
      wordCount,
      imageCount,
      warningCount: warnings.length,
    };

    return {
      metadata: sourceMetadata,
      effective,
      cover,
      toc,
      sections,
      units,
      warnings,
      stats,
    };
  } finally {
    try {
      epub.destroy();
    } catch {
      // ignore cleanup failures
    }
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Top-level TOC labels (capped) plus total entry count for the public manifest summary. */
export function summarizeToc(toc: TocNode[], maxTopLevel = 24): { totalEntries: number; topLevel: string[] } {
  const count = (nodes: TocNode[]): number => nodes.reduce((sum, n) => sum + 1 + count(n.children), 0);
  return {
    totalEntries: count(toc),
    topLevel: toc.slice(0, maxTopLevel).map((n) => n.label),
  };
}
