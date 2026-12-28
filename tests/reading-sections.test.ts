import fs from 'node:fs';
import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { decorateScriptureHtml, detectScriptureSections, filterScriptureSections } from '../src/client/lib/scripture';
import { mergeSettings } from '../src/client/lib/settings';
import { DEFAULT_SETTINGS } from '../src/shared/constants';
import type { ReadingSection } from '../src/shared/types';

const dom = new JSDOM('');
(globalThis as unknown as { DOMParser: typeof DOMParser }).DOMParser = dom.window.DOMParser;

const bgContent = JSON.parse(fs.readFileSync('public/static-api/books/bg-2/content.json', 'utf8'));
const firstVerse = bgContent.units.find((u: { id: string }) => u.id === 'page_32.html--u1');
const decorated = decorateScriptureHtml(firstVerse.html);

function visible(html: string) {
  const doc = new JSDOM(`<div>${html}</div>`).window.document;
  return {
    chapterHeading: Boolean(doc.querySelector('h1')),
    verseRef: Boolean(doc.querySelector('.vb-verse-ref')),
    sloka: Boolean(doc.querySelector('.vb-translit')),
    synonyms: Boolean(doc.querySelector('.vb-synonyms')),
    translation: Boolean(doc.querySelector('.vb-translation')),
    purport: Boolean(doc.querySelector('.vb-purport, .vb-purport-heading')),
    text: (doc.body.textContent ?? '').trim(),
  };
}

describe('Advanced Reading View section filtering', () => {
  it('detects all four sections in a Bhagavad-gita verse unit', () => {
    expect(detectScriptureSections(decorated)).toEqual(['sloka', 'synonyms', 'translation', 'purport']);
  });

  it('shows only the selected section while preserving headings and verse identification', () => {
    const cases: Array<[ReadingSection[], keyof ReturnType<typeof visible>]> = [
      [['sloka'], 'sloka'],
      [['synonyms'], 'synonyms'],
      [['translation'], 'translation'],
      [['purport'], 'purport'],
    ];
    for (const [sections, expected] of cases) {
      const v = visible(filterScriptureSections(decorated, sections));
      expect(v.chapterHeading).toBe(true);
      expect(v.verseRef).toBe(true);
      expect(v[expected]).toBe(true);
      for (const other of ['sloka', 'synonyms', 'translation', 'purport'] as const) {
        if (other !== expected) expect(v[other]).toBe(false);
      }
    }
  });

  it('supports multiple sections together and full reading', () => {
    const both = visible(filterScriptureSections(decorated, ['sloka', 'synonyms']));
    expect(both.sloka).toBe(true);
    expect(both.synonyms).toBe(true);
    expect(both.translation).toBe(false);
    expect(both.purport).toBe(false);

    const transPurport = visible(filterScriptureSections(decorated, ['translation', 'purport']));
    expect(transPurport.translation).toBe(true);
    expect(transPurport.purport).toBe(true);
    expect(transPurport.sloka).toBe(false);
    expect(transPurport.synonyms).toBe(false);

    const all = visible(filterScriptureSections(decorated, DEFAULT_SETTINGS.readingSections));
    expect(all.sloka && all.synonyms && all.translation && all.purport).toBe(true);
    expect(all.text).toContain('பொருளுரை');
  });

  it('persists section preferences through settings normalization', () => {
    expect(mergeSettings({ readingSections: ['translation', 'purport'] }).readingSections).toEqual(['translation', 'purport']);
    expect(mergeSettings({ readingSections: [] }).readingSections).toEqual(DEFAULT_SETTINGS.readingSections);
    expect(mergeSettings({}).readingSections).toEqual(DEFAULT_SETTINGS.readingSections);
  });
});
