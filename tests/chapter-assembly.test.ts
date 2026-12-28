import fs from 'node:fs';
import { describe, it, expect } from 'vitest';
import { buildChapters, findChapterForUnit } from '../src/client/lib/chapters';
import { mergeSettings } from '../src/client/lib/settings';
import type { ContentBundle } from '../src/shared/types';

function load(bookId: string): ContentBundle {
  return JSON.parse(fs.readFileSync(`public/static-api/books/${bookId}/content.json`, 'utf8'));
}

describe('Advanced View chapter assembly', () => {
  it('assembles Bhagavad-gita chapter 1 from all its verse units in order without duplicates', () => {
    const bg = load('bg-2');
    const chapters = buildChapters(bg.toc, bg.units);
    const chapter1 = chapters.find((c) => c.label.includes('அத்தியாயம் ஒன்று'));
    expect(chapter1).toBeTruthy();
    expect(chapter1!.unitIds.length).toBe(39); // 39 TOC entries covering verses 1-46 (ranges kept intact)
    expect(new Set(chapter1!.unitIds).size).toBe(39);
    expect(chapter1!.unitIds[0]).toBe('page_32.html--u1');
    expect(chapter1!.unitIds[1]).toBe('page_33.html');
    expect(chapter1!.unitIds.at(-1)).toBe('page_55.html');
    const allChapterUnits = bg.units.filter((u) => chapter1!.unitIds.includes(u.id));
    expect(allChapterUnits.length).toBe(39);
    expect(allChapterUnits.map((u) => u.label).filter(Boolean).slice(0, 4)).toEqual([
      'பதம் 1', 'பதம் 2', 'பதம் 3', 'பதம் 4',
    ]);
  });

  it('finds the correct chapter for any verse unit and keeps chapters sequential', () => {
    const bg = load('bg-2');
    const chapters = buildChapters(bg.toc, bg.units);
    expect(findChapterForUnit(chapters, 'page_32.html--u1')).toBe(
      chapters.findIndex((c) => c.label.includes('அத்தியாயம் ஒன்று')),
    );
    expect(findChapterForUnit(chapters, 'page_56.html--u1')).toBe(
      chapters.findIndex((c) => c.label.includes('அத்தியாயம் இரண்டு')),
    );
    const chapter2 = chapters[findChapterForUnit(chapters, 'page_56.html--u1')];
    expect(chapter2.unitIds.length).toBe(71);
    expect(chapter2.unitIds[0]).toBe('page_56.html--u1');
  });

  it('assembles Srimad Bhagavatam chapters and prose chapters appropriately', () => {
    const sb = load('sb-3');
    const sbChapters = buildChapters(sb.toc, sb.units);
    const sb1 = sbChapters.find((c) => c.label.includes('அத்தியாயம் ஒன்று'));
    expect(sb1?.unitIds.length).toBe(45);
    expect(new Set(sb1!.unitIds).size).toBe(45);

    const prose = load('sm-7');
    const proseChapters = buildChapters(prose.toc, prose.units);
    expect(proseChapters.length).toBeGreaterThan(85);
    expect(proseChapters.every((c) => c.unitIds.length >= 1)).toBe(true);
    expect(findChapterForUnit(proseChapters, 'page_1.html')).toBe(0);
  });

  it('defaults to Default View while preserving explicit choices and reverting old auto-advanced', () => {
    expect(mergeSettings({}).readingMode).toBe('default');
    expect(mergeSettings({ readingMode: 'default' }).readingMode).toBe('default');
    expect(mergeSettings({ readingMode: 'advanced' }).readingMode).toBe('default'); // auto-assigned by previous version
    expect(mergeSettings({ readingMode: 'advanced', readingModeExplicit: true }).readingMode).toBe('advanced');
    expect(mergeSettings({ readingMode: 'default', readingModeExplicit: true }).readingMode).toBe('default');
  });
});
