import * as cheerio from 'cheerio';
import type { AnyNode, Element } from 'domhandler';
import { collapseWhitespace } from '../../shared/format';
import type { ReadingUnit, Section, TocNode } from '../../shared/types';

export type NavigationWarning = (code: string, message: string, extra?: { sectionId?: string; detail?: string }) => void;

/**
 * A verse/text label that appears as a standalone block in the source document
 * (e.g. <p>பதம் 1</p>, <p>பதங்கள் 11—12</p>, <p>ஸ்லோகம் 7</p>).
 * Only labels that literally exist in the EPUB are matched; nothing is generated.
 */
const VERSE_MARKER_RE =
  /^(பதம்|பதங்கள்|ஸ்லோகம்|ஸ்லோகங்கள்|சுலோகம்|சுலோகங்கள்|Text|Texts|Verse|Verses)\s+[0-9\u0BE6-\u0BEF]+(?:\s*[-–—,]\s*[0-9\u0BE6-\u0BEF]+)?$/;

// Block-level labels only: section headings (h1–h6) are TOC targets in their own right and are
// never reclassified as inline verse/text markers.
const MARKER_TAGS = new Set(['p', 'div', 'li', 'blockquote']);
const BLOCK_CHILD_SELECTOR =
  'p, div, h1, h2, h3, h4, h5, h6, ul, ol, li, table, blockquote, section, article, header, footer, figure';

interface Boundary {
  kind: 'marker' | 'fragment';
  el: Element;
  /** Exact normalised marker text (only for kind === 'marker'). */
  label?: string;
  /** TOC fragment ids that point at this element. */
  fragments: string[];
}

interface SectionPlan {
  section: Section;
  sectionIsTarget: boolean;
  boundaries: Boundary[];
  slices: string[];
}

interface MarkerUnit {
  sectionId: string;
  unitId: string;
  label: string;
}

type PendingKey =
  | { type: 'section'; sectionId: string }
  | { type: 'fragments'; sectionId: string; fragments: string[] };

function isTagNode(node: AnyNode): node is Element {
  return node.type === 'tag' || node.type === 'script' || node.type === 'style';
}

function childrenOf(node: AnyNode): AnyNode[] {
  if (isTagNode(node) || node.type === 'root') {
    const kids = (node as unknown as { children?: AnyNode[] }).children;
    return Array.isArray(kids) ? kids : [];
  }
  return [];
}

/** Split a section's sanitised HTML immediately before each boundary element (same DOM parse). */
function splitHtmlByBoundaries(
  html: string,
  boundaries: Boundary[],
  $: ReturnType<typeof cheerio.load>,
): string[] {
  if (boundaries.length === 0) return [html];
  const boundarySet = new Set<AnyNode>(boundaries.map((b) => b.el));
  const containsBoundary = new Set<AnyNode>();
  for (const b of boundaries) {
    let parent: AnyNode | null = b.el.parent;
    while (parent) {
      containsBoundary.add(parent);
      parent = parent.parent;
    }
  }

  const wrap = (el: Element, inner: string): string => {
    const clone = $(el).clone();
    clone.html(inner);
    return $.html(clone);
  };

  const splitInto = (node: AnyNode): string[] => {
    const local: string[] = [''];
    for (const child of childrenOf(node)) {
      if (boundarySet.has(child)) {
        // A boundary element starts a new slice. If it also contains nested boundaries,
        // its content is split recursively while the outer element is cloned per slice.
        if (containsBoundary.has(child)) {
          const inner = splitInto(child);
          local.push(wrap(child as Element, inner[0]));
          for (let i = 1; i < inner.length; i += 1) local.push(wrap(child as Element, inner[i]));
        } else {
          local.push($.html(child));
        }
      } else if (containsBoundary.has(child)) {
        const inner = splitInto(child);
        local[local.length - 1] += wrap(child as Element, inner[0]);
        for (let i = 1; i < inner.length; i += 1) local.push(wrap(child as Element, inner[i]));
      } else {
        local[local.length - 1] += $.html(child);
      }
    }
    return local;
  };

  const root = $.root()[0] as AnyNode;
  return splitInto(root);
}

function isMeaningfulHtml(html: string): boolean {
  if (!html || !html.trim()) return false;
  try {
    const $ = cheerio.load(html, null, false);
    if ($.root().find('img').length > 0) return true;
    return collapseWhitespace($.root().text()).length > 0;
  } catch {
    return collapseWhitespace(html.replace(/<[^>]*>/g, ' ')).length > 0;
  }
}

function htmlText(html: string): string {
  try {
    const $ = cheerio.load(html, null, false);
    return collapseWhitespace($.root().text());
  } catch {
    return collapseWhitespace(html.replace(/<[^>]*>/g, ' '));
  }
}

function collectTargets(toc: TocNode[]): {
  sectionTargets: Set<string>;
  fragmentsBySection: Map<string, Set<string>>;
} {
  const sectionTargets = new Set<string>();
  const fragmentsBySection = new Map<string, Set<string>>();
  const walk = (nodes: TocNode[]): void => {
    for (const node of nodes) {
      if (node.sectionId) {
        sectionTargets.add(node.sectionId);
        if (node.fragment) {
          let set = fragmentsBySection.get(node.sectionId);
          if (!set) {
            set = new Set<string>();
            fragmentsBySection.set(node.sectionId, set);
          }
          set.add(node.fragment);
        }
      }
      walk(node.children);
    }
  };
  walk(toc);
  return { sectionTargets, fragmentsBySection };
}

function planSection(
  section: Section,
  sectionTargets: Set<string>,
  fragmentsBySection: Map<string, Set<string>>,
  excludeMarkers: boolean,
  warn: NavigationWarning,
): SectionPlan {
  const targetFragments = fragmentsBySection.get(section.id) ?? new Set<string>();
  const boundaries: Boundary[] = [];
  const foundFragments = new Set<string>();
  let doc: ReturnType<typeof cheerio.load> | null = null;

  try {
    const $ = cheerio.load(section.html, null, false);
    doc = $;
    $('*').each((_i, el) => {
      if (!isTagNode(el)) return;
      const $el = $(el);
      let boundary: Boundary | null = null;

      if (!excludeMarkers && MARKER_TAGS.has(el.tagName) && $el.children(BLOCK_CHILD_SELECTOR).length === 0) {
        const text = collapseWhitespace($el.text());
        if (text && VERSE_MARKER_RE.test(text)) {
          boundary = { kind: 'marker', el, label: text, fragments: [] };
        }
      }

      if (targetFragments.size > 0) {
        const ids: string[] = [];
        const idAttr = $el.attr('id');
        if (idAttr && targetFragments.has(idAttr) && !foundFragments.has(idAttr)) ids.push(idAttr);
        if (el.tagName === 'a') {
          const nameAttr = $el.attr('name');
          if (nameAttr && targetFragments.has(nameAttr) && !foundFragments.has(nameAttr)) ids.push(nameAttr);
        }
        if (ids.length > 0) {
          if (!boundary) boundary = { kind: 'fragment', el, fragments: [] };
          for (const id of ids) {
            foundFragments.add(id);
            boundary.fragments.push(id);
          }
        }
      }

      if (boundary) boundaries.push(boundary);
    });
  } catch {
    // If the DOM cannot be inspected, no boundaries are derived; the whole section stays readable.
  }

  for (const fragment of targetFragments) {
    if (!foundFragments.has(fragment)) {
      warn(
        'TOC_FRAGMENT_MISSING',
        'பொருளடக்கக் குறிப்பின் உள்ளேயுள்ள இலக்கு (fragment) உரையில் காணப்படவில்லை; பகுதியின் தொடக்கத்திற்கு இணைக்கப்பட்டது.',
        { sectionId: section.id, detail: fragment },
      );
    }
  }

  const slices = doc ? splitHtmlByBoundaries(section.html, boundaries, doc) : [section.html];
  if (slices.length !== boundaries.length + 1) {
    if (process.env.VB_NAV_DEBUG) {
      console.error(`[nav-debug] ${section.id} boundaries=${boundaries.length} slices=${slices.length}`, boundaries.slice(0, 6).map((b) => `${b.kind}:${b.label ?? b.fragments.join(',')}`).join(' | '));
    }
    // Defensive fallback: never mis-associate content or drop bytes.
    warn('NAV_SPLIT_FALLBACK', 'உரைப் பிரிவு பிரிப்பு எதிர்பார்த்த அமைப்பில் இல்லை; இப்பகுதி முழுமையாக ஒரே பிரிவாக வைக்கப்பட்டது.', {
      sectionId: section.id,
    });
    return { section, sectionIsTarget: sectionTargets.has(section.id), boundaries: [], slices: [section.html] };
  }
  return { section, sectionIsTarget: sectionTargets.has(section.id), boundaries, slices };
}

export interface NavigationResult {
  units: ReadingUnit[];
  toc: TocNode[];
}

/**
 * Derive per-book reading units and the complete navigation tree from the EPUB's own
 * TOC, heading anchors and standalone verse/text labels.
 *
 * - Every TOC target (section or fragment) starts a reading unit.
 * - Every standalone verse marker starts a reading unit and becomes a clickable TOC leaf
 *   using the marker's exact source text.
 * - Non-targeted continuation pages are merged into the preceding unit, so chapters can
 *   span many source files while every text still gets its own reading page.
 * - Source TOC labels, hierarchy and ordering are preserved; nothing is fabricated.
 */
export interface NavigationOptions {
  /** Source sections that are navigation documents (TOC/nav/NCX XHTML) and must not yield verse markers. */
  excludeMarkerSectionIds?: Set<string>;
}

export function deriveNavigation(
  sections: Section[],
  baseToc: TocNode[],
  warn: NavigationWarning,
  options: NavigationOptions = {},
): NavigationResult {
  const { sectionTargets, fragmentsBySection } = collectTargets(baseToc);
  const excludeMarkers = options.excludeMarkerSectionIds ?? new Set<string>();
  const plans = sections.map((section) =>
    planSection(section, sectionTargets, fragmentsBySection, excludeMarkers.has(section.id), warn),
  );

  const units: ReadingUnit[] = [];
  const usedUnitIds = new Set<string>();
  const countBySection = new Map<string, number>();
  // Holder object so TypeScript does not narrow the mutable current unit to null.
  const current: { unit: ReadingUnit | null } = { unit: null };

  const sectionStartUnit = new Map<string, string>();
  const sectionFallbackUnit = new Map<string, string>();
  const fragmentUnitBySection = new Map<string, Map<string, string>>();
  const pending: PendingKey[] = [];
  const pendingFallback: string[] = [];
  const markers: MarkerUnit[] = [];
  /** Content before the first TOC/marker boundary is folded into the first unit (no hidden orphan page). */
  let prefixBuffer = '';
  let prefixSectionIds: string[] = [];

  const setFragmentUnit = (sectionId: string, fragment: string, unitId: string): void => {
    let map = fragmentUnitBySection.get(sectionId);
    if (!map) {
      map = new Map<string, string>();
      fragmentUnitBySection.set(sectionId, map);
    }
    if (!map.has(fragment)) map.set(fragment, unitId);
  };

  const resolvePending = (unitId: string): void => {
    while (pending.length > 0) {
      const key = pending.shift() as PendingKey;
      if (key.type === 'section') {
        if (!sectionStartUnit.has(key.sectionId)) sectionStartUnit.set(key.sectionId, unitId);
      } else {
        for (const fragment of key.fragments) setFragmentUnit(key.sectionId, fragment, unitId);
      }
    }
    while (pendingFallback.length > 0) {
      const sectionId = pendingFallback.shift() as string;
      if (!sectionFallbackUnit.has(sectionId)) sectionFallbackUnit.set(sectionId, unitId);
    }
  };

  const createUnit = (section: Section, sliceIndex: number, html: string, label?: string): ReadingUnit => {
    const count = countBySection.get(section.id) ?? 0;
    const baseId = count === 0 ? section.id : `${section.id}--u${sliceIndex}`;
    let id = baseId;
    let suffix = 2;
    while (usedUnitIds.has(id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }
    usedUnitIds.add(id);
    countBySection.set(section.id, count + 1);
    let unitHtml = html;
    let unitSectionIds = [section.id];
    if (prefixBuffer) {
      unitHtml = prefixBuffer + html;
      prefixBuffer = '';
      unitSectionIds = [...new Set([...prefixSectionIds, section.id])];
      prefixSectionIds = [];
    }
    const unit: ReadingUnit = {
      id,
      index: units.length,
      sectionId: section.id,
      sectionIds: unitSectionIds,
      sourceHref: section.sourceHref,
      html: unitHtml,
      charCount: 0,
      ...(label ? { label } : {}),
    };
    units.push(unit);
    current.unit = unit;
    resolvePending(unit.id);
    return unit;
  };

  for (const plan of plans) {
    const { section, sectionIsTarget, boundaries, slices } = plan;
    for (let sliceIndex = 0; sliceIndex < slices.length; sliceIndex += 1) {
      const html = slices[sliceIndex];
      const meaningful = isMeaningfulHtml(html);

      if (sliceIndex === 0) {
        const startsNew = sectionIsTarget;
        if (!meaningful) {
          if (sectionIsTarget) pending.push({ type: 'section', sectionId: section.id });
          pendingFallback.push(section.id);
          continue;
        }
        if (startsNew) {
          const unit = createUnit(section, 0, html);
          if (sectionIsTarget && !sectionStartUnit.has(section.id)) sectionStartUnit.set(section.id, unit.id);
          if (!sectionFallbackUnit.has(section.id)) sectionFallbackUnit.set(section.id, unit.id);
        } else if (current.unit) {
          current.unit.html += html;
          if (!current.unit.sectionIds.includes(section.id)) current.unit.sectionIds.push(section.id);
          resolvePending(current.unit.id);
          if (!sectionFallbackUnit.has(section.id)) sectionFallbackUnit.set(section.id, current.unit.id);
        } else {
          // Prefix content before the first TOC target: fold into the first unit that starts later.
          prefixBuffer += html;
          if (!prefixSectionIds.includes(section.id)) prefixSectionIds.push(section.id);
          pendingFallback.push(section.id);
        }
        continue;
      }

      const boundary = boundaries[sliceIndex - 1];
      if (!meaningful) {
        if (boundary.fragments.length > 0) {
          pending.push({ type: 'fragments', sectionId: section.id, fragments: boundary.fragments });
        }
        continue;
      }

      const isMarker = boundary.kind === 'marker';
      const unit = createUnit(section, sliceIndex, html, isMarker ? boundary.label : undefined);
      for (const fragment of boundary.fragments) setFragmentUnit(section.id, fragment, unit.id);
      if (isMarker && boundary.label) {
        markers.push({ sectionId: section.id, unitId: unit.id, label: boundary.label });
      }
      if (!sectionFallbackUnit.has(section.id)) sectionFallbackUnit.set(section.id, unit.id);
    }
  }

  // A book with no TOC/heading/marker boundaries at all still stays readable as one unit.
  if (units.length === 0 && prefixBuffer && isMeaningfulHtml(prefixBuffer)) {
    const first = sections[0];
    const id = first ? first.id : 'unit-1';
    usedUnitIds.add(id);
    units.push({
      id,
      index: 0,
      sectionId: first ? first.id : id,
      sectionIds: prefixSectionIds.length > 0 ? prefixSectionIds : first ? [first.id] : [],
      sourceHref: first ? first.sourceHref : '',
      html: prefixBuffer,
      charCount: 0,
    });
    prefixBuffer = '';
    prefixSectionIds = [];
  }

  // Any still-pending targets (e.g. empty trailing markers) resolve to the last readable unit.
  if (units.length > 0) {
    const lastId = units[units.length - 1].id;
    resolvePending(lastId);
    for (const section of sections) {
      if (!sectionFallbackUnit.has(section.id)) {
        sectionFallbackUnit.set(section.id, sectionStartUnit.get(section.id) ?? lastId);
      }
    }
  }

  /* ---------- fold heading-only pages forward into the content they introduce ---------- */
  // A TOC target that contains nothing but heading(s) (e.g. a chapter title, a sloka heading
  // whose text starts in the next slice, or a standalone title page) is prepended to the next
  // reading unit, so opening the TOC entry shows the heading together with its first text.

  const unitIsHeadingOnly = (html: string): boolean => {
    try {
      const $ = cheerio.load(html, null, false);
      if ($.root().find('img').length > 0) return false;
      const clone = $.root().clone();
      clone.find('h1, h2, h3, h4, h5, h6').remove();
      return collapseWhitespace(clone.text()).length === 0;
    } catch {
      return false;
    }
  };

  const foldedInto = new Map<string, string>();
  const foldedIds = new Set<string>();
  for (let i = 0; i < units.length; i += 1) {
    const unit = units[i];
    if (!unit || foldedIds.has(unit.id) || !unitIsHeadingOnly(unit.html)) continue;
    let j = i + 1;
    while (j < units.length && units[j] && foldedIds.has(units[j]!.id)) j += 1;
    const next = units[j];
    if (!next) continue;
    next.html = unit.html + next.html;
    next.sectionIds = [...new Set([...unit.sectionIds, ...next.sectionIds])];
    foldedIds.add(unit.id);
    foldedInto.set(unit.id, next.id);
  }
  if (foldedIds.size > 0) {
    const follow = (id: string): string => {
      let cur = id;
      const guard = new Set<string>();
      while (foldedInto.has(cur) && !guard.has(cur)) {
        guard.add(cur);
        cur = foldedInto.get(cur) as string;
      }
      return cur;
    };
    for (const [oldId, unitId] of sectionStartUnit) sectionStartUnit.set(oldId, follow(unitId));
    for (const [oldId, unitId] of sectionFallbackUnit) sectionFallbackUnit.set(oldId, follow(unitId));
    for (const map of fragmentUnitBySection.values()) {
      for (const [fragment, unitId] of map) map.set(fragment, follow(unitId));
    }
    for (const marker of markers) marker.unitId = follow(marker.unitId);
    for (let i = units.length - 1; i >= 0; i -= 1) {
      if (foldedIds.has(units[i]!.id)) units.splice(i, 1);
    }
    units.forEach((unit, index) => {
      unit.index = index;
    });
  }

  for (const unit of units) {
    unit.charCount = htmlText(unit.html).length;
  }

  /* ---------------------- attach TOC nodes to reading units ---------------------- */

  const unitIndexById = new Map(units.map((u) => [u.id, u.index]));
  const allNodes: TocNode[] = [];

  const assignTargets = (nodes: TocNode[]): void => {
    for (const node of nodes) {
      if (node.sectionId) {
        const fragmentMap = node.fragment ? fragmentUnitBySection.get(node.sectionId) : undefined;
        let unitId: string | undefined = node.fragment ? fragmentMap?.get(node.fragment) : undefined;
        if (!unitId) unitId = sectionStartUnit.get(node.sectionId);
        if (!unitId) unitId = sectionFallbackUnit.get(node.sectionId);
        if (unitId) {
          node.unitId = unitId;
        } else {
          warn('TOC_TARGET_UNRESOLVED', `பொருளடக்கக் குறிப்பிற்கு வாசிப்புப் பிரிவு கண்டறியப்படவில்லை: "${node.label}"`, {
            sectionId: node.sectionId,
          });
        }
      }
      allNodes.push(node);
      assignTargets(node.children);
    }
  };
  assignTargets(baseToc);

  /* ---------------------- add clickable entries for verse markers ---------------------- */

  interface Candidate {
    node: TocNode;
    targetIndex: number;
    order: number;
  }
  const candidates: Candidate[] = [];
  allNodes.forEach((node, order) => {
    if (!node.unitId) return;
    const targetIndex = unitIndexById.get(node.unitId);
    if (targetIndex !== undefined) candidates.push({ node, targetIndex, order });
  });

  const rootAdditions: TocNode[] = [];
  const parentsWithAddedChildren = new Set<TocNode>();
  let markerCounter = 0;

  const nodeIndexOf = (node: TocNode): number => {
    if (!node.unitId) return Number.POSITIVE_INFINITY;
    return unitIndexById.get(node.unitId) ?? Number.POSITIVE_INFINITY;
  };

  for (const marker of markers) {
    const markerIndex = unitIndexById.get(marker.unitId);
    if (markerIndex === undefined) continue;
    let parent: Candidate | null = null;
    for (const candidate of candidates) {
      if (candidate.targetIndex > markerIndex) continue;
      if (!parent || candidate.targetIndex > parent.targetIndex || (candidate.targetIndex === parent.targetIndex && candidate.order > parent.order)) {
        parent = candidate;
      }
    }
    markerCounter += 1;
    const markerNode: TocNode = {
      id: `toc-m-${markerCounter}`,
      label: marker.label,
      sectionId: marker.sectionId,
      unitId: marker.unitId,
      children: [],
    };
    if (parent) {
      parent.node.children.push(markerNode);
      parentsWithAddedChildren.add(parent.node);
    } else {
      rootAdditions.push(markerNode);
    }
  }

  for (const parentNode of parentsWithAddedChildren) {
    parentNode.children.sort((a, b) => nodeIndexOf(a) - nodeIndexOf(b));
  }
  if (rootAdditions.length > 0) {
    // Root-level markers (only when the source TOC has no preceding target) stay in reading order.
    baseToc.push(...rootAdditions);
  }

  return { units, toc: baseToc };
}
