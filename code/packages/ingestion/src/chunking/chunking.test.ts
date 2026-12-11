import { ChunkSchema, normalisedDocumentText, normaliseText, XLM_R_TOKENISER, type Block, type Chunk, type ChunkConfiguration, type ParsedDocument } from '@rag/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { chunkDocument, loadTokeniser, type Tokeniser } from './index.ts';

// A regulation-like document: numbered paragraphs, a list, a table and a long paragraph

const heading = (level: number, text: string, page: number | null): Block => ({ type: 'heading', level, text, page });
const paragraph = (text: string, page: number | null): Block => ({ type: 'paragraph', text, page });
const item = (text: string, page: number | null): Block => ({ type: 'list_item', text, page });

const HEADER = ['Tétel', 'Összeg', 'Határidő'];
const ROWS = Array.from({ length: 40 }, (_, i) => [`Vizsga ismétlése ${i + 1}. alkalommal a ${i + 1}. félévben`, `${(i + 1) * 1000} Ft`, `2026-10-${String((i % 28) + 1).padStart(2, '0')}`]);
const LONG = Array.from(
  { length: 60 },
  (_, i) => `A vizsgaidőszak ${i + 1}. hetében a hallgató legfeljebb három vizsgát tehet, és a vizsgára a Neptun rendszerben kell jelentkezni a megadott határidőig.`
).join(' ');

const blocks: Block[] = [
  heading(1, 'Tanulmányi és Vizsgaszabályzat', 1),
  heading(2, 'I. fejezet', 1),
  heading(3, '1. § A szabályzat hatálya', 1),
  paragraph('(1) A szabályzat hatálya kiterjed az egyetem valamennyi hallgatójára. (2) A szabályzat rendelkezéseit a 2026/27. tanévtől kell alkalmazni.', 1),
  item('a) a nappali munkarendű hallgatókra;', 1),
  item('b) a levelező munkarendű hallgatókra;', 1),
  item('c) a vendéghallgatókra.', 1),
  heading(3, '2. § A vizsgaidőszak', 2),
  paragraph(LONG, 2),
  heading(3, '3. § Díjak', 3),
  { type: 'table_header', cells: HEADER, page: 3 },
  ...ROWS.map((cells): Block => ({ type: 'table_row', cells, page: 3 })),
  heading(2, 'II. fejezet', 3),
  heading(3, '45. § Záró rendelkezések', 3),
  paragraph('Ez a szabályzat 2026. szeptember 1-jén lép hatályba. Az NSXSFAHBNF kódú tárgy követelményei a 2.1 pontban találhatók.', 3)
];
const document: ParsedDocument = { blocks, pageCount: 3, ocrPages: [], warnings: [] };
const docText = normalisedDocumentText(blocks);

const config = (name: string, strategy: ChunkConfiguration['strategy'], size: number, overlap: number): ChunkConfiguration => ({ name, strategy, size, overlap, tokeniser: XLM_R_TOKENISER });
const STRUCTURE = config('structure-512-64', 'structure', 512, 64);
const FIXED_256 = config('fixed-256-64', 'fixed', 256, 64);
const FIXED_384 = config('fixed-384-0', 'fixed', 384, 0);
const SEMANTIC = config('semantic-512', 'semantic', 512, 0);

const section = (chunk: Chunk) => chunk.headingPath[chunk.headingPath.length - 1];
const body = (chunk: Chunk) => docText.slice(chunk.bodyStart, chunk.bodyEnd);
// The text of a chunk without a carried table header
const bodyText = (chunk: Chunk) => (section(chunk) === '3. § Díjak' && chunk.text.startsWith(HEADER.join(' | ')) && !chunk.text.startsWith(`${HEADER.join(' | ')}\n${ROWS[0]!.join(' | ')}`) ? chunk.text.slice(chunk.text.indexOf('\n') + 1) : chunk.text);

function expectWellFormed(chunks: Chunk[], size: number) {
  expect(chunks.length).toBeGreaterThan(0);
  chunks.forEach((chunk, i) => {
    expect(ChunkSchema.parse(chunk)).toEqual(chunk);
    expect(chunk.index).toBe(i);
    expect(chunk.tokenCount).toBeLessThanOrEqual(size);
    expect(chunk.bodyStart).toBeLessThan(chunk.bodyEnd);
    expect(chunk.bodyEnd).toBeLessThanOrEqual(docText.length);
    // Offsets map back to the normalised text of the document version
    expect(body(chunk)).toBe(normaliseText(bodyText(chunk)));
  });
}

describe('chunkDocument', () => {
  let tokeniser: Tokeniser;
  const context = () => ({ tokeniser });
  beforeAll(async () => {
    tokeniser = await loadTokeniser();
  });

  describe('structure-aware', () => {
    let chunks: Chunk[];
    beforeAll(async () => {
      chunks = await chunkDocument(document, STRUCTURE, context());
    });

    it('keeps every chunk under the cap with offsets that map back to the text', () => {
      expectWellFormed(chunks, 512);
      expect(chunks.length).toBeGreaterThan(5);
    });

    it('never spans two heading paths and records section numbers and pages', () => {
      const first = chunks[0]!;
      expect(first.headingPath).toEqual(['Tanulmányi és Vizsgaszabályzat', 'I. fejezet', '1. § A szabályzat hatálya']);
      expect(first.sectionNumber).toBe('1. §');
      expect(first.page).toBe(1);
      expect(first.text).toBe(blocks.slice(3, 7).map(b => ('text' in b ? b.text : '')).join('\n'));
      for (const chunk of chunks) {
        if (section(chunk) === '2. § A vizsgaidőszak') {
          expect(chunk.page).toBe(2);
          expect(chunk.text).not.toContain('Ft');
        }
        if (section(chunk) === '3. § Díjak') expect(chunk.text).not.toContain('vizsgaidőszak');
      }
      const last = chunks[chunks.length - 1]!;
      expect(last.sectionNumber).toBe('45. §');
      expect(last.headingPath).toEqual(['Tanulmányi és Vizsgaszabályzat', 'II. fejezet', '45. § Záró rendelkezések']);
      expect(last.text).toContain('NSXSFAHBNF');
    });

    it('closes the long paragraph at sentence boundaries and starts the next chunk with an overlap of at most 64 tokens', () => {
      const long = chunks.filter(chunk => section(chunk) === '2. § A vizsgaidőszak');
      expect(long.length).toBeGreaterThanOrEqual(3);
      for (let i = 0; i < long.length; i++) {
        const chunk = long[i]!;
        if (i < long.length - 1) expect(chunk.text.endsWith('.')).toBe(true);
        if (i > 0) {
          const previous = long[i - 1]!;
          expect(chunk.bodyStart).toBeLessThan(previous.bodyEnd);
          expect(chunk.bodyStart).toBeGreaterThan(previous.bodyStart);
          // The overlap is the head of the chunk's own text (normalisation keeps the length here)
          const overlap = chunk.text.slice(0, previous.bodyEnd - chunk.bodyStart);
          expect(normaliseText(overlap)).toBe(docText.slice(chunk.bodyStart, previous.bodyEnd));
          const tokens = tokeniser.countTokens(overlap);
          expect(tokens).toBeGreaterThan(0);
          expect(tokens).toBeLessThanOrEqual(64);
          // The overlap starts at a word
          expect(overlap).toMatch(/^\S/);
          expect(docText[chunk.bodyStart - 1]).toBe(' ');
        }
      }
      // The union of the spans covers the whole paragraph
      const paragraphStart = docText.indexOf(normaliseText(LONG));
      expect(long[0]!.bodyStart).toBe(paragraphStart);
      expect(long[long.length - 1]!.bodyEnd).toBe(paragraphStart + normaliseText(LONG).length);
    });

    it('keeps table rows whole and carries the header row into the continuation chunks', () => {
      const table = chunks.filter(chunk => section(chunk) === '3. § Díjak');
      expect(table.length).toBeGreaterThanOrEqual(2);
      const rows = new Set(ROWS.map(cells => cells.join(' | ')));
      const headerLine = HEADER.join(' | ');
      table.forEach((chunk, i) => {
        const lines = chunk.text.split('\n');
        expect(lines[0]).toBe(headerLine);
        for (const line of lines.slice(1)) expect(rows.has(line)).toBe(true);
        if (i > 0) {
          // The carried header is in the text but the body span starts at the first row
          expect(body(chunk).startsWith(normaliseText(lines[1]!))).toBe(true);
          expect(chunk.bodyStart).toBeGreaterThanOrEqual(table[i - 1]!.bodyEnd);
        }
      });
      expect(table.flatMap(chunk => chunk.text.split('\n').slice(1))).toEqual([...rows]);
      // The first table chunk holds the header as body, so its span starts at the header
      expect(body(table[0]!).startsWith(normaliseText(headerLine))).toBe(true);
    });

    it('falls back to fixed-size chunking for a document without headings', async () => {
      const flat: ParsedDocument = { ...document, blocks: blocks.filter(block => block.type !== 'heading') };
      const structure = await chunkDocument(flat, STRUCTURE, context());
      const fixed = await chunkDocument(flat, config('fixed-512-64', 'fixed', 512, 64), context());
      expect(structure).toEqual(fixed);
      expect(structure.every(chunk => chunk.headingPath.length === 0 && chunk.sectionNumber === null)).toBe(true);
    });
  });

  describe('fixed-size', () => {
    it('cuts at token positions, inside sentences, with the configured overlap', async () => {
      const chunks = await chunkDocument(document, FIXED_256, context());
      expectWellFormed(chunks, 256);
      expect(chunks.length).toBeGreaterThan(8);
      expect(chunks.some(chunk => !/[.;]$/.test(chunk.text))).toBe(true);
      expect(chunks[0]!.bodyStart).toBe(0);
      expect(chunks[chunks.length - 1]!.bodyEnd).toBe(docText.length);
      for (let i = 1; i < chunks.length; i++) {
        const previous = chunks[i - 1]!;
        const chunk = chunks[i]!;
        expect(chunk.bodyStart).toBeLessThan(previous.bodyEnd);
        const overlap = chunk.text.slice(0, previous.bodyEnd - chunk.bodyStart);
        expect(normaliseText(overlap)).toBe(docText.slice(chunk.bodyStart, previous.bodyEnd));
        const tokens = tokeniser.countTokens(overlap);
        expect(tokens).toBeGreaterThan(0);
        expect(tokens).toBeLessThanOrEqual(64);
      }
      // The heading path in force at the first token, including the heading text itself
      expect(chunks[0]!.headingPath).toEqual(['Tanulmányi és Vizsgaszabályzat']);
      expect(chunks.some(chunk => chunk.sectionNumber === '3. §')).toBe(true);
    });

    it('is contiguous without overlap and tighter with a smaller cap', async () => {
      const chunks = await chunkDocument(document, FIXED_384, context());
      expectWellFormed(chunks, 384);
      for (let i = 1; i < chunks.length; i++) expect(chunks[i]!.bodyStart).toBeGreaterThan(chunks[i - 1]!.bodyEnd);
      const total = chunks.reduce((sum, chunk) => sum + chunk.bodyEnd - chunk.bodyStart, 0);
      expect(total).toBeGreaterThan(docText.length * 0.95);
      const small = await chunkDocument(document, config('fixed-128-0', 'fixed', 128, 0), context());
      expect(small.length).toBeGreaterThan(chunks.length);
    });
  });

  describe('semantic', () => {
    const topics = [
      ...Array.from({ length: 7 }, (_, i) => `A vizsga ${i + 1}. alkalommal a vizsgaidőszakban tehető le.`),
      ...Array.from({ length: 7 }, (_, i) => `A térítési díj ${i + 1}. részlete október ${i + 1}-én esedékes.`),
      ...Array.from({ length: 7 }, (_, i) => `A vizsgára a ${i + 1}. héten a Neptunban kell jelentkezni.`)
    ];
    const small: ParsedDocument = {
      blocks: [heading(1, 'Szabályzat', null), heading(2, '4. § Vizsgák és díjak', null), paragraph(topics.join(' '), null), heading(2, '5. § Egyéb', null), paragraph('Egyéb rendelkezés.', null)],
      pageCount: null,
      ocrPages: [],
      warnings: []
    };
    // A fake embedder: one direction per topic word
    const embedSentences = async (sentences: string[]) => sentences.map(s => (/díj/u.test(s) ? [0, 1] : [1, 0]));

    it('draws boundaries where consecutive sentence embeddings diverge, never across headings', async () => {
      const chunks = await chunkDocument(small, SEMANTIC, { tokeniser, embedSentences });
      // Sentences end with a letter and a stop; ordinals ("1. alkalommal") do not split
      expect(chunks.map(chunk => chunk.text.split(/(?<=\p{L}\.) /u).length)).toEqual([7, 7, 7, 1]);
      expect(chunks[0]!.text.startsWith('A vizsga 1.')).toBe(true);
      expect(chunks[1]!.text.startsWith('A térítési díj 1.')).toBe(true);
      expect(chunks[2]!.text.startsWith('A vizsgára a 1.')).toBe(true);
      expect(chunks[3]!.text).toBe('Egyéb rendelkezés.');
      expect(chunks.map(chunk => chunk.sectionNumber)).toEqual(['4. §', '4. §', '4. §', '5. §']);
      const text = normalisedDocumentText(small.blocks);
      for (const chunk of chunks) expect(text.slice(chunk.bodyStart, chunk.bodyEnd)).toBe(normaliseText(chunk.text));
    });

    it('splits a group that exceeds the cap at its largest inner distance and keeps the cap', async () => {
      const chunks = await chunkDocument(small, config('semantic-96', 'semantic', 96, 0), { tokeniser, embedSentences });
      expect(chunks.every(chunk => chunk.tokenCount <= 96)).toBe(true);
      expect(chunks.length).toBeGreaterThan(4);
      const sentences = chunks.flatMap(chunk => chunk.text.split(/(?<=\p{L}\.) /u));
      expect(sentences).toEqual([...topics, 'Egyéb rendelkezés.']);
    });

    it('needs an embedder', async () => {
      await expect(chunkDocument(small, SEMANTIC, context())).rejects.toThrow(/embedSentences/);
    });
  });

  it('refuses a configuration pinned to another tokeniser and an empty document gives no chunks', async () => {
    await expect(chunkDocument(document, { ...STRUCTURE, tokeniser: 'other/model@0000000000000000000000000000000000000000' }, context())).rejects.toThrow(/pins tokeniser/);
    expect(await chunkDocument({ blocks: [], pageCount: null, ocrPages: [], warnings: [] }, STRUCTURE, context())).toEqual([]);
  });
});
