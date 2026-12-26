import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as cheerio from 'cheerio';
import { beforeAll, describe, expect, it } from 'vitest';
import { tocPathForUnit } from '../src/client/lib/navigation';
import { deriveNavigation } from '../src/server/epub/navigation';
import { parseEpub, type ParsedEpub } from '../src/server/epub/parse';
import type { Section, TocNode } from '../src/shared/types';

const STAGING = path.join(process.cwd(), 'staging', 'books');

function epubPath(rel: string): string {
  return path.join(STAGING, rel);
}

function textOf(html: string): string {
  try {
    return cheerio.load(html, null, false).root().text().replace(/\s+/g, ' ').trim();
  } catch {
    return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }
}

function walkToc(nodes: TocNode[], visit: (node: TocNode, depth: number) => void, depth = 0): void {
  for (const node of nodes) {
    visit(node, depth);
    walkToc(node.children, visit, depth + 1);
  }
}

function markerLeaves(toc: TocNode[]): TocNode[] {
  const out: TocNode[] = [];
  walkToc(toc, (n) => {
    if (n.id.startsWith('toc-m-')) out.push(n);
  });
  return out;
}

function findTop(toc: TocNode[], label: string): TocNode | undefined {
  return toc.find((n) => n.label === label);
}

/**
 * Full invariants that every real book must satisfy for the derived navigation:
 * ids, ordering, text preservation, TOC resolution and unit reachability.
 */
function assertBookInvariants(parsed: ParsedEpub): void {
  const { units, sections, toc, warnings } = parsed;
  expect(sections.length).toBeGreaterThan(0);
  expect(units.length).toBeGreaterThan(0);

  // unit ids unique + sequential indexes + required fields
  const unitIds = new Set<string>();
  units.forEach((unit, index) => {
    expect(unit.index).toBe(index);
    expect(unitIds.has(unit.id), `duplicate unit id ${unit.id}`).toBe(false);
    unitIds.add(unit.id);
    expect(unit.sectionIds.length).toBeGreaterThan(0);
    expect(unit.sectionIds).toContain(unit.sectionId);
    expect(unit.sourceHref.length).toBeGreaterThan(0);
    expect(unit.html.length).toBeGreaterThan(0);
    expect(unit.charCount).toBeGreaterThanOrEqual(0);
    if (unit.label !== undefined) {
      expect(unit.label).toMatch(
        /^(பதம்|பதங்கள்|ஸ்லோகம்|ஸ்லோகங்கள்|சுலோகம்|சுலோகங்கள்|Text|Texts|Verse|Verses)\s+[0-9\u0BE6-\u0BEF]+(?:\s*[-–—,]\s*[0-9\u0BE6-\u0BEF]+)?$/,
      );
    }
  });

  // scripture text is preserved byte-for-text by slicing (only whitespace normalised for comparison)
  const sectionText = textOf(sections.map((s) => s.html).join('\n'));
  const unitText = textOf(units.map((u) => u.html).join('\n'));
  expect(unitText).toBe(sectionText);

  // every TOC target resolves to an existing unit; no dangling unitId
  let tocNodes = 0;
  const referencedUnits = new Set<string>();
  walkToc(toc, (node) => {
    tocNodes += 1;
    expect(typeof node.id).toBe('string');
    expect(node.label.length).toBeGreaterThan(0);
    if (node.unitId !== undefined) {
      expect(unitIds.has(node.unitId), `TOC node "${node.label}" points at unknown unit ${node.unitId}`).toBe(true);
      referencedUnits.add(node.unitId);
    }
  });
  expect(tocNodes).toBeGreaterThan(0);

  // no reading unit is orphaned from the navigation; tocPathForUnit finds a path ending at it
  for (const unit of units) {
    expect(referencedUnits.has(unit.id), `unit ${unit.id} is not reachable from the TOC`).toBe(true);
    const unitPath = tocPathForUnit(toc, unit.id);
    expect(unitPath.length).toBeGreaterThan(0);
    expect(unitPath[unitPath.length - 1]?.unitId).toBe(unit.id);
  }

  // every standalone marker leaf opens a unit labelled with the exact same source label
  const unitById = new Map(units.map((u) => [u.id, u]));
  for (const leaf of markerLeaves(toc)) {
    expect(leaf.children).toEqual([]);
    const unit = unitById.get(leaf.unitId ?? '');
    expect(unit, `marker leaf ${leaf.label} has no unit`).toBeDefined();
    expect(unit?.label).toBe(leaf.label);
    expect(textOf(unit?.html ?? '')).toContain(leaf.label);
  }

  // structural anomalies must be surfaced as warnings, never silently dropped
  const codes = new Set(warnings.map((w) => w.code));
  expect(codes.has('TOC_TARGET_UNRESOLVED')).toBe(false);
  expect(codes.has('NAV_SPLIT_FALLBACK')).toBe(false);
  expect(codes.has('TOC_FRAGMENT_MISSING')).toBe(parsed.effective.title?.includes('பகவத் கீதை') ? true : false);
}

const REAL_BOOKS = {
  bg: 'bg-book/bg-2__fd12de74c13e.epub',
  sb1: 'sb-book/sb-1__36d46b4a27f9.epub',
  sb13: 'sb-book/sb-13__92de5d8febdb.epub',
  sm3: 'small-books/sm-3__e6e593e403c8.epub',
  sm7: 'small-books/sm-7__1b376e6463b3.epub',
  sm8: 'small-books/sm-8__1387099e2cb5.epub',
  sm14: 'small-books/sm-14__73653d7d4bc3.epub',
  sm18: 'small-books/sm-18__0940a1dc94fd.epub',
  sm20: 'small-books/sm-20__a3e2860c92ad.epub',
} as const;

const parsedBooks: Partial<Record<keyof typeof REAL_BOOKS, ParsedEpub>> = {};

beforeAll(async () => {
  const entries = Object.entries(REAL_BOOKS) as Array<[keyof typeof REAL_BOOKS, string]>;
  await Promise.all(
    entries.map(async ([key, rel]) => {
      parsedBooks[key] = await parseEpub(readFileSync(epubPath(rel)));
    }),
  );
}, 300_000);

describe('real EPUBs: derived navigation across different book structures', () => {
  it('Bhagavad-gita: chapters → individual பதம் texts (no canonical completions invented)', () => {
    const parsed = parsedBooks.bg as ParsedEpub;
    assertBookInvariants(parsed);
    expect(parsed.sections.length).toBe(575);
    expect(parsed.units.length).toBe(663);
    expect(markerLeaves(parsed.toc).length).toBe(657);

    const chapter1 = findTop(parsed.toc, 'அத்தியாயம் ஒன்று குருக்ஷேத்திரப் போர்க்களத்தில்');
    expect(chapter1).toBeDefined();
    expect(chapter1?.unitId).toBe('page_32.html--u1');
    expect(chapter1?.children.length).toBe(39);

    const firstText = chapter1?.children[0];
    expect(firstText?.id).toBe('toc-m-1');
    expect(firstText?.label).toBe('பதம் 1');
    expect(firstText?.unitId).toBe('page_32.html--u1');
    expect(firstText?.children).toEqual([]);

    const secondText = chapter1?.children[1];
    expect(secondText?.label).toBe('பதம் 2');
    expect(secondText?.unitId).toBe('page_33.html');

    // marker label text appears in the source section and unit, wrapped by the reader
    const unitForFirst = parsed.units.find((u) => u.id === 'page_32.html--u1');
    expect(unitForFirst?.label).toBe('பதம் 1');
    expect(unitForFirst?.sectionIds).toEqual(['page_32.html']);
    expect(unitForFirst?.html).toContain('<h1>அத்தியாயம் ஒன்று');
    expect(unitForFirst?.html).toContain('<p>பதம் 1</p>');

    const secondUnit = parsed.units.find((u) => u.id === 'page_33.html');
    expect(secondUnit?.label).toBe('பதம் 2');
    expect(secondUnit?.html).toContain('<p>பதம் 2</p>');

    // adjacent TOC leaves map to strictly increasing unit indexes (previous/next order)
    const idxOf = (unitId: string | undefined) => parsed.units.find((u) => u.id === unitId)?.index ?? -999;
    expect(idxOf(firstText?.unitId)).toBeLessThan(idxOf(secondText?.unitId));

    // The source really lacks some canonical verse numbers; we must NOT invent them.
    const labelsSeen = new Set(markerLeaves(parsed.toc).map((n) => n.label));
    expect(labelsSeen.has('பதம் 1')).toBe(true);
    expect(labelsSeen.size).toBe(657);
    // Chapter 2 has 71 TOC children (the source has more markers there than chapter 1)
    const chapter2 = parsed.toc.find((n) => n.label.startsWith('அத்தியாயம் இரண்டு'));
    expect(chapter2?.children.length).toBe(71);
    // all marker labels come from the source's own text
    for (const leaf of markerLeaves(parsed.toc)) {
      expect(parsed.units.find((u) => u.id === leaf.unitId)?.html).toContain(leaf.label);
    }
  });

  it('Srimad Bhagavatam (canto 1): chapters → பதம் texts preserve source hierarchy', () => {
    const parsed = parsedBooks.sb1 as ParsedEpub;
    assertBookInvariants(parsed);
    expect(parsed.sections.length).toBe(666);
    expect(parsed.units.length).toBe(783);
    expect(markerLeaves(parsed.toc).length).toBe(778);

    const chapter1 = findTop(parsed.toc, 'அத்தியாயம் ஒன்று முனிவர்களின் கேள்விகள்');
    expect(chapter1).toBeDefined();
    expect(chapter1?.unitId).toBe('page_35.html--u1');
    expect(chapter1?.children.length).toBe(23);
    expect(chapter1?.children[0]?.label).toBe('பதம் 1');
    expect(chapter1?.children[0]?.unitId).toBe('page_35.html--u1');
    expect(chapter1?.children[1]?.label).toBe('பதம் 2');
    expect(chapter1?.children[1]?.unitId).toBe('page_41.html');

    // continuation pages are merged into the preceding unit (last unit spans two source pages)
    const lastUnit = parsed.units[parsed.units.length - 1];
    expect(lastUnit?.sectionIds).toEqual(['page_661.html', 'page_662.html']);
    expect(lastUnit?.html).toContain('ஆசிரியர் குறிப்பு');

    // first TOC entry is the canto title page, before the chapters
    expect(parsed.toc[0]?.label).toBe('முதல் காண்டம் “படைப்பு”');
  });

  it('Srimad Bhagavatam (canto 13): 1,114 reading units, every one reachable', () => {
    const parsed = parsedBooks.sb13 as ParsedEpub;
    assertBookInvariants(parsed);
    expect(parsed.sections.length).toBe(599);
    expect(parsed.units.length).toBe(1114);
    expect(markerLeaves(parsed.toc).length).toBe(1079);

    const chapter14 = parsed.toc.find((n) => n.label?.startsWith('அத்தியாயம் பதினான்கு'));
    expect(chapter14?.unitId).toBe('page_7.html');
    expect(chapter14?.children.length).toBe(61);
    expect(chapter14?.children[0]?.label).toBe('பதம் 1');
    expect(chapter14?.children[0]?.unitId).toBe('page_8.html');
    expect(chapter14?.children[1]?.label).toBe('பதம் 2');
    expect(chapter14?.children[1]?.unitId).toBe('page_9.html');

    // A chapter opening file without its own marker: chapter page continues into the next file.
    expect(parsed.units[0]?.id).toBe('page_2.html');
  });

  it('small book with nested sections and fragments (sm-3): 3-level TOC works without verse markers', () => {
    const parsed = parsedBooks.sm3 as ParsedEpub;
    assertBookInvariants(parsed);
    expect(parsed.sections.length).toBe(49);
    expect(parsed.units.length).toBe(28);
    expect(markerLeaves(parsed.toc).length).toBe(0);

    const intro = findTop(parsed.toc, 'அறிமுகம்');
    expect(intro?.unitId).toBe('page_3.html--u1');
    expect(intro?.children.map((c) => c.label)).toEqual(['ஜபம் செய்தல்', 'ஜார்ஜ் ஹாரிஸனின் புகழாரம்']);
    expect(intro?.children[0]?.fragment).toBe('sigil_toc_id_1');
    expect(intro?.children[0]?.unitId).toBe('page_3.html--u1');
    expect(intro?.children[1]?.unitId).toBe('page_4.html');

    const ch1 = findTop(parsed.toc, 'அத்தியாயம்–1');
    expect(ch1?.children.length).toBe(11);
    const ch1UnitIds = ch1?.children.map((c) => c.unitId) ?? [];
    expect(new Set(ch1UnitIds).size).toBe(11);
    expect(ch1UnitIds.every((id) => typeof id === 'string' && id.length > 0)).toBe(true);

    // Nested list positions agree with reading order
    const indexes = ch1UnitIds.map((id) => parsed.units.find((u) => u.id === id)?.index ?? -1);
    expect([...indexes].sort((a, b) => a - b)).toEqual(indexes);
  });

  it('small book with one source page per heading (sm-7): heading-only units fold forward', () => {
    const parsed = parsedBooks.sm7 as ParsedEpub;
    assertBookInvariants(parsed);
    expect(parsed.sections.length).toBe(546);
    expect(parsed.units.length).toBe(95);
    expect(markerLeaves(parsed.toc).length).toBe(0);

    // First TOC target's own page holds only headings and is folded into the next unit.
    expect(parsed.toc[0]?.label).toBe('கிருஷ்ணா புருஷோத்தமராகி முழுமுதற் கடவுள்');
    expect(parsed.toc[0]?.unitId).toBe('page_1.html');
    expect(parsed.toc[0]?.children[0]?.label).toBe('முன்னுரை');
    expect(parsed.toc[0]?.children[0]?.unitId).toBe('page_1.html--u1');

    const firstUnit = parsed.units[0];
    expect(firstUnit?.html).toContain('கிருஷ்ணா புருஷோத்தமராகி முழுமுதற் கடவுள்');
    expect(firstUnit?.html).toContain('முன்னுரை');
    expect(firstUnit?.sectionIds).toEqual(['page_1.html']);

    // TOC nodes may share a unit (both labels resolve to the same readable page).
    const shared = parsed.units.find((u) => u.sectionIds.length > 1);
    expect(shared).toBeDefined();
  });

  it('small book with a simple 2-level TOC (sm-8): 6 units cover 50 source pages', () => {
    const parsed = parsedBooks.sm8 as ParsedEpub;
    assertBookInvariants(parsed);
    expect(parsed.sections.length).toBe(50);
    expect(parsed.units.length).toBe(6);
    expect(markerLeaves(parsed.toc).length).toBe(0);

    const root = findTop(parsed.toc, 'இயற்கையின் சட்டங்கள்');
    expect(root?.unitId).toBe('page_1.html');
    expect(root?.children.map((c) => c.label)).toEqual(['முன்னுரை', 'அத்தியாயம் 1']);
    expect(root?.children[0]?.unitId).toBe('page_1.html--u1');
    expect(root?.children[1]?.unitId).toBe('page_4.html--u1');

    const lastNode = parsed.toc[parsed.toc.length - 1];
    expect(lastNode?.label).toBe('ஆசிரியர் குறிப்பு');
    expect(lastNode?.unitId).toBe('page_45.html');
    expect(parsed.units[parsed.units.length - 1]?.sectionIds).toEqual(['page_45.html', 'page_46.html']);
  });

  it('small book with 3-level TOC depth (sm-14): every chapter has its own unit and children', () => {
    const parsed = parsedBooks.sm14 as ParsedEpub;
    assertBookInvariants(parsed);
    expect(parsed.sections.length).toBe(239);
    expect(parsed.units.length).toBe(39);
    expect(markerLeaves(parsed.toc).length).toBe(0);

    const ch1 = findTop(parsed.toc, '1 தன்னிலையறியும் விஞ்ஞானத்தைக் கற்றல்');
    expect(ch1?.unitId).toBe('page_7.html');
    expect(ch1?.children.length).toBe(6);
    expect(ch1?.children[0]?.label).toBe('கிருஷ்ண உணர்வென்றால் என்ன?');
    expect(ch1?.children[0]?.unitId).toBe('page_13.html');

    // At least one path in the TOC has three levels, and each TOC path's unit is a real unit.
    let maxDepth = 0;
    let depth3Path: TocNode[] = [];
    const walk = (nodes: TocNode[], prefix: TocNode[]): void => {
      for (const node of nodes) {
        const next = [...prefix, node];
        if (next.length > maxDepth) {
          maxDepth = next.length;
          depth3Path = next;
        }
        walk(node.children, next);
      }
    };
    walk(parsed.toc, []);
    expect(maxDepth).toBe(3);
    for (const node of depth3Path) {
      expect(parsed.units.some((u) => u.id === node.unitId)).toBe(true);
    }
  });

  it('book whose TOC already enumerates every ஸ்லோகம் (sm-18): sloka entries open their own pages', () => {
    const parsed = parsedBooks.sm18 as ParsedEpub;
    assertBookInvariants(parsed);
    expect(parsed.sections.length).toBe(104);
    expect(parsed.units.length).toBe(57);
    expect(markerLeaves(parsed.toc).length).toBe(0);

    const sloka1 = findTop(parsed.toc, 'ஸ்லோகம் 1*');
    const sloka2 = findTop(parsed.toc, 'ஸ்லோகம் 2*');
    expect(sloka1?.unitId).toBe('page_4.html--u1');
    expect(sloka2?.unitId).toBe('page_10.html');
    expect(sloka1?.children).toEqual([]);
    expect(parsed.units.find((u) => u.id === sloka1?.unitId)?.html).toContain('ஸ்லோகம் 1');
  });

  it('book with multi-level numbered sections (sm-20): nodes sharing units keep TOC order', () => {
    const parsed = parsedBooks.sm20 as ParsedEpub;
    assertBookInvariants(parsed);
    expect(parsed.sections.length).toBe(130);
    expect(parsed.units.length).toBe(93);
    expect(markerLeaves(parsed.toc).length).toBe(0);

    const ch1 = findTop(parsed.toc, 'அத்தியாயம் - 1');
    expect(ch1?.unitId).toBe('page_3.html--u2');
    expect(ch1?.children.length).toBe(4);
    expect(ch1?.children.map((c) => c.label)).toEqual([
      'மனிதர்களை மிருகங்களில் இருந்து பிரித்துப் பார்த்தல்',
      'எதிர் விளைவுகளை உண்டாக்கும் விதி',
      'நாகரீக சமுதாயத்தின் சீரழிவு',
      'தகாத உடலுறவின் ஆபத்துகள்',
    ]);
    // A preceding section node shares the same unit as its first fragment child.
    const parent = parsed.toc.find((n) => n.label?.startsWith('1. இறக்கும் தருவாயில்'));
    expect(parent?.unitId).toBe('page_3.html--u2');
    expect(ch1?.children[0]?.unitId).toBe('page_3.html--u2');
    expect(ch1?.children[1]?.unitId).toBe('page_3.html--u3');
  });
});

/* ---------------------------------------------------------------------------------------------- */
/* Direct derivation tests on small hand-built documents                                           */
/* ---------------------------------------------------------------------------------------------- */

function section(id: string, html: string, sourceHref = `${id}.xhtml`): Section {
  return {
    id,
    index: 0,
    sourceHref,
    headings: [],
    html,
    text: textOf(html),
    charCount: textOf(html).length,
    imageCount: 0,
  };
}

function collectWarnings(): { codes: string[]; warn: (code: string, message: string, extra?: { sectionId?: string; detail?: string }) => void } {
  const codes: string[] = [];
  return { codes, warn: (code) => codes.push(code) };
}

describe('deriveNavigation: synthetic documents', () => {
  it('splits only real standalone verse markers and never fabricates missing numbers', () => {
    const s1 = section(
      's1',
      '<div class="wrapper_content"><h1>அத்தியாயம் 1</h1><p>தலைப்பு உரை</p><div class="maincontainerinner">' +
        '<p>பதம் 1</p><p>உரை ஒன்று</p>' +
        '<p>பதம் 3</p><p>உரை மூன்று</p>' +
        '<p>பதங்கள் 11—12</p><p>உரை பதினொன்று</p>' +
        '<p>ஸ்லோகம் 7</p><p>உரை ஏழு</p>' +
        '</div></div>',
    );
    const s2 = section('s2', '<div><p>தொடர்ச்சி உரை</p></div>');
    const baseToc: TocNode[] = [{ id: 'toc-1', label: 'அத்தியாயம் 1', sectionId: 's1', children: [] }];
    const { codes, warn } = collectWarnings();

    const { units, toc } = deriveNavigation([s1, s2], baseToc, warn);

    expect(codes).toEqual([]);
    expect(units.map((u) => u.id)).toEqual(['s1', 's1--u1', 's1--u2', 's1--u3', 's1--u4']);
    expect(units.map((u) => u.label)).toEqual([undefined, 'பதம் 1', 'பதம் 3', 'பதங்கள் 11—12', 'ஸ்லோகம் 7']);
    expect(units.map((u) => u.index)).toEqual([0, 1, 2, 3, 4]);

    // chapter heading + intro prose stay together in the first unit; wrapper markup is cloned per slice
    expect(units[0]?.html).toContain('<h1>அத்தியாயம் 1</h1>');
    expect(units[0]?.html).toContain('<p>தலைப்பு உரை</p>');
    expect(units[0]?.html).not.toContain('பதம் 1');
    expect(units[1]?.html).toContain('<p>பதம் 1</p>');
    expect(units[1]?.html).toContain('<p>உரை ஒன்று</p>');
    expect(units[1]?.html).toContain('class="wrapper_content"');

    // continuation page content is merged into the last unit, not dropped
    expect(units[4]?.sectionIds).toEqual(['s1', 's2']);
    expect(units[4]?.html).toContain('தொடர்ச்சி உரை');

    // every byte of source text is still present, in order
    expect(units.map((u) => textOf(u.html)).join(' ')).toBe(textOf(s1.html) + ' ' + textOf(s2.html));

    // TOC: chapter node gets the first unit; the real markers become clickable leaves under it
    const chapter = toc[0];
    expect(chapter?.unitId).toBe('s1');
    expect(chapter?.children.map((c) => c.label)).toEqual(['பதம் 1', 'பதம் 3', 'பதங்கள் 11—12', 'ஸ்லோகம் 7']);
    expect(chapter?.children.map((c) => c.unitId)).toEqual(['s1--u1', 's1--u2', 's1--u3', 's1--u4']);
    expect(chapter?.children.every((c) => c.id.startsWith('toc-m-'))).toBe(true);
    // "பதம் 2" does not exist in the source and so is absent from the navigation
    expect(chapter?.children.some((c) => c.label === 'பதம் 2')).toBe(false);
    // labels are exact source text
    expect(chapter?.children.map((c) => c.label)).toEqual(['பதம் 1', 'பதம் 3', 'பதங்கள் 11—12', 'ஸ்லோகம் 7']);
  });

  it('does not treat prose mentions, inline spans, headings or non-block elements as verse markers', () => {
    const s1 = section(
      's1',
      '<div><h2>ஸ்லோகம் 2</h2>' +
        '<p>பதம் 9-இல் கூறப்பட்டுள்ளது</p>' +
        '<p><span>பதம் 4</span></p>' +
        '<p>ஸ்லோகம் 3 <em>மேற்கோள்</em></p>' +
        '<div><p>பதம் 5</p></div>' +
        '<blockquote>பதம் 6</blockquote>' +
        '</div>',
    );
    const baseToc: TocNode[] = [];
    const { codes, warn } = collectWarnings();
    const { units, toc } = deriveNavigation([s1], baseToc, warn);
    expect(codes).toEqual([]);
    // Only the leaf <p>பதம் 5</p> and <blockquote>பதம் 6</blockquote> are real standalone blocks.
    expect(units.map((u) => u.label)).toEqual([undefined, 'பதம் 5', 'பதம் 6']);
    expect(units.length).toBe(3);
    expect(units[0]?.html).toContain('பதம் 9-இல் கூறப்பட்டுள்ளது');
    // with no TOC target before them, marker leaves are appended at root in reading order
    expect(toc.map((n) => n.label)).toEqual(['பதம் 5', 'பதம் 6']);
    expect(toc.map((n) => n.unitId)).toEqual([units[1]?.id, units[2]?.id]);
  });

  it('splits at TOC fragment anchors, resolves each fragment to its own unit, and warns on missing fragments', () => {
    const s1 = section(
      's1',
      '<div class="chapter"><h1 id="start">தலைப்பு</h1><p>முதல் உரை</p><h2 id="frag-2">பகுதி இரண்டு</h2><p>இரண்டாம் உரை</p></div>',
    );
    const baseToc: TocNode[] = [
      {
        id: 'toc-1',
        label: 'தலைப்பு',
        sectionId: 's1',
        fragment: 'start',
        children: [
          { id: 'toc-2', label: 'பகுதி இரண்டு', sectionId: 's1', fragment: 'frag-2', children: [] },
          { id: 'toc-3', label: 'இல்லாத பகுதி', sectionId: 's1', fragment: 'missing-fragment', children: [] },
        ],
      },
    ];
    const { codes, warn } = collectWarnings();
    const { units, toc } = deriveNavigation([s1], baseToc, warn);

    expect(codes).toEqual(['TOC_FRAGMENT_MISSING']);
    expect(units.length).toBe(2);
    expect(units[0]?.html).toContain('id="start"');
    expect(units[0]?.html).not.toContain('id="frag-2"');
    expect(units[1]?.html).toContain('id="frag-2"');
    expect(units[1]?.html).toContain('இரண்டாம் உரை');
    expect(units[1]?.html).toContain('class="chapter"');

    expect(toc[0]?.unitId).toBe(units[0]?.id);
    expect(toc[0]?.children[0]?.unitId).toBe(units[1]?.id);
    // unresolved fragment falls back to the start of its section, still clickable
    expect(toc[0]?.children[1]?.unitId).toBe(units[0]?.id);
  });

  it('folds a heading-only TOC target forward into the text it introduces and remaps every reference', () => {
    const s1 = section('s1', '<h1 id="chapter-title">அத்தியாயம் இரண்டு</h1><p>பதம் 1</p><p>உரை ஒன்று</p>');
    const baseToc: TocNode[] = [{ id: 'toc-1', label: 'அத்தியாயம் இரண்டு', sectionId: 's1', fragment: 'chapter-title', children: [] }];
    const { warn } = collectWarnings();
    const { units, toc } = deriveNavigation([s1], baseToc, warn);

    // Pre-fold there would be a heading-only unit and a marker unit; the heading is folded into the marker unit.
    expect(units.length).toBe(1);
    const only = units[0];
    expect(only?.label).toBe('பதம் 1');
    expect(only?.index).toBe(0);
    expect(only?.html).toContain('<h1 id="chapter-title">அத்தியாயம் இரண்டு</h1>');
    expect(only?.html).toContain('<p>பதம் 1</p>');
    expect(only?.html).toContain('<p>உரை ஒன்று</p>');
    expect(textOf(only?.html ?? '')).toBe('அத்தியாயம் இரண்டு பதம் 1 உரை ஒன்று');

    // TOC target (heading anchor) and the marker leaf both point at the surviving unit
    expect(toc[0]?.unitId).toBe(only?.id);
    const leaf = toc[0]?.children.find((c) => c.label === 'பதம் 1');
    expect(leaf?.unitId).toBe(only?.id);
  });

  it('folds multiple consecutive heading-only targets into the next readable unit', () => {
    const s1 = section('s1', '<h1>பகுதி தலைப்பு</h1>');
    const s2 = section('s2', '<div class="wrapper"><p>உரை தொடக்கம்</p></div>');
    const baseToc: TocNode[] = [
      { id: 'toc-1', label: 'பகுதி தலைப்பு', sectionId: 's1', children: [] },
      { id: 'toc-2', label: 'உரை', sectionId: 's2', children: [] },
    ];
    const { warn } = collectWarnings();
    const { units, toc } = deriveNavigation([s1, s2], baseToc, warn);

    expect(units.length).toBe(1);
    expect(units[0]?.id).toBe('s2');
    expect(units[0]?.sectionIds).toEqual(['s1', 's2']);
    expect(units[0]?.html).toContain('<h1>பகுதி தலைப்பு</h1>');
    expect(units[0]?.html).toContain('<p>உரை தொடக்கம்</p>');
    expect(toc.map((n) => n.unitId)).toEqual(['s2', 's2']);
  });

  it('buffers content before the first TOC target and prepends it to the first unit', () => {
    const s1 = section('s1', '<p>முன்பக்க உரை</p>');
    const s2 = section('s2', '<h1>அத்தியாயம் 1</h1><p>உரை</p>');
    const baseToc: TocNode[] = [
      {
        id: 'toc-1',
        label: 'முன்பக்கம்',
        sectionId: 's1',
        children: [{ id: 'toc-2', label: 'அத்தியாயம் 1', sectionId: 's2', children: [] }],
      },
    ];
    const { codes, warn } = collectWarnings();
    const { units, toc } = deriveNavigation([s1, s2], baseToc, warn);

    expect(codes).toEqual([]);
    expect(units.length).toBe(1);
    expect(units[0]?.id).toBe('s2');
    expect(units[0]?.sectionIds).toEqual(['s1', 's2']);
    expect(units[0]?.html.indexOf('முன்பக்க உரை')).toBeLessThan(units[0]?.html.indexOf('அத்தியாயம் 1') ?? -1);
    expect(toc[0]?.unitId).toBe('s2');
    expect(toc[0]?.children[0]?.unitId).toBe('s2');
    expect(textOf(units[0]?.html ?? '')).toBe('முன்பக்க உரை அத்தியாயம் 1 உரை');
  });

  it('does not derive verse markers from excluded navigation documents', () => {
    const navDoc = section('TOC.xhtml', '<div class="sgc-toc"><h1>பொருளடக்கம்</h1><p>பதம் 1</p></div>');
    const chapter = section('chap', '<div><h1>அத்தியாயம் 1</h1><p>பதம் 2</p><p>உரை</p></div>');
    const baseToc: TocNode[] = [{ id: 'toc-1', label: 'அத்தியாயம் 1', sectionId: 'chap', children: [] }];
    const { codes, warn } = collectWarnings();
    const { units, toc } = deriveNavigation([navDoc, chapter], baseToc, warn, {
      excludeMarkerSectionIds: new Set(['TOC.xhtml']),
    });

    expect(codes).toEqual([]);
    // No leaf for the marker-like text inside the navigation document.
    const leaves: TocNode[] = [];
    walkToc(toc, (n) => {
      if (n.id.startsWith('toc-m-')) leaves.push(n);
    });
    expect(leaves.map((n) => n.label)).toEqual(['பதம் 2']);
    expect(leaves[0]?.unitId).toBe('chap--u1');

    // Navigation document content is still preserved as readable text at the start.
    const allText = units.map((u) => textOf(u.html)).join(' ');
    expect(allText).toContain('பொருளடக்கம்');
    expect(allText).toContain('பதம் 1');
    expect(allText).toContain('உரை');
  });

  it('warns when a TOC node targets a section that cannot be resolved', () => {
    const s1 = section('s1', '<p>உரை</p>');
    const baseToc: TocNode[] = [
      { id: 'toc-1', label: 'தவறான இலக்கு', sectionId: 'ghost', children: [] },
      { id: 'toc-2', label: 'உரை', sectionId: 's1', children: [] },
    ];
    const { codes, warn } = collectWarnings();
    const { units, toc } = deriveNavigation([s1], baseToc, warn);
    expect(codes).toEqual(['TOC_TARGET_UNRESOLVED']);
    expect(units.length).toBe(1);
    expect(toc[0]?.unitId).toBeUndefined();
    expect(toc[1]?.unitId).toBe('s1');
  });

  it('attaches root-level TOC-less markers only below the deepest preceding target, in reading order', () => {
    const s1 = section(
      's1',
      '<h1>அத்தியாயம் 1</h1><p>தொடக்கம்</p><p>பதம் 1</p><p>உரை 1</p><p>பதம் 2</p><p>உரை 2</p>',
    );
    const s2 = section('s2', '<h1>அத்தியாயம் 2</h1><p>தொடக்கம்</p><p>பதம் 1</p><p>உரை</p>');
    const baseToc: TocNode[] = [
      { id: 'toc-1', label: 'அத்தியாயம் 1', sectionId: 's1', children: [] },
      { id: 'toc-2', label: 'அத்தியாயம் 2', sectionId: 's2', children: [] },
    ];
    const { warn } = collectWarnings();
    const { toc, units } = deriveNavigation([s1, s2], baseToc, warn);

    expect(units.map((u) => u.id)).toEqual(['s1', 's1--u1', 's1--u2', 's2--u1', 's2--u2']);
    // s2 is a TOC target, so its heading-only first slice folded forward? No: it has prose after the heading, so it's not heading-only.
    expect(toc.length).toBe(2);
    expect(toc[0]?.children.map((c) => c.label)).toEqual(['பதம் 1', 'பதம் 2']);
    expect(toc[1]?.children.map((c) => c.label)).toEqual(['பதம் 1']);
    // Every marker leaf opens exactly the unit whose HTML begins with that marker label.
    for (const chapter of toc) {
      for (const leaf of chapter.children) {
        const unit = units.find((u) => u.id === leaf.unitId);
        expect(textOf(unit?.html ?? '').startsWith(leaf.label)).toBe(true);
      }
    }
  });
});
