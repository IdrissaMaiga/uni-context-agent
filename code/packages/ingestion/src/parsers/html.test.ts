import { describe, expect, it } from 'vitest';
import { parseHtml } from './html.ts';

const longText = 'The application must be submitted through the Neptun system before the end of the registration week. '.repeat(3);

describe('parseHtml', () => {
  it('keeps the main content and drops navigation, footer and cookie banners', () => {
    const html = `<!doctype html><html><head><title>Deadlines</title><style>p{}</style></head><body>
      <header><a href="/">Home</a><ul><li>Menu item</li></ul></header>
      <nav><ul><li>Faculty</li><li>Students</li></ul></nav>
      <div id="cookie-consent">We use cookies. <button>Accept</button></div>
      <main>
        <h1>Deadlines</h1>
        <p>${longText}</p>
        <script>track()</script>
      </main>
      <aside>Related links</aside>
      <footer>© Óbuda University</footer>
    </body></html>`;

    const parsed = parseHtml(html);

    expect(parsed.pageCount).toBeNull();
    expect(parsed.blocks).toEqual([
      { type: 'heading', level: 1, text: 'Deadlines', page: null },
      { type: 'paragraph', text: longText.trim(), page: null }
    ]);
  });

  it('maps h1 to h4 to levels and caps deeper headings at 4', () => {
    const parsed = parseHtml('<h1>A</h1><h2>B</h2><h3>C</h3><h4>D</h4><h5>E</h5>', { fragment: true });
    expect(parsed.blocks.map(b => ('level' in b ? b.level : null))).toEqual([1, 2, 3, 4, 4]);
  });

  it('emits list items, nested lists in order, without repeating nested text', () => {
    const parsed = parseHtml('<ul><li>First <b>item</b><ol><li>Nested one</li><li>Nested two</li></ol></li><li>Second</li></ul>', { fragment: true });
    expect(parsed.blocks).toEqual([
      { type: 'list_item', text: 'First item', page: null },
      { type: 'list_item', text: 'Nested one', page: null },
      { type: 'list_item', text: 'Nested two', page: null },
      { type: 'list_item', text: 'Second', page: null }
    ]);
  });

  it('emits table header and rows, and reads one-column layout tables as content', () => {
    const parsed = parseHtml(`
      <table><thead><tr><th>Subject</th><th>Credits</th></tr></thead>
        <tbody><tr><td>Mathematics I</td><td>6</td></tr><tr><td></td><td></td></tr><tr><td>Physics</td><td>4</td></tr></tbody></table>
      <table><tr><td><h2>Layout heading</h2><p>Layout text</p></td></tr></table>`, { fragment: true });
    expect(parsed.blocks).toEqual([
      { type: 'table_header', cells: ['Subject', 'Credits'], page: null },
      { type: 'table_row', cells: ['Mathematics I', '6'], page: null },
      { type: 'table_row', cells: ['Physics', '4'], page: null },
      { type: 'heading', level: 2, text: 'Layout heading', page: null },
      { type: 'paragraph', text: 'Layout text', page: null }
    ]);
  });

  it('treats loose text in containers as paragraphs and keeps inline text together', () => {
    const parsed = parseHtml('<div>Opening hours: <strong>9:00</strong>–<em>12:00</em><br>Room BA.1.32<div>Inner block</div>Tail text</div>', { fragment: true });
    expect(parsed.blocks).toEqual([
      { type: 'paragraph', text: 'Opening hours: 9:00–12:00 Room BA.1.32', page: null },
      { type: 'paragraph', text: 'Inner block', page: null },
      { type: 'paragraph', text: 'Tail text', page: null }
    ]);
  });

  it('keeps a space at line breaks and between paragraphs inside one cell or heading', () => {
    const parsed = parseHtml(
      '<h2>Neumann János<br>Informatikai Kar</h2><table><tr><td><p>NEUMANN JÁNOS</p><p>INFORMATIKAI KAR</p></td><td>Hallgató neve:<br/>Gipsz Jakab</td></tr></table>',
      { fragment: true });
    expect(parsed.blocks).toEqual([
      { type: 'heading', level: 2, text: 'Neumann János Informatikai Kar', page: null },
      { type: 'table_row', cells: ['NEUMANN JÁNOS INFORMATIKAI KAR', 'Hallgató neve: Gipsz Jakab'], page: null }
    ]);
  });

  it('keeps content inside a page-wide form and drops only the form controls', () => {
    const html = `<body><form id="aspnetForm" action="/"><input type="hidden" value="x"><main><h1>Kari hirdetmények</h1><p>${longText}</p><button>Keresés</button></main></form></body>`;
    expect(parseHtml(html).blocks).toEqual([
      { type: 'heading', level: 1, text: 'Kari hirdetmények', page: null },
      { type: 'paragraph', text: longText.trim(), page: null }
    ]);
  });

  it('keeps a header that carries the page heading', () => {
    const html = `<body><article><header><h1>Exam registration</h1></header><p>${longText}</p></article></body>`;
    expect(parseHtml(html).blocks[0]).toEqual({ type: 'heading', level: 1, text: 'Exam registration', page: null });
  });
});
