import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFPageProxy, TextContent, TextItem } from 'pdfjs-dist/types/src/display/api.js';
import { tidyText } from '@rag/shared';

// Positioned text and drawn rectangles of a page, shared by the table and timetable readers.
// Coordinates are PDF user space: x to the right, y upwards.

export interface Piece {
  text: string;
  x: number;
  y: number;
  end: number;
  size: number;
  // The text item before this one was whitespace on the same line: a word boundary even when
  // the measured gap is narrow, as in justified table cells
  spaceBefore: boolean;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function toPieces(content: TextContent): Piece[] {
  const items = content.items.filter((item): item is TextItem => 'str' in item);
  const pieces: Piece[] = [];
  items.forEach((item, i) => {
    if (item.str.trim() === '') return;
    const [, , c = 0, d = 0, x = 0, y = 0] = item.transform as number[];
    const previous = items[i - 1];
    const spaceBefore = previous !== undefined && previous.str.trim() === '' && Math.abs((previous.transform[5] ?? 0) - y) < 1;
    pieces.push({ text: item.str.trim(), x, y, end: x + item.width, size: Math.hypot(c, d) || item.height, spaceBefore });
  });
  return pieces;
}

type Matrix = [number, number, number, number, number, number];
const multiply = (m1: Matrix, m2: Matrix): Matrix => [
  m1[0] * m2[0] + m1[2] * m2[1], m1[1] * m2[0] + m1[3] * m2[1],
  m1[0] * m2[2] + m1[2] * m2[3], m1[1] * m2[2] + m1[3] * m2[3],
  m1[0] * m2[4] + m1[2] * m2[5] + m1[4], m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
];
const apply = (m: Matrix, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] as const;

// The bounding boxes of the filled and stroked paths of the page, in page coordinates.
// Word and LibreOffice draw table borders as thin filled rectangles, so rules are boxes too.
export async function drawnBoxes(page: PDFPageProxy): Promise<Box[]> {
  const operators = await page.getOperatorList();
  const boxes = new Map<string, Box>();
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  operators.fnArray.forEach((fn, i) => {
    const args = operators.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) ctm = multiply(ctm, args as Matrix);
    else if (fn === OPS.constructPath) {
      const [paint, , minMax] = args as [number, unknown, number[] | null];
      if (!minMax || paint === OPS.endPath) return;
      const [ax = 0, ay = 0, bx = 0, by = 0] = minMax;
      const [x1, y1] = apply(ctm, ax, ay);
      const [x2, y2] = apply(ctm, bx, by);
      const box = { x0: Math.min(x1, x2), y0: Math.min(y1, y2), x1: Math.max(x1, x2), y1: Math.max(y1, y2) };
      // A box drawn twice (filled, then outlined) is one box
      boxes.set([box.x0, box.y0, box.x1, box.y1].map(n => Math.round(n)).join(','), box);
    }
  });
  return [...boxes.values()];
}

// The text of a set of pieces line by line; pieces on one line closer than a fifth of the font size
// are one word ("10" + "1" = room "101"), and a word hyphenated at a line end is joined
export function piecesText(pieces: Piece[]): string {
  const sorted = [...pieces].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Piece[][] = [];
  for (const p of sorted) {
    const line = lines.find(l => Math.abs(l[0]!.y - p.y) <= Math.max(l[0]!.size, p.size) * 0.4);
    if (line) line.push(p);
    else lines.push([p]);
  }
  const texts = lines.map(line => line.sort((a, b) => a.x - b.x).reduce((text, p, i) => {
    if (i === 0) return p.text;
    const gap = p.x - line[i - 1]!.end;
    return text + (p.spaceBefore || gap > p.size * 0.2 ? ' ' : '') + p.text;
  }, ''));
  return tidyText(texts.reduce((all, line) => {
    if (!all) return line;
    if (/\p{L}-$/u.test(all) && /^\p{Ll}/u.test(line)) return all.slice(0, -1) + line;
    return `${all} ${line}`;
  }, ''));
}
