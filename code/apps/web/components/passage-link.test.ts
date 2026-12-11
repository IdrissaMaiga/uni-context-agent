import { describe, expect, it } from 'vitest';
import { documentLink, fragmentStart, passageLink } from './passage-link.ts';

// The link from a source card to the passage (architecture.md, Section 3.1)

describe('passage link', () => {
  it('opens a PDF at the page of the chunk', () => {
    expect(passageLink({ url: 'https://uni.test/tvsz.pdf', page: 12, text: 'any' })).toEqual({ href: 'https://uni.test/tvsz.pdf#page=12', kind: 'page' });
    expect(documentLink({ url: 'https://uni.test/tvsz.pdf', page: 12 })).toBe('https://uni.test/tvsz.pdf#page=12');
  });

  it('opens a web page at the passage through a text fragment of its first words', () => {
    const link = passageLink({ url: 'https://uni.test/naptar#top', page: null, text: '48. §  A vizsgaidőszak 2026. december 14-én kezdődik, és január 30-ig tart.' });
    expect(link?.kind).toBe('fragment');
    expect(link?.href).toBe(`https://uni.test/naptar#:~:text=${encodeURIComponent('A vizsgaidőszak 2026. december 14-én kezdődik, és január').replaceAll('-', '%2D')}`);
  });

  it('escapes the characters a text fragment reserves', () => {
    expect(passageLink({ url: 'https://uni.test/a', page: null, text: 'Szoftvertervezés és -fejlesztés & minden más' })?.href).toContain('%2Dfejleszt');
  });

  it('gives no passage link without a URL, for a PDF without a page, or for too short a text', () => {
    expect(passageLink({ url: null, page: 3, text: 'x' })).toBeNull();
    expect(passageLink({ url: 'https://uni.test/a.pdf', page: null, text: 'Long enough text here' })).toBeNull();
    expect(fragmentStart('§ 4 (1)')).toBeNull();
  });
});
