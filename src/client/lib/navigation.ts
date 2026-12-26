import type { ContentBundle, ReadingUnit, TocNode } from '../../shared/types';

/**
 * Client-side navigation helpers over the derived per-book navigation (TOC + reading units).
 * These never invent labels or targets: they only resolve URLs/anchors to existing units.
 */

export type NavigationBundle = Pick<ContentBundle, 'toc' | 'units'>;

export interface ReaderTarget {
  unitId: string;
  fragment?: string;
}

export interface ReaderTargetQuery {
  unitId?: string | null;
  sectionId?: string | null;
  fragment?: string | null;
}

export function tocPathForUnit(toc: TocNode[], unitId: string): TocNode[] {
  let best: TocNode[] = [];
  const walk = (nodes: TocNode[], path: TocNode[]): void => {
    for (const node of nodes) {
      const nextPath = [...path, node];
      if (node.unitId === unitId && nextPath.length >= best.length) best = nextPath;
      walk(node.children, nextPath);
    }
  };
  walk(toc, []);
  return best;
}

function findNode(
  nodes: TocNode[],
  predicate: (node: TocNode) => boolean,
): TocNode | undefined {
  for (const node of nodes) {
    if (predicate(node)) return node;
    const child = findNode(node.children, predicate);
    if (child) return child;
  }
  return undefined;
}

function htmlHasAnchor(html: string, fragment: string): boolean {
  const escaped = fragment.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return (
    html.includes(`id="${fragment}"`) ||
    html.includes(`id="${escaped}"`) ||
    html.includes(`name="${fragment}"`) ||
    html.includes(`name="${escaped}"`)
  );
}

/**
 * Resolve a reader URL (unit, legacy section + fragment, or search section) to an existing
 * reading unit. Returns null when the target cannot be found in this bundle.
 */
export function resolveReaderTarget(bundle: NavigationBundle, query: ReaderTargetQuery): ReaderTarget | null {
  const units = bundle.units;
  if (units.length === 0) return null;
  const fragment = query.fragment || undefined;

  if (query.unitId) {
    const unit = units.find((u) => u.id === query.unitId);
    if (unit) return fragment ? { unitId: unit.id, fragment } : { unitId: unit.id };
  }

  const sectionId = query.sectionId;
  if (!sectionId) return null;

  if (fragment) {
    const fragmentNode = findNode(
      bundle.toc,
      (n) => n.sectionId === sectionId && n.fragment === fragment && Boolean(n.unitId),
    );
    if (fragmentNode?.unitId) return { unitId: fragmentNode.unitId, fragment };
  }

  // Unit that starts exactly at this source section (covers ZIP-derived ids == section ids).
  const exact = units.find((u) => u.id === sectionId);
  if (exact) return fragment ? { unitId: exact.id, fragment } : { unitId: exact.id };

  // First unit beginning in this section.
  const starts = units.find((u) => u.sectionId === sectionId);
  if (fragment) {
    // Prefer a unit containing the actual anchor element (internal links to arbitrary ids).
    const anchored = units.find((u) => u.sectionIds.includes(sectionId) && htmlHasAnchor(u.html, fragment));
    if (anchored) return { unitId: anchored.id, fragment };
  }
  if (starts) return fragment ? { unitId: starts.id, fragment } : { unitId: starts.id };

  // Continuation source file merged into a unit that begins in an earlier section.
  const included = units.find((u) => u.sectionIds.includes(sectionId));
  if (included) return fragment ? { unitId: included.id, fragment } : { unitId: included.id };

  // A TOC entry that targets this section (e.g. a fragment-only target).
  const node = findNode(bundle.toc, (n) => n.sectionId === sectionId && Boolean(n.unitId));
  if (node?.unitId) return fragment ? { unitId: node.unitId, fragment } : { unitId: node.unitId };

  return null;
}

/** Reader URL for a navigation target: prefers the reading unit, falls back to section/fragment. */
export function readerHref(
  bookId: string,
  target: { unitId?: string | null; sectionId?: string | null; fragment?: string | null },
): string | null {
  const params = new URLSearchParams();
  if (target.unitId) {
    params.set('unit', target.unitId);
  } else if (target.sectionId) {
    params.set('section', target.sectionId);
    if (target.fragment) params.set('f', target.fragment);
  } else {
    return null;
  }
  return `/read/${encodeURIComponent(bookId)}?${params.toString()}`;
}

/** URL for a specific reading unit (optionally anchored to a fragment inside it). */
export function unitHref(bookId: string, unitId: string, fragment?: string): string {
  const params = new URLSearchParams();
  params.set('unit', unitId);
  if (fragment) params.set('f', fragment);
  return `/read/${encodeURIComponent(bookId)}?${params.toString()}`;
}

/** Best source-derived label for a unit: marker label, else deepest matching TOC entry. */
export function unitLabel(unit: ReadingUnit | null | undefined, path: TocNode[]): string | null {
  if (unit?.label) return unit.label;
  const last = path[path.length - 1];
  return last ? last.label : null;
}
