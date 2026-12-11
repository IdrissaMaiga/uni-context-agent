// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SourceEntry } from '@rag/generation/events';
import { AnswerMarkdown, parseBlocks, safeHref } from './answer-markdown.tsx';

// The Markdown of an answer (architecture.md, Section 3.1): formatting rendered as elements, HTML
// never interpreted, unsafe links refused, citation chips kept everywhere, and no raw syntax while
// the answer streams

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<() => void> = [];
afterEach(() => {
  while (mounted.length > 0) mounted.pop()!();
});

const source = (citation: number): SourceEntry => ({
  citation,
  chunkId: `c${citation}`,
  documentId: 'd',
  documentVersionId: 'v',
  title: `Document ${citation}`,
  headingPath: [],
  sectionNumber: null,
  page: null,
  url: null,
  validFrom: null,
  validTo: null,
  text: 'x'
});

async function render(text: string, options: { streaming?: boolean; onCite?: (citation: number) => void } = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(<AnswerMarkdown text={text} sources={[source(1), source(2), source(3)]} onCite={options.onCite ?? (() => {})} streaming={options.streaming ?? false} />)
  );
  mounted.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return container;
}

describe('answer Markdown', () => {
  it('renders bold, italics, inline code and line breaks', async () => {
    const container = await render('The **exam period** starts on *14 December*.\nSee `TVSZ 48. §`.');
    expect(container.querySelector('strong')?.textContent).toBe('exam period');
    expect(container.querySelector('em')?.textContent).toBe('14 December');
    expect(container.querySelector('code')?.textContent).toBe('TVSZ 48. §');
    expect(container.querySelectorAll('p')).toHaveLength(1);
    expect(container.querySelectorAll('p br')).toHaveLength(1);
    expect(container.textContent).not.toContain('*');
  });

  it('renders headings inside the answer and bulleted and numbered lists', async () => {
    const container = await render('## Passzív félév\n\nLépések:\n1. Bejelentkezés\n2. Kérelem\n\n### Díjak\n- 4000 Ft\n- 4000 Ft/kérelem');
    expect(Array.from(container.querySelectorAll('h3, h4')).map(heading => [heading.tagName, heading.textContent])).toEqual([
      ['H3', 'Passzív félév'],
      ['H4', 'Díjak']
    ]);
    expect(Array.from(container.querySelectorAll('ol li')).map(item => item.textContent)).toEqual(['Bejelentkezés', 'Kérelem']);
    expect(Array.from(container.querySelectorAll('ul li')).map(item => item.textContent)).toEqual(['4000 Ft', '4000 Ft/kérelem']);
  });

  it('keeps an ordered list that starts later, and does not take a bold line for a list item', () => {
    expect(parseBlocks('3. third\n4. fourth')).toEqual([{ kind: 'list', ordered: true, start: 3, items: ['third', 'fourth'] }]);
    expect(parseBlocks('**4. Keretek**\ntext')).toEqual([{ kind: 'paragraph', lines: ['**4. Keretek**', 'text'] }]);
  });

  it('renders a table with chips in its cells, and holds back a table whose separator has not arrived while streaming', async () => {
    const container = await render('| Service | Fee |\n|---|---|\n| Passive semester | 4000 Ft [2] |');
    expect(Array.from(container.querySelectorAll('th')).map(cell => cell.textContent)).toEqual(['Service', 'Fee']);
    expect(container.querySelector('td button.cite')?.textContent).toBe('2');
    const pending = await render('Fees:\n\n| Service | Fee |', { streaming: true });
    expect(pending.textContent).toBe('Fees:');
    const partialRow = await render('| Service | Fee |\n|---|---|\n| Passive | 4000', { streaming: true });
    expect(partialRow.querySelectorAll('tbody td')).toHaveLength(2);
    expect(partialRow.textContent).not.toContain('|');
  });

  it('links http and https addresses in a new tab and refuses any other scheme', async () => {
    const container = await render('[The calendar](https://uni-obuda.hu/naptar) and [a trap](javascript:alert(1)) and [data](data:text/html,x)');
    const links = Array.from(container.querySelectorAll('a'));
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute('href')).toBe('https://uni-obuda.hu/naptar');
    expect(links[0]!.getAttribute('target')).toBe('_blank');
    expect(links[0]!.getAttribute('rel')).toBe('noopener noreferrer');
    expect(container.textContent).toContain('a trap');
    expect(container.innerHTML).not.toContain('javascript:');
    expect(safeHref('JavaScript:alert(1)')).toBeNull();
    expect(safeHref('http://example.org/a')).toBe('http://example.org/a');
  });

  it('shows raw HTML as text, never as markup', async () => {
    const container = await render('<script>alert(1)</script> and <b onclick="x">bold</b>\n- <img src=x onerror=alert(1)>');
    expect(container.querySelector('script, b, img')).toBeNull();
    expect(container.textContent).toContain('<script>alert(1)</script>');
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('keeps the citation chips inside bold text, list items and headings', async () => {
    const onCite = vi.fn();
    const container = await render('**Two passive terms [3]** are allowed.\n- The fee is 4000 Ft [2, 3]\n- From your record [Neptun]\n\n## Deadline [1]', { onCite });
    expect(container.querySelector('strong button.cite')?.textContent).toBe('3');
    expect(Array.from(container.querySelectorAll('li')[0]!.querySelectorAll('button.cite')).map(button => button.textContent)).toEqual(['2', '3']);
    expect(container.querySelector('li .cite-neptun')?.textContent).toBe('Neptun');
    expect(container.querySelector('h3 button.cite')?.getAttribute('aria-label')).toBe('Source 1: Document 1');
    await act(async () => container.querySelector<HTMLButtonElement>('strong button.cite')!.click());
    expect(onCite).toHaveBeenCalledWith(3);
  });

  it('shows no raw syntax while streaming: open bold, a half-written link and a half-written citation', async () => {
    const bold = await render('The fee is **4000 Ft', { streaming: true });
    expect(bold.querySelector('strong')?.textContent).toBe('4000 Ft');
    expect(bold.textContent).not.toContain('*');
    const link = await render('See [the calendar](https://uni', { streaming: true });
    expect(link.textContent).toBe('See the calendar');
    const citation = await render('Allowed [2', { streaming: true });
    expect(citation.textContent).toBe('Allowed ');
    // The same text once the stream is done is shown as written
    expect((await render('Allowed [2', { streaming: false })).textContent).toBe('Allowed [2');
  });
});
