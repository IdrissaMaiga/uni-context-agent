import { piecesText, type Box, type Piece } from './pdf-graphics.ts';
import type { TableGroup } from './pdf-tables.ts';

// Tables with drawn borders. Word and LibreOffice export every cell border as a thin rectangle, so
// the grid of a table can be rebuilt from its rules: the distinct rule positions give the grid lines,
// two neighbouring grid cells form one merged cell where no rule separates them, and every piece of
// text belongs to the cell around it. A cell merged down over several rows (a deadline shared by a
// group of programmes) is repeated on each of those rows, so every row is a complete record
// (architecture.md, Section 5.2). Text-aligned tables without borders are left to pdf-tables.ts.

export interface Lattice {
  table: TableGroup;
  bbox: Box;
}

interface Segment {
  pos: number;
  from: number;
  to: number;
}

// A rule is at most this thick; anything thicker is a filled area, not a border
const RULE_THICKNESS = 2.5;
const TOLERANCE = 1.5;

export function latticeTables(pieces: Piece[], drawn: Box[], pageNumber: number): Lattice[] {
  const horizontal = mergeSegments(drawn
    .filter(b => b.y1 - b.y0 <= RULE_THICKNESS && b.x1 - b.x0 > RULE_THICKNESS * 2)
    .map(b => ({ pos: (b.y0 + b.y1) / 2, from: b.x0, to: b.x1 })));
  const vertical = mergeSegments(drawn
    .filter(b => b.x1 - b.x0 <= RULE_THICKNESS && b.y1 - b.y0 > RULE_THICKNESS * 2)
    .map(b => ({ pos: (b.x0 + b.x1) / 2, from: b.y0, to: b.y1 })));

  const lattices: Lattice[] = [];
  for (const component of connectedRules(horizontal, vertical)) {
    const lattice = buildLattice(component.horizontal, component.vertical, pieces, pageNumber);
    if (lattice) lattices.push(lattice);
  }
  return lattices;
}

// Collinear pieces of one border, drawn cell by cell, become one segment
function mergeSegments(segments: Segment[]): Segment[] {
  const sorted = [...segments].sort((a, b) => a.pos - b.pos || a.from - b.from);
  const merged: Segment[] = [];
  for (const s of sorted) {
    const last = merged.find(m => Math.abs(m.pos - s.pos) <= TOLERANCE && s.from <= m.to + TOLERANCE && s.to >= m.from - TOLERANCE);
    if (last) {
      last.from = Math.min(last.from, s.from);
      last.to = Math.max(last.to, s.to);
    } else {
      merged.push({ ...s });
    }
  }
  return merged;
}

// Rules that cross or touch belong to one table
function connectedRules(horizontal: Segment[], vertical: Segment[]) {
  const parent = [...horizontal, ...vertical].map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  horizontal.forEach((h, i) => vertical.forEach((v, j) => {
    const crosses = v.pos >= h.from - TOLERANCE && v.pos <= h.to + TOLERANCE && h.pos >= v.from - TOLERANCE && h.pos <= v.to + TOLERANCE;
    if (crosses) parent[find(i)] = find(horizontal.length + j);
  }));
  const groups = new Map<number, { horizontal: Segment[]; vertical: Segment[] }>();
  horizontal.forEach((h, i) => {
    const root = find(i);
    groups.set(root, groups.get(root) ?? { horizontal: [], vertical: [] });
    groups.get(root)!.horizontal.push(h);
  });
  vertical.forEach((v, j) => {
    const root = find(horizontal.length + j);
    groups.set(root, groups.get(root) ?? { horizontal: [], vertical: [] });
    groups.get(root)!.vertical.push(v);
  });
  return [...groups.values()].filter(g => g.horizontal.length >= 2 && g.vertical.length >= 2);
}

function positions(values: number[]): number[] {
  const out: number[] = [];
  for (const v of [...values].sort((a, b) => a - b)) {
    if (out.length === 0 || v - out[out.length - 1]! > TOLERANCE * 2) out.push(v);
  }
  return out;
}

function buildLattice(horizontal: Segment[], vertical: Segment[], pieces: Piece[], pageNumber: number): Lattice | null {
  const xs = positions(vertical.map(v => v.pos));
  const ys = positions(horizontal.map(h => h.pos)).reverse();
  if (xs.length < 3 || ys.length < 3) return null;
  const rows = ys.length - 1;
  const cols = xs.length - 1;

  const ruled = (segments: Segment[], pos: number, along: number) =>
    segments.some(s => Math.abs(s.pos - pos) <= TOLERANCE * 2 && along >= s.from - TOLERANCE && along <= s.to + TOLERANCE);

  // Grid cells joined where no rule separates them
  const parent = Array.from({ length: rows * cols }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const id = (r: number, c: number) => r * cols + c;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (c + 1 < cols && !ruled(vertical, xs[c + 1]!, (ys[r]! + ys[r + 1]!) / 2)) parent[find(id(r, c + 1))] = find(id(r, c));
      if (r + 1 < rows && !ruled(horizontal, ys[r + 1]!, (xs[c]! + xs[c + 1]!) / 2)) parent[find(id(r + 1, c))] = find(id(r, c));
    }
  }

  const bbox = { x0: xs[0]!, x1: xs[cols]!, y0: ys[rows]!, y1: ys[0]! };
  const inside = new Map<number, Piece[]>();
  for (const p of pieces) {
    const cx = (p.x + p.end) / 2;
    const cy = p.y + p.size / 3;
    if (cx < bbox.x0 || cx > bbox.x1 || cy < bbox.y0 || cy > bbox.y1) continue;
    const c = xs.findIndex((x, i) => i < cols && cx >= x && cx <= xs[i + 1]!);
    const r = ys.findIndex((y, i) => i < rows && cy <= y && cy >= ys[i + 1]!);
    if (c === -1 || r === -1) continue;
    const root = find(id(r, c));
    inside.set(root, [...(inside.get(root) ?? []), p]);
  }
  const text = new Map([...inside].map(([root, group]) => [root, piecesText(group)]));

  // Columns where some cell starts, and rows where some cell starts; the others only exist
  // because a neighbouring column or row is split more finely
  const startsColumn = (r: number, c: number) => c === 0 || find(id(r, c - 1)) !== find(id(r, c));
  const startsRow = (r: number, c: number) => r === 0 || find(id(r - 1, c)) !== find(id(r, c));
  const keptCols = Array.from({ length: cols }, (_, c) => c).filter(c => Array.from({ length: rows }, (_, r) => r).some(r => startsColumn(r, c) && text.get(find(id(r, c)))));
  const keptRows = Array.from({ length: rows }, (_, r) => r).filter(r => keptCols.some(c => startsRow(r, c) && text.get(find(id(r, c)))));
  if (keptCols.length < 2 || keptRows.length < 2) return null;

  // A cell merged across columns is written once; a cell merged down is repeated on every row
  const records = keptRows.map(r => keptCols.map(c => (startsColumn(r, c) ? text.get(find(id(r, c))) ?? '' : '')));
  const [first, ...rest] = records;
  const isHeader = records.length >= 3 && first!.some(Boolean) && first!.every(cell => !/^\d+([.,]\d+)?$/.test(cell));
  return {
    bbox,
    table: { kind: 'table', page: pageNumber, header: isHeader ? first! : null, rows: isHeader ? rest : records }
  };
}
