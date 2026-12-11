import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFPageProxy, TextContent, TextItem } from 'pdfjs-dist/types/src/display/api.js';
import { tidyText, type Block, type ParsedDocument } from '@rag/shared';
import type { OcrAdapter } from '@rag/models';
import { markdownToBlocks, TOC_LINE } from './markdown.ts';
import { COLUMN_GAP, detectTables, type Segment, type TableGroup } from './pdf-tables.ts';
import { detectTimetable } from './pdf-timetable.ts';
import { latticeTables } from './pdf-lattice.ts';
import { drawnBoxes, toPieces } from './pdf-graphics.ts';

// PDF parser (architecture.md, Section 5.2): text with page numbers; headings from font size,
// capitals, centred short lines and numbering ("45. §", "2.1"); paragraphs rebuilt from lines with
// hyphenated breaks joined; running headers, page numbers and contents lines removed.
// Tables come from three readers: drawn borders (pdf-lattice.ts), week-grid timetables
// (pdf-timetable.ts) and text aligned in columns (pdf-tables.ts), tried in that order.
// Pages without a text layer in their body go to the OCR adapter when one is given.

// Data files that pdf.js loads on demand. In Node it must be told where they are: without the
// WebAssembly decoders, JBIG2 and JPEG 2000 images (the usual compression of scanned pages) render
// blank and OCR sees an empty page; without the CMaps, text in CID-keyed fonts cannot be extracted.
// pdf.js wants each folder with forward slashes and a trailing slash, on Windows too.
const PDFJS_ROOT = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')).replaceAll('\\', '/');
const PDFJS_DATA = {
  wasmUrl: `${PDFJS_ROOT}/wasm/`,
  cMapUrl: `${PDFJS_ROOT}/cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${PDFJS_ROOT}/standard_fonts/`,
  iccUrl: `${PDFJS_ROOT}/iccs/`
};

export interface PdfParseOptions {
  ocr?: OcrAdapter;
  // A page with fewer non-space characters than this is treated as scanned
  minTextChars?: number;
  // Render scale for OCR images (1 = 72 dpi)
  renderScale?: number;
}

interface Line {
  text: string;
  size: number;
  x: number;
  // Right edge of the line
  end: number;
  y: number;
  // Baseline height as a share of the page height (0 = bottom, 1 = top)
  relY: number;
  page: number;
  // Pieces of the line separated by column-sized gaps; more than one suggests a table row
  segments: Segment[];
  // Set in a rotated direction, such as an arXiv stamp in the margin: never a heading
  rotated: boolean;
}

type LineKind =
  | { kind: 'heading'; level: number; splitAt?: number }
  | { kind: 'list_item' }
  | { kind: 'paragraph_start' }
  | { kind: 'body' };

const PAGE_NUMBER = /^(?:\d{1,4}|[-–]\s*\d{1,4}\s*[-–]|\d{1,4}\s*\/\s*\d{1,4}|(?:page|oldal)\s*\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?|\d{1,4}\.\s*oldal)$/i;
const LIST_MARKER = /^(?:[•▪◦‣●○■□➢►✓·*]|[-–—](?=\s)|[a-z]\)|\d{1,2}\)|[a-z]\.(?=\s)|\d{1,2}\.(?=\s+\p{Ll}))\s*/u;
// Hungarian regulations number their paragraphs "(1)", "(2)": a new paragraph, not a list
const NUMBERED_PARAGRAPH = /^\(\d{1,3}[a-z]?\)\s+/;
// "45. §" on its own or followed by the paragraph text; "45. §-a szerint" is a reference, not a heading
const SECTION_SIGN = /^(?:\d{1,4}\/?[A-Z]?\.\s*§|§\s*\d{1,4}\.?)(?=\s*$|\s+[(\p{Lu}])/u;
const BULLET = /^(?:[•▪◦‣●○■□➢►✓·*]|[-–—](?=\s))\s*/;
const NAMED_DIVISION = /^(?:(?:chapter|part|article|section)\s+\d+|\d{1,3}\.\s*(?:fejezet|rész|cím))\b/i;
const DECIMAL_HEADING = /^(\d{1,2}(?:\.\d{1,2}){0,2})\.?\s+\p{Lu}/u;
const MAX_HEADING_CHARS = 140;
// Share of the page height at the top and at the bottom where running headers and footers sit
// (Springer's LNCS layout puts its running head at 87 % of the page height)
const MARGIN = 0.15;
const SENTENCE_END = /[.!?:;]["'”)]*$/;

export async function parsePdf(bytes: Uint8Array, options: PdfParseOptions = {}): Promise<ParsedDocument> {
  const minTextChars = options.minTextChars ?? 20;
  const renderScale = options.renderScale ?? 2;
  const warnings: string[] = [];
  const ocrPages: number[] = [];

  // pdf.js takes ownership of the array it is given, so it gets a copy
  const loadingTask = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: false,
    verbosity: 0,
    ...PDFJS_DATA
  });

  try {
    const doc = await loadingTask.promise;
    // tables: ruled tables with the first line that follows each one, to keep the reading order
    const pages: Array<
      | { page: number; lines: Line[]; tables: Array<{ table: TableGroup; before: Line | null }>; timetable?: TableGroup }
      | { page: number; ocrBlocks: Block[] }
    > = [];

    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      // Counted in the body only, so a scanned page with a typed running header still goes to OCR
      const { lines, bodyChars: textChars } = extractLines(content, page.view, pageNumber);

      if (textChars < minTextChars) {
        if (options.ocr) {
          const image = await renderPage(doc, page, renderScale);
          const markdown = await options.ocr.transcribePage(image, { pageNumber });
          pages.push({ page: pageNumber, ocrBlocks: markdownToBlocks(markdown, pageNumber) });
          ocrPages.push(pageNumber);
        } else {
          if (textChars === 0) warnings.push(`pdf: page ${pageNumber} has no text in its body and no OCR adapter was given`);
          pages.push({ page: pageNumber, lines, tables: [] });
        }
      } else {
        const pieces = toPieces(content);
        const drawn = await drawnBoxes(page);
        // A week-grid timetable is read by position; only the text above its weekday headings
        // (the title of the page) goes through the ordinary path
        const timetable = detectTimetable(pieces, drawn, pageNumber);
        if (timetable) {
          pages.push({ page: pageNumber, lines: lines.filter(line => line.y > timetable.headingY + line.size), tables: [], timetable: timetable.table });
        } else {
          pages.push({ page: pageNumber, ...placeRuledTables(lines, latticeTables(pieces, drawn, pageNumber)) });
        }
      }
      page.cleanup();
    }

    removeRunningLines(pages.flatMap(p => ('lines' in p ? [p.lines] : [])));
    const allLines = pages.flatMap(p => ('lines' in p ? p.lines : []));
    const classify = buildClassifier(allLines);
    const paragraphGap = paragraphGapRatio(allLines);

    const blocks: Block[] = [];
    let pending: Array<Line | TableGroup> = [];
    // Text-aligned tables are looked for in each run of lines between ruled tables
    const assemble = (items: Array<Line | TableGroup>) => {
      const out: Array<Line | TableGroup> = [];
      let run: Line[] = [];
      for (const item of items) {
        if ('kind' in item) {
          out.push(...detectTables(run), item);
          run = [];
        } else {
          run.push(item);
        }
      }
      out.push(...detectTables(run));
      return assembleBlocks(out, classify, paragraphGap);
    };
    for (const p of pages) {
      if ('ocrBlocks' in p) {
        blocks.push(...assemble(pending));
        pending = [];
        blocks.push(...p.ocrBlocks);
      } else if (p.timetable) {
        blocks.push(...assemble([...pending, ...p.lines]));
        pending = [];
        blocks.push(...tableBlocks(p.timetable));
      } else {
        pending.push(...interleave(p.lines, p.tables));
      }
    }
    blocks.push(...assemble(pending));

    return { blocks, pageCount: doc.numPages, ocrPages, warnings };
  } finally {
    await loadingTask.destroy();
  }
}

// Ruled tables replace the lines inside their frames. Each is placed before the first remaining
// line that came after it in reading order.
function placeRuledTables(lines: Line[], lattices: ReturnType<typeof latticeTables>) {
  const tables: Array<{ table: TableGroup; before: Line | null }> = [];
  let kept = lines;
  for (const { table, bbox } of lattices) {
    const insideFrame = (line: Line) => {
      const centre = (line.x + line.end) / 2;
      return line.y >= bbox.y0 - 1 && line.y <= bbox.y1 + 1 && centre >= bbox.x0 && centre <= bbox.x1;
    };
    const firstInside = kept.findIndex(insideFrame);
    if (firstInside === -1) continue;
    const remaining = kept.filter(line => !insideFrame(line));
    const after = kept.slice(firstInside).find(line => !insideFrame(line)) ?? null;
    tables.push({ table, before: after });
    kept = remaining;
  }
  return { lines: kept, tables };
}

function interleave(lines: Line[], tables: Array<{ table: TableGroup; before: Line | null }>): Array<Line | TableGroup> {
  const out: Array<Line | TableGroup> = [];
  for (const line of lines) {
    for (const t of tables) if (t.before === line) out.push(t.table);
    out.push(line);
  }
  // A table whose following line is gone (removed as a running footer) or that ends the page
  for (const t of tables) if (!t.before || !lines.includes(t.before)) out.push(t.table);
  return out;
}

// Returns the page's lines, and the characters of its text layer in the body of the page.
// The count is taken before page numbers and contents lines are dropped, so a contents page
// is not mistaken for a scanned one.
function extractLines(content: TextContent, view: number[], pageNumber: number): { lines: Line[]; bodyChars: number } {
  const [, bottom = 0, , top = 842] = view;
  const height = top - bottom || 1;
  const lines: Line[] = [];
  let bodyChars = 0;
  let current: { text: string; size: number; x: number; y: number; end: number; weights: Map<number, number>; segments: Segment[]; rotated: boolean } | null = null;

  const close = () => {
    if (!current) return;
    const text = tidyText(current.text);
    const relY = (current.y - bottom) / height;
    if (relY >= MARGIN && relY <= 1 - MARGIN) bodyChars += text.replace(/\s/g, '').length;
    if (text && !PAGE_NUMBER.test(text) && !TOC_LINE.test(text)) {
      lines.push({
        text,
        size: dominantSize(current.weights),
        x: current.x,
        end: current.end,
        y: current.y,
        relY,
        page: pageNumber,
        segments: current.segments
          .map(segment => ({ ...segment, text: tidyText(segment.text) }))
          .filter(segment => segment.text !== ''),
        rotated: current.rotated
      });
    }
    current = null;
  };

  // pdf.js returns items in content-stream order, which keeps columns together;
  // a new line starts when the baseline moves
  for (const raw of content.items) {
    if (!('str' in raw)) continue;
    const item = raw as TextItem;
    const [a = 1, b = 0, c = 0, d = 0, x = 0, y = 0] = item.transform as number[];
    const size = Math.hypot(c, d) || item.height || 0;
    const rotated = Math.abs(b) > Math.abs(a) * 0.1;

    if (item.str.length > 0) {
      if (current && Math.abs(current.y - y) > Math.max(size, current.size) * 0.5) close();

      const blank = item.str.trim() === '';
      if (!current) {
        current = { text: '', size, x, y, end: x, weights: new Map(), segments: [{ text: '', x, end: x }], rotated };
      } else {
        const gap = x - current.end;
        const needsSpace = gap > size * 0.2 && !/\s$/.test(current.text) && !/^\s/.test(item.str);
        if (needsSpace) current.text += ' ';
        const segment = current.segments[current.segments.length - 1]!;
        if (!blank && gap >= size * COLUMN_GAP) {
          current.segments.push({ text: '', x, end: x });
        } else if (needsSpace) {
          segment.text += ' ';
        }
      }

      current.text += item.str;
      current.rotated ||= rotated;
      const segment = current.segments[current.segments.length - 1]!;
      segment.text += item.str;
      // A run of spaces does not close the gap to the next cell
      if (!blank) {
        current.end = x + item.width;
        segment.end = current.end;
      }
      const key = Math.round(size * 2) / 2;
      current.weights.set(key, (current.weights.get(key) ?? 0) + item.str.replace(/\s/g, '').length);
      current.size = dominantSize(current.weights);
    }

    if (item.hasEOL) close();
  }
  close();
  return { lines, bodyChars };
}

// Running headers and footers: the same line (page numbers ignored) in the top or bottom margin of
// at least three pages, recurring densely over the stretch of pages where it appears (a book repeats
// a chapter's running head only within that chapter, and journals alternate the authors on even
// pages with the title on odd pages). Removed in place.
function removeRunningLines(pages: Line[][]): void {
  const textPages = pages.filter(lines => lines.length > 0);
  if (textPages.length < 3) return;
  const inMargin = (line: Line) => line.relY > 1 - MARGIN || line.relY < MARGIN;
  // Page numbers are ignored, in digits or in roman numerals ("xxxiv Preface")
  const key = (line: Line) => line.text.toLowerCase().replace(/\d+/g, '#').replace(/\b[ivxlcdm]+\b/g, '#').replace(/\s+/g, ' ');

  const pagesPerKey = new Map<string, number[]>();
  for (const lines of textPages) {
    for (const line of lines.filter(inMargin)) {
      const seen = pagesPerKey.get(key(line)) ?? [];
      if (seen[seen.length - 1] !== line.page) seen.push(line.page);
      pagesPerKey.set(key(line), seen);
    }
  }
  const running = new Set([...pagesPerKey].filter(([, seen]) => {
    const span = seen[seen.length - 1]! - seen[0]! + 1;
    return seen.length >= 3 && seen.length / span >= 0.3;
  }).map(([k]) => k));

  for (const lines of textPages) {
    const kept = lines.filter(line => !(inMargin(line) && running.has(key(line))));
    lines.splice(0, lines.length, ...kept);
  }
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
}

function dominantSize(weights: Map<number, number>): number {
  let best = 0;
  let bestWeight = -1;
  for (const [size, weight] of weights) {
    if (weight > bestWeight || (weight === bestWeight && size > best)) {
      best = size;
      bestWeight = weight;
    }
  }
  return best;
}

// The body size is the size that carries the most characters; larger sizes are heading levels
function buildClassifier(lines: Line[]): (line: Line) => LineKind {
  const weights = new Map<number, number>();
  for (const line of lines) {
    const key = Math.round(line.size * 2) / 2;
    weights.set(key, (weights.get(key) ?? 0) + line.text.length);
  }
  const body = dominantSize(weights);
  const headingSizes = [...weights.keys()].filter(size => size >= body * 1.12).sort((a, b) => b - a);

  // The text column, from the lines long enough to span it
  const fullLines = lines.filter(line => line.text.length > 30);
  const left = percentile(fullLines.map(line => line.x), 0.05);
  const right = percentile(fullLines.map(line => line.end), 0.95);
  const columnWidth = right - left;
  const isCentred = (line: Line) => {
    if (columnWidth <= 0) return false;
    const width = line.end - line.x;
    const offset = Math.abs((line.x + line.end) / 2 - (left + right) / 2);
    return offset < columnWidth * 0.04 && width < columnWidth * 0.75 && line.x - left > columnWidth * 0.1;
  };

  return (line: Line): LineKind => {
    const text = line.text;
    if (line.rotated) return { kind: 'body' };
    const short = text.length <= MAX_HEADING_CHARS;
    const size = Math.round(line.size * 2) / 2;

    if (short && size >= body * 1.12) {
      const rank = headingSizes.indexOf(size);
      return { kind: 'heading', level: Math.min(rank === -1 ? 3 : rank + 1, 3) };
    }

    // "1. § (1) Jelen szabályzat..." splits into the heading "1. §" and its first paragraph
    const section = SECTION_SIGN.exec(text);
    if (section) {
      const splitAt = section[0].length;
      return text.slice(splitAt).trim() ? { kind: 'heading', level: 3, splitAt } : { kind: 'heading', level: 3 };
    }

    const endsLikeSentence = /[.,;:]$/.test(text);
    // A heading does not end in a hyphenated word, and a numbered line that runs on after a colon
    // ("1. Challenge of Evaluation: This is the first work...") is a list item
    const wrapsOn = /\p{L}-$/u.test(text);
    const runIn = /:\s+\S+\s+\S+\s+\S+/.test(text);
    if (short && !endsLikeSentence && !wrapsOn && !runIn) {
      if (NAMED_DIVISION.test(text)) return { kind: 'heading', level: 1 };
      const letters = text.replace(/[^\p{L}]/gu, '');
      // Titles set in capitals at body size: "ELSŐ RÉSZ", "ÁLTALÁNOS RENDELKEZÉSEK", "VI. FEJEZET"
      if (text.length <= 80 && letters.length >= 4 && letters === letters.toLocaleUpperCase('hu')) {
        return { kind: 'heading', level: 1 };
      }
      const decimal = DECIMAL_HEADING.exec(text);
      if (decimal && text.length <= 100) {
        const depth = (decimal[1] ?? '').split('.').length;
        return { kind: 'heading', level: Math.min(depth, 3) };
      }
      // A short centred title above the sections: "A szabályzat hatálya"
      if (text.length <= 80 && /^\p{Lu}/u.test(text) && isCentred(line)) return { kind: 'heading', level: 2 };
    }

    if (NUMBERED_PARAGRAPH.test(text)) return { kind: 'paragraph_start' };
    if (LIST_MARKER.test(text)) return { kind: 'list_item' };
    return { kind: 'body' };
  };
}

function joinLines(previous: string, next: string): string {
  // "hallga-" + "tók" -> "hallgatók"; a hyphen before a capital or digit is kept
  if (/\p{L}-$/u.test(previous) && /^\p{Ll}/u.test(next)) return previous.slice(0, -1) + next;
  return `${previous} ${next}`;
}

function tableBlocks(table: TableGroup): Block[] {
  return [
    ...(table.header ? [{ type: 'table_header' as const, cells: table.header, page: table.page }] : []),
    ...table.rows.map(cells => ({ type: 'table_row' as const, cells, page: table.page }))
  ];
}

// The usual distance between the baselines of consecutive body lines, in font sizes, and from it
// the distance that means a new paragraph. Papers often mark paragraphs with only a little extra
// space, so a fixed threshold misses them.
function paragraphGapRatio(lines: Line[]): number {
  const counts = new Map<number, number>();
  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1]!;
    const line = lines[i]!;
    if (line.page !== prev.page || Math.abs(line.size - prev.size) > prev.size * 0.1) continue;
    const ratio = (prev.y - line.y) / line.size;
    if (ratio <= 0.8 || ratio >= 3) continue;
    const bucket = Math.round(ratio * 20) / 20;
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
  }
  const [lineRatio, samples] = [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best), [0, 0]);
  return samples >= 10 ? lineRatio * 1.3 : 1.8;
}

function assembleBlocks(items: Array<Line | TableGroup>, classify: (line: Line) => LineKind, paragraphGap = 1.8): Block[] {
  const blocks: Block[] = [];
  let open: { block: Block & { text: string }; last: Line; minX: number } | null = null;

  const continues = (prev: Line, line: Line) => {
    const sameFlow = line.page === prev.page && prev.y - line.y > 0 && prev.y - line.y <= Math.max(prev.size, line.size) * paragraphGap;
    const similarSize = Math.abs(line.size - prev.size) <= prev.size * 0.1;
    // A first-line indent after a finished sentence starts a new paragraph
    const indented = open !== null && line.x - open.minX > line.size && SENTENCE_END.test(open.block.text);
    if (sameFlow && similarSize) return !indented;
    // Across a page or column break a sentence that has not ended carries on
    return similarSize && !SENTENCE_END.test(open?.block.text ?? '') && /^\p{Ll}/u.test(line.text);
  };

  for (const line of items) {
    if ('kind' in line) {
      blocks.push(...tableBlocks(line));
      open = null;
      continue;
    }
    const kind = classify(line);

    if (kind.kind === 'heading' && kind.splitAt !== undefined) {
      const heading = { type: 'heading' as const, level: kind.level, text: line.text.slice(0, kind.splitAt).trim(), page: line.page };
      const paragraph = { type: 'paragraph' as const, text: line.text.slice(kind.splitAt).trim(), page: line.page };
      blocks.push(heading, paragraph);
      open = { block: paragraph, last: line, minX: line.x };
      continue;
    }

    if (kind.kind === 'heading') {
      // A heading wrapped over two lines is one heading
      if (open?.block.type === 'heading' && open.block.level === kind.level && line.page === open.last.page
        && open.last.y - line.y > 0 && open.last.y - line.y <= line.size * 1.8) {
        open.block.text = joinLines(open.block.text, line.text);
        open.last = line;
        continue;
      }
      const block = { type: 'heading' as const, level: kind.level, text: line.text, page: line.page };
      blocks.push(block);
      open = { block, last: line, minX: line.x };
      continue;
    }

    if (kind.kind === 'body' && open && open.block.type !== 'heading' && continues(open.last, line)) {
      open.block.text = joinLines(open.block.text, line.text);
      open.last = line;
      open.minX = Math.min(open.minX, line.x);
      continue;
    }

    const type = kind.kind === 'list_item' ? 'list_item' as const : 'paragraph' as const;
    // A bullet symbol carries no content and goes; an enumerator such as "a)" or "5." stays,
    // because regulations refer to it ("1. § (1) a)")
    const text = type === 'list_item' ? line.text.replace(BULLET, '') || line.text : line.text;
    const block = { type, text, page: line.page };
    blocks.push(block);
    open = { block, last: line, minX: line.x };
  }
  return blocks;
}

async function renderPage(doc: unknown, page: PDFPageProxy, scale: number): Promise<Uint8Array> {
  const viewport = page.getViewport({ scale });
  // In Node, pdf.js draws through @napi-rs/canvas via the document's canvas factory
  const factory = (doc as { canvasFactory: { create(w: number, h: number): { canvas: any; context: any } } }).canvasFactory;
  const { canvas, context } = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvas, canvasContext: context, viewport }).promise;
  return new Uint8Array(canvas.toBuffer('image/png'));
}
