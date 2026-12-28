import type { TocNode, ReadingUnit } from '../../shared/types';

export interface ChapterGroup {
  id: string;
  label: string;
  chapterNode: TocNode;
  /** Reading units that make up this chapter, in source/TOC order, deduplicated. */
  unitIds: string[];
}

/**
 * Assemble continuous chapters from a book's TOC and derived reading units.
 * Chapters with child verse targets use those children in order; prose chapters use their own
 * target (plus any child units when present). Duplicate/overlapping units are removed.
 */
export function buildChapters(toc: TocNode[], units: ReadingUnit[]): ChapterGroup[] {
  const byId = new Map(units.map((u) => [u.id, u]));
  const chapters: ChapterGroup[] = [];

  for (const node of toc) {
    const unitIds: string[] = [];
    const add = (id?: string | null): void => {
      if (!id || !byId.has(id) || unitIds.includes(id)) return;
      unitIds.push(id);
    };

    for (const child of node.children ?? []) add(child.unitId);
    if (unitIds.length === 0) add(node.unitId);

    // If no child targets existed, include units from the same source section as a fallback.
    if (unitIds.length === 0 && node.sectionId) {
      for (const u of units) if (u.sectionId === node.sectionId) add(u.id);
    }
    if (unitIds.length === 0) continue;

    chapters.push({ id: node.id, label: node.label, chapterNode: node, unitIds });
  }

  return chapters;
}

/** Index of the chapter containing the given reading unit (or -1 when not found). */
export function findChapterForUnit(chapters: ChapterGroup[], unitId: string | undefined | null): number {
  if (!unitId) return -1;
  return chapters.findIndex((c) => c.unitIds.includes(unitId));
}
