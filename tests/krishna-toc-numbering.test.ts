import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { TocList } from '../src/client/components/TocList';
import tocData from '../public/static-api/books/sm-7/toc.json';

describe('Krishna Book TOC numbering', () => {
  it('renders sequential visible chapter numbers for sm-7 only', () => {
    const html = renderToStaticMarkup(
      React.createElement(MemoryRouter, null,
        React.createElement(TocList, { toc: (tocData as any).toc, bookId: 'sm-7' })
      )
    );

    expect(html).toContain('chapter-number');
    expect(html).toContain('>1.<');
    expect(html).toContain('கிருஷ்ணரின் வருகை');
    expect(html).toContain('>6.<');
    expect(html).toContain('பூதனா வதம்');
    expect(html).toContain('>89.<');
    expect((html.match(/class=\"chapter-number\">[0-9]+\.<\/span>/g) || []).length).toBe(89);
    expect(html).not.toContain('>அத்தியாயம் 1<');
    expect(html).not.toContain('>அத்தியாயம் 2<');
    // intro remains unnumbered
    expect(html).toContain('அறிமுகம்');
  });
});
