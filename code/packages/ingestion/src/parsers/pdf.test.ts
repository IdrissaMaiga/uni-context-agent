import { describe, expect, it, vi } from 'vitest';
import { ParsedDocumentSchema } from '@rag/shared';
import type { OcrAdapter } from '@rag/models';
import { parsePdf } from './pdf.ts';
import { makePdf } from './__fixtures__/make-pdf.ts';

describe('parsePdf', () => {
  it('detects headings by font size and rebuilds paragraphs from lines', async () => {
    const pdf = makePdf([[
      { text: 'Study and Examination Regulations', size: 20, y: 780 },
      { text: 'General provisions', size: 14, y: 740 },
      { text: 'These regulations apply to every student of the', y: 715 },
      { text: 'faculty enrolled in a bachelor programme.', y: 701 },
      { text: 'A second paragraph starts after a blank line.', y: 670 },
      { text: '12', y: 40, x: 290 }
    ]]);

    const parsed = await parsePdf(pdf);

    expect(ParsedDocumentSchema.parse(parsed)).toEqual(parsed);
    expect(parsed.pageCount).toBe(1);
    expect(parsed.blocks).toEqual([
      { type: 'heading', level: 1, text: 'Study and Examination Regulations', page: 1 },
      { type: 'heading', level: 2, text: 'General provisions', page: 1 },
      { type: 'paragraph', text: 'These regulations apply to every student of the faculty enrolled in a bachelor programme.', page: 1 },
      { type: 'paragraph', text: 'A second paragraph starts after a blank line.', page: 1 }
    ]);
  });

  it('joins hyphenated line breaks but keeps hyphens before capitals', async () => {
    const pdf = makePdf([[
      { text: 'A hallga-', y: 700 },
      { text: 'tó köteles a Neptun-', y: 686 },
      { text: 'Rendszert használni.', y: 672 }
    ]]);
    const parsed = await parsePdf(pdf);
    expect(parsed.blocks).toEqual([
      { type: 'paragraph', text: 'A hallgató köteles a Neptun- Rendszert használni.', page: 1 }
    ]);
  });

  it('recognises numbered headings at body size', async () => {
    const pdf = makePdf([[
      { text: 'II. FEJEZET', y: 760 },
      { text: '45. §', y: 730 },
      { text: '(1) A hallgató a vizsgára a Neptunban jelentkezik.', y: 710 },
      { text: '(2) A jelentkezés a vizsga napján zárul.', y: 696 },
      { text: '2.1 Scope of the rules', y: 660 },
      { text: 'Chapter 3', y: 630 }
    ]]);
    const parsed = await parsePdf(pdf);
    expect(parsed.blocks.map(b => [b.type, 'level' in b ? b.level : null, 'text' in b ? b.text : null])).toEqual([
      ['heading', 1, 'II. FEJEZET'],
      ['heading', 3, '45. §'],
      ['paragraph', null, '(1) A hallgató a vizsgára a Neptunban jelentkezik.'],
      ['paragraph', null, '(2) A jelentkezés a vizsga napján zárul.'],
      ['heading', 2, '2.1 Scope of the rules'],
      ['heading', 1, 'Chapter 3']
    ]);
  });

  it('emits list items, with wrapped lines added to the item', async () => {
    const pdf = makePdf([[
      { text: 'Required documents:', y: 720 },
      { text: '• the signed application form', y: 700 },
      { text: 'a) a copy of the transcript, which must be', y: 686 },
      { text: 'certified by the faculty', y: 672, x: 84 }
    ]]);
    const parsed = await parsePdf(pdf);
    expect(parsed.blocks).toEqual([
      { type: 'paragraph', text: 'Required documents:', page: 1 },
      { type: 'list_item', text: 'the signed application form', page: 1 },
      { type: 'list_item', text: 'a) a copy of the transcript, which must be certified by the faculty', page: 1 }
    ]);
  });

  it('starts a new paragraph at a first-line indent after a finished sentence', async () => {
    const pdf = makePdf([[
      { text: 'The first paragraph ends here.', y: 700 },
      { text: 'The second paragraph is indented and', y: 686, x: 90 },
      { text: 'continues on this line.', y: 672 }
    ]]);
    const parsed = await parsePdf(pdf);
    expect(parsed.blocks).toEqual([
      { type: 'paragraph', text: 'The first paragraph ends here.', page: 1 },
      { type: 'paragraph', text: 'The second paragraph is indented and continues on this line.', page: 1 }
    ]);
  });

  it('keeps page numbers on blocks and continues an unfinished sentence across pages', async () => {
    const pdf = makePdf([
      [{ text: 'Introduction', size: 16, y: 780 }, { text: 'The deadline for the application is', y: 100 }, { text: '1', y: 40 }],
      [{ text: 'the last working day of September.', y: 780 }, { text: 'Next paragraph on page two.', y: 740 }, { text: '2', y: 40 }]
    ]);
    const parsed = await parsePdf(pdf);
    expect(parsed.pageCount).toBe(2);
    expect(parsed.blocks).toEqual([
      { type: 'heading', level: 1, text: 'Introduction', page: 1 },
      { type: 'paragraph', text: 'The deadline for the application is the last working day of September.', page: 1 },
      { type: 'paragraph', text: 'Next paragraph on page two.', page: 2 }
    ]);
  });

  it('reports a page without a text layer when no OCR adapter is given', async () => {
    const pdf = makePdf([[{ text: 'A page with enough text to count as text.', y: 700 }], []]);
    const parsed = await parsePdf(pdf);
    expect(parsed.ocrPages).toEqual([]);
    expect(parsed.warnings).toEqual(['pdf: page 2 has no text in its body and no OCR adapter was given']);
  });

  it('sends only pages without a text layer to OCR, as PNG images, and keeps their page numbers', async () => {
    const pdf = makePdf([
      [{ text: 'Typed page with a real text layer on it.', y: 700 }],
      [],
      [{ text: 'Another typed page with plenty of text.', y: 700 }]
    ]);
    const transcribePage = vi.fn<OcrAdapter['transcribePage']>(async () =>
      '# Scanned notice\n\nThe office is closed\non Friday.\n\n- room A\n- room B\n\n| Day | Hours |\n| --- | --- |\n| Mon | 9-12 |');

    const parsed = await parsePdf(pdf, { ocr: { transcribePage } });

    expect(transcribePage).toHaveBeenCalledTimes(1);
    const [image, context] = transcribePage.mock.calls[0]!;
    expect(context).toEqual({ pageNumber: 2 });
    expect(Buffer.from(image.subarray(0, 8)).toString('latin1')).toBe('\x89PNG\r\n\x1a\n');
    expect(parsed.ocrPages).toEqual([2]);
    expect(parsed.blocks).toEqual([
      { type: 'paragraph', text: 'Typed page with a real text layer on it.', page: 1 },
      { type: 'heading', level: 1, text: 'Scanned notice', page: 2 },
      { type: 'paragraph', text: 'The office is closed on Friday.', page: 2 },
      { type: 'list_item', text: 'room A', page: 2 },
      { type: 'list_item', text: 'room B', page: 2 },
      { type: 'table_header', cells: ['Day', 'Hours'], page: 2 },
      { type: 'table_row', cells: ['Mon', '9-12'], page: 2 },
      { type: 'paragraph', text: 'Another typed page with plenty of text.', page: 3 }
    ]);
  });

  it('reads the layout of a Hungarian regulation: capitals, centred titles, split sections, definition lists', async () => {
    const body = 'A szabályzat hatálya kiterjed az Egyetem minden hallgatójára és oktatójára.';
    const pdf = makePdf([[
      { text: 'MÁSODIK RÉSZ', x: 260, y: 780 },
      { text: 'A szabályzat hatálya', x: 206, y: 760 },
      { text: '1. § (1) Jelen szabályzat hatálya kiterjed:', y: 740 },
      { text: 'a) az Egyetemmel hallgatói jogviszonyban álló hallgatókra,', y: 726 },
      { text: body, y: 700 },
      { text: '2. § E szabályzat alkalmazásában:', y: 670 },
      { text: 'a. duális képzés: gyakorlatorientált képzés,', y: 656 },
      { text: '5. hallgatói jogviszony: a beiratkozással jön létre,', y: 642 },
      { text: 'A 45. §-a szerint a kérelmet írásban kell benyújtani a karon.', y: 620 }
    ]]);

    const parsed = await parsePdf(pdf);

    expect(parsed.blocks.map(b => [b.type, 'level' in b ? b.level : null, 'text' in b ? b.text : null])).toEqual([
      ['heading', 1, 'MÁSODIK RÉSZ'],
      ['heading', 2, 'A szabályzat hatálya'],
      ['heading', 3, '1. §'],
      ['paragraph', null, '(1) Jelen szabályzat hatálya kiterjed:'],
      ['list_item', null, 'a) az Egyetemmel hallgatói jogviszonyban álló hallgatókra,'],
      ['paragraph', null, body],
      ['heading', 3, '2. §'],
      ['paragraph', null, 'E szabályzat alkalmazásában:'],
      ['list_item', null, 'a. duális képzés: gyakorlatorientált képzés,'],
      ['list_item', null, '5. hallgatói jogviszony: a beiratkozással jön létre,'],
      ['paragraph', null, 'A 45. §-a szerint a kérelmet írásban kell benyújtani a karon.']
    ]);
  });

  it('removes running headers and table-of-contents lines', async () => {
    const page = (n: number) => [
      { text: `Tanulmányi és vizsgaszabályzat, ${n}. oldal`, y: 800 },
      { text: `Ez a(z) ${n}. oldal saját szövege, elég hosszú ahhoz, hogy számítson.`, y: 600 }
    ];
    const pdf = makePdf([
      [{ text: 'Tartalomjegyzék', size: 16, y: 780 }, { text: 'Általános rendelkezések ........................ 5', y: 700 }, { text: 'Záró rendelkezések . . . . . . . . 64', y: 686 }],
      page(2), page(3), page(4)
    ]);

    const parsed = await parsePdf(pdf);
    const texts = parsed.blocks.map(b => ('text' in b ? b.text : ''));

    expect(texts).toEqual([
      'Tartalomjegyzék',
      'Ez a(z) 2. oldal saját szövege, elég hosszú ahhoz, hogy számítson.',
      'Ez a(z) 3. oldal saját szövege, elég hosszú ahhoz, hogy számítson.',
      'Ez a(z) 4. oldal saját szövege, elég hosszú ahhoz, hogy számítson.'
    ]);
  });

  it('sends a scanned page to OCR even when it carries a typed running header', async () => {
    const pdf = makePdf([
      [{ text: 'Óbudai Egyetem Neumann János Informatikai Kar hirdetmény', y: 815 }],
      [{ text: 'Typed page body with a real text layer on it.', y: 600 }]
    ]);
    const transcribePage = vi.fn<OcrAdapter['transcribePage']>(async () => 'Scanned body text.');
    const parsed = await parsePdf(pdf, { ocr: { transcribePage } });
    expect(parsed.ocrPages).toEqual([1]);
    expect(parsed.blocks[0]).toEqual({ type: 'paragraph', text: 'Scanned body text.', page: 1 });
  });

  it('does not send a contents page to OCR although all its lines are dropped', async () => {
    const pdf = makePdf([[
      { text: 'Általános rendelkezések ........................ 5', y: 700 },
      { text: 'Záró rendelkezések ........................ 64', y: 686 }
    ]]);
    const transcribePage = vi.fn<OcrAdapter['transcribePage']>(async () => 'should not be called');
    const parsed = await parsePdf(pdf, { ocr: { transcribePage } });
    expect(transcribePage).not.toHaveBeenCalled();
    expect(parsed.blocks).toEqual([]);
    expect(parsed.warnings).toEqual([]);
  });

  it('reads a table, splitting stacked sub-rows into records with the first column repeated', async () => {
    const pdf = makePdf([[
      { text: 'Képzés', x: 72, y: 700 }, { text: 'Tanterv', x: 250, y: 700 }, { text: 'Tantárgy', x: 330, y: 700 }, { text: 'Félév', x: 450, y: 700 },
      { text: 'Szakdolgozat I.', x: 330, y: 680 }, { text: '6. félév', x: 450, y: 680 },
      { text: 'Mérnökinformatikus BSc', x: 72, y: 670 }, { text: 'C-E', x: 250, y: 670 },
      { text: 'Szakdolgozat II.', x: 330, y: 660 }, { text: '7. félév', x: 450, y: 660 },
      { text: 'Adattudomány MSc', x: 72, y: 640 }, { text: 'F', x: 250, y: 640 }, { text: 'Diplomamunka', x: 330, y: 640 }, { text: '4. félév', x: 450, y: 640 },
      { text: 'A táblázat után folyó szöveg következik, amely már nem része a táblázatnak.', y: 600 }
    ]]);

    const parsed = await parsePdf(pdf);

    expect(parsed.blocks).toEqual([
      { type: 'table_header', cells: ['Képzés', 'Tanterv', 'Tantárgy', 'Félév'], page: 1 },
      { type: 'table_row', cells: ['Mérnökinformatikus BSc', 'C-E', 'Szakdolgozat I.', '6. félév'], page: 1 },
      { type: 'table_row', cells: ['Mérnökinformatikus BSc', 'C-E', 'Szakdolgozat II.', '7. félév'], page: 1 },
      { type: 'table_row', cells: ['Adattudomány MSc', 'F', 'Diplomamunka', '4. félév'], page: 1 },
      { type: 'paragraph', text: 'A táblázat után folyó szöveg következik, amely már nem része a táblázatnak.', page: 1 }
    ]);
  });

  // Layout of the university's published timetables: weekday headings, time slots down the left,
  // every lesson a drawn box under its day spanning its slots
  it('reads a week-grid timetable by position: one record per lesson with day, start and end', async () => {
    const pdf = makePdf([[
      { text: 'Mérnökinformatikus BSc, nappali tagozat I. évfolyam', size: 16, x: 72, y: 760 },
      { text: 'Kedd', size: 14, x: 140, y: 700 }, { text: 'Szerda', size: 14, x: 290, y: 700 }, { text: 'Csütörtök', size: 14, x: 430, y: 700 },
      { text: '8:00 - 8:45', size: 6, x: 30, y: 660 },
      { text: '8:55 - 9:40', size: 6, x: 30, y: 620 },
      { text: '9:50 - 10:35', size: 6, x: 30, y: 580 },
      { text: 'Matematika I', size: 9, x: 110, y: 650 }, { text: 'BA.1.32', size: 8, x: 110, y: 610 },
      { text: 'Fizika', size: 9, x: 260, y: 585 }, { text: 'F.09', size: 8, x: 330, y: 575 }
    ]], [[
      { x0: 100, y0: 600, x1: 220, y1: 680 },
      { x0: 250, y0: 570, x1: 370, y1: 600 }
    ]]);

    const parsed = await parsePdf(pdf);

    expect(parsed.blocks).toEqual([
      { type: 'paragraph', text: 'Mérnökinformatikus BSc, nappali tagozat I. évfolyam', page: 1 },
      { type: 'table_header', cells: ['Nap', 'Kezdés', 'Vége', 'Tartalom'], page: 1 },
      { type: 'table_row', cells: ['Kedd', '8:00', '9:40', 'Matematika I BA.1.32'], page: 1 },
      { type: 'table_row', cells: ['Szerda', '9:50', '10:35', 'Fizika F.09'], page: 1 }
    ]);
  });

  // Word and LibreOffice draw every cell border as a thin rectangle
  it('reads a table with drawn borders, repeating a cell merged down on each of its rows', async () => {
    const rule = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });
    const pdf = makePdf([[
      { text: 'Képzés', size: 10, x: 80, y: 706 }, { text: 'Tantárgy', size: 10, x: 208, y: 706 }, { text: 'Leadás', size: 10, x: 338, y: 706 },
      { text: 'BSc', size: 10, x: 80, y: 686 }, { text: 'Szakdolgozat I.', size: 10, x: 208, y: 686 },
      { text: 'május 15.', size: 10, x: 338, y: 676 },
      { text: 'MSc', size: 10, x: 80, y: 666 }, { text: 'Diplomamunka I.', size: 10, x: 208, y: 666 },
      { text: 'A táblázat alatti szöveg.', size: 10, x: 72, y: 620 }
    ]], [[
      rule(72, 719.75, 460, 720.25), rule(72, 699.75, 460, 700.25),
      // The border between the two rows stops before the last column, which is merged down
      rule(72, 679.75, 330, 680.25),
      rule(72, 659.75, 460, 660.25),
      rule(71.75, 660, 72.25, 720), rule(199.75, 660, 200.25, 720), rule(329.75, 660, 330.25, 720), rule(459.75, 660, 460.25, 720)
    ]]);

    const parsed = await parsePdf(pdf);

    expect(parsed.blocks).toEqual([
      { type: 'table_header', cells: ['Képzés', 'Tantárgy', 'Leadás'], page: 1 },
      { type: 'table_row', cells: ['BSc', 'Szakdolgozat I.', 'május 15.'], page: 1 },
      { type: 'table_row', cells: ['MSc', 'Diplomamunka I.', 'május 15.'], page: 1 },
      { type: 'paragraph', text: 'A táblázat alatti szöveg.', page: 1 }
    ]);
  });

  it('does not take rotated margin text or a run-in numbered line for a heading', async () => {
    const pdf = makePdf([[
      { text: 'arXiv:2405.07437v2 [cs.CL] 3 Jul 2024', size: 20, x: 30, y: 300, rotated: true },
      { text: '1. Challenge of Evaluation: This is the first work that', y: 700 },
      { text: 'summarizes and classifies the challenges.', y: 686 }
    ]]);
    const parsed = await parsePdf(pdf);
    expect(parsed.blocks.map(b => b.type)).not.toContain('heading');
    expect(parsed.blocks).toContainEqual({ type: 'paragraph', text: '1. Challenge of Evaluation: This is the first work that summarizes and classifies the challenges.', page: 1 });
  });

  it('removes running heads that alternate between even and odd pages', async () => {
    const pages = [1, 2, 3, 4, 5, 6].map(n => [
      { text: n % 2 === 0 ? `${n} Hao Yu, Aoran Gan, Kai Zhang` : `Evaluation of RAG: A Survey ${n}`, size: 9, y: 740 },
      { text: `Body text of page ${n}, long enough to be counted as the body of the page.`, y: 500 }
    ]);
    const parsed = await parsePdf(makePdf(pages));
    expect(parsed.blocks.map(b => ('text' in b ? b.text : '')).filter(t => /Hao Yu|A Survey/.test(t))).toEqual([]);
    expect(parsed.blocks).toHaveLength(6);
  });

  it('takes paragraph breaks from the document\'s own line spacing', async () => {
    // Lines 12 pt apart; paragraphs separated by 17 pt, under the fixed 1.8 × size of old
    const lines: Array<{ text: string; size: number; y: number }> = [];
    let y = 760;
    for (let p = 1; p <= 4; p++) {
      for (let l = 1; l <= 4; l++) {
        lines.push({ text: l === 4 ? `Paragraph ${p} ends here.` : `Paragraph ${p} line ${l} continues`, size: 10, y });
        y -= 12;
      }
      y -= 5;
    }
    const parsed = await parsePdf(makePdf([lines]));
    expect(parsed.blocks.map(b => b.type)).toEqual(['paragraph', 'paragraph', 'paragraph', 'paragraph']);
    expect(parsed.blocks[0]).toEqual({ type: 'paragraph', text: 'Paragraph 1 line 1 continues Paragraph 1 line 2 continues Paragraph 1 line 3 continues Paragraph 1 ends here.', page: 1 });
  });

  it('drops a contents page set as columns without dot leaders', async () => {
    const pdf = makePdf([[
      { text: '2', x: 72, y: 700 }, { text: 'Development of the Basic Model', x: 100, y: 700 }, { text: '336', x: 500, y: 700 },
      { text: '2.1', x: 72, y: 686 }, { text: 'Information Needs and Queries', x: 100, y: 686 }, { text: '336', x: 500, y: 686 },
      { text: '2.2', x: 72, y: 672 }, { text: 'Binary Relevance', x: 100, y: 672 }, { text: '337', x: 500, y: 672 },
      { text: '3', x: 72, y: 658 }, { text: 'Derived Models', x: 100, y: 658 }, { text: '340', x: 500, y: 658 }
    ]]);
    const parsed = await parsePdf(pdf);
    expect(parsed.blocks).toEqual([]);
  });

  it('keeps tab-indented lists and short label and value pairs out of tables', async () => {
    const pdf = makePdf([[
      { text: '•', x: 72, y: 700 }, { text: 'a hallgató a feladatlapot a hetedik hét végéig leadja,', x: 90, y: 700 },
      { text: '•', x: 72, y: 686 }, { text: 'a konzulens a feladatlapot jóváhagyja és aláírja,', x: 90, y: 686 },
      { text: '•', x: 72, y: 672 }, { text: 'a Diplomáztatási Csoport a feladatlapot nyilvántartja.', x: 90, y: 672 },
      { text: 'Határidő:', x: 72, y: 640 }, { text: 'május 15.', x: 160, y: 640 },
      { text: 'Felelős:', x: 72, y: 626 }, { text: 'hallgató', x: 160, y: 626 }
    ]]);

    const parsed = await parsePdf(pdf);

    expect(parsed.blocks.map(b => b.type)).not.toContain('table_row');
    expect(parsed.blocks.slice(0, 3)).toEqual([
      { type: 'list_item', text: 'a hallgató a feladatlapot a hetedik hét végéig leadja,', page: 1 },
      { type: 'list_item', text: 'a konzulens a feladatlapot jóváhagyja és aláírja,', page: 1 },
      { type: 'list_item', text: 'a Diplomáztatási Csoport a feladatlapot nyilvántartja.', page: 1 }
    ]);
  });

  it('does not modify the caller\'s buffer', async () => {
    const pdf = makePdf([[{ text: 'Buffer ownership check.', y: 700 }]]);
    const copy = new Uint8Array(pdf);
    await parsePdf(pdf);
    expect(pdf.byteLength).toBe(copy.byteLength);
    expect(Buffer.from(pdf).equals(Buffer.from(copy))).toBe(true);
  });
});
